// cookies/: the scripts of the tests run here as they are. Their `fetch` is the engine opening that address over HTTP or TLS, and their
// `document.cookie` is what the engine then sends to the folder of the test. Nothing in the engine is replaced.
import { Engine, HOST, Harness, Left, OTHER, probe, scripted, scriptsOf } from './base.mjs';

const text = b => Buffer.from(b, 'latin1').toString('utf8');

/** A page of a test with an engine behind it. */
export class Live {
  constructor(files, server, engine) { Object.assign(this, { files, server, engine }) }

  /** Opens an address and gives what the server saw last, or nothing when nothing came. */
  async open(url) {
    const n = this.server.seen.length, r = await this.engine.use('open', { url: String(url) });
    const seen = this.server.seen.slice(n), last = seen.at(-1);
    return { ...r, seen, last: r.error && r.reason !== 'file' ? undefined : last };
  }

  /** What `document.cookie` would be on the page `url`. */
  async look(url) {
    const { last } = await this.open(`${String(url).replace(/[?#].*/, '')}?__here`);
    const hidden = new Set((await this.engine.cookies()).filter(c => c.http).map(c => c.name));
    return text(last?.head.cookie ?? '').split('; ').filter(p => p && !hidden.has(p.split('=')[0])).join('; ');
  }

  async run(file, { tls = /\.https\./.test(file), host = HOST, change = s => s, more = {} } = {}) {
    const { files, server, engine } = this, base = `${server.origin(tls, host)}/${file.replace('.window.js', '.window.html')}`;
    await engine.cookies([]);
    let now = '';
    const dom = [], here = new URL(base);
    const fetchIt = async (to, init = {}) => {
      if (init.redirect && init.redirect !== 'follow' || init.method && init.method !== 'GET') throw new Left('a page without scripts cannot ask like that');
      const { last, seen, text: said } = await this.open(new URL(to, base));
      if (!last) throw new TypeError(`the engine says: ${said.slice(0, 160)}`);
      now = await this.look(base);
      return { ok: last.status < 300, status: last.status, statusText: '', url: last.url, get type() { throw new Left('the kinds of answers that only scripts see') }, redirected: seen.length > 1, headers: { get: k => last.headers.find(h => h[0].toLowerCase() === k.toLowerCase())?.[1] ?? null }, text: async () => text(last.sent.toString('latin1')), json: async () => JSON.parse(text(last.sent.toString('latin1'))) };
    };
    const document = new Proxy({}, {
      get: (_, k) => { if (k === 'cookie') return now; if (k === 'location') return here; if (k === 'title') return 'title'; throw new Left('a page with scripts') },
      set: (_, k) => { if (k === 'cookie' && h.cleaning) return true; throw new Left(k === 'cookie' ? 'a script sets a cookie' : 'a page with scripts') },
    });
    const h = new Harness(files, {
      document, location: here, origin: here.origin, fetch: fetchIt, addEventListener() {}, removeEventListener() {}, open: () => { throw new Left('opens windows') }, navigator: scripted('needs a service worker'),
      test_driver: { delete_all_cookies: async () => { await engine.cookies([]); now = '' }, set_test_context() {} }, top: {},
      get_host_info: () => ({ HTTP_ORIGIN: server.origin(false), HTTPS_ORIGIN: server.origin(true), HTTP_REMOTE_ORIGIN: server.origin(false, OTHER), HTTPS_REMOTE_ORIGIN: server.origin(true, OTHER), REMOTE_HOST: OTHER, HTTP_PORT: server.http, HTTPS_PORT: server.https }),
      dirname: p => p.slice(0, p.lastIndexOf('/') + 1), RESOURCES_DIR: '../resources/',
      ...more,
    });
    h.global.page = h.global;
    try {
      const own = files.text(file), fill = t => server.fill(t, host, tls), html = /\.x?html$/.test(file);
      // The helpers that the page names, but those of testharness.js.
      for (const [, src] of own.matchAll(/(?:<script[^>]*\ssrc="?|\/\/ META: script=)([^">\s]+)/g)) {
        const f = new URL(src, `http://x/${file}`).pathname.slice(1);
        if (!/^(resources|common|fetch\/api\/resources)\//.test(f)) h.run(fill(files.text(f)), f);
      }
      h.global.getAndExpireCookiesForDefaultPathTest = async () => { const c = await this.look(new URL('/cookies/resources/echo-cookie.html', base)); await engine.cookies([]); return c };
      h.global.getAndExpireCookiesForRedirectTest = async to => { const c = await this.look(new URL(to, base)); await engine.cookies([]); return c };
      // What a script writes in `document.cookie` goes to the same function as a header, without the way over HTTP that would change it.
      h.global.domCookieTest = (cookie, expected, name) => dom.push({ id: `${file} | ${name}`, cookie: [cookie].flat(), expected, base });
      // The page itself, with the cookies in its headers.
      if (html) { await this.open(base); now = await this.look(base) }
      for (const s of html ? scriptsOf(own) : [own]) h.run(change(fill(s)), file);
    } catch (e) { h.out.push({ id: `${file} | (all of it)`, state: e instanceof Left ? 'left' : 'fail', why: e.message }) }
    this.dom = (this.dom ?? []).concat(dom);
    const out = await h.all(file);
    if (!out.length && !dom.length) out.push({ id: `${file} | (all of it)`, state: 'left', why: 'opens windows' });
    return out;
  }
}

/** SameSite with links and forms: what the function `create_test` of those pages does with windows, done by a click in the engine. */
const byClick = (method, live) => (page, origin, target, expected, title) => {
  page.promise_test(async () => {
    const value = String(Math.random()), to = `${target}/cookies/resources/postToParent.py`.replaceAll('&', '&amp;'), { server } = live;
    await live.open(`${origin}/cookies/resources/setSameSite.py?${value}`);
    server.own.set('/__click', () => ({ headers: [['Content-Type', 'text/html']], body: method === 'link' ? `<a href="${to}">go</a>` : `<form action="${to}" method=${method}>${method === 'get' ? [...new URL(to.replaceAll('&amp;', '&')).searchParams].map(([k, x]) => `<input type=hidden name=${k} value="${x}">`).join('') : ''}<button>go</button></form>` }));
    await live.open(`${server.origin(true)}/__click`);
    const n = server.seen.length, r = await live.engine.use('click', { item: 0 }), last = server.seen.slice(n).at(-1);
    if (r.error || !last?.path.endsWith('postToParent.py')) throw new Error(`the engine says: ${r.text.slice(0, 160)}`);
    page.verifySameSiteCookieState(expected, value, JSON.parse(last.sent.toString()));
  }, title);
};

export async function cookies({ files, server, engine, probeAt }) {
  const e = await new Engine(engine, server.env).start(), live = new Live(files, server, e), out = [];
  try {
    for (const f of files.under(/^cookies\/.*\.(html|window\.js)$/)) {
      if (/\/resources\/|\/support\//.test(f)) continue;
      if (/partitioned|third-party|origin-bound|schemeful/.test(f)) { out.push({ id: `${f} | (all of it)`, state: 'left', why: /origin-bound/.test(f) ? 'binding cookies to a port or scheme is a proposal that no browser has by default' : 'is about frames and resources of other sites, which the engine does not load' }); continue }
      const how = { 'form-post-blank.https': 'post', 'form-get-blank.https': 'get', 'window-open.https': 'link' }[/samesite\/(.*)\.html$/.exec(f)?.[1]];
      if (how) {
        out.push(...await live.run(f, { change: s => s.replace('function create_test(', 'function __unused(').replace(/^( *)create_test\(/gm, '$1by_click(page, '), more: { by_click: byClick(how, live) } }));
        continue;
      }
      out.push(...await live.run(f));
    }
    // cookies/path/match.html sets and reads its cookies in a frame. Here the same table goes through the two addresses that the frame uses.
    const m = new Harness(files, { document: { getElementsByTagName: () => [] }, executeTestsSerially() {} });
    for (const s of scriptsOf(files.text('cookies/path/match.html'))) m.run(s);
    for (const t of m.get('tests')) {
      await e.cookies([]);
      await live.open(`${server.origin(false)}/cookies/resources/set-cookie.py?name=header-${t.name}&path=${encodeURIComponent(t.path)}`);
      const has = (await live.look(`${server.origin(false)}/cookies/resources/echo-cookie.html`)).includes(`header-${t.name}=1`);
      out.push({ id: `cookies/path/match.html | Set-Cookie with path ${t.path}`, state: has === (t.match !== false) ? 'pass' : 'fail', why: has ? 'the cookie is there' : 'the cookie is not there' });
    }
    await e.cookies([]);
    await live.open(`${server.origin(false)}/cookies/resources/set.py?cookies-path-default=1`);
    const has = (await live.look(`${server.origin(false)}/cookies/resources/echo-cookie.html`)) === 'cookies-path-default=1';
    out.push({ id: 'cookies/path/default.html | a cookie without a path belongs to the folder', state: has ? 'pass' : 'fail', why: 'the cookie is not there' });
    // cookies/samesite/setcookie-navigation.https.html, the four without frames.
    for (const [method, other] of [['link', false], ['link', true], ['post', false], ['post', true]]) {
      await e.cookies([]);
      const to = `${server.origin(true, other ? OTHER : HOST)}/cookies/resources/setSameSite.py?7`;
      server.own.set('/__click', () => ({ headers: [['Content-Type', 'text/html']], body: method === 'link' ? `<a href="${to}">go</a>` : `<form action="${to}" method=post><button>go</button></form>` }));
      await live.open(`${server.origin(true)}/__click`);
      await e.use('click', { item: 0 });
      const got = (await live.look(to)).split('; ').sort().join('; ');
      out.push({ id: `cookies/samesite/setcookie-navigation.https.html | ${other ? 'Cross-site' : 'Same-site'} top-level ${method === 'link' ? 'navigation' : 'POST'} should be able to set SameSite=* cookies.`, state: got === 'samesite_lax=7; samesite_none=7; samesite_strict=7; samesite_unspecified=7' ? 'pass' : 'fail', why: got });
    }
    // Pages of a child window, opened as pages of their own.
    out.push(...await live.run('cookies/attributes/resources/secure-non-secure-child.html', { tls: false }));
    out.push(...await live.run('cookies/ordering/resources/ordering-child.sub.html', { host: `www.${HOST}`, tls: false }));
    out.push(...await live.run('cookies/attributes/resources/domain-child.sub.html', { host: `www.${HOST}`, tls: false }));
    out.push(...await live.run('cookies/domain/support/idn-child.sub.https.html', { host: `xn--lve-6lad.${HOST}`, tls: true }));
  } finally { e.end() }
  const said = probe(probeAt, live.dom.map(d => ({ op: 'cookies', a: d.base, b: d.base, lines: d.cookie })));
  live.dom.forEach((d, i) => out.push({ id: d.id, state: said[i].text === d.expected ? 'pass' : 'fail', why: `got ${JSON.stringify(said[i].text)}, expected ${JSON.stringify(d.expected)}` }));
  return out;
}
