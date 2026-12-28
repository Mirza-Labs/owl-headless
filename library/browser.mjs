// Starting a browser, and its contexts: users that know nothing of each other.
// Most switches for Chrome and the texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { EventEmitter } from 'node:events';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Chrome, profile, within } from '../chrome.mjs';
import { APIRequestContext } from './api.mjs';
import { CLOSED, End, check, lacks, missing, missingThings, named, here, oneOf, run } from './job.mjs';
import { Routes } from './network.mjs';
import { Emitter, Frame, Page, bound, early, headers } from './page.mjs';
import { Session } from './world.mjs';

const MAC = process.platform === 'darwin';

// ---- Which browser

/** Browsers that Playwright has loaded, the newest first. `shell`: the smaller one without a window. */
function loaded(shell) {
  const store = process.env.PLAYWRIGHT_BROWSERS_PATH || (MAC ? join(homedir(), 'Library/Caches/ms-playwright') : join(homedir(), '.cache/ms-playwright')), name = shell ? 'chromium_headless_shell-' : 'chromium-';
  if (!existsSync(store)) return [];
  const inside = shell ? ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell']
    : MAC ? ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac'].flatMap(d => ['Google Chrome for Testing', 'Chromium'].map(n => `${d}/${n}.app/Contents/MacOS/${n}`)) : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  return readdirSync(store).filter(d => d.startsWith(name) && /^\d+$/.test(d.slice(name.length))).sort((a, b) => b.slice(name.length) - a.slice(name.length)).flatMap(d => inside.map(i => join(store, d, i))).filter(existsSync);
}
const CHROME = MAC ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/opt/google/chrome/chrome';
const OTHERS = MAC ? ['/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/brave-browser'];

/** The browser of Playwright comes first: with it a script sees what it has always seen. */
const usual = () => process.env.CHROME || [...loaded(), CHROME, ...OTHERS].find(existsSync);

function program(o) {
  if (o.executablePath) { if (!existsSync(o.executablePath)) throw new Error(`Failed to launch chromium because executable doesn't exist at ${o.executablePath}`); return o.executablePath }
  let path;
  switch (o.channel) {
    case undefined: case 'chromium': path = usual(); break;
    case 'chrome': path = existsSync(CHROME) && CHROME; if (!path) throw new Error(`Chromium distribution 'chrome' is not found at ${CHROME}`); break;
    case 'chromium-headless-shell': path = loaded(true)[0]; break;
    default: throw lacks(`the channel "${o.channel}"`);
  }
  if (!path) throw new Error("Executable doesn't exist: no Chrome, Chromium or Brave was found. Install one, or give its path as executablePath or in $CHROME");
  return path;
}

/** The arguments for Chrome. What a script adds comes last, as the last one counts; lists of features are put together. */
function flags(dir, o, path) {
  const small = /headless[-_]shell/.test(path);
  const own = [
    '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-startup-window', small ? '--headless' : '--headless=new',
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--use-mock-keychain', '--password-store=basic', '--enable-automation', '--disable-infobars', '--no-service-autorun',
    // Nothing in the background that a script did not ask for.
    '--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-default-apps', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--metrics-recording-only', '--no-pings',
    '--disable-field-trial-config', '--disable-client-side-phishing-detection', '--disable-search-engine-choice-screen',
    // Pages that are not in front go on as if they were.
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-back-forward-cache', '--disable-hang-monitor', '--disable-ipc-flooding-protection', '--disable-popup-blocking', '--disable-prompt-on-repost', '--allow-pre-commit-input',
    // The same colours and the same pointer on every computer.
    '--force-color-profile=srgb', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--export-tagged-pdf', '--disable-dev-shm-usage', '--unsafely-disable-devtools-self-xss-warnings',
    '--disable-features=AvoidUnnecessaryBeforeUnloadCheckSync,HttpsUpgrades,PaintHolding,ThirdPartyStoragePartitioning,LensOverlay,DestroyProfileOnBrowserClose,SpareRendererForSitePerProcess,Prerender2,Translate,MediaRouter,OptimizationHints,GlobalMediaControls,DialMediaRouteProvider,AutoDeElevate',
    // The second: Chrome on a Mac draws in the rhythm of the display, and nothing while that is off. A timer keeps the rhythm.
    '--enable-features=CDPScreenshotNewSurface' + (MAC ? ',ForceMacVSyncTimerForDebugging' : ''),
    // The graphics card, for WebGL and WebGPU. The small browser is for scripts that want little memory: it draws without the card, as it does under Playwright.
    ...(MAC && !small ? ['--use-angle=metal'] : []), '--enable-unsafe-swiftshader',
    ...(o.chromiumSandbox === false ? ['--no-sandbox'] : []),
  ];
  for (const a of o.args ?? []) {
    if (typeof a !== 'string') throw new Error(`args: expected string, got ${typeof a}`);
    if (a.startsWith('--user-data-dir')) throw new Error("Pass userDataDir parameter to 'browserType.launchPersistentContext(userDataDir, options)' instead of specifying '--user-data-dir' argument");
    if (a.startsWith('--remote-debugging')) throw lacks('the argument --remote-debugging-port of a browser: only this script may reach it, so it');
    const list = /^(--(?:disable|enable)-features=)(.+)$/.exec(a), at = list ? own.findIndex(x => x.startsWith(list[1])) : -1;
    if (at >= 0) own[at] += ',' + list[2]; else own.push(a);
  }
  return own;
}

export class BrowserType {
  name() { return 'chromium' }
  executablePath() { return usual() ?? '' }
  /** Beside the options of Playwright: maxMemory and maxDisk in MB. Above them Chrome is ended, so that a page cannot take down the computer. */
  launch(given) {
    return run('browserType.launch', 0, [], async () => {
      const o = check('browserType.launch', given, ['artifactsDir', 'devtools', 'downloadsPath', 'env', 'firefoxUserPrefs', 'ignoreDefaultArgs', 'proxy', 'slowMo', 'tracesDir', 'logger']);
      if (o.headless === false) throw lacks('headless: false, a browser with a window. It has not been tested, so it');
      const path = program(o);
      // Mistakes in the arguments show before anything is started.
      flags('', o, path);
      const dir = profile(), browser = new Browser(this, dir);
      try {
        const chrome = browser._chrome = new Chrome({ browser: path, most: o.maxMemory ?? (+process.env.OWL_MAX_MEMORY || 3000), disk: o.maxDisk ?? 2000, flags: d => flags(d, o, path) }, dir, (s, m, p) => browser._hear(s, m, p));
        chrome.over.then(() => browser._over());
        browser._root = browser._open(undefined);
        await browser._start(o.timeout ?? 180000);
      } catch (e) {
        const { why } = browser._chrome ?? {};
        await browser._chrome?.kill();
        rmSync(dir, { recursive: true, force: true });
        throw new Error(`Failed to launch the browser process: ${path}\n${why || (e.message === CLOSED ? 'it ended at once. It also needs python3, which watches its memory' : e.message)}`);
      }
      return browser;
    }, { log: 'none' });
  }
}
missing(BrowserType, 'browserType', ['connect', 'connectOverCDP', 'launchPersistentContext', 'launchServer']);

export class Browser extends Emitter {
  _sessions = new Map();
  _contexts = new Map();
  end = new End();
  constructor(type, dir) { super(); this._type = type; this._dir = dir }
  _why() { const w = this._chrome?.why; return w ? `${CLOSED}: Chrome was ended because ${w}` : CLOSED }
  _timeout() { return 30000 }
  _open(id) { const s = new Session(this._chrome, id); this._sessions.set(id, s); return s }
  _hear(id, method, params) {
    const s = this._sessions.get(id);
    if (!s) return;
    s.emit(method, params);
    s.outer?.(method, params);
    if (method === 'Target.detachedFromTarget') { const x = this._sessions.get(params.sessionId); this._sessions.delete(params.sessionId); x?.emit('detached'); x?.end.now(this._chrome.dead ? this._why() : CLOSED) }
  }

  async _start(ms) {
    const r = this._root;
    const v = await within(r.send('Browser.getVersion'), ms);
    this._version = v.product.split('/')[1];
    this._agent = v.userAgent;
    r.on('Target.attachedToTarget', e => this.#attached(e));
    r.on('Target.targetCrashed', () => {});
    r.on('Browser.downloadWillBegin', e => this.#download(e));
    r.on('Browser.downloadProgress', e => this._downloads.get(e.guid)?._progress(e));
    await r.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'browser', exclude: true }, { type: 'tab', exclude: true }, {}] });
  }
  _downloads = new Map();

  #attached({ sessionId, targetInfo: t, waitingForDebugger }) {
    const c = this._contexts.get(t.browserContextId);
    // A session that newCDPSession has asked for belongs to somebody else.
    if (!waitingForDebugger && (t.type === 'browser' || c?._all.has(t.targetId))) return;
    const s = this._open(sessionId);
    if (!c || t.type !== 'page') { s.tell('Runtime.runIfWaitingForDebugger'); return this._root.tell('Target.detachFromTarget', { sessionId }) }
    c._add(s, t);
  }
  #download(e) {
    for (const c of this._contexts.values()) for (const p of c._all.values()) if (p._frames.has(e.frameId)) {
      const d = new Download(p, e, join(this._dir, 'owl-downloads', e.guid));
      this._downloads.set(e.guid, d);
      return p._tell('download', d);
    }
  }
  _over() {
    if (this.end.over) return;
    const why = this._why();
    this.end.now(why);
    for (const c of [...this._contexts.values()]) c._over();
    for (const s of this._sessions.values()) s.end.now(why);
    rmSync(this._dir, { recursive: true, force: true });
    this.emit('disconnected', this);
  }

  browserType() { return this._type }
  version() { return this._version }
  isConnected() { return !this.end.over }
  contexts() { return [...this._contexts.values()] }
  newContext(o) { return this.#new('browser.newContext', o) }
  #new(name, o) { return run(name, 0, [this.end], async () => { const c = new BrowserContext(this, contextOptions(o)); await c._begin(); this.emit('context', c); return c }, { log: 'none' }) }
  async newPage(o) {
    const c = await this.#new('browser.newPage', o);
    try { const p = await c._new(); p._last = () => c.close(); return p } catch (e) { await c.close().catch(() => {}); throw named(e, 'browser.newPage', here()) }
  }
  newBrowserCDPSession() { return cdp(this, undefined) }
  async close(o) {
    check('browser.close', o, ['reason']);
    // The watcher ends Chrome at once and deletes its folder.
    await this._chrome.kill();
    await this._chrome.over;
    this._over();
  }
  async [Symbol.asyncDispose]() { await this.close() }
}
missing(Browser, 'browser', ['bind', 'unbind', 'startTracing', 'stopTracing']);

// ---- Contexts

const PERMISSIONS = { geolocation: 'geolocation', midi: 'midi', 'midi-sysex': 'midiSysex', notifications: 'notifications', camera: 'videoCapture', microphone: 'audioCapture', 'background-sync': 'backgroundSync', 'ambient-light-sensor': 'sensors', accelerometer: 'sensors', gyroscope: 'sensors', magnetometer: 'sensors', 'clipboard-read': 'clipboardReadWrite', 'clipboard-write': 'clipboardSanitizedWrite', 'payment-handler': 'paymentHandler', 'storage-access': 'storageAccess', 'local-fonts': 'localFonts' };
const permission = p => { if (!PERMISSIONS[p]) throw new Error('Unknown permission: ' + p); return PERMISSIONS[p] };

function place(g, name = 'geolocation') {
  const { latitude: a, longitude: b, accuracy: c = 0 } = g;
  if (typeof a !== 'number' || !(a >= -90 && a <= 90)) throw new Error(`${name}.latitude: precondition -90 <= LATITUDE <= 90 failed.`);
  if (typeof b !== 'number' || !(b >= -180 && b <= 180)) throw new Error(`${name}.longitude: precondition -180 <= LONGITUDE <= 180 failed.`);
  if (!(c >= 0)) throw new Error(`${name}.accuracy: precondition 0 <= ACCURACY failed.`);
  return { latitude: a, longitude: b, accuracy: c };
}

/** The options of a context, checked. */
function contextOptions(given) {
  const o = { ...check('browser.newContext', given, ['clientCertificates', 'ignoreHTTPSErrors', 'logger', 'proxy', 'recordHar', 'recordVideo', 'strictSelectors', 'videoSize', 'videosPath']) };
  if (o.viewport === null) { for (const k of ['deviceScaleFactor', 'isMobile']) if (o[k]) throw new Error(`"${k}" option is not supported with null "viewport"`) }
  else o.viewport ??= { width: 1280, height: 720 };
  for (const k of ['viewport', 'screen']) if (o[k]) for (const side of ['width', 'height']) if (!Number.isInteger(o[k][side])) throw new Error(`${k}.${side}: expected integer, got ${typeof o[k][side]}`);
  oneOf('colorScheme', o.colorScheme ?? undefined, ['dark', 'light', 'no-preference', 'no-override']);
  oneOf('reducedMotion', o.reducedMotion ?? undefined, ['reduce', 'no-preference', 'no-override']);
  oneOf('forcedColors', o.forcedColors ?? undefined, ['active', 'none', 'no-override']);
  oneOf('contrast', o.contrast ?? undefined, ['no-preference', 'more', 'no-override']);
  oneOf('serviceWorkers', o.serviceWorkers, ['allow', 'block']);
  if (o.geolocation) o.geolocation = place(o.geolocation);
  o.permissions?.forEach(permission);
  if (o.extraHTTPHeaders) o.extraHTTPHeaders = headers(o.extraHTTPHeaders);
  if (typeof o.storageState === 'string') {
    const path = o.storageState;
    try { o.storageState = JSON.parse(readFileSync(path, 'utf8')) } catch (e) { throw new Error(`Error reading storage state from ${path}:\n${e.message}`) }
  }
  return o;
}

export class BrowserContext extends Emitter {
  end = new End();
  _crash = null;
  _limits = {};
  _all = new Map();
  _pages = [];
  _early = [];
  _bindings = new Map();
  _origins = new Set();
  _routes = new Routes(() => Promise.all([...this._all.values()].map(p => p._settle())));
  #waiting = [];
  #granted = new Map();
  #turn = Promise.resolve();
  #hide = false;
  #features = new Map();

  constructor(browser, options) { super(); this._browser = browser; this._options = options; this.request = new APIRequestContext(this) }

  async _begin() {
    const r = this._browser._root, o = this._options;
    this._id = (await r.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    this._browser._contexts.set(this._id, this);
    if (o.serviceWorkers === 'block') this._early.push(`if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { console.warn('Service Worker registration blocked by Owl Headless') }`);
    const dir = join(this._browser._dir, 'owl-downloads');
    mkdirSync(dir, { recursive: true });
    await r.send('Browser.setDownloadBehavior', { behavior: o.acceptDownloads === false ? 'deny' : 'allowAndName', browserContextId: this._id, downloadPath: dir, eventsEnabled: true });
    if (o.permissions?.length) await this.#grant(o.permissions);
    const s = o.storageState;
    if (s?.cookies?.length) await this._put(s.cookies);
    for (const one of s?.origins ?? []) {
      this._origins.add(one.origin);
      if (one.localStorage?.length) await this.#at(one.origin, w => w.use('store', one.localStorage));
    }
  }

  // ---- Pages

  /** Chrome tells of a new page before it answers, so the page is looked for in both orders. */
  _add(s, t) {
    const opener = this._all.get(t.openerId ?? ''), hidden = !opener && this.#hide, page = new Page(this, s, t.targetId, hidden);
    this._all.set(t.targetId, page);
    s.end.then_(() => { this._all.delete(t.targetId); this._pages = this._pages.filter(p => p !== page); page._over() });
    s.on('Page.windowOpen', e => page._opens.push(e.windowFeatures));
    page._opens = [];
    if (opener) {
      page._opener = opener;
      // The size that the page has asked for is the size of its window.
      const f = Object.fromEntries((opener._opens.shift() ?? []).map(x => x.toLowerCase().split('=')));
      if (parseInt(f.width) && parseInt(f.height) && page._size) page._size = { width: parseInt(f.width), height: parseInt(f.height) };
    }
    page._started = page._begin().then(() => {
      if (hidden || page.isClosed()) return;
      this._pages.push(page);
      page._shown = true;
      this.emit('page', page);
      opener?.emit('popup', page);
    });
    page._started.catch(() => {});
    for (const f of this.#waiting.splice(0)) f();
  }
  /** One page after the other, or a hidden one could be taken for one of the script. */
  _create(hidden = false) {
    const mine = this.#turn.then(async () => {
      this.#hide = hidden;
      const { targetId } = await this._browser._root.send('Target.createTarget', { url: 'about:blank', browserContextId: this._id });
      while (!this._all.has(targetId)) await new Promise(r => this.#waiting.push(r));
      this.#hide = false;
      return this._all.get(targetId);
    });
    this.#turn = mine.catch(() => { this.#hide = false });
    return mine;
  }
  async _new() {
    const page = await this._create();
    try { await page._started } catch (e) { await page.close().catch(() => {}); throw e }
    return page;
  }
  newPage() {
    return run('browserContext.newPage', 0, [this.end], async () => {
      if (this._pages[0]?._last) throw new Error('Please use browser.newContext()');
      return this._new();
    }, { log: 'none' });
  }
  /** Does something at an address without going there: every request is answered with an empty page. */
  async #at(origin, f) {
    for (const p of this._all.values()) for (const x of p.frames()) { let o; try { o = new URL(x.url()).origin } catch {} if (o === origin && !x.isDetached()) return f(await x._in('own')) }
    const page = await this._create(true);
    try {
      await page._started;
      await page._routes.add('**/*', r => r.fulfill({ contentType: 'text/html', body: '<html></html>' }), {});
      await page.goto(origin);
      return await f(await page.mainFrame()._in('own'));
    } finally { await page.close() }
  }
  pages() { return [...this._pages] }
  browser() { return this._browser }
  _timeout() { return this._limits.all ?? 30000 }
  setDefaultTimeout(ms) { this._limits.all = ms }
  setDefaultNavigationTimeout(ms) { this._limits.nav = ms }
  _listening(event) { return this.listenerCount(event) > 0 }
  #do(name, f) { return run(`browserContext.${name}`, 0, [this.end], f, { log: 'none' }) }
  waitForEvent(event, o) { return this._event('browserContext.waitForEvent', event, o) }

  close(o) {
    check('browserContext.close', o, ['reason']);
    return this.#closing ??= run('browserContext.close', 0, [], async () => {
      if (this.end.over) return;
      const pages = [...this._all.values()].map(p => new Promise(r => p.end.then_(r)));
      await this._browser._root.send('Target.disposeBrowserContext', { browserContextId: this._id }).catch(e => { if (!this._browser.end.over) throw e });
      await Promise.race([Promise.all(pages), new Promise(r => setTimeout(r, 2000).unref())]);
      this._over();
    });
  }
  #closing;
  _over() {
    if (this.end.over) return;
    for (const p of [...this._all.values()]) p._over();
    this._all.clear();
    this._pages = [];
    this._browser._contexts.delete(this._id);
    this.end.now(this._browser._why());
    this.emit('close', this);
  }
  isClosed() { return this.end.over }

  // ---- Settings for all pages

  #all(f) { return Promise.all([...this._all.values()].map(f)) }
  addInitScript(script, arg, o) { check('browserContext.addInitScript', o, []); return this.#do('addInitScript', async () => { const text = await early(script, arg); this._early.push(text); await this.#all(p => p._addEarly(text)) }) }
  exposeFunction(name, f) { return this.#expose('exposeFunction', name, f, false) }
  exposeBinding(name, f, o) { check('browserContext.exposeBinding', o, ['handle']); return this.#expose('exposeBinding', name, f, true) }
  #expose(as, name, f, withSource) {
    return this.#do(as, async () => {
      if (this._bindings.has(name) || [...this._all.values()].some(p => p._knows(name))) throw new Error(`Function "${name}" has been already registered`);
      this._bindings.set(name, { f, withSource });
      const old = [...this._all.values()];
      this._early.push(bound(name));
      await Promise.all(old.map(p => p._bind(name, true)));
    });
  }
  setExtraHTTPHeaders(h) { return this.#do('setExtraHTTPHeaders', async () => { this._options.extraHTTPHeaders = headers(h); await this.#all(p => p._sendHeaders()) }) }
  setOffline(on) { return this.#do('setOffline', async () => { this._options.offline = !!on; await this.#all(p => p._setOffline(!!on)) }) }
  setGeolocation(g) { return this.#do('setGeolocation', async () => { this._options.geolocation = g ? place(g) : undefined; await this.#all(p => p._setPlace(this._options.geolocation)) }) }
  grantPermissions(list, o) { return this.#do('grantPermissions', () => this.#grant(list, o?.origin)) }
  async #grant(list, origin = '*') {
    const at = origin === '*' ? '*' : new URL(origin).origin, all = new Set([...this.#granted.get(at) ?? [], ...list.map(permission)]);
    this.#granted.set(at, all);
    await this._browser._root.send('Browser.grantPermissions', { browserContextId: this._id, origin: at === '*' ? undefined : at, permissions: [...all] });
  }
  clearPermissions() { return this.#do('clearPermissions', async () => { this.#granted.clear(); await this._browser._root.send('Browser.resetPermissions', { browserContextId: this._id }) }) }
  route(what, f, o) { return this.#do('route', () => this._routes.add(what, f, check('browserContext.route', o, []))) }
  unroute(what, f) { return this.#do('unroute', () => this._routes.remove(what, f)) }
  unrouteAll(o) { check('browserContext.unrouteAll', o, ['behavior']); return this.#do('unrouteAll', () => this._routes.remove()) }
  newCDPSession(what) {
    const page = what instanceof Frame ? what._page : what;
    if (!(page instanceof Page)) throw new Error('page: expected Page or Frame');
    if (what instanceof Frame && what !== page.mainFrame() && what._session === page._session) throw new Error('browserContext.newCDPSession: This frame does not have a separate CDP session, it is a part of the parent frame\'s session');
    return cdp(this._browser, what instanceof Frame && what._parent ? what._id : page._target);
  }

  // ---- What a user has stored

  async _put(list) {
    const now = list.map(k => {
      const { name, url } = k;
      if (k.partitionKey !== undefined) throw lacks('the option "partitionKey" of browserContext.addCookies()');
      if (!url && !(k.domain && k.path)) throw new Error('Cookie should have a url or a domain/path pair');
      if (url && k.domain) throw new Error('Cookie should have either url or domain');
      if (url && k.path) throw new Error('Cookie should have either url or path');
      if (k.expires !== undefined && k.expires < 0 && k.expires !== -1) throw new Error('Cookie should have a valid expires, only -1 or a positive number for the unix timestamp in seconds is allowed');
      const c = { name, value: k.value, domain: k.domain, path: k.path, httpOnly: k.httpOnly, secure: k.secure, sameSite: k.sameSite };
      if (k.expires > 0) c.expires = k.expires;
      if (k.expires === 0) c.expires = 1;
      if (url) {
        if (url === 'about:blank') throw new Error(`Blank page can not have cookie "${name}"`);
        if (url.startsWith('data:')) throw new Error(`Data URL page can not have cookie "${name}"`);
        const u = new URL(url);
        Object.assign(c, { domain: u.hostname, path: u.pathname.slice(0, u.pathname.lastIndexOf('/') + 1), secure: k.secure ?? u.protocol === 'https:' });
      }
      return c;
    });
    await this._browser._root.send('Storage.setCookies', { cookies: now, browserContextId: this._id });
  }
  /** Cookies of an answer that Node has got. One that has run out is a deletion. */
  async _take(list) { await this._browser._root.send('Storage.setCookies', { cookies: list.map(c => c.expires === 0 ? { ...c, expires: 1 } : c), browserContextId: this._id }).catch(() => {}) }
  addCookies(list) { return this.#do('addCookies', () => this._put(list)) }
  cookies(urls) {
    return this.#do('cookies', async () => {
      const { cookies } = await this._browser._root.send('Storage.getCookies', { browserContextId: this._id }), at = urls === undefined ? [] : [urls].flat().map(u => new URL(u));
      return cookies.filter(k => !at.length || at.some(u => {
        const host = k.domain.startsWith('.') ? u.hostname === k.domain.slice(1) || u.hostname.endsWith(k.domain) : u.hostname === k.domain;
        const path = u.pathname === k.path || u.pathname.startsWith(k.path.endsWith('/') ? k.path : k.path + '/');
        return host && path && (!k.secure || u.protocol === 'https:' || u.hostname === 'localhost');
      })).map(k => ({ name: k.name, value: k.value, domain: k.domain, path: k.path, expires: k.expires, httpOnly: k.httpOnly, secure: k.secure, sameSite: k.sameSite ?? 'Lax' }));
    });
  }
  clearCookies(o) {
    return this.#do('clearCookies', async () => {
      const f = check('browserContext.clearCookies', o, []), keys = ['name', 'domain', 'path'].filter(k => f[k] !== undefined), root = this._browser._root;
      const fits = k => keys.every(x => f[x] instanceof RegExp ? f[x].test(k[x]) : k[x] === f[x]), keep = keys.length ? (await root.send('Storage.getCookies', { browserContextId: this._id })).cookies.filter(k => !fits(k)) : [];
      await root.send('Storage.clearCookies', { browserContextId: this._id });
      if (keep.length) await root.send('Storage.setCookies', { browserContextId: this._id, cookies: keep.map(({ size, session, expires, ...k }) => session ? k : { ...k, expires }) });
    });
  }
  storageState(o) {
    return this.#do('storageState', async () => {
      const s = check('browserContext.storageState', o, ['indexedDB', 'opfs', 'credentials']), origins = [];
      for (const origin of this._origins) { const list = await this.#at(origin, w => w.use('stored')); if (list.length) origins.push({ origin, localStorage: list }) }
      const state = { cookies: await this.cookies(), origins };
      if (s.path) { await mkdir(dirname(s.path), { recursive: true }); await writeFile(s.path, JSON.stringify(state, null, 2)) }
      return state;
    });
  }
  async [Symbol.asyncDispose]() { await this.close() }
}
missing(BrowserContext, 'browserContext', ['backgroundPages', 'routeFromHAR', 'routeWebSocket', 'serviceWorkers', 'setStorageState', 'setHTTPCredentials']);
missingThings(BrowserContext, 'browserContext', ['clock', 'tracing', 'debugger', 'credentials']);

// ---- Downloads

export class Download {
  #done = Promise.withResolvers();
  constructor(page, e, file) { this._page = page; this._e = e; this._file = file; page._context.end.then_(() => this.#done.resolve('canceled')) }
  _progress(e) { if (e.state === 'completed') this.#done.resolve(null); else if (e.state === 'canceled') this.#done.resolve('canceled') }
  #refused() { return this._page._context._options.acceptDownloads === false ? 'Pass { acceptDownloads: true } when you are creating your browser context.' : null }
  url() { return this._e.url }
  suggestedFilename() { return this._e.suggestedFilename }
  page() { return this._page }
  toString() { return this._e.suggestedFilename }
  async failure() { return this.#refused() ?? this.#done.promise }
  async #ready(name) { const why = await this.failure(); if (why) throw new Error(`download.${name}: ${why}`); if (this._deleted) throw new Error(`download.${name}: Target page, context or browser has been closed`) }
  async path() { await this.#ready('path'); return this._file }
  async saveAs(path) { await this.#ready('saveAs'); await mkdir(dirname(path), { recursive: true }); await copyFile(this._file, path) }
  async createReadStream() { await this.#ready('createReadStream'); return createReadStream(this._file) }
  async delete() { await this.failure(); this._deleted = true; await rm(this._file, { force: true }) }
  async cancel() { this._page._context._browser._root.tell('Browser.cancelDownload', { guid: this._e.guid, browserContextId: this._page._context._id }); await this.#done.promise }
}

// ---- The plain protocol, for what is not here

export class CDPSession extends EventEmitter {
  constructor(session) { super(); this._session = session; session.outer = (method, params) => { this.emit(method, params); this.emit('event', { method, params }) }; session.end.then_(() => this.emit('close', this)) }
  async send(method, params) { try { return await this._session.send(method, params) } catch (e) { throw named(e, 'cdpSession.send', here()) } }
  async detach() { const s = this._session; if (s.end.over) return; await s.chrome.send('Target.detachFromTarget', { sessionId: s.id }).catch(() => {}); s.end.now(CLOSED) }
}
async function cdp(browser, targetId) {
  const { sessionId } = await browser._root.send(targetId ? 'Target.attachToTarget' : 'Target.attachToBrowserTarget', targetId ? { targetId, flatten: true } : {});
  return new CDPSession(browser._sessions.get(sessionId) ?? browser._open(sessionId));
}
