// A small web server with the answers that the tests of WPT want from theirs. It writes exactly the bytes that a test names, also wrong ones.
import { createServer } from 'node:net';
import { createServer as secure } from 'node:tls';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOST, OTHER } from './base.mjs';

const latin = s => Buffer.from(s, 'latin1');
const asLatin = s => Buffer.from(s, 'utf8').toString('latin1');

/** A root certificate of the tests, and one for all names in them. */
function certificates(dir) {
  const ssl = (...a) => { const r = spawnSync('openssl', a, { cwd: dir, encoding: 'utf8' }); if (r.status) throw new Error(`openssl: ${r.stderr}`) };
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'root.key', '-out', 'root.pem', '-days', '7', '-subj', '/CN=wpt tests', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  ssl('x509', '-in', 'root.pem', '-outform', 'DER', '-out', 'root.der');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'good.key', '-out', 'good.csr', '-subj', `/CN=${HOST}`);
  writeFileSync(join(dir, 'ext'), `subjectAltName=${[HOST, OTHER].flatMap(h => [h, '*.' + h]).map(h => 'DNS:' + h)}\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n`);
  ssl('x509', '-req', '-in', 'good.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-CAcreateserial', '-days', '7', '-extfile', 'ext', '-out', 'good.pem');
}

export class Server {
  /** Requests as they came, with the answer that each got. */
  seen = [];
  /** Pages that a part serves itself: path without question, to a function of the request. */
  own = new Map();

  constructor(files) { this.files = files }

  async start() {
    this.dir = mkdtempSync(join(tmpdir(), 'owl-wpt-'));
    certificates(this.dir);
    this.open = new Set();
    const talk = tls => c => { this.open.add(c); c.on('close', () => this.open.delete(c)); c.on('error', () => {}); this.talk(c, tls) };
    this.plain = createServer(talk(false));
    this.tls = secure({ key: readFileSync(join(this.dir, 'good.key')), cert: readFileSync(join(this.dir, 'good.pem')) }, talk(true));
    this.tls.on('tlsClientError', () => {});
    for (const s of [this.plain, this.tls]) await new Promise(r => s.listen(0, '127.0.0.1', r));
    this.http = this.plain.address().port; this.https = this.tls.address().port;
    /** What the engine for tests needs to find this server and to trust it. */
    this.env = { OWL_WIRE_TEST_ROOT: join(this.dir, 'root.der'), OWL_WIRE_TEST_NAMES: `${HOST},${OTHER}` };
    return this;
  }
  end() { for (const c of this.open) c.destroy(); this.plain.close(); this.tls.close(); rmSync(this.dir, { recursive: true, force: true }) }

  origin(tls, host = HOST) { return `http${tls ? 's' : ''}://${host}:${tls ? this.https : this.http}` }

  /** The words in double braces that the server of WPT fills in. */
  fill(text, host = HOST, tls = false, query = new URLSearchParams()) {
    return text.replace(/\{\{([^}]*)\}\}/g, (all, k) => {
      if (k === 'host') return HOST;
      if (/^ports\[https\]/.test(k)) return this.https;
      if (/^ports\[http\]/.test(k)) return this.http;
      if (k === 'location[port]') return tls ? this.https : this.http;
      if (k === 'location[scheme]') return tls ? 'https' : 'http';
      const get = /^GET\[(.*)\]$/.exec(k);
      if (get) return query.get(get[1]) ?? '';
      const m = /^(?:hosts\[(alt)?\]|domains)\[(.*)\]$/.exec(k);
      if (m) return (m[2] ? (m[2] === 'élève' ? 'xn--lve-6lad' : m[2]) + '.' : '') + (m[1] ? OTHER : HOST);
      return all;
    });
  }

  talk(c, tls) {
    let got = Buffer.alloc(0);
    c.on('data', d => {
      got = Buffer.concat([got, d]);
      for (;;) {
        const end = got.indexOf('\r\n\r\n');
        if (end < 0) return;
        const [first, ...lines] = got.subarray(0, end).toString('latin1').split('\r\n'), head = {};
        for (const l of lines) { const i = l.indexOf(':'); head[l.slice(0, i).toLowerCase()] = l.slice(i + 1).trim() }
        const size = +(head['content-length'] ?? 0);
        if (got.length < end + 4 + size) return;
        const body = got.subarray(end + 4, end + 4 + size);
        got = got.subarray(end + 4 + size);
        const [method, target] = first.split(' '), u = new URL(target, `http${tls ? 's' : ''}://${head.host}`);
        const ask = { method, target, url: u.href, path: decodeURIComponent(u.pathname), query: u.searchParams, raw: u.search.slice(1), host: head.host.replace(/:\d+$/, ''), tls, head, body: body.toString('latin1') };
        let a;
        try { a = this.answer(ask) ?? { status: 404, body: 'not there' } } catch (e) { a = { status: 500, body: String(e.stack) } }
        const { status = 200, headers = [] } = a, out = Buffer.isBuffer(a.body) ? a.body : Buffer.from(a.body ?? '', 'utf8');
        this.seen.push({ ...ask, status, headers, sent: out });
        if (!headers.some(h => h[0].toLowerCase() === 'content-type') && !a.bare) headers.push(['Content-Type', 'text/plain']);
        c.write(Buffer.concat([latin(`HTTP/1.1 ${status} X\r\n${headers.map(h => `${h[0]}: ${h[1]}\r\n`).join('')}Content-Length: ${out.length}\r\n\r\n`), method === 'HEAD' ? Buffer.alloc(0) : out]));
      }
    });
  }

  answer(q) {
    if (q.raw === '__here') return { body: 'here' };
    const own = this.own.get(q.path);
    if (own) return own(q);
    const cookies = () => Object.fromEntries((q.head.cookie ?? '').split(/; ?/).filter(Boolean).map(p => { const i = p.indexOf('='); return i < 0 ? ['', p] : [p.slice(0, i), p.slice(i + 1).replace(/^"(.*)"$/, '$1')] }));
    const json = x => ({ headers: [['Content-Type', 'application/json']], body: JSON.stringify(x) });
    const set = (list, body = '{"success": true}') => ({ headers: [['Content-Type', 'application/json'], ...list.map(c => ['Set-Cookie', c])], body });
    const v = q.raw;
    switch (q.path) {
      // cookies/resources/*.py
      case '/cookies/resources/cookie.py': {
        const to = q.query.get('location'), a = set(q.query.has('set') ? [JSON.parse(rawQuery(q.raw, 'set'))].flat() : []);
        if (to) { a.status = 302; a.headers.push(['Location', asLatin(to)]) }
        return a;
      }
      case '/cookies/resources/set.py': return set([percent(v)]);
      case '/cookies/resources/drop.py': return set([`${q.query.get('name')}=; max-age=0; path=/`]);
      case '/cookies/resources/list.py': return json(cookies());
      case '/cookies/resources/echo-json.py': return json(Object.fromEntries(Object.entries(cookies()).map(([k, x]) => [k, `${k}=${x}`])));
      case '/cookies/resources/set-cookie.py': return set([`${rawQuery(v, 'name')}=1; Path=${rawQuery(v, 'path')}; Expires=09 Jun ${new Date().getFullYear() + 1} 10:18:14 GMT`]);
      case '/cookies/resources/setSameSite.py': return set([`samesite_strict=${v}; SameSite=Strict; path=/`, `samesite_lax=${v}; SameSite=Lax; path=/`, `samesite_none=${v}; SameSite=None; path=/; Secure`, `samesite_unspecified=${v}; path=/`]);
      case '/cookies/resources/setSameSiteNone.py': return set([`samesite_none_insecure=${v}; SameSite=None; path=/`, `samesite_none_secure=${v}; SameSite=None; Secure; path=/`]);
      case '/cookies/resources/dropSameSiteNone.py': return set(['samesite_none_insecure=; max-age=0; path=/', 'samesite_none_secure=; max-age=0; path=/']);
      case '/cookies/resources/redirectWithCORSHeaders.py': return { status: +(q.query.get('status') ?? 302), headers: [['Location', q.query.get('location')]] };
      case '/cookies/resources/postToParent.py': return json(cookies());
      case '/cookies/path/resources/echo.py': return { body: latin(q.head.cookie ?? '') };
      case '/cookiestore/resources/cookie_helper.py': return { body: `cookie=${encodeURIComponent(q.head.cookie ?? '')}` };
      case '/cookies/domain/support/idn.py': {
        const host = q.query.get('host'), at = { 'set-utf8': ['utf8', '\xc3\xa9l\xc3\xa8ve.'], 'set-utf8-dot': ['utf8-dot', '\xc3\xa9l\xc3\xa8ve\xe3\x80\x82'], 'set-wrong-utf8': ['wrong-utf8', '\xc3\xbfl\xc3\xa8ve.'], 'set-punycode': ['punycode', 'xn--lve-6lad.'], 'set-wrong-punycode': ['wrong-punycode', 'xn--lve-6la7i.'], 'set-invalid-byte': ['invalid-byte', '\xc3\xa9l\xc3\xa8ve\xff.'] };
        for (const [k, [name, domain]] of Object.entries(at)) {
          if (q.query.has(k)) return { ...set([`${name}=set;Domain=${domain}${host}`]), body: 'set', headers: [['Content-Type', 'text/plain'], ['Set-Cookie', `${name}=set;Domain=${domain}${host}`]] };
          if (q.query.has(k.replace('set', 'delete'))) return { headers: [['Set-Cookie', `${name}=unset;Max-Age=0;Domain=${domain}${host}`]], body: 'delete' };
        }
        return { body: latin(q.head.cookie ?? 'no cookies') };
      }
      // fetch/api/resources/*.py
      case '/fetch/api/resources/clean-stash.py': (this.stash ??= new Map()).delete(q.query.get('token')); return { body: '1' };
      case '/fetch/api/resources/redirect.py': {
        const key = q.query.get('token'), stash = this.stash ??= new Map(), headers = [];
        if (q.query.has('redirect_referrerpolicy')) headers.push(['Referrer-Policy', q.query.get('redirect_referrerpolicy')]);
        const count = +(q.query.get('max_count') ?? 0), n = stash.get(key) ?? 0;
        if (key && count) {
          stash.set(key, n + 1);
          if (n >= count) return { body: String(n) };
        }
        if (!q.query.has('location')) return { status: +(q.query.get('redirect_status') ?? 302), headers };
        let to = rawQuery(q.raw, 'location');
        if (!q.query.has('simple') && count) to += `?${q.raw}`;
        return { status: +(q.query.get('redirect_status') ?? 302), headers: [...headers, ['Location', to]] };
      }
      case '/fetch/api/resources/redirect-empty-location.py': return { status: +(q.query.get('status') ?? 302), headers: [['Location', '']] };
      case '/fetch/api/resources/inspect-headers.py': return { headers: (q.query.get('headers') ?? '').split('|').filter(h => h && h in q.head).map(h => [`x-request-${h}`, q.head[h]]), body: '' };
      case '/fetch/api/resources/method.py': return { headers: [['x-request-method', q.method], ['x-request-content-type', q.head['content-type'] ?? 'NO'], ['x-request-content-length', q.head['content-length'] ?? 'NO']], body: latin(q.body) };
      case '/fetch/redirect-navigate/302-found-post-handler.py': return q.method === 'POST' ? { status: 302, headers: [['Location', q.url]] } : { body: q.method === 'GET' ? 'OK' : 'FAIL' };
    }
    // A file of WPT, with the headers that belong to it.
    const f = q.path.slice(1);
    let b;
    try { b = this.files.bytes(f) } catch { return /\/top\.txt$|\/$/.test(q.path) ? { body: 'here' } : undefined }
    const headers = [], kind = { html: 'text/html', xhtml: 'application/xhtml+xml', js: 'text/javascript', txt: 'text/plain', json: 'application/json' }[f.split('.').pop()] ?? 'text/html';
    for (const h of [`${f}.headers`, `${f}.sub.headers`]) {
      let t;
      try { t = this.files.bytes(h).toString('latin1') } catch { continue }
      for (const l of this.fill(t).split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0) headers.push([l.slice(0, i).trim(), l.slice(i + 1).trim()]) }
    }
    if (!headers.some(h => h[0].toLowerCase() === 'content-type')) headers.push(['Content-Type', kind]);
    if (/\.sub\./.test(f)) b = latin(this.fill(b.toString('latin1'), q.host, q.tls, q.query));
    return { headers, body: b };
  }
}

/** The bytes that a percent-encoded text stands for, a character for each. */
export const percent = s => latin(s).toString('latin1').replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** One value of a question as it stands there, decoded to bytes. */
function rawQuery(q, name) {
  for (const p of q.split('&')) { const i = p.indexOf('='); if (p.slice(0, i) === name) return percent(p.slice(i + 1).replaceAll('+', ' ')) }
  return '';
}
