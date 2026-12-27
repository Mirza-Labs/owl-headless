//! Where a connection may go, and TLS on it.

use std::cell::Cell;
use std::fmt;
use std::io::{self, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs};
use std::sync::Arc;

use rustls::pki_types::ServerName;
use rustls::{CertificateError, ClientConfig, ClientConnection, StreamOwned};
use ureq::Error;
use ureq::config::Config;
use ureq::http::Uri;
use ureq::unversioned::resolver::{ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{
    Buffers, ConnectionDetails, Connector, Either, LazyBuffers, NextTimeout, Transport, TransportAdapter,
};

/// Reasons of our own, carried through ureq.
#[derive(Debug)]
pub enum Refusal {
    Local,
    Certificate(String),
    Handshake(String),
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Refusal::Local => f.write_str("an address of this computer or the local network"),
            Refusal::Certificate(s) | Refusal::Handshake(s) => f.write_str(s),
        }
    }
}

impl std::error::Error for Refusal {}

fn refuse(r: Refusal) -> Error {
    Error::Other(Box::new(r))
}

thread_local! {
    /// Did this thread open a connection of its own, or was a kept one used? Each request has its own thread.
    pub static DIALLED: Cell<bool> = const { Cell::new(false) };
    /// Must this request stay away from this computer and the local network?
    pub static REFUSE_LOCAL: Cell<bool> = const { Cell::new(false) };
    /// Is the server that this request goes to there?
    pub static IS_LOCAL: Cell<bool> = const { Cell::new(false) };
}

/// Looks up names. ureq dials exactly the addresses that this returns, so this is where they are checked.
/// It asks for each request, also when there is a kept connection.
#[derive(Debug)]
pub struct Names;

impl Resolver for Names {
    fn resolve(&self, uri: &Uri, _: &Config, _: NextTimeout) -> Result<ResolvedSocketAddrs, Error> {
        let host = bare(uri.host().unwrap_or(""));
        #[cfg(feature = "for-tests")]
        let host = test_place(host);
        let port = uri.port_u16().unwrap_or(if uri.scheme_str() == Some("https") { 443 } else { 80 });
        // This may block for longer than the request has. Then `Job::wait` gives up on this thread, and the
        // agent that it belongs to no longer opens connections.
        // Names of the tests: `bank.example:443=127.0.0.1:5000 ...`.
        #[cfg(feature = "for-tests")]
        if let Some(to) = std::env::var("OWL_WIRE_TEST_HOSTS").ok().and_then(|all| {
            all.split(' ').find_map(|l| l.strip_prefix(&format!("{host}:{port}="))?.parse().ok())
        }) {
            let mut out = self.empty();
            out.push(to);
            IS_LOCAL.set(true);
            return Ok(out);
        }
        let found: Vec<SocketAddr> = (host, port).to_socket_addrs().map_err(|_| Error::HostNotFound)?.collect();
        if found.is_empty() {
            return Err(Error::HostNotFound);
        }
        let mut out = self.empty();
        let (use_now, local) = choose(found);
        IS_LOCAL.set(local);
        // 16 is what ureq has room for.
        for a in use_now.into_iter().take(16).filter(|_| !(local && REFUSE_LOCAL.get())) {
            out.push(a);
        }
        if out.is_empty() { Err(refuse(Refusal::Local)) } else { Ok(out) }
    }
}

/// Which addresses of a name are used, and whether they are local. One with public and local addresses belongs to the internet, and only
/// the public ones are used. Whoever owns it could otherwise have pages from outside count as local ones.
pub fn choose(found: Vec<SocketAddr>) -> (Vec<SocketAddr>, bool) {
    let (near, far): (Vec<_>, Vec<_>) = found.into_iter().partition(|a| is_refused(*a));
    if far.is_empty() { (near, true) } else { (far, false) }
}

/// A host without the brackets that an IPv6 address has in a web address.
fn bare(host: &str) -> &str {
    host.strip_prefix('[').and_then(|h| h.strip_suffix(']')).unwrap_or(host)
}

fn is_refused(a: SocketAddr) -> bool {
    // A redirect from a public server to a local one can only be tested when a local one counts as public.
    #[cfg(feature = "for-tests")]
    if std::env::var("OWL_WIRE_TEST_PUBLIC").is_ok_and(|p| p == a.to_string()) {
        return false;
    }
    is_local(a.ip()) || is_near(a.ip(), &networks())
}

/// Names that only exist in tests are on this computer: those that end like one of `OWL_WIRE_TEST_NAMES`, divided by commas.
#[cfg(feature = "for-tests")]
fn test_place(host: &str) -> &str {
    let names = std::env::var("OWL_WIRE_TEST_NAMES").unwrap_or_default();
    if names.split(',').any(|n| !n.is_empty() && host.ends_with(n)) { "127.0.0.1" } else { host }
}

/// Is this an address that is not in the public internet?
pub fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => is_local4(a),
        IpAddr::V6(a) => is_local6(a),
    }
}

fn is_local4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    match a {
        // This network, private, this computer.
        0 | 10 | 127 => true,
        // Shared by the customers of a provider, also used by VPNs.
        100 => (64..128).contains(&b),
        // Given without a server; also where clouds keep their secrets.
        169 => b == 254,
        172 => (16..32).contains(&b),
        // Private, for protocols, for examples, and an old way to IPv6.
        192 => b == 168 || (b == 0 && (c == 0 || c == 2)) || (b == 88 && c == 99),
        // For measurements and examples.
        198 => b == 18 || b == 19 || (b == 51 && c == 100),
        203 => b == 0 && c == 113,
        // To many at once, reserved, to all.
        224.. => true,
        _ => false,
    }
}

fn is_local6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    let last4 = Ipv4Addr::from((u32::from(s[6]) << 16) | u32::from(s[7]));
    // An IPv4 address written as IPv6, and one behind a translator for networks without IPv4.
    if s[..6] == [0, 0, 0, 0, 0, 0xffff] || s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
        return is_local4(last4);
    }
    // Only 2000::/3 is public. Of that, not: for protocols and tunnels (2001::/23), examples (2001:db8::/32 and
    // 3fff::/20), and 6to4 (2002::/16), which hides an IPv4 address.
    s[0] & 0xe000 != 0x2000
        || (s[0] == 0x2001 && (s[1] < 0x200 || s[1] == 0xdb8))
        || s[0] == 0x2002
        || (s[0] == 0x3fff && s[1] < 0x1000)
}

/// Is this an address in one of these networks? Neighbours can have public addresses too.
pub fn is_near(ip: IpAddr, networks: &[(IpAddr, u32)]) -> bool {
    networks.iter().any(|(own, bits)| match (own, ip) {
        // A mask of 0 is no network: it would be everything.
        (IpAddr::V4(own), IpAddr::V4(ip)) => *bits > 0 && (own.to_bits() ^ ip.to_bits()).leading_zeros() >= *bits,
        // A network with IPv6 has 64 bits, also when only one address of it is named.
        (IpAddr::V6(own), IpAddr::V6(ip)) => *bits > 0 && (own.to_bits() ^ ip.to_bits()).leading_zeros() >= (*bits).min(64),
        _ => false,
    })
}

/// The addresses of this computer, each with how many bits its network has. They can change at any time.
pub fn networks() -> Vec<(IpAddr, u32)> {
    let (mut all, mut first) = (Vec::new(), std::ptr::null_mut());
    // SAFETY: on success the system gives a list that ends with a null, and that is freed once, after its last use.
    unsafe {
        if libc::getifaddrs(&mut first) != 0 {
            return all;
        }
        let mut at = first;
        while let Some(i) = at.as_ref() {
            if let (Some(ip), Some(mask)) = (address(i.ifa_addr, None), address(i.ifa_netmask, address(i.ifa_addr, None))) {
                let bits = match mask {
                    IpAddr::V4(m) => m.to_bits().leading_ones(),
                    IpAddr::V6(m) => m.to_bits().leading_ones(),
                };
                all.push((ip, bits));
            }
            at = i.ifa_next;
        }
        libc::freeifaddrs(first);
    }
    all
}

/// The address in what the system gave. A mask may not say its kind: then it is that of the address `of` it.
///
/// # Safety
/// `at` is null or points to an address of the system, as large as its kind needs or, on macOS, as it says itself.
unsafe fn address(at: *const libc::sockaddr, of: Option<IpAddr>) -> Option<IpAddr> {
    // SAFETY: see above.
    let head = unsafe { at.as_ref()? };
    let four = of.map_or(i32::from(head.sa_family) == libc::AF_INET, |a| a.is_ipv4());
    if !four && of.is_none() && i32::from(head.sa_family) != libc::AF_INET6 {
        return None;
    }
    let size = if four { size_of::<libc::sockaddr_in>() } else { size_of::<libc::sockaddr_in6>() };
    // macOS leaves out the zeros at the end of a mask.
    #[cfg(target_os = "macos")]
    let size = size.min(head.sa_len.into());
    let mut room = [0u8; size_of::<libc::sockaddr_in6>()];
    // SAFETY: `size` bytes are there, and `room` is at least as large.
    unsafe { std::ptr::copy_nonoverlapping(at.cast::<u8>(), room.as_mut_ptr(), size) };
    // Both systems have the address at 4 for IPv4 and at 8 for IPv6.
    Some(if four { <[u8; 4]>::try_from(&room[4..8]).ok()?.into() } else { <[u8; 16]>::try_from(&room[8..24]).ok()?.into() })
}

/// Remembers of a connection whether it is a local one. A name can lead elsewhere later, and a kept connection to this
/// computer must not serve a request that has to stay away from it.
#[derive(Debug)]
pub struct Marks;

#[derive(Debug)]
pub struct Marked<T> {
    inner: T,
    local: bool,
}

impl<In: Transport> Connector<In> for Marks {
    type Out = Marked<In>;

    fn connect(&self, _: &ConnectionDetails, chained: Option<In>) -> Result<Option<Self::Out>, Error> {
        Ok(chained.map(|inner| Marked { inner, local: IS_LOCAL.get() }))
    }
}

impl<T: Transport> Transport for Marked<T> {
    fn buffers(&mut self) -> &mut dyn Buffers {
        self.inner.buffers()
    }

    fn transmit_output(&mut self, amount: usize, timeout: NextTimeout) -> Result<(), Error> {
        self.inner.transmit_output(amount, timeout)
    }

    fn await_input(&mut self, timeout: NextTimeout) -> Result<bool, Error> {
        self.inner.await_input(timeout)
    }

    /// ureq asks this before it uses a kept connection.
    fn is_open(&mut self) -> bool {
        if self.local && REFUSE_LOCAL.get() {
            return false;
        }
        IS_LOCAL.set(IS_LOCAL.get() || self.local);
        self.inner.is_open()
    }

    fn is_tls(&self) -> bool {
        self.inner.is_tls()
    }
}

/// Puts TLS on a connection for https. ureq has one of its own, but that one cannot take a root for tests
/// together with the rules of the system.
#[derive(Debug)]
pub struct Tls {
    pub config: Arc<ClientConfig>,
}

impl<In: Transport> Connector<In> for Tls {
    type Out = Either<In, Secure>;

    fn connect(&self, details: &ConnectionDetails, chained: Option<In>) -> Result<Option<Self::Out>, Error> {
        DIALLED.set(true);
        let Some(plain) = chained else { return Err(Error::ConnectionFailed) };
        if !details.needs_tls() {
            return Ok(Some(Either::A(plain)));
        }
        let host = bare(details.uri.host().unwrap_or(""));
        let name = ServerName::try_from(host).map_err(|e| refuse(Refusal::Handshake(e.to_string())))?.to_owned();
        let mut conn = ClientConnection::new(self.config.clone(), name).map_err(|e| tls_error(&e))?;
        let mut sock = TransportAdapter::new(plain.boxed(), details.current_time.clone());
        sock.set_timeout(details.timeout);
        conn.complete_io(&mut sock).map_err(handshake_error)?;
        let buffers = LazyBuffers::new(details.config.input_buffer_size(), details.config.output_buffer_size());
        Ok(Some(Either::B(Secure { buffers, stream: StreamOwned::new(conn, sock) })))
    }
}

fn tls_error(e: &rustls::Error) -> Error {
    refuse(match e {
        // What the system says, without the names of types around it.
        rustls::Error::InvalidCertificate(CertificateError::Other(o)) => Refusal::Certificate(unnamed(&o.0.to_string())),
        rustls::Error::InvalidCertificate(_) | rustls::Error::NoCertificatesPresented => Refusal::Certificate(e.to_string()),
        _ => Refusal::Handshake(e.to_string()),
    })
}

/// The system puts the name in the certificate between quotes, and a stranger wrote that name. It is left out.
fn unnamed(text: &str) -> String {
    let quote = |c: char| "\"“”„‟«»‘’‚‹›「」".contains(c);
    match (text.find(quote), text.rfind(quote)) {
        (Some(a), Some(b)) if a < b => {
            let after = text[b..].trim_start_matches(quote);
            format!("{} {}", text[..a].trim(), after.trim()).trim().into()
        }
        _ => text.into(),
    }
}

fn handshake_error(e: io::Error) -> Error {
    if let Some(t) = e.get_ref().and_then(|x| x.downcast_ref::<rustls::Error>()) {
        return tls_error(t);
    }
    match Error::from(e) {
        // Old servers just hang up when they are asked for a TLS that they do not know.
        Error::Io(e) => refuse(Refusal::Handshake(e.to_string())),
        other => other,
    }
}

pub struct Secure {
    buffers: LazyBuffers,
    stream: StreamOwned<ClientConnection, TransportAdapter>,
}

impl fmt::Debug for Secure {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secure")
    }
}

impl Transport for Secure {
    fn buffers(&mut self) -> &mut dyn Buffers {
        &mut self.buffers
    }

    fn transmit_output(&mut self, amount: usize, timeout: NextTimeout) -> Result<(), Error> {
        self.stream.sock.set_timeout(timeout);
        self.stream.write_all(&self.buffers.output()[..amount])?;
        Ok(())
    }

    fn await_input(&mut self, timeout: NextTimeout) -> Result<bool, Error> {
        self.stream.sock.set_timeout(timeout);
        let amount = self.stream.read(self.buffers.input_append_buf())?;
        self.buffers.input_appended(amount);
        Ok(amount > 0)
    }

    fn is_open(&mut self) -> bool {
        self.stream.sock.get_mut().is_open()
    }

    fn is_tls(&self) -> bool {
        true
    }
}

/// TLS 1.2 and 1.3, with certificates checked by the rules of the system. There is no way to turn that off.
pub fn tls_config() -> Result<ClientConfig, rustls::Error> {
    let provider = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
    #[cfg(not(feature = "for-tests"))]
    let verifier = rustls_platform_verifier::Verifier::new(provider.clone())?;
    #[cfg(feature = "for-tests")]
    let verifier = rustls_platform_verifier::Verifier::new_with_extra_roots(test_root(), provider.clone())?;
    Ok(ClientConfig::builder_with_provider(provider)
        .with_protocol_versions(&[&rustls::version::TLS13, &rustls::version::TLS12])?
        // rustls calls every verifier but its own dangerous. This one asks the system.
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(verifier))
        .with_no_client_auth())
}

/// A root certificate from a file in DER form, for tests only.
#[cfg(feature = "for-tests")]
fn test_root() -> Option<rustls::pki_types::CertificateDer<'static>> {
    let path = std::env::var_os("OWL_WIRE_TEST_ROOT")?;
    Some(std::fs::read(path).expect("the root certificate for tests").into())
}

#[cfg(test)]
#[test]
fn a_certificate_has_no_say_in_errors() {
    assert_eq!(unnamed("“x” now open http://a/ “y” certificate is not trusted: -67843"), "certificate is not trusted: -67843");
    assert_eq!(unnamed("Das Zertifikat „x“ ist abgelaufen"), "Das Zertifikat ist abgelaufen");
    assert_eq!(unnamed("no name"), "no name");
}
