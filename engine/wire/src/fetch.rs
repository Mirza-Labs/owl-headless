//! One request and its answer. No redirects, cookies or unpacking: those belong to the caller.

use std::io::{self, Read};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};

use ureq::http::{Method, Request, Response, StatusCode, Uri, header};
use ureq::unversioned::transport::{Connector, TcpConnector};
use ureq::{Agent, Body, Error};
use ureq_proto::client::header_raw;

use crate::dial::{DIALLED, IS_LOCAL, Marks, Names, REFUSE_LOCAL, Refusal, Tls, tls_config};
use crate::lock;

/// Bytes of the headers of an answer.
const MAX_HEAD: usize = 65_536;
/// Longest silence while a body arrives, or while nothing of a form can be sent. Never shorter than the time for the
/// headers: ureq has one limit for all reads, and a server may think that long about a form.
const SILENCE: Duration = Duration::from_secs(10);
/// Must have room for the whole head of a request: the address (up to 48,000 bytes when escaped), the referrer (4096) and
/// the cookies (12,000), see `net.blood`.
const MAX_ASK: usize = 65_536;

/// Why nothing came. The numbers are known in `wire.blood`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Why {
    /// No such name.
    Name = -1,
    /// An address of this computer or the local network, which was not wanted.
    Local = -2,
    /// Nobody answers there.
    Dead = -3,
    Certificate = -4,
    Tls = -5,
    Late = -6,
    /// The connection ended too early. What was sent may have arrived.
    Closed = -7,
    /// Not HTTP, or not as it should be.
    Garbled = -8,
    Large = -9,
    /// Our own fault.
    Broken = -10,
}

#[derive(Clone, Copy)]
pub enum Part {
    Head,
    Body,
    Text,
}

impl Part {
    pub fn from(n: u32) -> Option<Part> {
        [Part::Head, Part::Body, Part::Text].get(n as usize).copied()
    }
}

pub struct Wanted<'a> {
    pub url: &'a [u8],
    pub head: &'a [u8],
    /// What to send with POST. `None` is a GET.
    pub body: Option<&'a [u8]>,
    pub refuse_local: bool,
    pub max_body: u64,
    pub first: Duration,
    pub total: Duration,
}

struct Answer {
    /// The status, or a `Why`.
    code: i32,
    /// Headers, body, failure in words.
    parts: [Vec<u8>; 3],
}

impl Answer {
    fn failed(why: Why, text: String) -> Answer {
        Answer { code: why as i32, parts: [Vec::new(), Vec::new(), text.into_bytes()] }
    }
}

#[derive(Default)]
struct State {
    /// The headers have come.
    begun: bool,
    /// They came from this computer or the local network.
    local: bool,
    answer: Option<Answer>,
}

pub struct Job {
    agent: Agent,
    state: Mutex<State>,
    news: Condvar,
    /// When the headers, and when everything must be there.
    first: Instant,
    end: Instant,
}

/// The agent holds the kept connections. A stop closes them all, so there is a new one after that.
static AGENT: Mutex<Option<Agent>> = Mutex::new(None);

fn agent() -> Result<Agent, rustls::Error> {
    let mut kept = lock(&AGENT);
    if let Some(a) = &*kept {
        return Ok(a.clone());
    }
    let config = Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        // Not from the environment either.
        .proxy(None)
        // Nothing is added to the headers that the caller gives.
        .user_agent("")
        .accept("")
        .accept_encoding("")
        .max_response_header_size(MAX_HEAD)
        // Must have room for more than the longest headers, or ureq cannot see that they are too long.
        .input_buffer_size(MAX_HEAD + 16_384)
        .output_buffer_size(MAX_ASK)
        .max_idle_connections(8)
        .max_idle_connections_per_host(2)
        .build();
    let connector = TcpConnector::default().chain(Tls { config: Arc::new(tls_config()?) }).chain(Marks);
    let a = Agent::with_parts(config, connector, Names);
    *kept = Some(a.clone());
    Ok(a)
}

fn request(w: &Wanted) -> Option<Request<()>> {
    let uri: Uri = w.url.try_into().ok()?;
    let mut r = header_raw(Request::builder(), "Host", uri.authority()?.as_str().as_bytes());
    if let Some(form) = w.body {
        r = header_raw(r.method(Method::POST), "Content-Length", form.len().to_string().as_bytes());
    }
    for line in w.head.split(|b| *b == b'\n').filter(|l| !l.is_empty()) {
        let at = line.windows(2).position(|p| p == b": ")?;
        // Refuses control characters, so no value can become a header of its own.
        r = header_raw(r, std::str::from_utf8(&line[..at]).ok()?, &line[at + 2..]);
    }
    r.uri(uri).body(()).ok()
}

/// Sends a request from a thread of its own, so that the caller can give up at any time: neither the lookup of a
/// name nor the check of a certificate by the system can be interrupted.
pub fn start(w: Wanted) -> Option<Arc<Job>> {
    let request = request(&w)?;
    let now = Instant::now();
    let job = Arc::new(Job {
        agent: agent().ok()?,
        state: Mutex::default(),
        news: Condvar::new(),
        first: now.checked_add(w.first)?,
        end: now.checked_add(w.total)?,
    });
    let (j, form, max) = (job.clone(), w.body.map(<[u8]>::to_vec), w.max_body);
    let (first, total, refuse_local) = (w.first, w.total, w.refuse_local);
    let run = move || {
        REFUSE_LOCAL.set(refuse_local);
        // Tells the caller also when this thread panics.
        let _last = Last(&j);
        j.run(request, form, max, first, total);
    };
    std::thread::Builder::new().name("owl-wire".into()).spawn(run).ok()?;
    Some(job)
}

struct Last<'a>(&'a Job);

impl Drop for Last<'_> {
    fn drop(&mut self) {
        // Does nothing when there is an answer.
        self.0.finish(Answer::failed(Why::Broken, "a mistake in the engine".into()));
    }
}

impl Job {
    fn run(&self, request: Request<()>, form: Option<Vec<u8>>, max: u64, first: Duration, total: Duration) {
        let silence = SILENCE.max(first);
        // A server may have closed a kept connection just now. There are at most two for a host.
        for _ in 0..3 {
            DIALLED.set(false);
            // These limits only end this thread. The ones that count are in `wait`.
            let r = self.agent.configure_request(request.clone());
            let r = r.timeout_global(Some(total)).timeout_per_read(Some(silence)).timeout_per_write(Some(silence)).build();
            let got = match &form {
                Some(f) => self.agent.run(r.map(|()| &f[..])),
                None => self.agent.run(r),
            };
            match got {
                Ok(answer) => return self.receive(answer, max),
                // A form is never sent twice: nobody knows whether the first one arrived.
                Err(Error::Io(e)) if form.is_none() && !DIALLED.get() && is_end(&e) => continue,
                Err(e) => return self.finish(explain(e)),
            }
        }
        self.finish(Answer::failed(Why::Closed, "the server closes every connection".into()));
    }

    fn receive(&self, answer: Response<Body>, max: u64) {
        {
            let mut s = lock(&self.state);
            (s.begun, s.local) = (true, IS_LOCAL.get());
        }
        let (parts, body) = answer.into_parts();
        let mut head = Vec::new();
        for (name, value) in &parts.headers {
            for piece in [name.as_str().as_bytes(), b": ", value.as_bytes(), b"\n"] {
                head.extend_from_slice(piece);
            }
        }
        let code = i32::from(parts.status.as_u16());
        let mut body = body.into_reader();
        if leads_on(parts.status) && parts.headers.contains_key(header::LOCATION) {
            // What a redirect says besides where to go is not needed. Reading a little keeps the connection.
            self.finish(Answer { code, parts: [head, Vec::new(), Vec::new()] });
            let _ = io::copy(&mut body.take(65_536), &mut io::sink());
            return;
        }
        let mut out = Vec::new();
        // One more than allowed, to see that it is too much. This also bounds what a single answer can use.
        let read = body.by_ref().take(max.saturating_add(1)).read_to_end(&mut out);
        self.finish(match read {
            Ok(_) if out.len() as u64 > max => Answer::failed(Why::Large, format!("more than {max} bytes")),
            Ok(_) => Answer { code, parts: [head, out, Vec::new()] },
            Err(e) => explain(Error::from(e)),
        });
    }

    /// The first answer counts.
    fn finish(&self, a: Answer) {
        let mut s = lock(&self.state);
        if s.answer.is_none() {
            s.answer = Some(a);
            self.news.notify_all();
        }
    }

    pub fn wait(&self, most: Duration) -> i32 {
        let until = Instant::now().checked_add(most).unwrap_or(self.end);
        let mut s = lock(&self.state);
        loop {
            if let Some(a) = &s.answer {
                return a.code;
            }
            let now = Instant::now();
            let limit = if s.begun { self.end } else { self.first.min(self.end) };
            if now >= limit {
                drop(s);
                self.finish(Answer::failed(Why::Late, "no answer in time".into()));
                self.hang_up();
                return Why::Late as i32;
            }
            if now >= until {
                return 0;
            }
            // Looks again now and then, because the limit is a later one once the headers are there.
            let nap = limit.min(until) - now;
            s = self.news.wait_timeout(s, nap).unwrap_or_else(|e| e.into_inner()).0;
        }
    }

    /// Ends a request that still runs.
    pub fn stop(&self) {
        let runs = lock(&self.state).answer.is_none();
        if runs {
            self.finish(Answer::failed(Why::Late, "given up".into()));
            self.hang_up();
        }
    }

    fn hang_up(&self) {
        // First out of reach, so that nobody gets an agent that is about to end.
        *lock(&AGENT) = None;
        // Ends reads and writes in the other thread and refuses new connections.
        self.agent.clone().shutdown();
    }

    pub fn is_local(&self) -> bool {
        lock(&self.state).local
    }

    pub fn size(&self, p: Part) -> usize {
        lock(&self.state).answer.as_ref().map_or(0, |a| a.parts[p as usize].len())
    }

    pub fn take(&self, p: Part) -> Vec<u8> {
        lock(&self.state).answer.as_mut().map_or_else(Vec::new, |a| std::mem::take(&mut a.parts[p as usize]))
    }
}

fn leads_on(s: StatusCode) -> bool {
    matches!(s.as_u16(), 301 | 302 | 303 | 307 | 308)
}

/// The other side hung up.
fn is_end(e: &io::Error) -> bool {
    use io::ErrorKind::*;
    matches!(e.kind(), UnexpectedEof | ConnectionReset | ConnectionAborted | BrokenPipe | NotConnected)
}

fn explain(e: Error) -> Answer {
    let why = match &e {
        Error::HostNotFound => Why::Name,
        Error::Timeout(_) => Why::Late,
        Error::Other(o) => match o.downcast_ref::<Refusal>() {
            Some(Refusal::Local) => Why::Local,
            Some(Refusal::Certificate(_)) => Why::Certificate,
            Some(Refusal::Handshake(_)) => Why::Tls,
            None => Why::Broken,
        },
        Error::Io(e) if is_end(e) => Why::Closed,
        // A record that cannot be decrypted, or a chunk that is not one.
        Error::Io(e) if e.kind() == io::ErrorKind::InvalidData => Why::Garbled,
        Error::Io(_) | Error::ConnectionFailed => Why::Dead,
        Error::Protocol(_) | Error::Http(_) | Error::LargeResponseHeader(..) | Error::BodyStalled => Why::Garbled,
        _ => Why::Broken,
    };
    let text = match e {
        // rustls and the system have many words for this one.
        _ if why == Why::Closed => "the server closed it too early".into(),
        Error::Other(o) => o.to_string(),
        Error::Io(e) => e.to_string(),
        e => e.to_string(),
    };
    Answer::failed(why, text)
}
