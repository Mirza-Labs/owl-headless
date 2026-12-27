// What the comparison does with each library. A case gives back what a script would see; the runner compares it.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The log of an error without how often each step was repeated: that depends on the speed of the computer. */
const steps = m => {
  m = m.replace(/\x1b\[\d+m/g, '');
  const [head, log] = m.split('Call log:');
  if (!log) return m;
  return head + 'Call log: ' + [...new Set(log.split('\n').map(l => l.trim().replace(/^- /, '').replace(/^\d+ × /, '')).filter(l => l && !/^waiting \d+ms|^retrying/.test(l)))].join(' | ');
};
const BOX = 'position:absolute;left:20px;top:20px;width:120px;height:40px';
const wait = ms => new Promise(r => setTimeout(r, ms));
/** What a page saw of the mouse and the keys. */
const LISTEN = `<script>window.saw = []; for (const n of ['mousedown','mouseup','click','dblclick','contextmenu','keydown','keypress','keyup','input','change','focus','blur','touchstart','touchend','pointerdown','submit'])
  document.addEventListener(n, e => saw.push([n, e.target.id || e.target.tagName, e.button, e.detail && typeof e.detail === 'number' ? e.detail : 0, e.key, e.code, e.keyCode, e.data, [e.ctrlKey, e.shiftKey, e.altKey, e.metaKey].map(Number).join(''), e.isTrusted, e.location].map(x => x ?? null).join(' ')), true)</script>`;
const saw = page => page.evaluate(() => window.saw.splice(0));

const ROLES = `
  <button>Send it</button><button aria-label="Close dialog">x</button><button><img alt="Search" src="/dot.png"></button><button disabled>Off</button>
  <button aria-pressed="true">Bold</button><button aria-pressed="mixed">Mixed</button><button aria-expanded="false">Menu</button><button title="Tip"></button><button hidden>Secret</button><button style="visibility:hidden">Unseen</button>
  <input type="submit"><input type="submit" value="Go"><input type="reset"><input type="button" value="Plain"><input type="image" alt="Pic" src="/dot.png">
  <a href="#">A link</a><a>No link</a><h1>One</h1><h2>Two <em>and</em> more</h2><div role="heading" aria-level="4">Four</div>
  <label for="a">First name</label><input id="a"><label>Wrapped <input type="email"></label><input placeholder="Hint only"><input aria-labelledby="l1 l2"><span id="l1">Part</span><span id="l2">two</span>
  <label><input type="checkbox" checked> Agree</label><label><input type="radio" name="r"> Yes</label><input type="range" aria-label="Loud"><input type="number" aria-label="Count"><input type="search" aria-label="Find"><input list="dl" aria-label="Pick"><datalist id="dl"><option>x</datalist>
  <textarea aria-label="Text"></textarea><select aria-label="One of"><option>aa<option selected>bb</select><select multiple aria-label="Some of"><option>cc</select>
  <ul><li>Item</ul><ol><li>Num</ol><nav aria-label="Main"><a href="/">Start</a></nav><header>Head</header><main>Main</main><footer>Foot</footer><aside>Side</aside>
  <section>plain</section><section aria-label="Named">s</section><form>f</form><form aria-label="Login">f</form><article>art</article>
  <table><caption>Prices</caption><thead><tr><th>Name<th>Cost</thead><tbody><tr><td>Tea<td>2</tbody></table><img alt="" src="/dot.png"><img alt="Photo" src="/dot.png"><img src="/dot.png">
  <fieldset><legend>Group</legend></fieldset><details><summary>More</summary>inside</details><dialog open aria-label="Box">d</dialog><hr><progress value="1" max="2"></progress><meter value="1"></meter><output>out</output>
  <div role="tablist"><div role="tab" aria-selected="true">Tab 1</div><div role="tab">Tab 2</div></div><div role="switch" aria-checked="true">Wifi</div><div role="alert">Oh</div><div role="none">nix</div><p>Para</p><code>c</code><strong>st</strong><em>e</em>
  <div role="button">Div <span aria-hidden="true">hid</span><span style="display:none">none</span>button</div><svg role="img"><title>Drawn</title></svg><svg><title>Bare</title></svg>
  <style>.b::before{content:"Before "}.a::after{content:" after"}</style><button class="b a">mid</button><button>two<br>lines</button><button><div>block</div><div>parts</div></button><button><span>in</span><span>line</span></button>
  <div role="button" aria-labelledby="hid"></div><span id="hid" hidden>From hidden</span><button aria-label=" ">Blank label</button><button>Has <input value="inner"> field</button>
  <menu><li>m</menu><dl><dt>t<dd>d</dl><blockquote>q</blockquote><figure><figcaption>Cap</figcaption></figure><math></math><input type="password" aria-label="Pw"><input type="date" aria-label="Day"><input type="file" aria-label="File"><input type="color" aria-label="Col"><input type="tel" aria-label="Tel"><input type="url" aria-label="Url">`;

export const cases = {
  // ---- Starting and ending
  async 'launch and close'({ lib, executablePath }) {
    const b = await lib.chromium.launch({ executablePath, headless: true, args: ['--window-size=800,600'] });
    const said = [];
    b.on('disconnected', () => said.push('disconnected'));
    const page = await b.newPage();
    page.on('close', () => said.push('page close'));
    page.context().on('close', () => said.push('context close'));
    const before = [b.isConnected(), b.contexts().length, b.contexts()[0].pages().length, b.version().split('.').length, b.browserType().name(), page.context().browser() === b];
    await b.close();
    await b.close();
    return { before, after: [b.isConnected(), b.contexts().length, page.isClosed()], said: said.sort() };
  },
  async 'launch that fails'({ lib, fails }) { return (await fails(() => lib.chromium.launch({ executablePath: '/no/such/browser' }))).split('\n')[0] },
  async 'small options of launch'({ lib, executablePath, fails }) {
    const b = await lib.chromium.launch({ executablePath, chromiumSandbox: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, timeout: 20000 }), page = await b.newPage(), log = [], f = () => log.push('f'); page.on('console', f); page.prependListener('console', () => log.push('before')); await page.evaluate(() => console.log(1)); await wait(20); page.removeListener('console', f); await page.evaluate(() => console.log(1)); await wait(20); await b.close();
    return [log, typeof lib.chromium.executablePath(), (await fails(() => lib.chromium.launch({ channel: 'chrome' }))).split('\n')[0], (await fails(() => lib.chromium.launch({ executablePath, args: ['--user-data-dir=/tmp/x'] }))).split('\n')[0]];
  },
  async 'use after close'({ lib, executablePath, fails }) {
    const b = await lib.chromium.launch({ executablePath }), page = await b.newPage();
    await b.close();
    return [await fails(() => page.evaluate('1')), await fails(() => page.click('a')), await fails(() => page.title()), await fails(() => b.newPage()), await fails(() => page.goto('about:blank')), await fails(() => page.locator('a').count())];
  },
  async 'closing while waiting'({ fresh, fails }) {
    const page = await fresh({}, '<p>x</p>');
    const waits = [fails(() => page.click('#none')), fails(() => page.waitForEvent('popup')), fails(() => page.evaluate(() => new Promise(() => {}))), fails(() => page.waitForSelector('#no')), fails(() => page.waitForTimeout(3000)), fails(() => page.waitForFunction('false'))];
    await wait(100);
    await page.close();
    return (await Promise.all(waits)).map(steps);
  },
  async 'page of the browser'({ browser }) {
    const n = browser.contexts().length, page = await browser.newPage({ viewport: { width: 300, height: 200 } }), m = browser.contexts().length;
    const size = page.viewportSize();
    await page.close();
    return [m - n, browser.contexts().length - n, size];
  },
  async 'devices'({ devices }) { return [devices['Desktop Chrome'].viewport, devices['Pixel 7'].viewport, devices['Pixel 7'].isMobile, devices['Pixel 7'].deviceScaleFactor, devices['Pixel 7'].hasTouch, devices['Pixel 7'].defaultBrowserType, devices['Desktop Chrome'].isMobile, devices['Desktop Chrome'].hasTouch, devices['Desktop Chrome'].deviceScaleFactor, devices['Desktop Chrome'].screen ?? null, devices['Pixel 7'].screen ?? null, devices['Pixel 7'].userAgent.replace(/Chrome\/[\d.]+/, ''), devices['Desktop Chrome'].userAgent.replace(/Chrome\/[\d.]+/, '')] },
  async 'errors'({ errors }) { const e = new errors.TimeoutError('x'); return [e.name, e instanceof Error, e.message] },

  // ---- Going to pages
  async 'goto and response'({ fresh, base }) {
    const page = await fresh(), r = await page.goto(base + '/echo?x=1');
    return [r.status(), r.statusText(), r.ok(), r.url(), r.headers()['x-one'], r.headers()['x-two'], await r.headerValue('X-ONE'), await r.headerValue('no'), (await r.json()).url, (await r.text()).length > 20, (await r.body()).length > 20, r.request().method(), r.request().isNavigationRequest(), r.request().resourceType(), r.frame() === page.mainFrame(), await r.finished(), page.url(), r.fromServiceWorker(), (await r.allHeaders())['content-type'], (await r.headersArray()).filter(h => /^x-/i.test(h.name)), r.request().redirectedFrom()];
  },
  async 'goto waits'({ fresh, base }) {
    const page = await fresh(), out = [];
    for (const waitUntil of ['commit', 'domcontentloaded', 'load', undefined, 'networkidle']) {
      await page.goto(base + '/late', { waitUntil });
      out.push([waitUntil ?? null, await page.evaluate(() => window.at.join() || document.readyState).then(x => waitUntil === 'commit' ? '' : x)]);
    }
    return out;
  },
  async 'networkidle'({ fresh, base }) {
    const page = await fresh(), at = Date.now();
    await page.goto(base + '/busy', { waitUntil: 'networkidle' });
    const took = Date.now() - at;
    return [await page.title(), took > 1200 && took < 3000];
  },
  async 'waitForLoadState'({ fresh, base }) {
    const page = await fresh();
    await page.goto(base + '/late', { waitUntil: 'commit' });
    await page.waitForLoadState('domcontentloaded'); const a = await page.evaluate(() => at.join());
    await page.waitForLoadState(); const b = await page.evaluate(() => at.join());
    await page.waitForLoadState('networkidle');
    await page.waitForLoadState('load', { timeout: 1 });
    return [a, b];
  },
  async 'waitForLoadState errors'({ fresh, base, fails }) {
    const page = await fresh();
    await page.goto(base + '/late', { waitUntil: 'commit' });
    return [await fails(() => page.waitForLoadState('load', { timeout: 100 })), await fails(() => page.waitForLoadState('bad'))];
  },
  async 'goto errors'({ fresh, base, fails }) {
    const page = await fresh(), out = [];
    for (const [u, o] of [[base + '/cut'], ['http://127.0.0.1:1/'], ['nonsense'], [base + '/never', { timeout: 200 }], [base + '/file'], [base + '/status?code=204'], ['http://no-such-host.invalid/'], [base + '/', { waitUntil: 'bad' }]]) out.push(await fails(() => page.goto(u, o)));
    return out;
  },
  async 'goto interrupted'({ fresh, base, fails }) {
    const page = await fresh(), first = fails(() => page.goto(base + '/slow-page?ms=2000'));
    await wait(200);
    await page.goto(base + '/two');
    return [await first, page.url()];
  },
  async 'goto status'({ fresh, base }) {
    const page = await fresh(), a = await page.goto(base + '/status?code=404'), b = await page.goto(base + '/status?code=500');
    return [a.status(), a.ok(), b.status(), await page.textContent('h1')];
  },
  async 'redirects'({ fresh, base }) {
    const page = await fresh(), log = [];
    page.on('request', r => log.push('> ' + r.url())); page.on('response', r => log.push(`< ${r.status()} ${r.url()}`)); page.on('requestfinished', r => log.push('. ' + r.url()));
    const r = await page.goto(`${base}/go?to=${encodeURIComponent('/go?code=301&to=/two')}`);
    const from = r.request().redirectedFrom();
    await wait(100);
    return [r.url(), r.status(), page.url(), from.url(), from.redirectedFrom().url(), from.redirectedTo() === r.request(), (await from.response()).status(), (await from.response()).headers().location, log.filter(l => !/favicon/.test(l))];
  },
  async 'goto part of a page'({ fresh, base }) {
    const page = await fresh(), log = [];
    await page.goto(base + '/');
    page.on('framenavigated', f => log.push(f.url()));
    const r = await page.goto(base + '/#part');
    await page.click('text=part'); await page.evaluate(() => history.pushState({}, '', '/pushed'));
    await wait(50);
    return [r, page.url(), log];
  },
  async 'goto blank and data'({ fresh }) { const page = await fresh(), a = await page.goto('about:blank'), b = await page.goto('data:text/html,<title>D</title>hi'); return [a, b === null ? null : b.url(), await page.title(), await page.content()] },
  async 'goto file'({ fresh, room }) {
    const page = await fresh(), f = join(room, 'x.html'); writeFileSync(f, '<title>File</title><p>from disk');
    const r = await page.goto('file://' + f);
    return [await page.title(), r?.status() ?? null, r?.ok() ?? null, page.url()];
  },
  async 'back, forward, reload'({ fresh, base }) {
    const page = await fresh(), out = [];
    out.push(await page.goBack());
    await page.goto(base + '/'); await page.goto(base + '/two');
    const b = await page.goBack(); out.push(b.url(), page.url());
    const f = await page.goForward(); out.push(f.url(), page.url());
    await page.evaluate(() => { document.title = 'changed' });
    const r = await page.reload(); out.push(r.status(), await page.title(), await page.goForward());
    return out;
  },
  async 'referer'({ fresh, base }) { const page = await fresh(); return (await (await page.goto(base + '/echo', { referer: 'http://from.example/' })).json()).headers.referer },
  async 'waitForURL'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/'); const out = [];
    await page.waitForURL('**/'); await page.waitForURL(/BASE|127/);
    await Promise.all([page.waitForURL('**/two'), page.click('text=two')]); out.push(page.url());
    await Promise.all([page.waitForURL(u => u.pathname === '/', { waitUntil: 'domcontentloaded' }), page.click('text=home')]); out.push(page.url());
    await Promise.all([page.waitForURL(base + '/#part'), page.evaluate(() => { location.hash = 'part' })]); out.push(page.url());
    out.push(await fails(() => page.waitForURL('**/nowhere', { timeout: 150 })));
    return out;
  },
  async 'waitForNavigation'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/');
    const [r] = await Promise.all([page.waitForNavigation(), page.click('text=two')]);
    const [h] = await Promise.all([page.waitForNavigation({ url: '**/two#x' }), page.evaluate(() => { location.hash = 'x' })]);
    return [r.url(), r.status(), h, steps(await fails(() => page.waitForNavigation({ timeout: 100 })))];
  },
  async 'click that goes to a page waits'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/'); await page.click('text=two'); await page.waitForLoadState(); return [page.url(), await page.title()] },
  async 'what a click waits for'({ fresh, base }) {
    const page = await fresh(), out = [], at = Date.now(), go = async (html, act) => { await page.goto(base + '/two'); await page.setContent(html); await act(); out.push(page.url()) };
    await go('<a href="/slow-page?ms=300">x</a>', () => page.click('a')); await go('<form action="/slow-page"><input type="hidden" name="ms" value="300"><input id="i"></form>', () => page.press('#i', 'Enter')); await go('<button onclick="location.href=\'/slow-page?ms=300\'">x</button>', () => page.click('button')); await go('<button onclick="setTimeout(() => location.href=\'/slow-page?ms=300\', 100)">x</button>', () => page.click('button')); await go('<a href="#q">x</a>', () => page.click('a')); await go('<a href="/slow-page?ms=300" onmouseup="0">x</a>', () => page.locator('a').click({ noWaitAfter: true })); await go('<a href="/slow-page?ms=300">x</a>', () => page.evaluate(() => { document.querySelector('a').click() })); await go('<a href="/slow-page?ms=300">x</a>', () => page.locator('a').dispatchEvent('click')); await go('<a href="/slow-page?ms=300">x</a>', () => page.locator('a').evaluate(e => e.click()));
    await go('<a target="_blank" href="/slow-page?ms=300">x</a>', () => page.click('a')); out.push(page.context().pages().length); await go('<select onchange="location.href=\'/slow-page?ms=300\'"><option>1<option>2</select>', () => page.selectOption('select', '2')); await go('<input oninput="location.href=\'/slow-page?ms=300\'">', () => page.fill('input', '2')); await go('<a href="/slow-page?ms=300">x</a>', () => page.locator('a').boundingBox().then(b => page.mouse.click(b.x + 2, b.y + 2)));
    return out;
  },
  async 'setContent'({ fresh, base }) {
    const page = await fresh(); await page.goto(base + '/');
    await page.setContent(`<!doctype html><title>Set</title><img src="${base}/slow-dot?ms=300">`);
    const a = await page.evaluate(() => [document.images[0].naturalWidth, document.compatMode, location.pathname]);
    await page.setContent('<p>quirks</p>', { waitUntil: 'domcontentloaded' });
    await page.setContent('<p>idle</p>', { waitUntil: 'networkidle' });
    return [a, await page.content(), page.url()];
  },
  async 'setContent time over'({ fresh, base, fails }) { const page = await fresh(); return fails(() => page.setContent(`<img src="${base}/never">`, { timeout: 200 })) },
  async 'title, content, tags'({ fresh, base, room, fails }) {
    const page = await fresh(); await page.goto(base + '/two'); writeFileSync(join(room, 's.js'), 'window.fromDisk = 1'); writeFileSync(join(room, 's.css'), 'h1 { color: rgb(9, 8, 7) }');
    const h = await page.addScriptTag({ url: '/script.js' }); await page.addScriptTag({ content: 'window.inline = 2' }); await page.addScriptTag({ path: join(room, 's.js') }); await page.addScriptTag({ content: 'window.mod = 3', type: 'module' });
    await page.addStyleTag({ url: '/style.css' }); await page.addStyleTag({ content: 'p { margin: 1px }' }); await page.addStyleTag({ path: join(room, 's.css') });
    await wait(50);
    return [await h.evaluate(e => e.src), await page.evaluate(() => [fromFile, inline, fromDisk, mod, getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector('h1')).color]), (await fails(() => page.addScriptTag({ url: '/nothing.js' }))).split('\n')[0], await fails(() => page.addStyleTag({})), await page.title()];
  },
  async 'strict policy'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/policy');
    return [await page.evaluate(() => 1 + 1), await page.evaluate('2 + 2'), await page.locator('h1').textContent(), await page.waitForFunction(() => 5).then(h => h.jsonValue()), await page.waitForFunction('6').then(h => h.jsonValue()), (await fails(() => page.evaluate(() => eval('1')))).split('\n')[0].slice(0, 60)];
  },
  async 'policy switched off'({ fresh, base }) { const page = await fresh({ bypassCSP: true }); await page.goto(base + '/policy'); await page.addScriptTag({ content: 'window.ok = 1' }); return page.evaluate(() => window.ok) },
  async 'no scripts'({ fresh, base }) {
    const page = await fresh({ javaScriptEnabled: false }); await page.goto(base + '/late');
    return [await page.evaluate(() => typeof window.at), await page.title(), await page.locator('h1').innerText(), await page.evaluate(() => document.fonts.ready.then(() => 'ready'))];
  },

  // ---- Scripts in the page
  async 'evaluate values out'({ fresh }) {
    const page = await fresh();
    return page.evaluate(() => { const o = { a: 1 }; o.me = o; return o }).then(async cyc => [
      cyc.me === cyc, await page.evaluate(() => undefined) === undefined, await page.evaluate(() => null), Number.isNaN(await page.evaluate(() => NaN)), Object.is(await page.evaluate(() => -0), -0), await page.evaluate(() => Infinity) === Infinity, await page.evaluate(() => -Infinity) === -Infinity,
      String(await page.evaluate(() => 12345678901234567890n)), await page.evaluate(() => new Date(0)) instanceof Date, (await page.evaluate(() => new Date(NaN)).catch(e => e.message.split('\n')[0])) + '', String(await page.evaluate(() => /a\/b/gi)), await page.evaluate(() => new Map([[1, 2]])), await page.evaluate(() => new Set([1])),
      await page.evaluate(() => ({ u: undefined, n: null, f: () => 1, s: Symbol('x'), nested: [1, , 3] })), await page.evaluate(() => () => 1), await page.evaluate(() => Symbol('q')).catch(e => e.message.split('\n')[0]), await page.evaluate(() => document.body), await page.evaluate(() => window), await page.evaluate(() => document),
      (e => [e instanceof Error, e.name, e.message])(await page.evaluate(() => new TypeError('t'))), (u => [u instanceof URL, String(u)])(await page.evaluate(() => new URL('http://a.b/c'))), (t => [t?.constructor.name, [...t]])(await page.evaluate(() => new Uint8Array([1, 2, 300]))), (t => [t?.constructor.name, [...t]])(await page.evaluate(() => new Float64Array([1.5, NaN]))),
      await page.evaluate(() => { class A { constructor() { this.x = 1 } get y() { return 2 } } return new A() }), await page.evaluate(() => ({ toJSON: () => 'json' })), await page.evaluate(() => ({ a: 1, toJSON: () => 'json' })), await page.evaluate(() => Promise.resolve([1, { b: 'ü\u2028\ud83d\ude00' }])), await page.evaluate(() => 'x'.repeat(200000)).then(s => s.length), await page.evaluate(() => { const a = { z: 1 }; return [a, a] }).then(x => x[0] === x[1]), await page.evaluate(() => [new ArrayBuffer(3)]).then(x => x[0]?.constructor.name), await page.evaluate(() => Object.create(null, { q: { value: 1, enumerable: true } })), await page.evaluate(() => new String('boxed')), await page.evaluate(() => ({ get bad() { throw new Error('getter') } })).catch(e => e.message.split('\n')[0]),
    ]);
  },
  async 'evaluate values in'({ fresh, fails }) {
    const page = await fresh(), cyc = { a: 1 }; cyc.me = cyc;
    const kind = x => page.evaluate(x => x === undefined ? 'undefined' : x === null ? 'null' : [typeof x, x.constructor?.name, x instanceof Date ? x.getTime() : x instanceof RegExp || x instanceof URL || typeof x === 'bigint' ? String(x) : x instanceof Error ? `${x.name} ${x.message}` : ArrayBuffer.isView(x) ? [...x].join() : Object.is(x, -0) ? '-0' : typeof x === 'number' ? String(x) : JSON.stringify(x)].join(' '), x);
    const out = [];
    for (const x of [undefined, null, NaN, -0, Infinity, 5n, new Date(5), /x/g, new URL('http://a.b/'), new RangeError('r'), new Uint8Array([1, 2]), new Map([[1, 2]]), new Set([1]), [1, undefined, null], { a: { b: [1] } }, 'text', true, Buffer.from('ab')]) out.push(await kind(x));
    out.push(await page.evaluate(o => o.me === o, cyc), await page.evaluate(([a, b]) => a + b, [1, 2]), await fails(() => page.evaluate(f => f, () => 1)), await page.evaluate(o => Object.keys(o), { u: undefined, k: 1 }), await fails(() => page.evaluate(x => x, { f() {} })), await fails(() => page.evaluate(x => x, Symbol('s'))), await fails(() => page.evaluate((a) => a, 1, 2)));
    return out;
  },
  async 'evaluate forms'({ fresh }) {
    const page = await fresh(), o = { short(x) { return x + 1 }, async slow(x) { return x + 2 } };
    return [await page.evaluate('1 + 1'), await page.evaluate('() => 7'), await page.evaluate('(x) => x * 2', 4), await page.evaluate('({ a: 1 })'), await page.evaluate('var q = 3; q + 1'), await page.evaluate('q'), await page.evaluate(o.short, 1), await page.evaluate(o.slow, 1), await page.evaluate(function named(x) { return x }, 'n'), await page.evaluate(async x => { await new Promise(r => setTimeout(r, 20)); return x }, 'later'), await page.evaluate('new Promise(r => setTimeout(() => r(9), 10))'), await page.evaluate('  \n// note\n 5 '), await page.evaluate('let z = 1; z'), await page.evaluate('async () => 11')];
  },
  async 'evaluate errors'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/two');
    const e = await page.evaluate(function outer() { function inner() { throw new TypeError('deep\nmore') } inner() }).catch(e => e);
    return [e.message.split('\n').slice(0, 2), /inner/.test(e.stack), /outer/.test(e.stack), e.name, await fails(() => page.evaluate(() => { throw 'a string' })), await fails(() => page.evaluate(() => { throw { a: 1 } })), await fails(() => page.evaluate(() => { throw null })), await fails(() => page.evaluate(() => Promise.reject(new Error('no')))), await fails(() => page.evaluate('nope')), (await fails(() => page.evaluate('1 +'))).split('\n')[0], await fails(() => page.evaluate(() => { throw undefined })), await fails(() => page.evaluate(() => { throw 5 })), await fails(() => page.evaluate(() => { class Odd extends Error {} throw new Odd('odd') }))];
  },
  async 'evaluate and leaving'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/');
    return [await fails(() => page.evaluate(() => { location.href = '/two'; return new Promise(() => {}) })), await page.waitForLoadState().then(() => page.title())];
  },
  async 'user gesture'({ fresh }) { return (await fresh()).evaluate(() => navigator.userActivation.isActive) },
  async 'handles'({ fresh, fails }) {
    const page = await fresh({}, '<div id="d"><b>1</b><b>2</b></div>');
    const w = await page.evaluateHandle(() => ({ a: { x: 1 }, n: 5, el: document.querySelector('#d'), s: 'txt' })), props = await w.getProperties(), el = (await w.getProperty('el')).asElement();
    const out = [String(w), await w.jsonValue(), [...props.keys()], await (await w.getProperty('n')).jsonValue(), String(await w.getProperty('s')), String(await w.getProperty('n')), String(el), w.asElement(), await page.evaluate(o => o.a.x, w), await page.evaluate(({ h, k }) => h.a.x + k, { h: w, k: 1 }), await w.evaluate((o, y) => o.n + y, 2), await (await w.evaluateHandle(o => o.a)).jsonValue(), await page.evaluate(e => e.id, el), await el.evaluate((e, x) => e.childElementCount + x, 1)];
    await w.dispose();
    for (const f of [() => window, () => undefined, () => null, () => [1], () => new Map(), () => new Date(0), () => /r/, () => Symbol('s'), () => new Error('e'), () => document, () => () => 1, () => Promise.resolve(3), () => 'x', () => NaN, () => new Set([1]), () => new Uint8Array(2), () => document.createTextNode('t'), () => true]) out.push(String(await page.evaluateHandle(f)));
    out.push(await fails(() => w.jsonValue()));
    return out;
  },
  async '$, $$, $eval, $$eval'({ fresh, fails }) {
    const page = await fresh({}, '<ul><li class="x">1<li>2</ul>');
    return [await page.$('#no'), String(await page.$('li')), (await page.$$('li')).length, await page.$eval('li', (e, y) => e.textContent + y, '!'), await page.$$eval('li', (a, y) => a.length + y, 1), await fails(() => page.$eval('#no', e => e)), await page.$$eval('#no', a => a.length), await (await page.$('ul')).$eval('.x', e => e.textContent), (await (await page.$('ul')).$$('li')).length, await (await page.$('ul')).$$eval('li', a => a.length), await (await (await page.$('ul')).$('li')).innerText(), await fails(() => page.$('li', { strict: true }))];
  },
  async 'waitForFunction'({ fresh, fails }) {
    const page = await fresh({}, '<p>x</p>'); page.evaluate(() => setTimeout(() => { window.n = 5 }, 150));
    const a = await (await page.waitForFunction(() => window.n)).jsonValue(), b = await (await page.waitForFunction(x => x.y, { y: 'in' })).jsonValue();
    page.evaluate(() => setTimeout(() => { window.m = 1 }, 100));
    const c = await (await page.waitForFunction('window.m', null, { polling: 30 })).jsonValue();
    return [a, b, c, await fails(() => page.waitForFunction(() => false, null, { timeout: 100 })), await fails(() => page.waitForFunction(() => { throw new Error('bad') })), await fails(() => page.waitForFunction(() => 1, null, { polling: 'odd' })), await fails(() => page.waitForFunction(() => 1, null, { polling: -1 })), await (await page.waitForFunction(async () => { await null; return 'async' })).jsonValue()];
  },
  async 'waitForFunction over a new page'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/'); const w = page.waitForFunction(() => document.title === 'Two' && location.pathname); await page.goto(base + '/two'); return (await w).jsonValue() },
  async 'waitForSelector'({ fresh, fails }) {
    const page = await fresh({}, '<p id="p">x</p><i id="h" style="display:none">h</i>');
    page.evaluate(() => setTimeout(() => { p.insertAdjacentHTML('afterend', '<b id="new">n</b>') }, 100));
    const a = await (await page.waitForSelector('#new')).textContent();
    page.evaluate(() => setTimeout(() => p.remove(), 100));
    return [a, await page.waitForSelector('#p', { state: 'hidden' }), await page.waitForSelector('#p', { state: 'detached' }), String(await page.waitForSelector('#h', { state: 'attached' })), await page.waitForSelector('#h', { state: 'hidden' }), steps(await fails(() => page.waitForSelector('#h', { timeout: 100 }))), steps(await fails(() => page.waitForSelector('#z', { timeout: 100 }))), steps(await fails(() => page.waitForSelector('#new', { state: 'detached', timeout: 100 }))), await fails(() => page.waitForSelector('#h', { state: 'odd' })), await (await (await page.$('body')).waitForSelector('b')).innerText()];
  },
  async 'addInitScript'({ fresh, base, room }) {
    const page = await fresh(); writeFileSync(join(room, 'i.js'), 'window.disk = 3');
    await page.context().addInitScript(() => { window.order = ['context'] }); await page.addInitScript(x => { window.order.push('page ' + x.a) }, { a: 1 }); await page.addInitScript('window.order.push("text")'); await page.addInitScript({ path: join(room, 'i.js') }); await page.addInitScript({ content: 'window.c = 4' });
    await page.goto(base + '/frames');
    return [await page.evaluate(() => [window.order, disk, c]), await page.frames()[1].evaluate(() => window.order)];
  },
  async 'exposeFunction'({ fresh, base, fails }) {
    const page = await fresh(); await page.exposeFunction('add', async (a, b) => a + b); await page.exposeBinding('who', (s, x) => [s.page === page, s.context === page.context(), s.frame.url(), x]); await page.context().exposeFunction('bad', () => { throw new Error('from node') }); await page.goto(base + '/frames');
    return [await page.evaluate(() => add(1, 2)), await page.evaluate(() => who('q')), await page.frames()[1].evaluate(() => who({ z: 1 })), await page.evaluate(() => bad().catch(e => e.message)), await fails(() => page.exposeFunction('add', () => {}))];
  },

  // ---- Finding
  async 'selectors'({ fresh, fails }) {
    const page = await fresh({}, `<div id="a" class="k"><p>Hello <b>big</b> world</p><p>hello</p><button>Say "hi"</button><input type="submit" value="Press me"></div><div id="b"><p hidden>Hidden hello</p><span>Tail</span></div><section><article><p data-x="1">Deep</p></article></section><p id="shadow"></p>`);
    await page.evaluate(() => { const r = shadow.attachShadow({ mode: 'open' }); r.innerHTML = '<em class="s">In shadow</em><div id="in2"></div>'; r.querySelector('#in2').attachShadow({ mode: 'open' }).innerHTML = '<u>Deeper</u>'; const c = document.createElement('p'); c.attachShadow({ mode: 'closed' }).innerHTML = '<u>Closed</u>'; document.body.append(c) });
    const out = {};
    for (const s of ['p', '#a p', 'css=#a > p', 'text=hello', 'text="hello"', "text='hello'", 'text=/^HELLO$/i', '"hello"', 'xpath=//div/p', '//section//p', '#a >> text=hello', '#a >> p >> nth=1', 'p:has-text("hello")', 'div:has(b)', 'p:visible', 'p >> visible=true', 'p >> visible=false', ':text("hello")', ':text-is("hello")', ':text-matches("^h", "i")', '#a >> xpath=./p', 'em', '.s', '#shadow em', 'u', 'text=Deeper', 'text=Closed', '*css=div >> p', 'p:nth-match(p, 1)', ':nth-match(p, 2)', 'p:not(#a p)', ':is(em, u)', 'text=Press me', 'role=button', 'role=button[name="press me"]', 'role=button[name=/say/i]', 'data-testid=x', '[data-x="1"]', 'id=a', 'text=Hello big world', 'text=big', 'section p, em', '#a, #b', ':light(em)', 'css:light=em', '..', 'b >> ..', 'b >> xpath=..', 'div >> internal:has="b"', 'p >> nth=-1', ':scope p', 'text=Say "hi"', 'text="Say \\"hi\\""', 'odd=1', 'p >>', '[[', 'p:visible >> b', 'body p:first-child', 'P', 'text=TAIL', '\n p ', 'html', ':root', 'p:has(> b)', '#a:has(p >> text=big)', '#a p:not(:has-text("world"))'])
      out[s] = await page.locator(s).evaluateAll(a => a.map(e => e.tagName + ':' + (e.textContent.trim().slice(0, 14) || e.value || ''))).catch(async e => steps(e.message).slice(0, 260));
    return out;
  },
  async 'strict'({ fresh, fails }) {
    const page = await fresh({}, '<p>one</p><p>two</p><button>A</button><button aria-label="Two" class="x">B</button><div data-testid="t">x</div><div data-testid="t">y</div>');
    return [await fails(() => page.locator('p').click()), await fails(() => page.locator('p').textContent()), await fails(() => page.getByRole('button').innerText()), await fails(() => page.locator('p').isVisible()), await fails(() => page.locator('div').getAttribute('x')), await fails(() => page.locator('p').waitFor()), await page.textContent('p'), await fails(() => page.textContent('p', { strict: true })), await fails(() => page.getByText(/o/).evaluate(e => 1)), await fails(() => page.locator('body').locator('p').filter({ hasText: 'o' }).boundingBox())];
  },
  async 'locators'({ fresh, fails }) {
    const page = await fresh({}, '<ul><li>One <b>x</b><li>Two<li class="k">Three <b>y</b></ul><ol><li>Four</ol>'), li = page.locator('ul').locator('li');
    return [await li.count(), await li.first().innerText(), await li.last().innerText(), await li.nth(1).innerText(), await li.nth(-2).innerText(), await li.filter({ hasText: 'o' }).count(), await li.filter({ hasText: /^One/ }).count(), await li.filter({ has: page.locator('b') }).allInnerTexts(), await li.filter({ hasNot: page.locator('b') }).allTextContents(), await li.filter({ hasNotText: 'Two' }).count(), await page.locator('li', { hasText: 'four' }).count(), await page.locator('ul').or(page.locator('ol')).count(), await li.and(page.locator('.k')).innerText(), (await li.all()).length, String(li.first()), String(page.locator('ul', { hasText: 'a"b' }).filter({ has: page.locator('b') }).nth(2)), String(page.getByRole('button', { name: 'A b', exact: true })), String(page.getByRole('button', { name: /a/i, pressed: true })), String(page.getByText('x').or(page.getByLabel('l')).last()), String(page.getByTestId('q').and(page.getByTitle('t'))), String(page.getByPlaceholder(/p/)), String(page.getByAltText('a', { exact: true })), String(page.locator('a').filter({ hasNot: page.locator('b'), hasNotText: 'z' })), String(page.locator('a').filter({ visible: true })), await li.filter({ visible: true }).count(), String(page.frameLocator('#f').getByText('t')), String(page.locator('iframe').contentFrame().first().locator('p')), await fails(() => li.nth(9).innerText({ timeout: 80 })).then(steps), String(page.locator('ul').getByText("it's")), li.page() === page, await li.locator('b').count(), await page.locator('li').locator('..').count(), String(page.locator('text=a >> b')), String(page.getByRole('heading', { level: 2, includeHidden: true, checked: false, disabled: true, expanded: true, selected: true }))];
  },
  async 'lazy'({ fresh }) { const page = await fresh({}, '<p>a</p>'), l = page.locator('p'); const a = await l.innerText(); await page.setContent('<p>b</p>'); return [a, await l.innerText()] },
  async 'roles'({ fresh, base }) {
    const page = await fresh(); await page.goto(base + '/two'); await page.setContent(ROLES); const out = {};
    for (const r of ['alert', 'article', 'banner', 'blockquote', 'button', 'caption', 'cell', 'checkbox', 'code', 'columnheader', 'combobox', 'complementary', 'contentinfo', 'definition', 'dialog', 'emphasis', 'figure', 'form', 'group', 'heading', 'img', 'link', 'list', 'listbox', 'listitem', 'main', 'math', 'meter', 'navigation', 'none', 'option', 'paragraph', 'presentation', 'progressbar', 'radio', 'region', 'row', 'rowgroup', 'searchbox', 'separator', 'slider', 'spinbutton', 'status', 'strong', 'switch', 'tab', 'table', 'tablist', 'term', 'textbox', 'generic', 'document'])
      out[r] = await page.getByRole(r).evaluateAll(a => a.map(e => e.tagName + (e.type ? '.' + e.type : '') + ' ' + (e.getAttribute('aria-label') ?? e.textContent.trim().slice(0, 12))));
    return out;
  },
  async 'names'({ fresh, base }) {
    const page = await fresh(); await page.goto(base + '/two'); await page.setContent(ROLES); const out = {};
    for (const [r, n] of [['button', 'Send it'], ['button', 'send'], ['button', 'Close dialog'], ['button', 'x'], ['button', 'Search'], ['button', 'Submit'], ['button', 'Go'], ['button', 'Reset'], ['button', 'Plain'], ['button', 'Pic'], ['button', 'Tip'], ['button', 'Before mid after'], ['button', 'two lines'], ['button', 'block parts'], ['button', 'inline'], ['button', 'From hidden'], ['button', 'Blank label'], ['button', 'Has inner field'], ['button', 'Div button'], ['button', 'Secret'], ['heading', 'Two and more'], ['textbox', 'First name'], ['textbox', 'Wrapped'], ['textbox', 'Hint only'], ['textbox', 'Part two'], ['checkbox', 'Agree'], ['radio', 'Yes'], ['table', 'Prices'], ['group', 'Group'], ['img', 'Drawn'], ['img', 'Photo'], ['row', 'Tea 2'], ['row', 'Name Cost'], ['cell', 'Tea'], ['figure', 'Cap'], ['listitem', 'Item'], ['region', 'Named'], ['navigation', 'Main'], ['dialog', 'Box'], ['option', 'bb'], ['tab', 'Tab 1'], ['link', 'A link'], ['combobox', 'One of'], ['combobox', 'bb'], ['generic', 'plain'], ['paragraph', 'Para'], ['status', 'out']])
      out[`${r} ${n}`] = [await page.getByRole(r, { name: n }).count(), await page.getByRole(r, { name: n, exact: true }).count(), await page.getByRole(r, { name: n, includeHidden: true }).count()];
    return [out, await page.getByRole('button', { name: /^S/ }).count(), await page.getByRole('button', { disabled: true }).count(), await page.getByRole('button', { disabled: false }).count(), await page.getByRole('button', { pressed: true }).count(), await page.getByRole('button', { pressed: false }).count(), await page.getByRole('button', { expanded: false }).count(), await page.getByRole('checkbox', { checked: true }).count(), await page.getByRole('switch', { checked: true }).count(), await page.getByRole('heading', { level: 4 }).count(), await page.getByRole('heading', { level: 1 }).count(), await page.getByRole('tab', { selected: true }).count(), await page.getByRole('option', { selected: true }).count(), await page.getByRole('radio', { checked: false }).count()];
  },
  async 'role mistakes'({ fresh, fails }) { const page = await fresh({}, '<button>x</button>'); return [await fails(() => page.locator('role=button[odd=1]').count()), await fails(() => page.locator('role=bad role').count()), await page.getByRole('nonsense').count(), await fails(() => page.locator('role=heading[pressed]').count()), await fails(() => page.locator('role=button[level=2]').count()), await fails(() => page.locator('role=button[name=x').count())] },
  async 'by text and label'({ fresh }) {
    const page = await fresh({}, `<div>Hello <span>there</span></div><button>Save now</button><input type="button" value="Save later"><label for="i">Your name *</label><input id="i"><label>In <input id="w" type="checkbox"></label><div aria-label="Your nameplate" id="n">q</div><p id="lb">Both words</p><textarea aria-labelledby="lb"></textarea>
      <input placeholder="Type here"><img alt="A cat"><a title="Go up">^</a><div data-testid="one">1</div><p>  many   spaces
      here </p><style>.z{color:red}/* hello */</style><script>var hello</script><div>upper<b>CASE</b></div><p>a<br>b</p><p>say “hi”</p><div><p>wrap</p></div>`), n = l => l.evaluateAll(a => a.map(e => e.tagName + '#' + e.id));
    const out = {};
    for (const [t, o] of [['hello'], ['Hello there'], ['Hello', { exact: true }], ['Hello there', { exact: true }], ['save'], ['Save later'], [/save/i], ['many spaces here'], ['many spaces here', { exact: true }], ['uppercase'], ['UPPERcase', { exact: true }], [/^upperCASE$/], ['ab'], ['a b'], ['wrap'], ['“hi”'], ['']]) out[String(t) + (o ? ' exact' : '')] = await n(page.getByText(t, o));
    return [out, await n(page.getByLabel('Your name')), await n(page.getByLabel('your name *', { exact: true })), await n(page.getByLabel('Your name *', { exact: true })), await n(page.getByLabel(/name/)), await n(page.getByLabel('In')), await n(page.getByLabel('Both')), await n(page.getByPlaceholder('type')), await n(page.getByPlaceholder('type', { exact: true })), await n(page.getByAltText('cat')), await n(page.getByTitle('go UP')), await n(page.getByTitle(/up$/)), await n(page.getByTestId('one')), await n(page.getByTestId('on')), await n(page.getByTestId(/^o/))];
  },
  async 'text in detail'({ fresh }) {
    const page = await fresh({}, '<div id="a">Hello <span>there</span></div><div id="b">Hello <i>x</i> end</div><p id="c">two  spaces</p><p id="d">line\none</p><pre id="e">a\n  b</pre><textarea id="f">in area</textarea><select id="g"><option>opt</select><button id="h" title="tt"><b>de</b>ep</button><p id="i">a&nbsp;b</p><noscript>ns</noscript><p id="j">\u200bzero</p><details id="k"><summary>sum</summary>shut</details><p id="l" hidden>hid</p>'), out = {};
    for (const q of ['text="Hello"', 'text="Hello there"', 'text="end"', 'text="two spaces"', 'text=two spaces', 'text=/two  spaces/', 'text=/two spaces/', 'text=/line.one/', 'text=line one', 'text=a b', 'text="a b"', 'text=in area', 'text=opt', 'text=deep', 'text="deep"', 'text="ep"', 'text=ns', 'text=zero', 'text="zero"', 'text=shut', 'text=hid', 'div:text-is("Hello")', 'div:text-is("Hello there")', 'div:has-text("hello THERE")', ':text("Hello there")', ':text-matches("two s")', 'text=/HELLO/i', 'text=/hello/', 'text=', 'text=""']) out[q] = await page.locator(q).evaluateAll(a => a.map(e => e.tagName + '#' + e.id)).catch(e => e.message.split('\n')[0]);
    for (const [t, o] of [['two  spaces', { exact: true }], [/two  spaces/], [/two spaces/], [/^a b$/]]) out['by ' + t] = await page.getByText(t, o).evaluateAll(a => a.map(e => e.tagName + '#' + e.id));
    for (const t of ['two  spaces', /two  spaces/, /two spaces/, 'LINE one']) out['has ' + t] = await page.locator('p').filter({ hasText: t }).evaluateAll(a => a.map(e => e.tagName + '#' + e.id));
    return out;
  },
  async 'roles in places'({ fresh }) {
    const page = await fresh({}, `<main><header>h1</header><footer>f1</footer></main><section aria-label="S"><header>h2</header><aside>as</aside></section><article><aside aria-label="named">as2</aside></article><ul role="presentation"><li>pl</li></ul><table role="none"><tr><td>pt</td></tr></table><table role="grid"><tr><td>gc</td><th scope="row">rh</th></tr></table><button role="none">still</button><h1 role="presentation" aria-label="q">hq</h1><div role="bogus button">second</div><a href="#" role="button">as button</a><select size="3" aria-label="sz"><option>o</select><optgroup label="og"></optgroup><time>t</time><del>d</del><ins>i</ins><sub>s</sub><sup>p</sup><mark>m</mark><search>se</search><address>ad</address><hgroup>hg</hgroup><dfn>df</dfn><input type="hidden"><input type="checkbox" role="switch" aria-label="sw" checked><img alt="" title="tt" src="data:,"><img alt="" aria-label="al" src="data:,"><area href="#" alt="ar"><details open><summary>sm</summary></details><tr><td>loose</td></tr><div role="listitem" aria-level="3">li3</div><button disabled><span role="link">inner</span></button><fieldset disabled><legend><button>lb</button></legend><button>fb</button></fieldset><div aria-disabled="true"><button>ad</button></div><div aria-hidden="true"><button>ah</button></div><div style="display:none"><button>dn</button></div><div style="visibility:hidden"><button style="visibility:visible">vv</button></div><label>Lab <select><option>q1</select></label><label>Count <input type="number" value="5"> items</label><input type="checkbox" id="fl"><label for="fl">Flash <input value="3"> times</label><button aria-labelledby="x1 x1b">zz</button><b id="x1" style="display:none">hid <i>name</i></b><b id="x1b" aria-label="lab"></b><a href="#"><img alt="logo" src="data:,"> home</a><button><svg><title>icon</title></svg></button><button><i class="q"></i></button><style>.q::before{content:"\\2605" / "star"}</style><input type="text" title="tip" placeholder="ph"><input type="submit" title="st" value=""><textarea title="ta"></textarea><iframe title="fr"></iframe><div role="textbox" aria-label="tb" contenteditable>v</div><div role="heading">nolevel</div><div role="checkbox" aria-checked="mixed" aria-label="mx"></div><p aria-label="pl">p</p><div role="combobox" aria-expanded="true" aria-label="cb"></div><button aria-expanded="">ee</button><a href="#" aria-label="">empty label</a><div role="button">a<div>b</div><span>c</span> <span style="display:inline-block">d</span></div>`), out = {};
    for (const r of ['banner', 'contentinfo', 'complementary', 'region', 'listitem', 'list', 'cell', 'row', 'table', 'grid', 'gridcell', 'rowheader', 'columnheader', 'button', 'heading', 'presentation', 'none', 'listbox', 'group', 'time', 'deletion', 'insertion', 'subscript', 'superscript', 'mark', 'search', 'term', 'switch', 'checkbox', 'img', 'link', 'textbox', 'combobox', 'spinbutton', 'generic', 'iframe']) out[r] = await page.getByRole(r).evaluateAll(a => a.map(e => e.tagName + ' ' + (e.textContent.trim().slice(0, 12) || e.title || e.getAttribute('aria-label'))));
    const names = {}; for (const [r, n] of [['button', 'still'], ['button', 'lb'], ['button', 'vv'], ['combobox', 'Lab'], ['spinbutton', 'Count'], ['spinbutton', 'Count 5 items'], ['spinbutton', 'Count items'], ['checkbox', 'Flash 3 times'], ['button', 'hid name lab'], ['link', 'logo home'], ['button', 'icon'], ['button', 'star'], ['textbox', 'tip'], ['textbox', 'ph'], ['button', 'st'], ['button', 'Submit'], ['textbox', 'ta'], ['textbox', 'tb'], ['link', 'empty label'], ['button', 'a b c d'], ['button', 'ab c d'], ['link', 'ar'], ['img', 'tt'], ['listbox', 'sz'], ['switch', 'sw'], ['img', 'al'], ['gridcell', 'gc'], ['rowheader', 'rh']]) names[r + ' ' + n] = await page.getByRole(r, { name: n, exact: true }).count();
    return [out, names, await page.getByRole('button', { disabled: true }).allInnerTexts(), await page.getByRole('heading', { level: 2 }).count(), await page.getByRole('listitem', { level: 3 }).count(), await page.getByRole('button', { expanded: false }).count(), await page.getByRole('combobox', { expanded: true }).count(), await page.getByRole('checkbox', { checked: false }).count(), await page.getByRole('switch', { checked: true }).count()];
  },
  async 'test id under another name'({ lib, fresh }) { lib.selectors.setTestIdAttribute('data-qa'); const page = await fresh({}, '<p data-qa="z">z</p>'), n = await page.getByTestId('z').count(); lib.selectors.setTestIdAttribute('data-testid'); return [n, await page.getByTestId('z').count()] },
  async 'state of elements'({ fresh, fails }) {
    const page = await fresh({}, '<button id="on">a</button><button id="off" disabled>b</button><p id="none" style="display:none">c</p><p id="unseen" style="visibility:hidden">d</p><div id="zero"></div><p id="clear" style="opacity:0">e</p><input id="ro" readonly value="v"><input id="box" type="checkbox" checked><fieldset disabled><input id="fs"></fieldset><div style="display:contents" id="cont">t</div><div role="checkbox" aria-checked="true" id="ac">z</div><div contenteditable id="ed">ed</div><select id="sel"><option id="opt" value="7">seven</select><div aria-disabled="true"><button id="ad">x</button></div><details><summary>s</summary><p id="shut">in</p></details>');
    const out = {};
    for (const i of ['on', 'off', 'none', 'unseen', 'zero', 'clear', 'ro', 'box', 'fs', 'cont', 'ac', 'ed', 'sel', 'opt', 'ad', 'shut']) { const l = page.locator('#' + i), x = f => f().catch(e => steps(e.message).split('\n')[0]); out[i] = [await x(() => l.isVisible()), await x(() => l.isHidden()), await x(() => l.isEnabled()), await x(() => l.isDisabled()), await x(() => l.isEditable()), await x(() => l.isChecked()), await x(() => l.inputValue())] }
    return [out, await page.locator('#missing').isVisible(), await page.locator('#missing').isHidden(), await page.isVisible('#on'), await page.isEnabled('#off'), await page.isChecked('#box'), await page.isHidden('#zz'), await page.isDisabled('#off'), await page.isEditable('#ro'), steps(await fails(() => page.locator('#missing').isEnabled({ timeout: 80 }))), await (await page.$('#on')).isVisible(), await (await page.$('#off')).isEnabled(), await (await page.$('#box')).isChecked()];
  },
  async 'reading elements'({ fresh, fails }) {
    const page = await fresh({}, '<div id="d" title="T" style="position:absolute;left:10px;top:20px;width:50px;height:30px;border:1px solid"> Some <b>bold</b><i style="display:none">none</i>\n</div><input id="i" value="val"><textarea id="t">area</textarea><p id="e"></p><svg id="s"><text>svg</text></svg>'), d = page.locator('#d');
    return [await d.innerText(), await d.textContent(), await d.innerHTML(), await d.getAttribute('title'), await d.getAttribute('no'), await d.boundingBox(), await page.inputValue('#i'), await page.locator('#t').inputValue(), await page.innerText('#d'), await page.innerHTML('#e'), await page.getAttribute('#d', 'id'), await fails(() => page.innerText('#s')), await fails(() => page.inputValue('#d')), await page.locator('#s').textContent(), await d.evaluate((e, x) => e.id + x, 1), await page.locator('b').evaluateHandle(e => e.parentElement).then(String), await (await d.elementHandle()).getAttribute('id'), (await page.locator('b').elementHandles()).length, await (await page.$('#d')).boundingBox(), await page.locator('i').boundingBox(), await (await page.$('#d')).textContent(), await (await page.$('#d')).innerHTML(), await (await page.$('#i')).inputValue(), await page.locator('#e').innerText()];
  },
  async 'frames'({ fresh, base, fails }) {
    const page = await fresh(), log = []; page.on('frameattached', f => log.push('attached ' + f.name())); page.on('framedetached', f => log.push('detached ' + f.name()));
    await page.goto(base + '/frames'); const f = page.frame('inner'), l = page.frameLocator('#same');
    const out = [page.frames().map(f => f.url()), f.name(), f.url(), f.parentFrame() === page.mainFrame(), page.mainFrame().childFrames().length, f.page() === page, page.frame({ url: /deep/ }).url(), page.frame({ url: '**/inner' }) === f, page.frame({ name: 'zz' }), await f.evaluate(() => document.querySelector('h2').textContent), await f.title(), await l.locator('h2').innerText()];
    await l.getByRole('button', { name: 'Press' }).click(); await l.getByLabel('Word').fill('typed'); await l.frameLocator('#deep').getByText('Dig').click();
    out.push(await l.getByRole('button').first().innerText(), await f.inputValue('input'), await page.frame({ url: /deep/ }).innerText('button'), await (await (await page.$('#same')).contentFrame()).url(), await (await (await f.$('h2')).ownerFrame()).url(), await (await f.frameElement()).getAttribute('id'), await (await page.$('h1')).contentFrame(), await page.locator('#same').contentFrame().locator('h2').count(), steps(await fails(() => page.frameLocator('#zz').locator('p').click({ timeout: 100 }))), steps(await fails(() => page.frameLocator('h1').locator('p').click({ timeout: 100 }))), String(l.owner()), await f.locator('h2').boundingBox(), await f.content().then(c => c.length > 50), await f.waitForSelector('h2').then(h => h.innerText()), await fails(() => page.frameLocator('iframe').locator('h2').innerText().then(() => '')));
    await page.evaluate(() => document.querySelector('iframe').remove()); await wait(50);
    return [...out, f.isDetached(), page.frames().length, log, await fails(() => f.evaluate(() => 1))];
  },
  async 'functions of frames'({ fresh, base, picture, fails }) {
    const page = await fresh(), out = []; await page.goto(base + '/frames'); const f = page.frame('inner');
    await f.setContent('<p id="p">set</p><input id="i"><input id="c" type="checkbox"><select id="s"><option>1<option>2</select><div style="height:400px"></div><button id="b" onclick="this.textContent=1">b</button>'); await f.fill('#i', 'x'); await f.check('#c'); await f.selectOption('#s', '2'); await f.click('#b'); await f.type('#i', 'y'); await f.press('#i', 'z'); await f.hover('#p'); await f.focus('#c');
    out.push(await f.evaluate(() => [i.value, c.checked, s.value, b.textContent, document.activeElement.id]), await f.textContent('#p'), await f.isVisible('#p'), (await f.$$('input')).length, await f.$eval('#p', e => e.id), await f.waitForFunction(() => 3).then(h => h.jsonValue()), String(f.getByText('x')), await f.locator('#p').count(), await f.addScriptTag({ content: 'window.q = 1' }).then(() => f.evaluate(() => q)), await f.addStyleTag({ content: 'p { color: red }' }).then(h => h.evaluate(e => e.tagName)), await f.content().then(c => c.length > 50), steps(await fails(() => f.click('#none', { timeout: 60 }))), await fails(() => f.evaluate(() => { throw new Error('in frame') })), await f.evaluateHandle(() => [1]).then(String));
    picture('b.png', await f.locator('#b').screenshot()); const r = await f.goto(base + '/two'); out.push(r.status(), r.frame() === f, f.url(), page.url()); await Promise.all([f.waitForURL('**/'), f.click('a')]); await f.waitForLoadState('networkidle'); out.push(f.url(), await f.title(), await page.frameLocator('iframe').first().locator('h1').innerText(), await page.frameLocator('iframe').last().owner().count(), await page.frameLocator('iframe').nth(0).getByText('two', { exact: true }).count()); return out;
  },
  async 'frames of other sites'({ fresh, base, picture }) {
    const page = await fresh(); await page.goto(base + '/across'); const l = page.frameLocator('#far');
    await l.getByRole('button', { name: 'Press' }).click(); await l.getByLabel('Word').click(); await page.keyboard.type('hi'); await l.frameLocator('#deep').getByText('Dig').click();
    const f = page.frame('far'), box = await l.locator('h2').boundingBox();
    const out = [page.frames().map(f => f.url()), await l.getByRole('button').first().innerText(), await l.getByLabel('Word').inputValue(), await f.evaluate(() => [location.host, document.querySelector('#deep').contentDocument.querySelector('button').textContent]), box, f.parentFrame() === page.mainFrame(), await f.title(), await (await f.frameElement()).getAttribute('id'), await (await page.$('#far')).contentFrame().then(x => x === f), await (await l.locator('h2').elementHandle()).ownerFrame().then(x => x === f)];
    await f.locator('input').evaluate(e => e.blur());
    picture('page.png', await page.screenshot()); picture('part.png', await l.locator('button').first().screenshot());
    await page.evaluate(u => { document.querySelector('#far').src = u }, base + '/two'); await l.locator('h1').waitFor(); out.push(f.url(), await f.innerText('h1'), await page.frameLocator('#far').locator('h1').innerText(), page.frames().length);
    await page.evaluate(u => { document.querySelector('#far').src = u }, page.url().replace('127.0.0.1', 'localhost').replace('/across', '/deep')); await l.locator('b').waitFor(); out.push(f.url(), await l.locator('b').innerText());
    return out;
  },

  // ---- Acting
  async 'click'({ fresh }) {
    const page = await fresh({}, LISTEN + `<button id="b" style="${BOX}">B</button>`), out = [];
    for (const o of [{}, { button: 'right' }, { button: 'middle' }, { clickCount: 2 }, { modifiers: ['Shift', 'Alt'] }, { modifiers: ['ControlOrMeta'] }, { delay: 30 }]) { await page.locator('#b').click(o); out.push(await saw(page)) }
    await page.dblclick('#b'); out.push(await saw(page)); await page.locator('#b').dblclick(); out.push(await saw(page)); await (await page.$('#b')).click(); out.push(await saw(page)); await page.locator('#b').click({ trial: true }); out.push(await saw(page));
    await page.evaluate(() => { b.onclick = e => { window.at = [e.clientX, e.clientY, e.offsetX, e.offsetY, e.screenX, e.screenY] } }); await page.click('#b'); out.push(await page.evaluate(() => at)); await page.click('#b', { position: { x: 5, y: 6 } }); out.push(await page.evaluate(() => at));
    return out;
  },
  async 'click in steps'({ fresh }) { const page = await fresh({}, `<button id="b" style="${BOX}">B</button><script>window.n = 0; addEventListener('mousemove', () => n++)</script>`); await page.locator('#b').click({ steps: 5 }); return page.evaluate(() => n) },
  async 'covered in other ways'({ fresh, base, fails }) {
    const page = await fresh({}, `<div style="position:relative;height:60px"><input type="checkbox" id="c" style="position:absolute;left:0;top:0"><label for="c" id="l" style="position:absolute;inset:0;background:#eee">over</label></div><div style="position:relative;height:40px"><div id="under" style="height:40px">u</div><div style="position:absolute;inset:0"><b><i>deep</i> lid</b></div></div><button id="p" style="pointer-events:none">p</button><div style="overflow:hidden;width:50px;height:20px"><button id="cut" style="margin-left:200px">cut</button></div><a href="#x" id="multi" style="display:inline-block;width:60px">two lines here</a><div style="height:100px;position:sticky;top:0;background:#ccc" id="sticky">s</div><div style="height:1500px"></div><button id="low" onclick="window.low = 1">low</button><div style="height:1500px"></div><details><summary id="sum">s</summary><button id="inside">i</button></details>`), o = { timeout: 200 }, out = {};
    for (const s of ['#c', '#under', '#p', '#cut', '#multi', '#low', '#inside', '#sum']) out[s] = steps(await fails(() => page.click(s, o)));
    await page.goto(base + '/frames'); await page.evaluate(() => { const d = document.createElement('div'); d.id = 'glass'; d.style.cssText = 'position:fixed;inset:0'; document.body.append(d) }); out.frame = steps(await fails(() => page.frameLocator('#same').getByRole('button').click(o))); return out;
  },
  async 'click waits'({ fresh }) {
    const page = await fresh({}, `<button id="b" disabled style="${BOX};display:none">B</button><div id="cover" style="position:fixed;inset:0;background:#0001"></div>`);
    await page.evaluate(() => { b.onclick = () => { window.when = [b.disabled, b.style.display, !!document.querySelector('#cover')] }; setTimeout(() => { b.style.display = 'block' }, 80); setTimeout(() => { b.disabled = false }, 160); setTimeout(() => { cover.remove() }, 260) });
    await page.click('#b'); return page.evaluate(() => when);
  },
  async 'click on what moves'({ fresh }) {
    const page = await fresh({}, `<style>@keyframes m { from { left: 0 } to { left: 500px } } #b { position: absolute; top: 20px; left: 500px; animation: m .5s linear }</style><button id="b">B</button>`);
    await page.evaluate(() => { b.onclick = () => { window.x = b.getBoundingClientRect().left } }); await page.click('#b'); return page.evaluate(() => x);
  },
  async 'click scrolls'({ fresh }) {
    const page = await fresh({}, '<div style="height:3000px"></div><div id="box" style="height:100px;overflow:auto"><div style="height:900px"></div><button id="b" onclick="window.done=1">B</button><div style="height:900px"></div></div><div style="height:2000px"></div>');
    await page.click('#b'); return page.evaluate(() => [window.done, scrollY > 1000, box.scrollTop > 700]);
  },
  async 'click errors'({ fresh, fails }) {
    const page = await fresh({}, `<button id="hid" style="display:none">h</button><button id="off" disabled>o</button><button id="cov" style="${BOX}">c</button><div id="lid" class="top" style="${BOX}"><i>lid</i></div><button id="far" style="position:fixed;left:-500px;top:0">f</button><button id="moving">m</button><p>1</p><p>2</p>`), o = { timeout: 250 };
    await page.evaluate(() => { let n = 0; const f = () => { moving.style.marginLeft = (n++ % 200) + 'px'; requestAnimationFrame(f) }; f() });
    const out = {};
    for (const s of ['#none', '#hid', '#off', '#cov', '#far', '#moving']) out[s] = steps(await fails(() => page.locator(s).click(o)));
    out.page = steps(await fails(() => page.click('#none', o))); out.handle = steps(await fails(async () => (await page.$('#hid')).click(o))); out.forced = steps(await fails(() => page.locator('#hid').click({ ...o, force: true }))); out.covForced = await page.locator('#cov').click({ ...o, force: true }).then(() => 'ok'); out.zero = steps(await fails(() => page.locator('#cov').click({ ...o, button: 'odd' }))); out.gone = steps(await fails(async () => { const h = await page.$('#hid'); await page.evaluate(() => hid.remove()); await h.click(o) }));
    out.role = steps(await fails(() => page.getByRole('button', { name: 'zz' }).click(o))); out.fill = steps(await fails(() => page.locator('#off').fill('x', o))); out.hover = steps(await fails(() => page.locator('#cov').hover(o)));
    return out;
  },
  async 'click through a label'({ fresh }) { const page = await fresh({}, '<label id="l">Text <input type="checkbox" id="c" style="position:absolute;opacity:0;pointer-events:none"></label><button id="b"><span id="s" style="display:block">in</span></button>'); await page.evaluate(() => { b.onclick = () => { window.b1 = 1 } }); await page.click('#l'); await page.click('#b'); return [await page.isChecked('#c'), await page.evaluate(() => b1)] },
  async 'fill'({ fresh, fails }) {
    const page = await fresh({}, LISTEN + '<input id="i" value="old"><textarea id="t"></textarea><div id="e" contenteditable>x</div><input id="n" type="number"><input id="d" type="date"><input id="c" type="color"><input id="r" type="range"><input id="ro" readonly><input id="cb" type="checkbox"><p id="p">p</p><label id="l">L <input id="in"></label><select id="s"><option>1</select><input type="time" id="ti"><input id="m" maxlength="3">'), out = [];
    await page.fill('#i', 'new'); out.push(await page.inputValue('#i'), await saw(page)); await page.locator('#t').fill('a\nb'); out.push(await page.inputValue('#t')); await page.fill('#e', 'edited'); out.push(await page.innerText('#e')); await page.fill('#n', '42'); await page.fill('#d', '2020-02-03'); await page.fill('#c', '#aabbcc'); await page.fill('#r', '30'); await page.fill('#ti', '10:20'); await page.fill('#l', 'lab'); await page.fill('#m', 'abcdef');
    out.push(await page.evaluate(() => [n.value, d.value, c.value, r.value, ti.value, document.querySelector('#in').value, m.value])); await page.locator('#i').clear(); out.push(await page.inputValue('#i')); await (await page.$('#i')).fill('h'); out.push(await page.inputValue('#i'));
    for (const [s, v] of [['#n', 'abc'], ['#d', 'bad'], ['#ro', 'x'], ['#cb', 'x'], ['#p', 'x'], ['#s', 'x']]) out.push(steps(await fails(() => page.fill(s, v, { timeout: 150 }))));
    out.push(await fails(() => page.fill('#i', 5)), await fails(() => page.fill('#i')));
    return out;
  },
  async 'keys'({ fresh, fails }) {
    const page = await fresh({}, LISTEN + '<input id="i"><textarea id="t"></textarea>'), out = [];
    await page.focus('#i'); await saw(page);
    for (const k of ['a', 'A', 'Shift+a', 'Enter', 'Escape', 'ArrowLeft', 'F1', 'Backspace', 'Control+k', 'Meta+Shift+x', 'Alt+b', 'Space', '+', 'Shift++', 'Digit1', 'KeyA', 'Shift+KeyA', 'Numpad1', 'PageDown', 'Home', 'Delete', ';', ':', 'ControlOrMeta+z', 'CapsLock', 'Insert', 'ContextMenu', '\n', 'ShiftLeft', 'NumpadEnter', 'Meta']) { await page.keyboard.press(k); out.push([k, await saw(page)]) }
    await page.fill('#i', ''); await saw(page); await page.keyboard.type('Hi ü€!'); out.push(await saw(page), await page.inputValue('#i')); await page.keyboard.insertText('ins日'); out.push(await saw(page), await page.inputValue('#i'));
    await page.keyboard.down('Shift'); await page.keyboard.down('b'); await page.keyboard.down('b'); await page.keyboard.up('b'); await page.keyboard.up('Shift'); out.push(await saw(page)); await page.locator('#t').pressSequentially('ab\nc', { delay: 5 }); out.push(await page.inputValue('#t')); await page.type('#t', 'z'); await page.locator('#t').press('Enter'); await page.press('#t', 'q'); out.push(await page.inputValue('#t')); await page.locator('#t').type('w'); await (await page.$('#t')).type('v'); await (await page.$('#t')).press('u'); out.push(await page.inputValue('#t'), await fails(() => page.keyboard.press('Nope')), await fails(() => page.keyboard.press('é')), await fails(() => page.keyboard.down('Shift+a')), await fails(() => page.press('#t', 'Bad+a')));
    return out;
  },
  async 'typing where text is'({ fresh }) { const page = await fresh({}, '<input id="i" value="abc"><textarea id="t">abc</textarea><div id="e" contenteditable>abc</div><input id="n" type="number" value="12"><button>x</button>'), out = []; for (const s of ['#i', '#t', '#e', '#n']) { await page.type(s, '1'); await page.press(s, '2'); await page.focus('button'); await page.locator(s).pressSequentially('3'); await page.focus('button'); await page.locator(s).press('End'); await page.keyboard.type('4'); out.push(await page.evaluate(s => { const e = document.querySelector(s); return e.value ?? e.textContent }, s)) } return out },
  async 'editing keys'({ fresh }) {
    const page = await fresh({}, '<input id="i" value="one two three"><textarea id="t">l1\nl2\nl3</textarea>'), out = []; const at = () => page.evaluate(() => { const e = document.activeElement; return [e.value, e.selectionStart, e.selectionEnd] });
    await page.focus('#i');
    for (const k of ['End', 'Alt+ArrowLeft', 'Shift+Alt+ArrowLeft', 'Backspace', 'Meta+ArrowLeft', 'Shift+ArrowRight', 'Delete', 'Meta+a', 'x', 'Meta+z', 'Home', 'Shift+End', 'Alt+Backspace', 'Tab']) { await page.keyboard.press(k); out.push([k, ...await at()]) }
    for (const k of ['ArrowDown', 'End', 'Enter', 'ArrowUp', 'Shift+ArrowUp', 'Meta+ArrowDown', 'Meta+Shift+ArrowUp', 'Control+a', 'Shift+Tab']) { await page.keyboard.press(k); out.push([k, ...await at()]) }
    return out;
  },
  async 'Enter sends a form'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/two'); await page.setContent('<form action="/echo"><input name="q"></form>'); await page.fill('input', 'x'); await page.press('input', 'Enter'); await page.waitForURL('**/echo?*'); return page.url() },
  async 'mouse'({ fresh }) {
    const page = await fresh({}, `<div id="a" style="width:400px;height:300px;background:#eee"></div><div style="height:2000px"></div><script>window.log = []; for (const n of ['mousemove','mousedown','mouseup','click','dblclick','wheel']) a.addEventListener(n, e => log.push([n, e.clientX, e.clientY, e.button, e.buttons, e.detail, e.deltaX ?? null, e.deltaY ?? null].join(' ')))</script>`), out = [];
    const log = () => page.evaluate(() => window.log.splice(0));
    await page.mouse.move(20, 20); await page.mouse.move(50, 50, { steps: 3 }); out.push(await log()); await page.mouse.down(); await page.mouse.move(60, 70); await page.mouse.up(); out.push(await log()); await page.mouse.click(100, 100); await page.mouse.click(100, 100, { button: 'right' }); await page.mouse.dblclick(120, 100); out.push(await log()); await page.mouse.down({ button: 'middle' }); await page.mouse.up({ button: 'middle' }); await page.mouse.wheel(0, 120); await wait(300); out.push(await log(), await page.evaluate(() => scrollY));
    return out;
  },
  async 'hover, focus, blur'({ fresh }) {
    const page = await fresh({}, `<style>#h:hover { color: rgb(1, 2, 3) }</style><p id="h" style="width:100px">h</p><input id="i"><input id="j">`); await page.hover('#h'); const a = await page.evaluate(() => getComputedStyle(h).color); await page.locator('#i').hover(); const b = await page.evaluate(() => getComputedStyle(h).color); await page.locator('#i').focus(); const c = await page.evaluate(() => document.activeElement.id); await page.locator('#i').blur(); const d = await page.evaluate(() => document.activeElement.tagName); await (await page.$('#j')).focus(); await (await page.$('#h')).hover(); return [a, b, c, d, await page.evaluate(() => [document.activeElement.id, getComputedStyle(h).color])];
  },
  async 'check'({ fresh, fails }) {
    const page = await fresh({}, LISTEN + '<input type="checkbox" id="c"><label for="c2">two</label><input type="checkbox" id="c2" checked><input type="radio" name="r" id="r1"><input type="radio" name="r" id="r2" checked><div role="checkbox" id="d" aria-checked="false" onclick="this.setAttribute(\'aria-checked\', true)">d</div><input type="checkbox" id="stuck" onclick="return false"><p id="p">p</p>'), out = [];
    await page.check('#c'); out.push(await page.isChecked('#c'), await saw(page)); await page.check('#c'); out.push(await saw(page)); await page.uncheck('#c'); await page.locator('#c2').uncheck(); await page.locator('#r1').check(); await page.locator('#d').check(); await page.locator('#c').setChecked(true); await page.setChecked('#c2', true); out.push(await page.evaluate(() => [c.checked, c2.checked, r1.checked, r2.checked, d.getAttribute('aria-checked')])); await (await page.$('#c')).uncheck(); await (await page.$('#c')).check(); await (await page.$('#c')).setChecked(false); out.push(await page.isChecked('#c'));
    for (const f of [() => page.uncheck('#r1'), () => page.check('#stuck', { timeout: 300 }), () => page.check('#p', { timeout: 300 }), () => page.locator('#c').check({ trial: true }).then(() => page.isChecked('#c'))]) out.push(steps(await fails(f)));
    return out;
  },
  async 'selectOption'({ fresh, fails }) {
    const page = await fresh({}, LISTEN + '<select id="s"><option value="1">One<option value="2">Two<option value="3" disabled>Three<option>Four  words</select><select id="m" multiple><option value="a">A<option value="b">B<option value="c">C</select><p id="p">x</p><label id="l">Lab<select id="x"><option>q<option>w</select></label>'), out = [], s = page.locator('#s');
    out.push(await s.selectOption('2'), await saw(page), await s.selectOption({ label: 'One' }), await s.selectOption({ index: 1 }), await s.selectOption('Four  words'), await s.selectOption({ value: '1' }), await page.selectOption('#m', ['a', 'c']), await page.evaluate(() => [...m.selectedOptions].map(o => o.value)), await page.selectOption('#m', []), await page.evaluate(() => m.selectedOptions.length), await page.selectOption('#s', await page.$('#s option:nth-child(2)')), await page.locator('#m').selectOption([{ label: 'B' }, { index: 0 }]), await page.selectOption('#l', 'w'), await (await page.$('#s')).selectOption('1'), await page.selectOption('#s', 'One'));
    for (const f of [() => s.selectOption('zz', { timeout: 150 }), () => page.selectOption('#p', 'x', { timeout: 150 }), () => s.selectOption('3', { timeout: 150 }), () => page.selectOption('#s', ['1', '2'])]) out.push(steps(await fails(f)));
    return out;
  },
  async 'other actions'({ fresh, fails }) {
    const page = await fresh({}, LISTEN + '<div style="height:2000px"></div><p id="p">text here</p><input id="i" value="abc"><button id="b">b</button>'), out = [];
    await page.locator('#p').scrollIntoViewIfNeeded(); out.push(await page.evaluate(() => scrollY > 500)); await page.locator('#p').selectText(); out.push(await page.evaluate(() => String(getSelection()))); await page.locator('#i').selectText(); out.push(await page.evaluate(() => [i.selectionStart, i.selectionEnd]));
    await saw(page); await page.locator('#b').dispatchEvent('click', { detail: 3 }); await page.dispatchEvent('#b', 'odd', { x: 1 }); out.push(await saw(page)); await (await page.$('#b')).dispatchEvent('click'); await (await page.$('#p')).selectText(); await (await page.$('#p')).scrollIntoViewIfNeeded(); await page.locator('#b').waitFor(); await page.locator('#zz').waitFor({ state: 'detached' }); await (await page.$('#b')).waitForElementState('visible'); out.push(steps(await fails(() => page.locator('#zz').waitFor({ timeout: 80 }))), steps(await fails(async () => (await page.$('#b')).waitForElementState('hidden', { timeout: 80 }))), await fails(() => page.locator('#b').waitFor({ state: 'x' })));
    return out;
  },
  async 'drag'({ fresh }) {
    const page = await fresh({}, `<div id="a" draggable="true" style="width:60px;height:40px;background:red">a</div><div id="z" style="margin-top:50px;width:200px;height:100px;background:#ddd">z</div><script>window.log = []; for (const n of ['dragstart','dragenter','dragover','drop','dragend']) document.addEventListener(n, e => { if (log.at(-1) !== n) log.push(n); if (n === 'dragstart') e.dataTransfer.setData('text/plain', 'cargo'); if (n === 'dragover' || n === 'drop') e.preventDefault(); if (n === 'drop') { z.append(e.dataTransfer.getData('text/plain')); z.append(a) } })</script>`);
    await page.locator('#a').dragTo(page.locator('#z')); const one = [await page.innerText('#z'), await page.evaluate(() => log.splice(0))]; await page.dragAndDrop('#a', '#z', { sourcePosition: { x: 5, y: 6 }, targetPosition: { x: 10, y: 90 } }); return [one, await page.innerText('#z'), await page.evaluate(() => log)];
  },
  async 'uploads'({ fresh, base, room, fails }) {
    const page = await fresh(); await page.goto(base + '/form'); await page.evaluate(() => { window.told = []; for (const n of ['input', 'change']) addEventListener(n, e => told.push(n + ' ' + e.target.id + ' ' + e.target.files.length + ' ' + e.isTrusted), true) }); const f = join(room, 'up.txt'), g = join(room, 'b.json'); writeFileSync(f, 'one file'); writeFileSync(g, '{}');
    await page.setInputFiles('#one', f); await wait(50); await page.locator('#many').setInputFiles([f, g]); await wait(50); await page.locator('#many').setInputFiles({ name: 'mem.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b') }); await wait(100); const out = [await page.locator('li').allInnerTexts(), await page.evaluate(() => told)];
    await page.locator('#one').setInputFiles([]); out.push(await page.evaluate(() => one.files.length)); await (await page.$('#one')).setInputFiles(f); out.push(await page.evaluate(() => one.files.length));
    const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('#many')]); out.push(c.isMultiple(), String(c.element()), c.page() === page); await c.setFiles(g); out.push(await page.evaluate(() => many.files[0].name));
    out.push(await fails(() => page.setInputFiles('#one', [f, g])), await fails(() => page.setInputFiles('ul', f)), (await fails(() => page.setInputFiles('#one', join(room, 'none')))).split('\n')[0]);
    await page.evaluate(() => document.querySelector('form').submit()); await page.waitForURL('**/echo'); return [...out, (await page.innerText('body')).includes('one file')];
  },
  async 'touch'({ fresh, fails }) { const page = await fresh({ hasTouch: true }, LISTEN + `<button id="b" style="${BOX}">B</button>`); await page.tap('#b'); const a = await saw(page); await page.locator('#b').tap(); await page.touchscreen.tap(30, 30); const plain = await fresh({}, '<p>x</p>'); return [a, await saw(page), await fails(() => plain.tap('p')), await fails(() => plain.touchscreen.tap(1, 1))] },

  // ---- Pictures and paper
  async 'screenshots'({ fresh, base, picture, room }) {
    const page = await fresh({ viewport: { width: 500, height: 400 } }, `<style>body { font: 20px sans-serif; background: linear-gradient(#fff, #9cf) } @keyframes s { to { transform: rotate(360deg) } } #spin { animation: s 1s infinite linear; width: 50px; height: 50px; background: red } #fade { transition: opacity 5s; opacity: 1 } #fade.x { opacity: .2 }</style><h1>Title</h1><p>Text with letters</p><div id="spin"></div><div id="fade">fade</div><input id="i" value="caret"><div style="height:900px"></div><button id="low" style="border-radius:9px">Low button</button><div style="width:900px;height:10px;background:green"></div>`);
    await page.focus('#i'); await page.evaluate(() => { fade.className = 'x' }); const o = { animations: 'disabled' };
    picture('plain.png', await page.screenshot(o)); picture('full.png', await page.screenshot({ ...o, fullPage: true })); picture('clip.png', await page.screenshot({ ...o, clip: { x: 10.4, y: 20, width: 111.7, height: 77 } })); picture('clip-far.png', await page.screenshot({ ...o, fullPage: true, clip: { x: 5, y: 900, width: 300, height: 200 } })); picture('low.png', await page.locator('#low').screenshot(o)); picture('handle.png', await (await page.$('h1')).screenshot(o)); picture('q.jpeg', await page.screenshot({ ...o, type: 'jpeg', quality: 50 })); picture('q0.jpeg', await page.screenshot({ ...o, type: 'jpeg' })); picture('styled.png', await page.screenshot({ ...o, style: 'h1 { color: red }' })); picture('masked.png', await page.screenshot({ ...o, mask: [page.locator('h1'), page.locator('input')] })); picture('maskcolor.png', await page.screenshot({ ...o, mask: [page.locator('h1')], maskColor: '#00ff00' })); picture('caret.png', await page.screenshot({ ...o, caret: 'hide' }));
    const b = await page.screenshot({ ...o, path: join(room, 'deep/er/shot.jpg') }); return [readFileSync(join(room, 'deep/er/shot.jpg')).equals(b), b[0] === 0xff, Buffer.isBuffer(b), await page.evaluate(() => [scrollX, scrollY, innerWidth, innerHeight, document.activeElement.id])];
  },
  async 'screenshots, clear and scaled'({ fresh, picture }) {
    const page = await fresh({ viewport: { width: 300, height: 200 }, deviceScaleFactor: 2 }, '<style>body { margin: 0; background: transparent } p { background: #0a08; width: 100.5px }</style><p>half</p><div style="height:400px">x</div>');
    picture('clear.png', await page.screenshot({ omitBackground: true })); picture('css.png', await page.screenshot({ scale: 'css' })); picture('device.png', await page.screenshot({ scale: 'device' })); picture('full.png', await page.screenshot({ fullPage: true })); picture('part.png', await page.locator('p').screenshot()); picture('after.png', await page.screenshot()); return page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]);
  },
  async 'screenshot of a phone'({ fresh, devices, picture, base }) { const { defaultBrowserType, ...d } = devices['Pixel 7'], page = await fresh(d); await page.goto(base + '/two'); await page.setContent('<meta name="viewport" content="width=device-width"><h1>Phone</h1><div style="height:1500px;background:linear-gradient(red,blue)"></div>'); picture('view.png', await page.screenshot()); picture('full.png', await page.screenshot({ fullPage: true })); return page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio, 'ontouchstart' in window, navigator.maxTouchPoints, matchMedia('(pointer: coarse)').matches, matchMedia('(hover: hover)').matches, screen.width, screen.height, navigator.userAgent.includes('Mobile'), navigator.platform, screen.orientation.type]) },
  async 'a phone shows a page made for screens'({ fresh, devices, picture }) {
    const { defaultBrowserType, ...d } = devices['Pixel 7'], page = await fresh(d, '<body style="margin:0"><div style="width:980px;height:3000px;background:linear-gradient(90deg,red,blue)"></div><button id="b" style="position:absolute;left:800px;top:1500px;width:150px;height:80px" onclick="this.textContent=event.clientX">b</button><button id="low" style="position:absolute;left:10px;top:2700px" onclick="this.textContent=1">low</button>');
    picture('view.png', await page.screenshot()); picture('clip.png', await page.screenshot({ clip: { x: 10, y: 20, width: 100, height: 90 } })); await page.click('#b'); await page.tap('#low'); picture('low.png', await page.screenshot()); picture('b.png', await page.locator('#b').screenshot()); picture('full.png', await page.screenshot({ fullPage: true, scale: 'css' })); return [await page.innerText('#b'), await page.innerText('#low'), await page.locator('#b').boundingBox(), await page.evaluate(() => [innerWidth, innerHeight, visualViewport.scale, scrollY])];
  },
  async 'screenshot errors'({ fresh, fails }) { const page = await fresh({}, '<p style="display:none">x</p><b></b>'); return [await fails(() => page.screenshot({ type: 'gif' })), await fails(() => page.screenshot({ quality: 10 })), await fails(() => page.screenshot({ type: 'jpeg', quality: 200 })), await fails(() => page.screenshot({ clip: { x: 0, y: 0, width: 0, height: 5 } })), await fails(() => page.screenshot({ clip: { x: 5000, y: 0, width: 10, height: 5 } })), await fails(() => page.screenshot({ path: 'x.bmp' })), steps(await fails(() => page.locator('p').screenshot({ timeout: 150 }))).replace(/[\d.]+ms/, 'Nms'), steps(await fails(() => page.locator('#no').screenshot({ timeout: 100 })))] },
  async 'pdf'({ fresh, picture, room, fails, base }) {
    const page = await fresh({}, '<style>@page { size: 300px 400px; margin: 10px } body { background: #fea } h1 { page-break-after: always }</style><h1>One</h1><h2>Two</h2><p>text</p>'); const n = b => [b.subarray(0, 5).toString(), (b.toString('latin1').match(/\/Type ?\/Page\b/g) ?? []).length, (b.toString('latin1').match(/\/MediaBox ?\[[^\]]*\]/) ?? [])[0]], out = [];
    for (const [i, o] of [{}, { format: 'A4', printBackground: true }, { format: 'letter', landscape: true }, { width: '5in', height: 300, margin: { top: '1cm', left: '10mm', right: 5, bottom: '20px' } }, { preferCSSPageSize: true }, { pageRanges: '2' }, { scale: 0.5 }, { displayHeaderFooter: true, headerTemplate: '<b style="font-size:10px">H</b>', footerTemplate: '<span class="pageNumber" style="font-size:9px"></span>', margin: { top: '50px', bottom: '50px' } }, { tagged: true, outline: true }].entries()) { const b = await page.pdf(o); picture(`${i}.pdf`, b); out.push(n(b)) }
    const b = await page.pdf({ path: join(room, 'p/q.pdf') }); out.push(readFileSync(join(room, 'p/q.pdf')).equals(b));
    return [...out, await fails(() => page.pdf({ format: 'odd' })), await fails(() => page.pdf({ width: '5zz' })), await fails(() => page.pdf({ scale: 9 })), await fails(() => page.pdf({ pageRanges: '99' }))];
  },

  // ---- Settings of a context
  async 'settings'({ fresh, base }) {
    const page = await fresh({ viewport: { width: 640, height: 480 }, deviceScaleFactor: 1.5, userAgent: 'Own/1.0', locale: 'de-DE', timezoneId: 'Asia/Tokyo', colorScheme: 'dark', reducedMotion: 'reduce', forcedColors: 'active', contrast: 'more', extraHTTPHeaders: { 'X-Own': 'yes' }, screen: { width: 1000, height: 900 } });
    const h = (await (await page.goto(base + '/echo')).json()).headers;
    return [h['user-agent'], h['accept-language'], h['x-own'], await page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight, screen.width, screen.height, devicePixelRatio, navigator.userAgent, navigator.language, navigator.languages, new Date(0).toString(), (1234.5).toLocaleString(), ...['(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)', '(forced-colors: active)', '(prefers-contrast: more)'].map(q => matchMedia(q).matches)])];
  },
  async 'no settings'({ fresh, base }) {
    const page = await fresh(), h = (await (await page.goto(base + '/echo')).json()).headers; delete h.host;
    return [h, page.viewportSize(), await page.evaluate(async () => [innerWidth, innerHeight, outerWidth, outerHeight, screen.width, screen.height, devicePixelRatio, navigator.language, navigator.languages, navigator.webdriver, navigator.maxTouchPoints, 'ontouchstart' in window, navigator.plugins.length, navigator.onLine, document.hasFocus(), document.visibilityState, matchMedia('(prefers-color-scheme: light)').matches, matchMedia('(hover: hover)').matches, matchMedia('(pointer: fine)').matches, Notification.permission, (await navigator.permissions.query({ name: 'geolocation' })).state, (await navigator.permissions.query({ name: 'notifications' })).state, typeof window.chrome, navigator.userAgent, screen.colorDepth, window.screenX, navigator.userAgentData?.brands.map(b => b.brand).sort(), navigator.serviceWorker ? 1 : 0])];
  },
  async 'mistakes in settings'({ browser, fails, lib }) { const f = o => fails(() => browser.newContext(o).then(c => c.newPage())); return [await f({ locale: 'zz-!!' }), await f({ timezoneId: 'Nowhere' }), await f({ viewport: null, deviceScaleFactor: 2 }), await f({ viewport: null, isMobile: true }), await f({ geolocation: { latitude: 100, longitude: 0 } }), await f({ permissions: ['odd'] }), await f({ colorScheme: 'odd' }), await f({ viewport: { width: 'a', height: 1 } }), await fails(() => browser.newContext({ navigationTimeout: 3, actionTimeout: 2, storageState: null }).then(() => 'fine'))] },
  async 'viewport'({ fresh }) { const page = await fresh({ viewport: null }), v = page.viewportSize(); await page.setViewportSize({ width: 333, height: 222 }); const a = [page.viewportSize(), await page.evaluate(() => [innerWidth, innerHeight])]; const p = await fresh({ viewport: { width: 400, height: 300 } }); await p.setViewportSize({ width: 700, height: 200 }); return [v, a, await p.evaluate(() => [innerWidth, innerHeight, screen.width])] },
  async 'emulateMedia'({ fresh }) { const page = await fresh({ colorScheme: 'dark' }), q = () => page.evaluate(() => ['print', '(prefers-color-scheme: dark)', '(prefers-color-scheme: light)', '(prefers-reduced-motion: reduce)', '(forced-colors: active)', '(prefers-contrast: more)'].map(q => matchMedia(q).matches)), out = [await q()]; for (const o of [{ media: 'print' }, { colorScheme: 'light' }, { reducedMotion: 'reduce', forcedColors: 'active', contrast: 'more' }, { media: null, colorScheme: null, reducedMotion: null, forcedColors: null, contrast: null }, { colorScheme: 'no-preference' }, {}]) { await page.emulateMedia(o); out.push(await q()) } return out },
  async 'geolocation and permissions'({ fresh, base, fails }) {
    const page = await fresh({ geolocation: { latitude: 10, longitude: 20 }, permissions: ['geolocation'] }); await page.goto(base + '/'); const at = () => page.evaluate(() => new Promise(r => navigator.geolocation.getCurrentPosition(p => r([p.coords.latitude, p.coords.longitude, p.coords.accuracy]), e => r(e.message), { timeout: 1000 }))), q = n => page.evaluate(n => navigator.permissions.query({ name: n }).then(s => s.state), n), c = page.context();
    const out = [await at()]; await c.setGeolocation({ latitude: 1, longitude: 2, accuracy: 3 }); out.push(await at()); await c.setGeolocation(null); out.push(await at()); await c.clearPermissions(); out.push(await q('geolocation')); await c.grantPermissions(['notifications', 'clipboard-read'], { origin: base }); out.push(await q('notifications'), await q('clipboard-read'), await q('geolocation'), await fails(() => c.grantPermissions(['odd'])), await fails(() => c.setGeolocation({ latitude: 1, longitude: 999 }))); return out;
  },
  async 'offline'({ fresh, base, fails }) { const page = await fresh({ offline: true }), a = await fails(() => page.goto(base + '/')); await page.context().setOffline(false); const r = await page.goto(base + '/'); await page.context().setOffline(true); return [a, r.status(), await page.evaluate(() => [navigator.onLine]), await page.evaluate(() => fetch('/').then(() => 'came', e => e.message))] },
  async 'extra headers'({ fresh, base, fails }) { const page = await fresh({ extraHTTPHeaders: { one: '1', two: '2' } }); await page.setExtraHTTPHeaders({ two: '22', three: '3' }); const h = (await (await page.goto(base + '/echo')).json()).headers; await page.context().setExtraHTTPHeaders({ four: '4' }); const g = (await (await page.goto(base + '/echo')).json()).headers; return [h.one, h.two, h.three, g.one ?? null, g.two, g.three, g.four, await fails(() => page.setExtraHTTPHeaders({ a: 1 }))] },
  async 'sign-in at the server'({ fresh, base, fails }) { const page = await fresh({ httpCredentials: { username: 'me', password: 'secret' } }), a = (await page.goto(base + '/locked')).status(), b = await fresh({ httpCredentials: { username: 'me', password: 'no' } }).then(p => fails(() => p.goto(base + '/locked'))), c = await fresh().then(p => fails(() => p.goto(base + '/locked'))); return [a, await page.innerText('h1'), b, c] },
  async 'service workers off'({ fresh, base }) { const page = await fresh({ serviceWorkers: 'block' }); await page.goto(base + '/worker'); await wait(300); return page.title() },
  async 'contexts apart'({ browser, base, fresh }) {
    const a = await fresh(), b = await (await browser.newContext()).newPage(); await a.goto(base + '/sign-in'); await a.evaluate(() => { localStorage.k = 'v' }); await b.goto(base + '/echo'); return [await b.evaluate(() => [document.cookie, localStorage.k ?? null]), (await a.context().cookies()).length, (await b.context().cookies()).length];
  },
  async 'cookies'({ fresh, base, other, fails }) {
    const page = await fresh(), c = page.context(); await page.goto(base + '/sign-in'); const now = Date.now() / 1000, plain = l => l.map(k => ({ ...k, expires: k.expires < 0 ? -1 : Math.round((k.expires - now) / 60) })), out = [plain(await c.cookies())];
    await c.addCookies([{ name: 'own', value: 'x', url: base + '/sub' }, { name: 'dom', value: 'y', domain: '127.0.0.1', path: '/', expires: Math.round(now) + 600, httpOnly: true, secure: false, sameSite: 'Strict' }]); out.push(plain(await c.cookies(base)), plain(await c.cookies([other])), (await (await page.goto(base + '/echo')).json()).headers.cookie.split('; ').sort());
    await c.clearCookies({ name: 'own' }); out.push((await c.cookies()).map(k => k.name)); await c.clearCookies({ name: /^wh/ }); out.push((await c.cookies()).map(k => k.name)); await c.clearCookies(); out.push(await c.cookies());
    for (const k of [{ name: 'a', value: 'b' }, { name: 'a', value: 'b', url: base, domain: 'x' }, { name: 'a', value: 'b', url: 'about:blank' }, { name: 'a', value: 'b', url: base, path: '/x' }, { name: 'a', value: 'b', domain: 'x.y' }]) out.push(await fails(() => c.addCookies([k]))); return out;
  },
  async 'storageState'({ fresh, base, room, browser }) {
    const page = await fresh(); await page.goto(base + '/sign-in'); await page.evaluate(() => { localStorage.a = '1'; localStorage.b = '{"x":2}'; sessionStorage.s = 'no' }); const f = join(room, 'state/s.json'), s = await page.context().storageState({ path: f }), same = JSON.stringify(JSON.parse(readFileSync(f, 'utf8'))) === JSON.stringify(s); for (const k of s.cookies) k.expires = k.expires < 0 ? -1 : 'later';
    const out = [s, same]; for (const x of [f, JSON.parse(readFileSync(f, 'utf8'))]) { const p = await (await browser.newContext({ storageState: x })).newPage(), r = await p.goto(base + '/echo'); out.push((await r.json()).headers.cookie, await p.evaluate(() => [localStorage.a, localStorage.b, sessionStorage.s ?? null]), (await p.context().storageState()).origins) } return out;
  },

  // ---- Requests
  async 'route'({ fresh, base, fails, room }) {
    const page = await fresh(), out = []; writeFileSync(join(room, 'r.html'), '<h1>disk</h1>');
    await page.route('**/a', r => r.fulfill({ status: 201, contentType: 'text/html', body: '<h1>made</h1>', headers: { 'X-M': 'q' } })); await page.route(/\/b$/, r => r.fulfill({ json: { x: [1] } })); await page.route(u => u.pathname === '/c', r => r.fulfill({ path: join(room, 'r.html') })); await page.route('**/dot.png', r => r.abort()); await page.route('**/echo', r => r.continue({ method: 'POST', headers: { ...r.request().headers(), 'x-added': '1' }, postData: 'body' })); await page.route('**/moved', r => r.continue({ url: base + '/two' }));
    const a = await page.goto(base + '/a'); out.push(a.status(), a.headers(), await page.innerText('h1')); const b = await page.goto(base + '/b'); out.push(b.headers(), await b.json()); const c = await page.goto(base + '/c'); out.push(c.headers(), await page.innerText('h1'));
    out.push(await page.evaluate(() => fetch('/dot.png').catch(e => e.message)), await page.evaluate(() => fetch('/echo', { headers: { a: 'b' } }).then(r => r.json()).then(j => [j.method, j.body, j.headers['x-added'], j.headers.a])), await page.evaluate(() => fetch('/moved').then(r => r.text()).then(t => t.includes('Second'))));
    for (const e of ['accessdenied', 'blockedbyclient', 'timedout', 'failed']) { await page.route('**/f-' + e, r => r.abort(e)); out.push(await fails(() => page.goto(base + '/f-' + e))) }
    await page.route('**/bad', r => r.abort('odd').catch(e => { out.push(e.message) })); await fails(() => page.goto(base + '/bad', { timeout: 300 }));
    return out;
  },
  async 'route order'({ fresh, base, fails }) {
    const page = await fresh(), log = [], c = page.context(); await page.goto(base + '/two'); const get = () => page.evaluate(() => fetch('/data').then(r => r.text()));
    await c.route('**/data', r => { log.push('context'); r.fulfill({ body: 'from context' }) }); const first = r => { log.push('first'); r.fallback() }; await page.route('**/data', first); await page.route('**/data', r => { log.push('second'); r.fallback({ headers: { ...r.request().headers(), z: '1' } }) }); await page.route('**/data', r => { log.push('once'); r.fulfill({ body: 'once' }) }, { times: 1 });
    const out = [await get(), await get()]; await page.unroute('**/data', first); out.push(await get()); await page.unroute('**/data'); out.push(await get()); await c.unroute('**/data'); out.push(await get()); await page.route('**/*', r => { log.push(r.request().resourceType() + ' ' + r.request().isNavigationRequest()); return r.continue() }); await page.goto(base + '/frames'); await page.unrouteAll(); out.push(await get());
    let twice; await page.route('**/data', async r => { await r.continue(); twice = await fails(() => r.continue()) }); await get(); await wait(30); return [out, log, twice];
  },
  async 'route to another site'({ fresh, base, other }) {
    const page = await fresh(), log = []; await page.goto(base + '/two'); await page.route('**/data*', r => { log.push(r.request().method() + ' ' + r.request().url()); return r.request().url().includes('go') ? r.continue() : r.fulfill({ body: 'made' }) }); const ask = (u, o) => page.evaluate(([u, o]) => fetch(u, o).then(r => r.text(), e => e.message), [u, o]);
    return [await ask(other + '/data'), await ask(other + '/data', { method: 'PUT', headers: { 'x-a': '1' }, body: 'q' }), await ask(other + '/data?go'), await ask(other + '/data?go', { method: 'PUT', headers: { 'x-a': '1' } }), log];
  },
  async 'requests to another site'({ fresh, base, other }) {
    const page = await fresh(), log = []; await page.goto(base + '/two'); for (const n of ['request', 'response', 'requestfinished', 'requestfailed']) page.on(n, r => log.push(`${n} ${(r.method?.() ?? '')} ${r.url()}`)); await page.evaluate(async other => { await fetch(other + '/data').catch(() => {}); await fetch(other + '/data', { method: 'PUT', headers: { 'x-a': '1' } }).catch(() => {}); await fetch(other + '/data', { mode: 'no-cors' }); await fetch(URL.createObjectURL(new Blob(['x']))).then(r => r.text()); await fetch('data:text/plain,x').then(r => r.text()) }, other); await page.evaluate(b => { const i = new Image(); i.src = b + '/dot.png'; return i.decode() }, base); await wait(100); return log.map(l => l.replace(/blob:.*/, 'blob'));
  },
  async 'route and redirects'({ fresh, base }) { const page = await fresh(), log = []; await page.route('**/*', r => { log.push(r.request().url()); return r.continue({ headers: { ...r.request().headers(), 'x-r': '1' } }) }); const r = await page.goto(base + '/go?to=/echo'); await page.route('**/a', r => r.fulfill({ status: 302, headers: { location: '/two' } })); const s = await page.goto(base + '/a').then(r => r.url(), e => e.message.split('\n')[0]); return [(await r.json().catch(e => e.message)).headers?.['x-r'] ?? null, s, log] },
  async 'route.fetch'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/two'); await page.route('**/data', async r => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: { ...j, more: true } }) }); return page.evaluate(() => fetch('/data').then(r => r.json())) },
  async 'glob patterns'({ fresh, base }) { const page = await fresh(), out = {}; await page.goto(base + '/two'); for (const g of ['**/*.js', '**/*.{png,js}', '**/script.js', '/script.js', base + '/script.js', '**/s?ript.js', '**/s*.js', '*/script.js', '**/script.js?*', '**', '**/*', 'http://*/script.js', '**/scrip[t].js', './script.js', base + '/*']) { let n = 0; await page.route(g, r => { n++; return r.continue() }); await page.evaluate(() => fetch('/script.js?q=1').then(() => fetch('/script.js')).then(r => r.text())); await page.unroute(g); out[g.replace(base, 'BASE')] = n } return out },
  async 'baseURL'({ fresh, base }) { const page = await fresh({ baseURL: base + '/sub/' }), r = await page.goto('/two'); await Promise.all([page.waitForURL('/'), page.click('a')]); return [r.url(), page.url(), (await page.request.get('../data')).url()] },
  async 'events of requests'({ fresh, base }) {
    const page = await fresh(), log = []; await page.goto(base + '/two'); await page.context().route('**/stop', r => r.abort('blockedbyclient')); for (const n of ['request', 'response', 'requestfinished', 'requestfailed']) page.on(n, r => log.push(`${n} ${r.url()} ${n === 'requestfailed' ? r.failure().errorText : ''}`));
    await page.evaluate(async () => { await fetch('/data', { method: 'PUT', body: 'x=1&y=2', headers: { 'content-type': 'application/x-www-form-urlencoded' } }).then(r => r.text()); await fetch('/cut').catch(() => {}); await fetch('/stop').catch(() => {}); await fetch('/nothing').then(r => r.text()) }); await wait(100); const w = page.waitForRequest('**/data'); await page.evaluate(() => fetch('/data', { method: 'POST', body: '{"q":1}' }).then(r => r.text())); const r = await w; const g = page.waitForRequest(r => r.method() === 'DELETE'); await page.evaluate(() => fetch('/data', { method: 'DELETE' })); const d = await g;
    return [log, r.method(), r.postData(), r.postDataJSON(), r.resourceType(), r.failure(), r.frame() === page.mainFrame(), (await r.response()).status(), r.headers()['content-type'], (await r.allHeaders()).origin ?? null, await r.headerValue('Accept'), (await r.headersArray()).length > 3, d.postData(), String(r.postDataBuffer())];
  },
  async 'waitForResponse'({ fresh, base, fails }) {
    const page = await fresh(); await page.goto(base + '/two'); const [r] = await Promise.all([page.waitForResponse('**/data'), page.evaluate(() => fetch('/data').then(r => r.text()))]), [s] = await Promise.all([page.waitForResponse(async r => (await r.text()).includes('ü')), page.evaluate(() => fetch('/zip').then(r => r.text()))]);
    return [await r.json(), await s.text(), await fails(() => page.waitForResponse('**/none', { timeout: 100 })), await fails(() => page.waitForRequest(/none/, { timeout: 100 })), await fails(() => page.waitForResponse(() => true, { timeout: 100 })), await fails(() => page.waitForEvent('popup', { timeout: 100 })), await fails(() => Promise.all([page.waitForEvent('console', () => { throw new Error('in predicate') }), page.evaluate(() => console.log(1))])), (await Promise.all([page.waitForEvent('console', { predicate: m => m.text() === '2' }), page.evaluate(() => { console.log(1); console.log(2) })]))[0].text()];
  },
  async 'requests of node'({ fresh, base, fails }) {
    const page = await fresh({ extraHTTPHeaders: { every: 'one' } }), q = page.request, e = async (r) => { const j = await (await r).json(); return [j.method, j.url, j.body, j.headers['content-type'] ?? null, j.headers.cookie ?? null, j.headers.every, j.headers.mine ?? null] }; await page.goto(base + '/sign-in');
    const out = [await e(q.get(base + '/echo?a=1', { params: { b: 2 }, headers: { mine: 'x' } })), await e(q.post(base + '/echo', { data: { a: [1] } })), await e(q.post(base + '/echo', { data: 'text' })), await e(q.put(base + '/echo', { form: { a: 'b c', d: 1 } })), await e(q.patch(base + '/echo', { data: Buffer.from('buf') })), await e(q.delete(base + '/echo')), await e(q.fetch(base + '/echo', { method: 'post', data: '{}', headers: { 'Content-Type': 'application/json' } }))];
    const r = await q.get(base + '/go?to=/data'), n = await q.get(base + '/go?to=/data', { maxRedirects: 0 }), z = await q.get(base + '/zip'); out.push(r.url(), r.status(), r.ok(), await r.json(), n.status(), n.ok(), n.headers().location, await z.text(), (await z.body()).length, r.statusText(), r.headersArray().some(h => h.name === 'content-type' || h.name === 'Content-Type'), (await q.head(base + '/data')).status(), (await q.get(base + '/status?code=404')).ok(), String(r).split('\n')[0]);
    await q.get(base + '/sign-in'); out.push((await page.context().cookies()).map(k => k.name).sort(), page.request === page.context().request, steps(await fails(() => q.get(base + '/never', { timeout: 100 }))).split('Call log')[0], (await fails(() => q.get('http://127.0.0.1:1/'))).split('\n')[0], (await fails(() => q.get(base + '/status?code=404', { failOnStatusCode: true }))).split('\n')[0], (await fails(() => q.get(base + '/go?to=/go', { maxRedirects: 2 }).then(() => q.get(base + '/go?to=' + encodeURIComponent('/go?to=/go?to=/two'), { maxRedirects: 1 })))).split('\n')[0]); await r.dispose(); out.push(await fails(() => r.text())); return out;
  },

  // ---- Events
  async 'console'({ fresh, base }) {
    const page = await fresh(), log = []; await page.goto(base + '/two'); page.on('console', async m => log.push([m.type(), m.text(), m.args().length, m.location().url.slice(-6), m.location().lineNumber, m.page() === page]));
    await page.addScriptTag({ content: `console.log('a', 1, { b: 2 }, [1, 'x'], null, undefined, true, document.body, () => 1, Symbol('s'), new Error('err'), new Date(0), /r/, new Map([[1, 2]]), NaN, 5n, -0, class Q {}, window); console.warn('w'); console.error('e'); console.info('i'); console.debug('d'); console.assert(false, 'as'); console.dir({ a: 1 }); console.table([1]); console.group('g'); console.groupEnd(); console.count(); console.trace('t'); console.log('%s is %d', 'x', 5); console.log(); console.time('q'); console.clear(); console.log({ deep: { er: { x: 1 } }, long: 'y'.repeat(200) }, new Array(200).fill(1), [,1], new Proxy({}, {}), new (class Foo { a = 1 })())` });
    await wait(50); const [m] = await Promise.all([page.waitForEvent('console'), page.evaluate(() => console.log({ v: [1] }))]); const none = page.waitForEvent('console', m => m.type() === 'error'); await page.evaluate(() => fetch('/nothing')); return [log.map(l => [...l.slice(0, 1), String(l[1]).replace(/^q: .*/s, '').replace(/\w+ \w+ \d+ \d+ [\d:]+ GMT[^)]*\)/, 'DATE'), ...l.slice(2)]), await m.args()[0].jsonValue(), (await none).text(), (await none).location()];
  },
  async 'pageerror'({ fresh, base }) { const page = await fresh(), log = []; await page.goto(base + '/two'); page.on('pageerror', e => log.push([e.name, e.message, e instanceof Error, /at |:/.test(e.stack)])); for (const s of ['throw new TypeError("t")', 'throw "text"', 'throw { a: 1 }', 'throw null', 'Promise.reject(new Error("rej"))', 'Promise.reject(5)', 'nope()', 'let 1', 'throw Object.assign(new Error("m"), { name: "Own" })', 'throw undefined', 'throw new Error("two\\nlines")']) { await page.addScriptTag({ content: s }).catch(() => {}); await wait(20) } const [e] = await Promise.all([page.waitForEvent('pageerror'), page.evaluate(() => { setTimeout(() => { throw new Error('late') }) })]); return [log, e.message] },
  async 'dialogs'({ fresh, base }) {
    const page = await fresh({}, '<p>x</p>'), out = [[await page.evaluate(() => [alert('a'), confirm('b'), prompt('c', 'd')])]]; const log = []; page.on('dialog', d => { log.push([d.type(), d.message(), d.defaultValue(), d.page() === page]); return d.type() === 'prompt' ? d.accept('given') : d.accept() }); out.push(await page.evaluate(() => [alert('a'), confirm('b'), prompt('c', 'd')]), log); page.removeAllListeners('dialog'); page.once('dialog', d => d.dismiss()); out.push(await page.evaluate(() => prompt('z'))); page.once('dialog', async d => { await d.accept(); out.push(await d.accept().catch(e => e.message)) }); await page.evaluate(() => alert(1)); await page.goto(base + '/two'); await page.evaluate(() => { onbeforeunload = e => { e.preventDefault(); return 'x' } }); await page.click('h1'); page.once('dialog', d => { out.push(d.type()); d.accept() }); await page.goto(base + '/'); out.push(page.url()); return out;
  },
  async 'close with a question'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/two'); await page.evaluate(() => { onbeforeunload = e => { e.preventDefault(); return 'x' } }); await page.click('h1'); const d = page.waitForEvent('dialog'); await page.close({ runBeforeUnload: true }); const q = await d; const c = page.waitForEvent('close'); await q.accept(); await c; return [q.type(), page.isClosed()] },
  async 'popups'({ fresh, base }) {
    const page = await fresh(), c = page.context(), log = []; await page.goto(base + '/links'); c.on('page', p => log.push('page')); page.on('popup', p => log.push('popup'));
    const [a] = await Promise.all([page.waitForEvent('popup'), page.click('#blank')]); await a.waitForLoadState(); const [b] = await Promise.all([c.waitForEvent('page'), page.click('#open')]); await b.waitForLoadState(); const out = [a.url(), await a.title(), await a.opener() === null, b.url(), await b.opener() === page, await b.evaluate(() => [innerWidth, innerHeight]), b.viewportSize(), c.pages().length, log, await page.opener()]; const cl = b.waitForEvent('close'); await page.evaluate(() => window.w.close()); await cl; return [...out, b.isClosed(), c.pages().length];
  },
  async 'popup at once'({ fresh, base }) {
    const page = await fresh(), out = []; await page.goto(base + '/two'); page.on('popup', p => out.push(['event', p.url()]));
    for (const f of [() => { window.open('/slow-page?ms=200') }, () => { window.open('about:blank') }, () => { window.open() }, () => { window.open('/two', '', 'noopener') }, () => { const w = window.open(); w.document.write('<p>written</p>'); w.document.close() }]) { const [p] = await Promise.all([page.context().waitForEvent('page'), page.evaluate(f)]); out.push([p.url(), await p.evaluate(() => document.body?.innerText ?? null), await p.opener() === page]) }
    return out;
  },
  async 'workers'({ fresh, base }) {
    const page = await fresh(), log = []; await page.goto(base + '/two'); page.on('console', m => log.push(m.type() + ' ' + m.text())); page.on('request', r => log.push('> ' + r.url() + ' ' + r.resourceType())); page.on('response', r => log.push('< ' + r.url())); page.on('pageerror', e => log.push('! ' + e.message));
    await page.route('**/data', r => r.fulfill({ body: 'routed' })); const said = await page.evaluate(() => new Promise(r => { const w = new Worker(URL.createObjectURL(new Blob([`fetch('${location.origin}/data').then(r => r.text()).then(t => { console.log('in worker', t); postMessage(t); setTimeout(() => { throw new Error('worker error') }) })`]))); w.onmessage = e => r(e.data) })); await wait(100); return [said, log.map(l => l.replace(/blob:.*?( |$)/, 'blob$1')).sort()];
  },
  async 'popup settings'({ fresh, base }) { const page = await fresh({ userAgent: 'Own/2', locale: 'fr-FR' }); await page.context().addInitScript(() => { window.early = 1 }); await page.goto(base + '/links'); await page.context().route('**/two', r => r.fulfill({ contentType: 'text/html', body: '<script>document.title = [navigator.userAgent, navigator.language, window.early].join()</script>' })); const [p] = await Promise.all([page.waitForEvent('popup'), page.click('#open')]); await p.waitForLoadState(); return p.title() },
  async 'downloads'({ fresh, base, room, fails }) {
    const page = await fresh(); await page.goto(base + '/links'); const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save')]); await d.saveAs(join(room, 'saved/n.txt')); const p = await d.path(), out = [d.suggestedFilename(), d.url(), readFileSync(p, 'utf8'), readFileSync(join(room, 'saved/n.txt'), 'utf8'), await d.failure(), d.page() === page, (await d.createReadStream().then(async s => { let t = ''; for await (const c of s) t += c; return t }))]; await d.delete(); const [b] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['blob!'])); a.download = 'b.bin'; a.click() })]); out.push(b.suggestedFilename(), readFileSync(await b.path(), 'utf8'));
    const no = await fresh({ acceptDownloads: false }); await no.goto(base + '/links'); const [n] = await Promise.all([no.waitForEvent('download'), no.click('#save')]); return [...out, await n.failure(), await fails(() => n.path())];
  },
  async 'listeners'({ fresh }) { const page = await fresh(), log = [], f = () => log.push('f'); page.on('console', f); page.once('console', () => log.push('once')); await page.evaluate(() => console.log(1)); await wait(20); page.off('console', f); await page.evaluate(() => console.log(1)); await wait(20); page.addListener('load', () => log.push('load')); page.on('domcontentloaded', () => log.push('dom')); await page.goto('data:text/html,x'); return [log, page.listenerCount('console')] },
  async 'order of a page load'({ fresh, base }) { const page = await fresh(), log = []; for (const n of ['request', 'response', 'requestfinished', 'framenavigated', 'domcontentloaded', 'load']) page.on(n, x => log.push(n + ' ' + (x.url?.() ?? ''))); await page.goto(base + '/late'); await wait(50); return log.filter(l => !/favicon/.test(l)) },
  async 'crash'({ fresh, fails, base }) { const page = await fresh({}, '<p>x</p>'), c = page.waitForEvent('crash'); const g = await fails(() => page.goto('chrome://crash', { timeout: 3000 })); await c; return [steps(g).split('\n')[0], await fails(() => page.evaluate(() => 1)), page.isClosed()] },
  async 'time limits'({ fresh, fails, base }) { const page = await fresh({}, '<p>x</p>'); page.setDefaultTimeout(120); const a = await fails(() => page.innerText('#q')), n = await fails(() => page.goto(base + '/never')); page.context().setDefaultTimeout(9000); page.setDefaultNavigationTimeout(150); const b = await fails(() => page.goto(base + '/never')); return [a, n, b].map(steps) },
  async 'bringToFront and opener'({ fresh }) { const page = await fresh({}, 'x'), two = await page.context().newPage(); await page.bringToFront(); return [await page.evaluate(() => document.visibilityState), await two.evaluate(() => document.visibilityState), page.context().pages().length, await page.opener()] },
  async 'CDP session of the browser'({ browser }) { const s = await browser.newBrowserCDPSession(), v = await s.send('Browser.getVersion'); await s.detach(); return v.product.split('/')[1] === browser.version() },
  async 'several pages at once'({ browser, base }) {
    const c = await browser.newContext(), pages = await Promise.all([1, 2, 3, 4].map(() => c.newPage())); await Promise.all(pages.map((p, i) => p.goto(base + (i % 2 ? '/two' : '/form')))); const sizes = await Promise.all(pages.map(p => p.screenshot().then(b => b.length > 1000))); await Promise.all(pages.map((p, i) => p.evaluate(i => { document.title = 'n' + i }, i))); return [await Promise.all(pages.map(p => p.title())), sizes, c.pages().length];
  },
  async 'browser events'({ lib, executablePath }) { const b = await lib.chromium.launch({ executablePath }), log = []; b.on('context', () => log.push('context')); b.once('disconnected', () => log.push('disconnected')); await b.newContext(); await b.newPage(); await b.close(); return log },
  async 'function of the context'({ fresh, base }) { const page = await fresh(), c = page.context(); await c.exposeBinding('where', s => s.page.url()); await c.route('**/x', r => r.fulfill({ body: 'x' })); await page.goto(base + '/two'); const a = await page.evaluate(() => where()), p = await c.newPage(); await p.goto(base + '/'); const b = await p.evaluate(() => where()), x = await p.evaluate(() => fetch('/x').then(r => r.text())); await c.unrouteAll(); c.setDefaultNavigationTimeout(77); return [a, b, x, await p.evaluate(() => fetch('/x').then(r => r.status)), await p.goto(base + '/never').catch(e => e.message.split('\n')[0]), await p.goto(base + '/sign-in').then(async r => [r.headers()['set-cookie'] ?? null, await r.headerValues('set-cookie'), await r.headerValue('set-cookie')])] },
  async 'download given up'({ fresh, base }) { const page = await fresh(); await page.goto(base + '/links'); await page.route('**/file2', r => r.fulfill({ headers: { 'content-disposition': 'attachment; filename="../../up.txt"', 'content-type': 'text/plain' }, body: 'u' })); const [d] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { location.href = '/file2' })]); const a = [d.suggestedFilename(), await d.failure()]; await d.cancel().catch(() => {}); return a },
  async 'CDP session'({ fresh, fails }) { const page = await fresh({}, 'x'), s = await page.context().newCDPSession(page), r = await s.send('Runtime.evaluate', { expression: '1 + 2', returnByValue: true }); const got = new Promise(r => s.on('Runtime.consoleAPICalled', e => e.type === 'info' && r(e.type))); await s.send('Runtime.enable'); await page.evaluate(() => console.info(1)); const e = await fails(() => s.send('Nope.nope')); const g = await got; await s.detach(); return [r.result.value, g, e, await fails(() => s.send('Runtime.enable'))] },
  async 'waitForTimeout'({ fresh }) { const page = await fresh(), at = Date.now(); await page.waitForTimeout(120); const t = Date.now() - at; return t >= 119 && t < 400 },
  async 'context events'({ fresh, base }) { const page = await fresh(), c = page.context(), log = []; for (const n of ['request', 'response', 'requestfinished', 'requestfailed', 'console', 'weberror', 'dialog', 'page', 'pageload', 'pageclose', 'frameattached', 'framedetached', 'framenavigated', 'download', 'close']) c.on(n, x => { log.push(n + ' ' + (x.url?.() ?? x.text?.() ?? x.error?.().message ?? x.message?.() ?? '')); if (n === 'dialog') x.accept() }); await page.goto(base + '/two'); await page.evaluate(() => { console.log('hey'); alert('q'); setTimeout(() => { throw new Error('boo') }) }); await wait(50); await page.goto(base + '/frames'); await page.evaluate(() => document.querySelector('iframe').remove()); await page.goto(base + '/links'); await page.click('#save'); await wait(200); await c.newPage(); await c.close(); return log.filter(l => !/favicon/.test(l)) },

  // ---- Longer pieces, put together the way real scripts do it
  async 'a page that cannot be reached'({ fresh, base, fails }) {
    const page = await fresh(), log = []; await page.goto(base + '/'); page.on('framenavigated', f => log.push(f.url())); const seen = page.waitForEvent('framenavigated', { predicate: f => f === page.mainFrame() && f.url().startsWith('chrome-error:'), timeout: 2000 }).then(() => 'error page', e => e.message.split('\n')[0]);
    const why = await fails(() => page.goto(base + '/cut')), then = await seen; const r = await page.goto(base + '/two'); return [why, then, log, r.status(), page.url(), await page.title()];
  },
  async 'a page stopped by a route'({ fresh, base, fails }) { const page = await fresh(); await page.route('**/*', r => r.request().url().includes('two') ? r.abort('blockedbyclient') : r.continue()); await page.goto(base + '/'); const a = await fails(() => page.goto(base + '/two')); await fails(() => page.click('text=two', { timeout: 300 })); const b = await page.goto(base + '/form'); return [a, b.status(), page.url()] },
  async 'a scene with WebGL'({ lib, executablePath, picture }) {
    const b = await lib.chromium.launch({ executablePath, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
    try {
      const page = await (await b.newContext({ viewport: { width: 300, height: 200 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })).newPage(), errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()));
      await page.setContent(`<body style="margin:0"><canvas id="c" width="300" height="200"></canvas><script>const g = c.getContext('webgl', { preserveDrawingBuffer: true }), s = (t, x) => { const o = g.createShader(t); g.shaderSource(o, x); g.compileShader(o); return o }, p = g.createProgram(); g.attachShader(p, s(g.VERTEX_SHADER, 'attribute vec2 a; varying vec2 v; void main() { v = a; gl_Position = vec4(a, 0, 1); }')); g.attachShader(p, s(g.FRAGMENT_SHADER, 'precision mediump float; varying vec2 v; void main() { gl_FragColor = vec4(v * .5 + .5, sin(v.x * 9.) * .5 + .5, 1); }')); g.linkProgram(p); g.useProgram(p); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 0, 1]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.clearColor(.1, .2, .3, 1); let n = 0; const f = () => { g.clear(g.COLOR_BUFFER_BIT); g.drawArrays(g.TRIANGLES, 0, 3); if (++n === 5) document.body.dataset.gl = 'on'; else requestAnimationFrame(f) }; f()</script>`);
      await page.waitForFunction(() => document.querySelector('[data-gl="on"]'), null, { timeout: 5000, polling: 250 }); picture('scene.png', await page.locator('canvas').first().screenshot()); picture('page.png', await page.screenshot({ fullPage: false })); return [errs, /SwiftShader/.test(await page.evaluate(() => g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL)))];
    } finally { await b.close() }
  },
  async 'a form with a list of its own'({ fresh, base }) {
    const page = await fresh(); await page.goto(base + '/two'); await page.setContent(`<label for="q">City</label><input id="q" role="combobox" autocomplete="off"><div id="menu" class="select__menu"></div><p id="out"></p><script>const all = ['Berlin', 'Bern', 'Bonn', 'Paris']; q.oninput = () => setTimeout(() => { menu.innerHTML = all.filter(x => x.toLowerCase().startsWith(q.value.toLowerCase())).map(x => '<div role="option" class="select__option">' + x + '</div>').join('') }, 60); menu.onclick = e => { out.textContent = e.target.textContent; menu.innerHTML = '' }; q.onkeydown = e => { if (e.key === 'Escape') menu.innerHTML = '' }</script><input type="checkbox" id="c" style="opacity:0;width:0;height:0;position:absolute"><label for="c" id="cl">Agree</label>`);
    const loc = page.mainFrame().locator('#q').first(); await loc.scrollIntoViewIfNeeded(); await loc.click(); await loc.pressSequentially('be', { delay: 15 }); await page.waitForTimeout(200); const options = page.locator('.select__menu .select__option, .select__menu-list [role="option"], [class*="menu" i] [role="option"]'), texts = await options.allInnerTexts(); await options.nth(1).click(); const out = [texts, await page.innerText('#out')]; await loc.fill(''); await page.keyboard.insertText('p'); await page.waitForTimeout(150); out.push(await options.count()); await page.keyboard.press('Escape'); out.push(await options.count());
    const box = page.locator('#c'); out.push(await box.setChecked(true, { timeout: 300 }).then(() => 'set', e => e.name), await box.isChecked()); await page.locator('label[for="c"]').first().click(); out.push(await box.isChecked()); await page.evaluate(() => { let n = 0; for (const e of document.querySelectorAll('input')) e.setAttribute('data-ref', 'e-' + n++) }); const hs = await page.mainFrame().$$('[data-ref^="e-"]'); out.push(await Promise.all(hs.map(h => h.evaluate((e, x) => [e.tagName, e.getAttribute('data-ref'), x], null)))); await Promise.all(hs.map(h => h.dispose())); await Promise.all([page.waitForLoadState('domcontentloaded', { timeout: 800 }).catch(() => {}), page.locator('#cl').click({ timeout: 600 })]); out.push(await box.isChecked(), await page.getByRole('button', { name: /apply/i }).or(page.getByRole('combobox', { name: /city/i })).first().getAttribute('id')); return out;
  },
  async 'reading answers as they come'({ fresh, base }) { const page = await fresh(), got = []; page.on('response', async r => { if (r.url().endsWith('/data')) got.push((await r.json()).a.length, r.request().postData()) }); await page.goto(base + '/two'); for (let i = 0; i < 5; i++) await page.evaluate(i => fetch('/data', { method: 'POST', body: String(i) }).then(r => r.text()), i); await wait(100); return got },
  async 'many pages one after the other'({ fresh, base }) { const page = await fresh(), out = []; for (let i = 0; i < 12; i++) { const r = await page.goto(base + ['/', '/two', '/frames', '/form'][i % 4], { waitUntil: i % 2 ? 'domcontentloaded' : 'load' }); out.push(r.status(), await page.locator('h1, form').first().evaluate(e => e.tagName), page.frames().length > 1) } return out },
  async 'text that changes while it is clicked'({ fresh }) { const page = await fresh({}, '<div id="r"></div><script>let n = 0, hits = 0; const draw = () => { r.innerHTML = "<button onclick=hits++>B" + (n++) + "</button>" }; draw(); setInterval(draw, 150)</script>'); for (let i = 0; i < 5; i++) await page.locator('button').click(); return page.evaluate(() => hits > 2) },
  async 'styles for print'({ fresh, base, picture }) { const page = await fresh({ javaScriptEnabled: false }); await page.goto(base + '/two'); await page.emulateMedia({ media: 'print' }); await page.setContent('<style>@page { size: A4; margin: 12mm } @media print { h1 { color: teal } }</style><h1>Print</h1>' + '<p>Some lines of text, long enough to wrap.</p>'.repeat(60)); await page.evaluate(() => document.fonts.ready); picture('cv.pdf', await page.pdf({ printBackground: true, preferCSSPageSize: true, margin: { top: '0', right: '0', bottom: '0', left: '0' } })); picture('inches.pdf', await page.pdf({ width: '5.21in', height: '7.29in', printBackground: true })); return page.evaluate(() => getComputedStyle(document.querySelector('h1')).color) },
  async 'names and roles that web-platform-tests found'({ fresh }) {
    const page = await fresh({}, `<style>.m::before { content: "x" / "say " attr(data-t) }</style><button><i title="Close"></i></button><button aria-labelledby=q aria-label=z>w</button><i id=q> </i><label>L <i title=K></i><input></label><div role="BUTTON">big</div>
      <p role=none aria-label=n>p</p><button class=m data-t=this>it</button><table><caption hidden>Cap</caption><tr><td>1</table><h3><a href=# aria-labelledby=im>one</a> <a href=#>two <img id=im alt=image></a></h3><div role=button style="display:contents"><b hidden>h</b></div>`), out = {};
    for (const [r, names] of Object.entries({ button: ['Close', 'z', 'w', 'big', 'say thisit', 'h'], textbox: ['L', 'L K'], paragraph: [''], table: ['Cap'], heading: ['image two', 'image two image'] })) for (const n of names) out[`${r} ${n}`] = [await page.getByRole(r, n ? { name: n, exact: true } : {}).count(), await page.getByRole(r, { ...n && { name: n, exact: true }, includeHidden: true }).count()];
    return out;
  },
};
