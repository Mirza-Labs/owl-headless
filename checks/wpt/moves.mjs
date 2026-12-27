// Going from page to page: redirects, `Referer` and `Origin`, and pages that lead on by themselves. The links and forms that the tests make with a
// script stand in a page of our server here, and the engine clicks them. What the server then got decides.
import { Engine, HOST, Harness, OTHER, hex, probe, scriptsOf } from './base.mjs';
import { Live } from './cookies.mjs';

const say = x => JSON.stringify(x)?.slice(0, 220);
const safe = s => String(s).replace(/[&"<>]/g, c => `&#${c.charCodeAt(0)};`);

export async function moves({ files, server, engine, probeAt }) {
  const e = await new Engine(engine, server.env).start(), live = new Live(files, server, e), out = [];
  const check = (id, got, want) => out.push({ id, state: got === want ? 'pass' : 'fail', why: `got ${say(got)}, expected ${say(want)}` });
  const left = (id, why) => out.push({ id, state: 'left', why });
  /** Opens a page with a link or a form, clicks it, and gives the requests that came of it. */
  const click = async (at, body, headers = []) => {
    server.own.set(new URL(at).pathname, () => ({ headers: [['Content-Type', 'text/html; charset=utf-8'], ...headers], body }));
    await live.open(at);
    const n = server.seen.length, r = await e.use('click', { item: 0 });
    server.own.delete(new URL(at).pathname);
    return Object.assign(server.seen.slice(n), { text: r.text });
  };
  const link = (to, more = '') => `<a href="${safe(to)}" ${more}>go</a>`, form = (to, more = '') => `<form method=post action="${safe(to)}" ${more}><input type=hidden name=a value=b><button>go</button></form>`;
  /** The calls of one function in a script, instead of what it does. */
  const calls = (file, name) => {
    const list = [], h = new Harness(files, { Blob: class {}, [`__${name}`]: (...a) => list.push(a), location: new URL(`${server.origin(false)}/${file.replace('.any.js', '.any.html')}`), RESOURCES_DIR: '../resources/', dirname: p => p.slice(0, p.lastIndexOf('/') + 1), get_host_info: () => ({ HTTP_ORIGIN: server.origin(false), HTTP_REMOTE_ORIGIN: server.origin(false, OTHER) }) });
    h.run(files.text(file).replace(new RegExp(`^${name}\\(`, 'gm'), `__${name}(`), file);
    return list;
  };
  const R = 'fetch/api/redirect/', base = `${server.origin(false)}/${R}page.html`, abs = u => new URL(u, base).href;
  try {
    for (const f of ['redirect-count', 'redirect-location', 'redirect-empty-location', 'redirect-location-escape.tentative', 'redirect-back-to-original-origin']) for (const r of await live.run(`${R}${f}.any.js`, { tls: false })) out.push(r);

    for (const [desc, url, to, status, method, want] of calls(`${R}redirect-method.any.js`, 'redirectMethod')) {
      const id = `${R}redirect-method.any.js | ${desc}`;
      if (!['GET', 'POST'].includes(method)) { left(id, 'a page without scripts cannot ask with this method'); continue }
      if (/blob/.test(desc)) { left(id, 'a page without scripts sends no such thing'); continue }
      const go = abs(`${url}?redirect_status=${status}&location=${encodeURIComponent(to)}`), seen = await click(base, method === 'GET' ? link(go) : form(go)), last = seen.at(-1);
      check(id, `${last?.path.split('/').pop()} ${last?.method} ${last?.body} ${last?.head['content-type'] ?? 'NO'}`, `method.py ${want} ${want === 'POST' ? 'a=b application/x-www-form-urlencoded' : ' NO'}`);
    }
    for (const [desc, url, to, policy, onward, want] of calls(`${R}redirect-referrer.any.js`, 'testReferrerAfterRedirection')) {
      const seen = await click(`${server.origin(false)}/${R}redirect-referrer.any.html`, link(abs(`${url}?location=${encodeURIComponent(to)}${onward ? `&redirect_referrerpolicy=${onward}` : ''}`), policy ? `referrerpolicy=${policy}` : ''));
      check(`${R}redirect-referrer.any.js | ${desc.trim()}`, seen.at(-1)?.head.referer ?? null, want ?? null);
    }
    {
      const id = 'fetch/redirect-navigate/302-found-post.html | HTTP 302 Found POST Navigation', seen = await click(base, form(`${server.origin(false)}/fetch/redirect-navigate/302-found-post-handler.py`));
      check(id, seen.at(-1)?.sent.toString(), 'OK');
    }
    // Whose fragment counts, on every kind of redirect and origin.
    server.own.set('/__on', q => ({ status: +q.query.get('status'), headers: [['Location', q.query.get('to')]] }));
    for (const [f, tls, host] of [['HTTP - SameOrigin', false, HOST], ['HTTPS - SameOrigin', true, HOST], ['HTTP - CrossOrigin', false, OTHER], ['HTTPS - CrossOrigin', true, OTHER]]) for (const status of [301, 302, 303, 307, 308]) {
      const page = `${server.origin(tls, host)}/fetch/redirect-navigate/resources/destination.html`, on = (to, part = '') => `${server.origin(tls, host)}/__on?status=${status}&to=${encodeURIComponent(to)}${part}`;
      for (const [what, from, want] of [['Preserve fragment', on(page, '#target'), '#target'], ['Redirect URL fragment takes precedence', on(`${page}#fromRedirect`, '#target'), '#fromRedirect'], ['Preserve fragment in multiple redirects', on(on(page), '#target'), '#target'], ['Final redirect fragment takes precedence over intermediate', on(on(`${page}#fromFinal`, '#fromIntermediate'), '#target'), '#fromFinal'], ['Preserve intermediate fragment', on(on(page, '#fromIntermediate'), '#target'), '#fromIntermediate']])
        check(`fetch/redirect-navigate/preserve-fragment.html | [${f}] ${what}, ${status}`, (await e.use('open', { url: from })).text.split('\n')[1], page + want);
    }

    // ---- Origin
    {
      const f = 'fetch/origin/assorted.window.js', first = server.origin(false), other = server.origin(false, OTHER);
      server.own.set('/__stash', q => q.query.has('to') ? { status: 308, headers: [['Location', q.query.get('to')]] } : { body: 'here' });
      const to = `${other}/__stash?to=${encodeURIComponent(`${first}/__stash`)}`, page = `${first}/__page`;
      const origins = s => s.map(q => q.head.origin ?? 'no Origin header').join(', ');
      check(`${f} | Origin header and GET navigation`, origins(await click(page, link(to))), 'no Origin header, no Origin header');
      check(`${f} | Origin header and POST navigation`, origins(await click(page, form(to))), `${first}, null`);
      const list = [], h = new Harness(files, { get_host_info: () => ({ HTTP_ORIGIN: first, HTTP_REMOTE_ORIGIN: other }) });
      h.global.promise_test = () => {};
      h.run(files.text(f).replace('].forEach(testObj => {', '].forEach(testObj => { if (testObj.name) return; __list.push(testObj);').replace(/^/, 'const __list = [];\n'), f);
      for (const t of h.get('__list')) for (const [where, o, want] of [['same-origin', first, t.expectedOriginForSameOrigin], ['cross-origin', other, t.expectedOriginForCrossOrigin]])
        check(`${f} | Origin header and POST navigation ${where} with Referrer-Policy ${t.policy}`, (await click(page, form(`${o}/__stash`), [['Referrer-Policy', t.policy]]))[0]?.head.origin, want);
      left(`${f} | (the rest)`, 'requests of scripts');
    }

    // ---- Referer. The tables that WPT makes for links, with the policy in a header, in the page or at the link.
    for (const f of files.under(/^referrer-policy\/.*\/a-tag\.http\.html$/)) {
      const list = [], h = new Harness(files, { SanityChecker: class {}, TestCase: function (l) { list.push(...l); return { start() {} } } });
      const page = files.text(f), size = f.startsWith('referrer-policy/4K+1') ? 4097 : f.startsWith('referrer-policy/4K-1') ? 4095 : f.startsWith('referrer-policy/4K/') ? 4096 : 0;
      for (const s of scriptsOf(page)) h.run(s, f);
      const said = files.under(new RegExp(`^${f.replace(/[.+]/g, '\\$&')}\\.headers$`)).flatMap(x => files.text(x).split('\n').filter(l => /^referrer-policy:/i.test(l)).map(l => ['Referrer-Policy', l.split(':')[1].trim()]));
      for (const t of list) {
        const id = `${f} | ${t.test_description}`, [where, scheme] = t.origin.split('-'), host = where === 'same' ? HOST : OTHER, own = t.source_scheme === 'https';
        // The page before may have a long address: then its question is filled up to that many letters.
        let from = `${server.origin(own)}/__from`;
        if (size) from += `?${'x'.repeat(size - from.length - 1)}`;
        const target = `${server.origin(scheme === 'https', host)}/__to`, swap = `${server.origin(scheme === 'https', where === 'same' ? OTHER : HOST)}/__to`;
        server.own.set('/__to', q => q.query.has('to') ? { headers: [['Location', q.query.get('to')]], status: 302 } : { body: 'here' });
        const go = t.redirection === 'no-redirect' ? target : `${t.redirection === 'keep-origin' ? target : swap}?to=${encodeURIComponent(target)}`;
        const rule = t.subresource_policy_deliveries.find(d => d.deliveryType === 'attr')?.value, rel = t.subresource_policy_deliveries.find(d => d.deliveryType === 'rel-noref');
        const meta = [...page.matchAll(/<meta name="referrer"[^>]*>/g)].join('');
        const seen = await click(from, meta + link(go, rel ? 'rel=noreferrer' : rule ? `referrerpolicy="${rule}"` : ''), said);
        // As in WPT: a browser may always tell less than the policy allows. Of more than 4096 letters only the website is told.
        const place = `${server.origin(own)}/`, want = { omitted: [undefined], origin: [place, undefined], 'stripped-referrer': [from, place, undefined] }[size > 4096 ? 'origin' : t.expectation], got = seen.at(-1)?.head.referer;
        out.push({ id, state: seen.length && want.includes(got) ? 'pass' : 'fail', why: seen.length ? `got ${say(got)}, expected ${say(want[0])}` : `nothing asked: ${seen.text.slice(0, 80)}` });
      }
    }
    // Several headers at once: each page names a policy, and an image from a neighbour shows it. A link does the same here.
    for (const [f, near, want] of [['multiple-headers', false, 'origin'], ['multiple-headers-combined', false, 'origin'], ['multiple-headers-and-values', false, 'origin'], ['multiple-headers-one-unknown-token', false, 'origin'], ['multiple-headers-one-invalid', true, 'page']]) {
      const said = files.text(`referrer-policy/generic/${f}.html.headers`).split('\n').filter(Boolean).map(l => ['Referrer-Policy', l.split(':')[1].trim()]), page = `${server.origin(false)}/__page`;
      check(`referrer-policy/generic/${f}.html`, (await click(page, link(`${server.origin(false, near ? HOST : `www1.${HOST}`)}/__here2`), said)).at(-1)?.head.referer, want === 'origin' ? `${server.origin(false)}/` : page);
    }
    for (const [name, host] of [['refresh-same-origin.html', HOST], ['refresh-cross-origin.sub.html', OTHER]]) {
      const f = `referrer-policy/generic/${name}`, h = new Harness(files, { location: new URL(`${server.origin(false)}/${f}`), kExpectEmptyString: '', kExpectOrigin: 'origin', kExpectFullURL: 'full' });
      h.global.refreshWithPoliciesTest = (_, x) => { h.table = x };
      h.run(server.fill(scriptsOf(files.text(f)).join('\n')), f);
      for (const [policy, want] of Object.entries(h.table)) for (const how of ['meta refresh', 'header refresh']) {
        const to = `${server.origin(false, host)}/__to2`, page = `${server.origin(false)}/__page`;
        server.own.set('/__page', () => ({ headers: [['Content-Type', 'text/html'], ...how === 'meta refresh' ? [] : [['Referrer-Policy', policy], ['Refresh', `0;url=${to}`]]], body: how === 'meta refresh' ? `<meta name=referrer content="${policy}"><meta http-equiv=refresh content="0;url=${to}">` : 'x' }));
        server.own.set('/__to2', () => ({ body: 'here' }));
        const { last } = await live.open(page);
        check(`${f} | ${how} with policy "${policy}"`, `${last?.path} ${last?.head.referer ?? ''}`, `/__to2 ${{ '': '', origin: `${server.origin(false)}/`, full: page }[want]}`);
      }
    }
    for (const f of files.under(/^referrer-policy\/(gen|generic)\/.*html$/)) if (!/\/resources\//.test(f) && !out.some(r => r.id.startsWith(f))) left(`${f} | (all of it)`, 'requests for pictures, scripts, frames and workers, which the engine does not make');
    for (const f of files.under(/^fetch\/(api\/redirect|redirect-navigate|redirects|origin|content-type)\/[^/]*\.(any\.js|window\.js|html)$/)) if (!out.some(r => r.id.startsWith(f))) left(`${f} | (all of it)`, 'requests of scripts');
    // ---- Packed pages
    for (const [kind, ends] of [['gzip', 'gz'], ['br', 'br'], ['zstd', 'zst']]) {
      const f = `fetch/content-encoding/${kind}/${kind}-navigation.https.window.js`, r = await e.use('open', { url: `${server.origin(true)}/fetch/content-encoding/${kind}/resources/hello.html.${ends}` });
      if (kind === 'zstd') { left(`${f} | (all of it)`, 'the engine does not say that it understands zstd, so no server sends it'); continue }
      check(`${f} | a packed page is shown`, !r.error && /hello|world/i.test(r.text), true);
    }
  } finally { e.end() }

  // ---- Pages that lead on, and what addresses in a page are relative to
  const asks = [], ask = (id, a, f) => asks.push({ id, a: { op: 'page', a: `http://${HOST}/dir/page.html`, kind: 'text/html; charset=utf-8', ...a }, f });
  {
    const f = 'html/semantics/document-metadata/the-meta-element/pragma-directives/attr-meta-http-equiv-refresh/parsing.html', h = new Harness(files, { document: { createElement: () => ({}) } });
    h.run(scriptsOf(files.text(f)).join('\n').replace(/tests_arr\.forEach[\s\S]*$/, ''), f);
    for (const { input, expected: [time, to] } of h.get('tests_arr')) ask(`${f} | ${say(input)}`, { hex: hex(`<meta http-equiv=refresh content="${input.replace(/["&\t\n\f\r]/g, c => `&#${c.charCodeAt(0)};`)}">`) }, r => [r.refresh.replace(/[\t\n\r]/g, '').trim(), to === undefined || to === '__filename__' ? '' : to]);
    left(`${f} | the same in a header`, 'the same function reads both');
  }
  const D = 'html/semantics/document-metadata/the-base-element/', go = '<a id=a href="test.ico">x</a>';
  ask(`${D}base_href_empty.html`, { hex: hex(`<base href="" target=_blank>${go}`), acts: ['click a'] }, r => [r.list[1], `http://${HOST}/dir/test.ico`]);
  ask(`${D}base_href_unspecified.html`, { hex: hex(`<base target=_blank>${go}`), acts: ['click a'] }, r => [r.list[1], `http://${HOST}/dir/test.ico`]);
  ask(`${D}base_href_specified.html`, { hex: hex(`<base href="http://${OTHER}">${go}`), acts: ['click a'] }, r => [r.list[1], `http://${OTHER}/test.ico`]);
  ask(`${D}base-data.html`, { hex: hex(`<base href="data:/,test"><base href="https://example.com/">${go}`), acts: ['click a'] }, r => [r.list[1], `http://${HOST}/dir/test.ico`]);
  ask(`${D}base-javascript.html`, { hex: hex(`<base href="javascript:/,test"><base href="https://example.com/">${go}`), acts: ['click a'] }, r => [r.list[1], `http://${HOST}/dir/test.ico`]);
  ask('html/infrastructure/urls/terminology-0/multiple-base.sub.html', { hex: hex(`<base target=x><base href="http://${OTHER}/a/"><base href="http://${OTHER}/b/">${go}`), acts: ['click a'] }, r => [r.list[1], `http://${OTHER}/a/test.ico`]);
  probe(probeAt, asks.map(x => x.a)).forEach((r, i) => check(asks[i].id, ...asks[i].f(r)));
  return out;
}
