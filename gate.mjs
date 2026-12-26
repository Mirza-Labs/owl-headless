// For --no-local: every connection of Chrome goes through here (SOCKS 5), and none reaches this computer or the network it is in.
import { lookup } from 'node:dns/promises';
import { BlockList, connect, createServer, isIP } from 'node:net';
import { networkInterfaces } from 'node:os';

const list = (...nets) => { const l = new BlockList(); for (const n of nets) { const [ip, bits] = n.split('/'); l.addSubnet(ip, +bits, `ipv${isIP(ip)}`) } return l };
const LOCAL = list('0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/3',
  // These carry an IPv4 address inside, or are for examples only.
  '2001::/32', '2001:db8::/32', '2002::/16');
const WIDE = list('2000::/3');

/** Whether an address is out in the internet: not private, and not in a network this computer is part of. */
export function outside(ip) {
  const kind = `ipv${isIP(ip)}`, own = Object.values(networkInterfaces()).flat().map(i => i.cidr).filter(c => c && !c.endsWith('/0'));
  return (kind === 'ipv4' || WIDE.check(ip, kind)) && !LOCAL.check(ip, kind) && !list(...own).check(ip, kind);
}

/** Starts it and gives its port. The address is looked up here, once, so a name cannot point elsewhere a moment later. */
export function gate(may = outside) {
  const server = createServer(from => {
    let got = Buffer.alloc(0), greeted = false;
    from.on('error', () => {});
    from.on('data', async function hear(data) {
      got = Buffer.concat([got, data]);
      if (got[0] !== 5) return from.destroy();
      if (!greeted) {
        if (got.length < 2 || got.length < 2 + got[1]) return;
        got = got.subarray(2 + got[1]);
        greeted = true;
        return from.write(Buffer.from([5, 0]));
      }
      const [, , , kind, n] = got, begin = kind === 3 ? 5 : 4, end = begin + (kind === 1 ? 4 : kind === 3 ? n : 16);
      if (got.length < 5 || got.length < end + 2) return;
      from.off('data', hear).pause();
      const raw = got.subarray(begin, end), answer = code => Buffer.from([5, code, 0, 1, 0, 0, 0, 0, 0, 0]);
      const host = kind === 1 ? raw.join('.') : kind === 3 ? raw.toString('latin1') : raw.toString('hex').match(/..../g).join(':');
      const all = isIP(host) ? [{ address: host, family: isIP(host) }] : await lookup(host, { all: true }).catch(() => []);
      const good = all.filter(a => may(a.address));
      if (got[1] !== 1 || !good.length || from.destroyed) return from.end(answer(2));
      const to = connect({ host: 'checked', port: got.readUInt16BE(end), lookup: (_, o, done) => o.all ? done(null, good) : done(null, good[0].address, good[0].family) });
      let open = false;
      to.on('connect', () => { open = true; from.write(answer(0)); from.pipe(to).pipe(from) });
      to.on('error', () => open ? from.destroy() : from.end(answer(5)));
      from.on('close', () => to.destroy());
    });
  });
  return new Promise((yes, no) => server.on('error', no).listen(0, '127.0.0.1', () => { server.unref(); yes(server.address().port) }));
}
