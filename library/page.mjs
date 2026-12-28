// A page and its frames: where they are, what state they are in, and going to addresses.
// The texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { Bare, End, check, fits, lacks, missing, missingThings, oneOf, run } from './job.mjs';
import { ElementHandle, Locator, act, drag, evalAll, evalOne, fileList, giveFinders, handle, handles, move, peek, search, upload, waitFor } from './element.mjs';
import { Keyboard, Mouse, Touchscreen } from './input.mjs';
import { Network, Routes } from './network.mjs';
import { pdf, picture } from './picture.mjs';
import { LEFT, World, look, source } from './world.mjs';

const OWN = 'owl-headless';
const WAITS = ['load', 'domcontentloaded', 'networkidle', 'commit'];
/** So long without a request counts as idle. */
const IDLE = 500;
/** Listeners for these would never be called, so they are refused. */
const NO_EVENTS = ['worker', 'websocket', 'dialogclosed', 'backgroundpage', 'serviceworker'];

/** Emitters whose waiting and listening is the same for pages and contexts. */
export class Emitter extends EventEmitter {
  constructor() { super(); this.setMaxListeners(0) }
  #known(e) { if (NO_EVENTS.includes(e)) throw lacks(`the event "${e}"`); this._heard?.(e) }
  on(e, f) { this.#known(e); return super.on(e, f) }
  once(e, f) { this.#known(e); return super.once(e, f) }
  addListener(e, f) { return this.on(e, f) }
  removeAllListeners(e, o) { if (o?.behavior !== undefined) throw lacks('the option "behavior" of removeAllListeners()'); return e === undefined ? super.removeAllListeners() : super.removeAllListeners(e) }
  prependListener(e, f) { this.#known(e); return super.prependListener(e, f) }
  /** Waits for an event that fits. */
  _event(name, event, o, words = `waiting for event "${event}"`, style = 'boxed') {
    if (NO_EVENTS.includes(event)) throw lacks(`the event "${event}"`);
    const p = typeof o === 'function' ? { predicate: o } : check(name, o, []), page = this;
    const ends = event === 'close' ? [] : [event === 'crash' ? null : this._crash, this.end];
    return run(name, p.timeout ?? this._timeout(), ends, async job => {
      if (words) job.log(words);
      const got = Promise.withResolvers();
      const f = async x => { try { if (!p.predicate || await p.predicate(x)) got.resolve(x) } catch (e) { got.reject(e) } };
      this.on(event, f);
      try { return await got.promise } finally { this.off(event, f) }
    }, { log: style, late: ` while waiting for event "${event}"` });
  }
}

export class Frame {
  end = new End();
  loader = '';
  #url = ''; #name = '';
  #worlds = {}; #born = {};
  #fired = new Set();
  #flying = new Set();
  constructor(page, session, id, parent) { this._page = page; this._session = session; this._id = id; this._parent = parent; this._children = new Set(); parent?._children.add(this); this.#wait('main'); this.#wait('own') }

  // ---- Worlds
  #wait(kind) { this.#worlds[kind] = undefined; this.#born[kind] = Promise.withResolvers() }
  _born(kind, world) { if (this.#worlds[kind]) this.#lose(kind); this.#worlds[kind] = world; this.#born[kind].resolve(world) }
  #lose(kind, why = LEFT) { const w = this.#worlds[kind]; if (w) { this.#wait(kind); w.end.now(why) } }
  _died(world) { for (const k of ['main', 'own']) if (this.#worlds[k] === world) this.#lose(k) }
  _loseAll() { this.#lose('main'); this.#lose('own') }
  /** 'main' is where the scripts of the page run, 'own' is for ours. Waits until the document has it. */
  _in(kind) { return this.#worlds[kind] ? Promise.resolve(this.#worlds[kind]) : this._page._crash.race(this._page.end.race(this.end.race(this.#born[kind].promise))) }

  // ---- State
  _went(f) {
    this.loader = f.loaderId;
    this.#url = f.url + (f.urlFragment ?? '');
    this.#name = f.name ?? '';
    this._clear();
    this._page._saw(this);
  }
  _wentInside(url) { this.#url = url; this._page._saw(this) }
  /** A new document, or an old one that is written anew. */
  _clear() {
    this.#fired.clear();
    clearTimeout(this.idle);
    // Only the request of the document itself belongs to the new one.
    for (const r of this.#flying) if (r._id !== this.loader) this.#flying.delete(r);
    if (!this.#flying.size) this.#count();
  }
  _fire(state) {
    if (this.#fired.has(state)) return;
    this.#fired.add(state);
    this._page._bus.emit('state', this, state);
    if (!this._parent && state !== 'networkidle' && state !== 'commit') { this._page.emit(state, this._page); if (state === 'load' && this._page._shown) this._page._context.emit('pageload', this._page) }
    if (state === 'networkidle') this._parent?._calm();
  }
  #count() { clearTimeout(this.idle); this.idle = setTimeout(() => { this.quiet = true; this._calm() }, IDLE); this.idle.unref?.(); this.quiet = false }
  /** Idle is a frame when all that is in it is. */
  _calm() { if (this.quiet && [...this._children].every(c => c.#fired.has('networkidle'))) this._fire('networkidle') }
  _flying(r, on) {
    if (on) { this.#flying.add(r); clearTimeout(this.idle); this.quiet = false } else if (this.#flying.delete(r) && !this.#flying.size) this.#count();
  }
  _has(state) { return state === 'commit' || this.#fired.has(state) }
  /** Waits for a state of the document. */
  async _until(job, state) {
    if (this._has(state)) return;
    await job.race(new Promise(r => {
      const f = (frame, s) => { if (frame !== this) return; if (s === state) { this._page._bus.off('state', f); r() } else if (s !== 'networkidle') job.log(`"${s}" event fired`, 1) };
      this._page._bus.on('state', f);
      job.stop.promise.catch(() => this._page._bus.off('state', f));
    }));
  }
  _gone() {
    for (const c of [...this._children]) c._gone();
    clearTimeout(this.idle);
    this._parent?._children.delete(this);
    this._parent?._calm();
    this._page._frames.delete(this._id);
    this._detached = true;
    this.end.now('Frame was detached');
    this.#lose('main', 'Frame was detached'); this.#lose('own', 'Frame was detached');
    this._page._frameTells('framedetached', this);
  }

  // ---- Places. Chrome counts from the outermost frame that lives in the same process.
  async _shift() {
    let f = this;
    while (f._parent && f._parent._session === f._session) f = f._parent;
    return f._origin();
  }
  async _origin() {
    if (!this._parent) return { x: 0, y: 0 };
    const s = this._parent._session, { backendNodeId } = await s.send('DOM.getFrameOwner', { frameId: this._id }), q = (await s.send('DOM.getBoxModel', { backendNodeId })).model.content, up = await this._parent._shift();
    return { x: q[0] + up.x, y: q[1] + up.y };
  }
  /** The element that holds this frame, in a world of the frame around it. */
  async _holder(world) { const { backendNodeId } = await this._parent._session.send('DOM.getFrameOwner', { frameId: this._id }); return (await world.ask('DOM.resolveNode', { backendNodeId, executionContextId: world.id })).object }
  async _owner(world) { return world.number((await this._holder(world)).objectId) }

  // ---- What scripts use
  url() { return this.#url }
  name() { return this.#name }
  parentFrame() { return this._parent ?? null }
  childFrames() { return [...this._children] }
  isDetached() { return !!this._detached }
  page() { return this._page }
  toString() { return `frame ${this.#url}` }

  _frameOf() { return this }
  _make(parts) { return new Locator(this, parts) }
  _run(name, timeout, f, o) { return run(`${this._as ?? 'frame'}.${name}`, timeout, [this._page.end, this._page._crash, this.end], f, o) }
}

/**
 * What a page does through its main frame, and a frame by itself. `as` is the word for errors: page or frame.
 * Playwright has these twice, too.
 */
const SHARED = {
  evaluate(as, frame, f, arg, o) { few(arguments.length - 2, `${as}.evaluate`, o); return on(as, 'evaluate', frame, async () => (await frame._in('main')).run(f, [arg], true)) },
  evaluateHandle(as, frame, f, arg, o) { few(arguments.length - 2, `${as}.evaluateHandle`, o); return on(as, 'evaluateHandle', frame, async () => { const w = await frame._in('main'); return handle(w, await w.run(f, [arg])) }) },
  $(as, frame, selector, o) { return on(as, '$', frame, async () => { const el = await search(frame, selector, o?.strict).look(); if (!el) return null; const h = await el.handle(); el.drop(); return h }) },
  $$(as, frame, selector) { return on(as, '$$', frame, () => handles(search(frame, selector))) },
  $eval(as, frame, selector, f, arg, o) { return on(as, '$eval', frame, () => evalOne(search(frame, selector, o?.strict), selector, f, arg)) },
  $$eval(as, frame, selector, f, arg) { return on(as, '$$eval', frame, () => evalAll(search(frame, selector), f, arg)) },
  isVisible(as, frame, selector, o) { return peek(as, 'isVisible', search(frame, selector, o?.strict)) },
  isHidden(as, frame, selector, o) { return peek(as, 'isHidden', search(frame, selector, o?.strict)) },
  waitForSelector(as, frame, selector, o) { const s = check(`${as}.waitForSelector`, o, []); if (s.visibility !== undefined) throw new Error('options.visibility is not supported, did you mean options.state?'); return waitFor(`${as}.waitForSelector`, search(frame, selector, s.strict), s, true) },
  waitForFunction(as, frame, f, arg, o) {
    const s = check(`${as}.waitForFunction`, o, []), polling = s.polling ?? 'raf';
    if (typeof polling === 'string' && polling !== 'raf') throw new Error(`Unknown polling option: ${polling}`);
    return on(as, 'waitForFunction', frame, async job => {
      if (typeof polling === 'number' && polling <= 0) throw new Error(`Cannot poll with non-positive interval: ${polling}`);
      for (;;) {
        const world = await job.race(frame._in('main')), id = ++polls;
        try { return handle(world, await job.race(world.run(f, [arg], false, { id, every: polling === 'raf' ? 0 : polling }))) } catch (e) {
          // The page went elsewhere: the question is asked again there.
          if (e.message !== LEFT || job.over) { if (!world.end.over) world.stop(id); throw e }
        }
      }
    }, s.timeout ?? frame._page._timeout());
  },
  waitForTimeout(as, frame, ms) { return on(as, 'waitForTimeout', frame, job => job.sleep(ms)) },
  title(as, frame) { return on(as, 'title', frame, () => own(frame, 'title')) },
  content(as, frame, o) { check(`${as}.content`, o, ['includeShadow']); return on(as, 'content', frame, () => own(frame, 'html')) },
  goto(as, frame, url, o) {
    const s = check(`${as}.goto`, o, []), { _page: page } = frame, until = waits(s);
    return on(as, 'goto', frame, job => {
      const base = page.context()._options.baseURL, headers = page._headers();
      return go(job, frame, base ? new URL(url, base).href : url, until, s.referer ?? headers.referer);
    }, s.timeout ?? page._navTimeout());
  },
  setContent(as, frame, html, o) {
    const s = check(`${as}.setContent`, o, []), until = waits(s);
    return on(as, 'setContent', frame, async job => {
      job.log(`setting frame content, waiting until "${until}"`);
      const world = await frame._in('own'), opened = new Promise(r => { const f = x => { if (x === frame) { frame._page._bus.off('opened', f); r() } }; frame._page._bus.on('opened', f); job.stop.promise.catch(() => frame._page._bus.off('opened', f)) });
      await world.use('write', html);
      await job.race(opened);
      await frame._until(job, until);
    }, s.timeout ?? frame._page._navTimeout());
  },
  waitForLoadState(as, frame, state = 'load', o) {
    const s = check(`${as}.waitForLoadState`, o, []);
    oneOf('state', state, WAITS);
    return on(as, 'waitForLoadState', frame, job => frame._until(job, state), s.timeout ?? frame._page._navTimeout(), { log: 'boxed' });
  },
  waitForNavigation(as, frame, o) { const s = check(`${as}.waitForNavigation`, o, []); return arrive(as, 'waitForNavigation', frame, s.url, s) },
  waitForURL(as, frame, url, o) {
    const s = check(`${as}.waitForURL`, o, []), until = waits(s);
    if (fits(frame.url(), url, frame._page.context()._options.baseURL)) return on(as, 'waitForURL', frame, job => frame._until(job, until), s.timeout ?? frame._page._navTimeout(), { log: 'boxed' });
    return arrive(as, 'waitForURL', frame, url, s).then(() => {});
  },
  addScriptTag(as, frame, o) { return tag(as, 'addScriptTag', frame, o, false) },
  addStyleTag(as, frame, o) { return tag(as, 'addStyleTag', frame, o, true) },
  dragAndDrop(as, frame, from, to, o) { return frame._drag(`${as}.dragAndDrop`, search(frame, from, o?.strict), search(frame, to, o?.strict), o) },
};
for (const name of ['textContent', 'innerText', 'innerHTML', 'getAttribute', 'inputValue', 'isEnabled', 'isDisabled', 'isEditable', 'isChecked', 'click', 'dblclick', 'tap', 'hover', 'check', 'uncheck', 'setChecked', 'fill', 'press', 'type', 'selectOption', 'setInputFiles', 'dispatchEvent', 'focus'])
  SHARED[name] = (as, frame, selector, ...rest) => act({}, as, name, search(frame, selector), rest);

let polls = 0;
const few = (n, name, o) => { if (o && typeof o === 'object') check(name, o, []); if (n > 2) throw new Error('Too many arguments. If you need to pass more than 1 argument to the function wrap them in an object.') };
const waits = o => oneOf('waitUntil', o.waitUntil === 'networkidle0' ? 'networkidle' : o.waitUntil, WAITS) ?? 'load';
const on = (as, name, frame, f, timeout = 0, o) => run(`${as}.${name}`, timeout, [frame._page.end, frame._page._crash, frame.end], f, o);
/** Asks the kit, again when the page changes meanwhile. */
async function own(frame, what) { for (;;) { try { return await (await frame._in('own')).use(what) } catch (e) { if (e.message !== LEFT) throw e } } }

for (const [name, f] of Object.entries(SHARED)) Frame.prototype[name] = function (...a) { return f('frame', this, ...a) };
Frame.prototype.frameElement = function () { return on('frame', 'frameElement', this, async () => { if (!this._parent) throw new Error('Frame has been detached.'); const w = await this._parent._in('main'); return new ElementHandle(w, await this._holder(w)) }) };
Frame.prototype._drag = function (name, from, to, o) { const s = check(name, o, []); return run(name, s.timeout ?? this._page._timeout(), [this._page.end, this._page._crash, this.end], job => drag(job, from, to, s)) };
giveFinders(Frame);

/** Goes to an address and waits. */
async function go(job, frame, url, until, referrer) {
  const { _page: page } = frame;
  job.log(`navigating to "${url}", waiting until "${until}"`);
  const others = [], f = (x, inside) => { if (x === frame && !inside) others.push([x.loader, x.url()]) };
  page._bus.on('went', f);
  try {
    const r = await job.race(frame._session.send('Page.navigate', { url, referrer, frameId: frame._id, referrerPolicy: 'unsafeUrl' }));
    if (r.isDownload || page._loads.has(r.loaderId)) throw new Error('Download is starting');
    if (r.errorText) throw new Error(`${r.errorText} at ${url}`);
    if (r.loaderId) {
      const at = () => { const i = others.findIndex(([l]) => l === r.loaderId); if (i >= 0 || frame.loader === r.loaderId) return true; if (others.length) throw new Error(`Navigation to "${url}" is interrupted by another navigation to "${others[0][1]}"`) };
      while (!at()) await job.race(new Promise(y => page._bus.once('went', y)));
    }
    await frame._until(job, until);
    return r.loaderId ? await answerOf(page, r.loaderId) : null;
  } finally { page._bus.off('went', f) }
}

/** The answer that brought a document. */
async function answerOf(page, loader) { const r = page._network.last(loader); return r ? r._answer.promise : null }

/** Waits for the next address that fits. */
function arrive(as, name, frame, url, o) {
  const { _page: page } = frame, until = waits(o), base = page.context()._options.baseURL;
  return on(as, name, frame, async job => {
    job.log(`waiting for navigation${url === undefined ? '' : ` to "${url instanceof RegExp || typeof url === 'string' ? url : 'by predicate'}"`} until "${until}"`);
    const got = Promise.withResolvers();
    const f = (x, inside) => { if (x !== frame) return; job.log(`navigated to "${x.url()}"`, 1); try { if (fits(x.url(), url, base)) got.resolve(inside ? null : x.loader) } catch (e) { got.reject(e) } };
    page._bus.on('went', f);
    try {
      const loader = await job.race(got.promise);
      await frame._until(job, until);
      return loader ? await answerOf(page, loader) : null;
    } finally { page._bus.off('went', f) }
  }, o.timeout ?? page._navTimeout(), { log: 'boxed' });
}

function tag(as, name, frame, o = {}, css) {
  return on(as, name, frame, async () => {
    let { url, path, content } = o;
    if (!url && !path && content === undefined) throw new Error('Provide an object with a `url`, `path` or `content` property');
    if (path) content = await readFile(path, 'utf8') + (css ? `/*# sourceURL=${path.replaceAll('\n', '')}*/` : `\n//# sourceURL=${path.replaceAll('\n', '')}`);
    const world = await frame._in('own'), r = await world.hold('tag', { url, content, type: o.type, css }), main = await frame._in('main');
    return new ElementHandle(main, await move(world, r.objectId, main));
  });
}

/** The fonts of a Chrome with a window. The small browser has others, and pages would come out a little different. */
const FONTS = {
  fontFamilies: { standard: 'Times', fixed: 'Courier', serif: 'Times', sansSerif: 'Helvetica', cursive: 'Apple Chancery', fantasy: 'Papyrus' },
  forScripts: [
    { script: 'jpan', fontFamilies: { standard: 'Hiragino Kaku Gothic ProN', fixed: 'Osaka-Mono', serif: 'Hiragino Mincho ProN', sansSerif: 'Hiragino Kaku Gothic ProN' } },
    { script: 'hang', fontFamilies: { standard: 'Apple SD Gothic Neo', serif: 'AppleMyungjo', sansSerif: 'Apple SD Gothic Neo' } },
    { script: 'hans', fontFamilies: { standard: ',PingFang SC,STHeiti', serif: 'Songti SC', sansSerif: ',PingFang SC,STHeiti', cursive: 'Kaiti SC' } },
    { script: 'hant', fontFamilies: { standard: ',PingFang TC,Heiti TC', serif: 'Songti TC', sansSerif: ',PingFang TC,Heiti TC', cursive: 'Kaiti TC' } },
  ],
};

// ---- Small things that events bring

export class ConsoleMessage {
  constructor(page, type, text, args, location, at) { this._page = page; this._type = type; this._text = text; this._args = args; this._location = location; this._at = at }
  type() { return this._type }
  text() { return this._text }
  args() { return this._args }
  location() { return this._location }
  page() { return this._page }
}
missing(ConsoleMessage, 'consoleMessage', ['timestamp', 'worker']);

export class Dialog {
  constructor(page, e) { this._page = page; this._e = e }
  type() { return this._e.type }
  message() { return this._e.message }
  defaultValue() { return this._e.defaultPrompt ?? '' }
  page() { return this._page }
  async #answer(name, accept, promptText) {
    if (this._over) throw new Error(`dialog.${name}: Cannot ${name} dialog which is already handled!`);
    this._over = true;
    await this._page._session.send('Page.handleJavaScriptDialog', { accept, promptText }).catch(e => { if (!this._page.end.over) throw e });
  }
  accept(text) { return this.#answer('accept', true, text) }
  dismiss() { return this.#answer('dismiss', false) }
}

export class FileChooser {
  constructor(page, element, multiple) { this._page = page; this._element = element; this._multiple = multiple }
  page() { return this._page }
  element() { return this._element }
  isMultiple() { return this._multiple }
  async setFiles(files, o) { await this._element.setInputFiles(files, o) }
}

export class Page extends Emitter {
  end = new End();
  _crash = new End();
  _bus = new EventEmitter().setMaxListeners(0);
  _frames = new Map();
  _loads = new Set();
  _routes = new Routes(() => this._settle());
  #sessions = new Set();
  #extra = {};
  #media = {};
  #limits = {};
  #early = [];
  #bindings = new Map();
  #ready = Promise.withResolvers();
  #here = Promise.withResolvers();

  constructor(context, session, target, hidden) {
    super();
    this._context = context; this._session = session; this._target = target; this._hidden = hidden;
    this._network = new Network(this);
    this.keyboard = new Keyboard(this);
    this.mouse = new Mouse(this);
    this.touchscreen = new Touchscreen(this);
    const v = context._options.viewport;
    this._size = v ? { ...v } : null;
    this._visited = this.#here.promise;
    this.end.then_(() => { for (const f of this._frames.values()) clearTimeout(f.idle) });
  }

  get request() { return this._context.request }
  _timeout() { return this.#limits.all ?? this._context._limits.all ?? 30000 }
  _navTimeout() { return this.#limits.nav ?? this.#limits.all ?? this._context._limits.nav ?? this._context._limits.all ?? 30000 }
  _headers() { return { ...this._context._options.extraHTTPHeaders, ...this.#extra } }

  // ---- Beginning

  /** Gets a page ready before its first script runs. */
  async _begin() {
    const s = this._session;
    await this._join(s, null);
    // A window that a page opens is shown to the script when it has its first document.
    const main = this.mainFrame();
    if (!this._hidden && (main.url() === '' || main.url() === ':')) await this.end.race(new Promise(r => { const f = x => { if (x === main) { this._bus.off('went', f); r() } }; this._bus.on('went', f) }));
  }

  /** Listens to a session (of the page or of a frame of another site) and gives it all settings. */
  async _join(s, root) {
    this.#sessions.add(s);
    s.end.then_(() => this.#sessions.delete(s));
    s.on('Page.frameAttached', e => this.#attached(s, e.frameId, e.parentFrameId));
    s.on('Page.frameNavigated', e => this.#navigated(s, e.frame));
    s.on('Page.navigatedWithinDocument', e => { const f = this._frames.get(e.frameId); if (f) { f._wentInside(e.url); this._bus.emit('went', f, true); this._frameTells('framenavigated', f) } });
    s.on('Page.frameDetached', e => { const f = this._frames.get(e.frameId); if (!f) return; if (e.reason !== 'swap') f._gone(); else if (f._session === s) f._loseAll() });
    s.on('Page.documentOpened', e => { const f = this._frames.get(e.frame.id); if (f) { f._clear(); this._bus.emit('opened', f) } });
    s.on('Page.lifecycleEvent', e => { const f = this._frames.get(e.frameId), n = { DOMContentLoaded: 'domcontentloaded', load: 'load' }[e.name]; if (f && n && f._session === s) f._fire(n) });
    s.on('Page.frameRequestedNavigation', e => { if (e.disposition === 'currentTab') { this._leaving = true; this._bus.emit('leaving', e.frameId) } });
    s.on('Page.frameStoppedLoading', e => { this._leaving = false; this._bus.emit('stayed', e.frameId) });
    s.on('Runtime.executionContextCreated', e => this.#born(s, e.context));
    s.on('Runtime.executionContextDestroyed', e => { const w = s.worlds.get(e.executionContextId); if (w) { s.worlds.delete(e.executionContextId); w.frame?._died(w) } });
    s.on('Runtime.executionContextsCleared', () => { const all = [...s.worlds.values()]; s.worlds.clear(); for (const w of all) w.frame._died(w) });
    s.on('Runtime.consoleAPICalled', e => this.#logged(s, e));
    s.on('Runtime.exceptionThrown', e => this._tell('pageerror', failure(e.exceptionDetails)));
    s.on('Runtime.bindingCalled', e => this.#called(s, e));
    s.on('Log.entryAdded', ({ entry: e }) => { if (e.source !== 'worker') this._tell('console', new ConsoleMessage(this, e.level, e.text, [], place(e.url, e.lineNumber, 0), e.timestamp)) });
    s.on('Page.javascriptDialogOpening', e => this.#asks(e));
    s.on('Page.fileChooserOpened', e => this.#chooser(e));
    s.on('Inspector.targetCrashed', () => this.#crashed());
    s.on('Target.attachedToTarget', e => this.#target(s, e));
    s.on('Target.detachedFromTarget', e => this._context._browser._sessions.get(e.sessionId)?.end.now(this.end.why ?? LEFT));
    s.worlds = new Map();
    s.early = [];
    const o = this._context._options, c = this._context;
    const tree = s.send('Page.getFrameTree').then(async ({ frameTree }) => {
      const list = [];
      const walk = (t, parent) => { list.push(this.#place(s, t.frame, parent)); for (const x of t.childFrames ?? []) walk(x, t.frame.id) };
      walk(frameTree, root?._parent?._id);
      await Promise.all(list.map(f => s.send('Page.createIsolatedWorld', { frameId: f._id, worldName: OWN, grantUniveralAccess: true }).catch(() => {})));
    });
    await Promise.all([
      s.send('Page.enable'), tree,
      s.send('Page.setLifecycleEventsEnabled', { enabled: true }),
      s.send('Page.addScriptToEvaluateOnNewDocument', { source: '', worldName: OWN }),
      this._network.start(s, root),
      s.send('Runtime.enable'), s.send('Log.enable'),
      s.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
      s.send('Emulation.setFocusEmulationEnabled', { enabled: true }),
      ...this.#settings(s, o, !root),
      ...[...c._early, ...this.#early].map(e => s.send('Page.addScriptToEvaluateOnNewDocument', { source: e })),
      ...(c._bindings.size || this.#bindings.size ? [s.send('Runtime.addBinding', { name: CALL })] : []),
      s.send('Runtime.runIfWaitingForDebugger'),
    ]);
  }

  #settings(s, o, main) {
    const out = [];
    if (main && this._size) out.push(this.#resize());
    if (main && this.listenerCount('filechooser')) out.push(s.send('Page.setInterceptFileChooserDialog', { enabled: true }));
    if (o.hasTouch) out.push(s.send('Emulation.setTouchEmulationEnabled', { enabled: true }));
    if (o.javaScriptEnabled === false) out.push(s.send('Emulation.setScriptExecutionDisabled', { value: true }));
    if (o.bypassCSP) out.push(s.send('Page.setBypassCSP', { enabled: true }));
    if (o.userAgent || o.locale) out.push(s.send('Emulation.setUserAgentOverride', { userAgent: o.userAgent ?? '', acceptLanguage: o.locale, userAgentMetadata: o.userAgent ? agent(o) : undefined }));
    if (o.locale) out.push(s.send('Emulation.setLocaleOverride', { locale: o.locale }).catch(e => { if (!/Another locale/.test(e.message)) throw e }));
    if (o.timezoneId) out.push(s.send('Emulation.setTimezoneOverride', { timezoneId: o.timezoneId }).catch(e => { if (/Invalid timezone/.test(e.message)) throw new Error(`Invalid timezone ID: ${o.timezoneId}`); if (!/override is already in effect/.test(e.message)) throw e }));
    if (o.geolocation) out.push(s.send('Emulation.setGeolocationOverride', o.geolocation));
    if (o.offline) out.push(this.#offline(s, true));
    if (Object.keys(this._headers()).length) out.push(s.send('Network.setExtraHTTPHeaders', { headers: this._headers() }));
    if (process.platform === 'darwin') out.push(s.send('Page.setFontFamilies', FONTS).catch(() => {}));
    out.push(this.#mediaTo(s));
    return out;
  }
  _each(f) { return Promise.all([...this.#sessions].map(s => Promise.resolve(f(s)).catch(e => { if (!s.end.over) throw e }))) }
  _settle() { return this._each(s => this._network.settle(s)) }
  #offline(s, offline) { return s.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }) }
  _setOffline(on) { return this._each(s => this.#offline(s, on)) }
  _setPlace(g) { return this._each(s => s.send('Emulation.setGeolocationOverride', g ?? {})) }
  _sendHeaders() { return this._each(s => s.send('Network.setExtraHTTPHeaders', { headers: this._headers() })) }
  _addEarly(text) { return this._each(s => s.send('Page.addScriptToEvaluateOnNewDocument', { source: text })) }

  /** The page has a size of its own, and its window gets the same: scripts of a page can see both. */
  async #resize() {
    const s = this._session, { width: w, height: h } = this._size;
    this._window ??= s.send('Browser.getWindowForTarget').then(r => r.windowId, () => null);
    await Promise.all([this._window.then(id => id && s.send('Browser.setWindowBounds', { windowId: id, bounds: { width: w, height: h } }).catch(() => {})), this.#measure()]);
  }
  #measure() {
    const { width, height } = this._size, o = this._context._options, wide = o.isMobile ? width > height : true, screen = this._screen ?? o.screen ?? this._size;
    return this._session.send('Emulation.setDeviceMetricsOverride', { mobile: !!o.isMobile, width, height, screenWidth: screen.width, screenHeight: screen.height, deviceScaleFactor: o.deviceScaleFactor ?? 1, screenOrientation: o.isMobile ? wide ? { angle: 90, type: 'landscapePrimary' } : { angle: 0, type: 'portraitPrimary' } : { angle: 0, type: 'landscapePrimary' } });
  }
  #mediaTo(s) {
    const o = this._context._options, m = this.#media, pick = (k, none) => { const v = m[k] === undefined ? o[k] === undefined ? none : o[k] : m[k]; return v === null || v === 'no-override' ? '' : v };
    return s.send('Emulation.setEmulatedMedia', { media: m.media ?? '', features: [
      { name: 'prefers-color-scheme', value: pick('colorScheme', 'light') }, { name: 'prefers-reduced-motion', value: pick('reducedMotion', 'no-preference') },
      { name: 'forced-colors', value: pick('forcedColors', 'none') }, { name: 'prefers-contrast', value: pick('contrast', 'no-preference') },
    ] });
  }

  // ---- Frames

  #place(s, f, parentId) {
    let frame = this._frames.get(f.id);
    if (!frame) { frame = new Frame(this, s, f.id, this._frames.get(parentId ?? f.parentId)); this._frames.set(f.id, frame); if (!frame._parent) this._main = frame }
    frame._session = s;
    if (f.url !== undefined) frame._went(f);
    // Worlds may be told of before their frame is.
    for (const c of s.early.splice(0)) this.#born(s, c);
    return frame;
  }
  #attached(s, id, parent) {
    const old = this._frames.get(id);
    // A frame that comes back into the process of the frame around it.
    if (old) { if (old._session !== s) { old._session = s; old._loseAll() } return }
    this._frameTells('frameattached', this.#place(s, { id }, parent));
  }
  #navigated(s, f) {
    let frame = this._frames.get(f.id);
    if (!frame && f.parentId === undefined && this._main) { this._frames.delete(this._main._id); frame = this._main; frame._id = f.id; this._frames.set(f.id, frame) }
    frame ??= this.#place(s, { id: f.id }, f.parentId);
    if (frame._session !== s && !s.end.over && frame._parent && frame._session.end.over) frame._session = s;
    for (const c of frame.childFrames()) c._gone();
    this._network.forget(frame);
    frame._went(f);
    this._leaving = false;
    this._bus.emit('went', frame, false);
    this._frameTells('framenavigated', frame);
  }
  _saw(frame) { try { const u = new URL(frame.url()); if (/^https?:$/.test(u.protocol)) this._context._origins.add(u.origin) } catch {} }
  #born(s, c) {
    const frame = this._frames.get(c.auxData?.frameId), kind = c.auxData?.isDefault ? 'main' : c.name === OWN ? 'own' : '';
    if (!kind) return;
    if (!frame) return void s.early.push(c);
    if (frame._session !== s) return;
    const w = new World(s, c.id, frame, kind);
    s.worlds.set(c.id, w);
    frame._born(kind, w);
  }
  async #target(s, { sessionId, targetInfo: t, waitingForDebugger }) {
    const x = this._context._browser._open(sessionId);
    const frame = t.type === 'iframe' && this._frames.get(t.targetId);
    if (frame) {
      frame._loseAll();
      frame._session = x;
      return this._join(x, frame).catch(() => {});
    }
    if (t.type !== 'worker') { x.tell('Runtime.runIfWaitingForDebugger'); return s.tell('Target.detachFromTarget', { sessionId }) }
    // Of a worker only its messages, errors and requests are of interest.
    x.worlds = new Map();
    x.on('Runtime.consoleAPICalled', e => this.#logged(x, e, true));
    x.on('Runtime.exceptionThrown', e => this._tell('pageerror', failure(e.exceptionDetails)));
    x.on('Target.attachedToTarget', e => this.#target(x, e));
    const of = [...this._frames.values()].find(f => f._session === s) ?? this._main;
    this.#sessions.add(x);
    x.end.then_(() => this.#sessions.delete(x));
    await Promise.all([this._network.start(x, of), x.send('Runtime.enable'), x.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }), x.send('Runtime.runIfWaitingForDebugger')]).catch(() => {});
  }

  // ---- What the page tells

  _frameTells(event, frame) { if (this._hidden) return; this.emit(event, frame); this._context.emit(event, frame) }
  /** An event of the page that its context has, too. */
  _tell(event, x) {
    if (this._hidden) return;
    this.emit(event, x);
    if (event === 'pageerror') this._context.emit('weberror', { page: () => this, error: () => x }); else this._context.emit(event, x);
  }
  #logged(s, e) {
    const type = e.type;
    if (!this.listenerCount('console') && !this._context.listenerCount('console')) { for (const a of e.args) if (a.objectId) s.tell('Runtime.releaseObject', { objectId: a.objectId }); return }
    const world = s.worlds.get(e.executionContextId) ?? { session: s, frame: this._main, end: s.end, ask: (m, p) => s.send(m, p) };
    const at = e.stackTrace?.callFrames[0];
    this._tell('console', new ConsoleMessage(this, type, e.args.map(look).join(' '), e.args.map(a => handle(world, a)), place(at?.url, at?.lineNumber, at?.columnNumber), e.timestamp));
  }
  #asks(e) {
    const d = new Dialog(this, e);
    if (this._context._listening('dialog') || this.listenerCount('dialog')) return this._tell('dialog', d);
    // Nobody listens: a question would stop the page for ever.
    (e.type === 'beforeunload' ? d.accept() : d.dismiss()).catch(() => {});
  }
  async #chooser(e) {
    const f = this._frames.get(e.frameId);
    if (!f || !e.backendNodeId) return;
    try {
      const w = await f._in('main'), { object } = await w.ask('DOM.resolveNode', { backendNodeId: e.backendNodeId, executionContextId: w.id });
      this._tell('filechooser', new FileChooser(this, new ElementHandle(w, object), e.mode === 'selectMultiple'));
    } catch {}
  }
  _heard(event) { if (event === 'filechooser' && !this.#chooses) { this.#chooses = true; this._session.tell('Page.setInterceptFileChooserDialog', { enabled: true }) } }
  #chooses = false;
  #crashed() { if (this._crash.over) return; this._crash.now('Target crashed '); this.emit('crash', this) }
  /** The page is gone. */
  _over() {
    if (this.end.over) return;
    this.end.now(this._context._browser._why());
    for (const s of this.#sessions) s.end.now(this.end.why);
    if (!this._hidden) { this.emit('close', this); this._context.emit('pageclose', this) }
  }

  /** Watches whether the page is asked to go elsewhere, and waits until it has arrived. */
  _departure() {
    const main = this._main;
    let going = false, arrived;
    const done = Promise.withResolvers(), leave = id => { if (id === main._id) going = true }, arrive = f => { if (f === main) { arrived = true; done.resolve() } }, stay = id => { if (id === main._id && going) done.resolve() };
    this._bus.on('leaving', leave).on('went', arrive).on('stayed', stay);
    return { done: () => going && !arrived ? done.promise : Promise.resolve(), off: () => { this._bus.off('leaving', leave).off('went', arrive).off('stayed', stay) } };
  }

  // ---- Functions of Node in the page

  async _expose(name, f, withSource) {
    if (this.#bindings.has(name) || this._context._bindings.has(name)) throw new Error(`page.${withSource ? 'exposeBinding' : 'exposeFunction'}: Function "${name}" has been already registered`);
    this.#bindings.set(name, { f, withSource });
    await this._bind(name);
  }
  _knows(name) { return this.#bindings.has(name) }
  /** `known`: new frames get it from the context already. */
  async _bind(name) {
    const text = bound(name);
    this.#early.push(text);
    await this._each(async s => {
      if (!s.worlds.size && s !== this._session) return;
      await s.send('Runtime.addBinding', { name: CALL });
      await s.send('Page.addScriptToEvaluateOnNewDocument', { source: text });
      await Promise.all([...s.worlds.values()].filter(w => w.kind === 'main').map(w => w.ask('Runtime.evaluate', { expression: text, contextId: w.id }).catch(() => {})));
    });
  }
  async #called(s, e) {
    const world = s.worlds.get(e.executionContextId);
    if (!world || e.name !== CALL) return;
    const { name, id } = JSON.parse(e.payload), b = this.#bindings.get(name) ?? this._context._bindings.get(name);
    if (!b) return;
    try {
      const args = await world.run((id) => { const all = globalThis[Symbol.for('owl-headless')]; return all.args(id) }, [id], true);
      const r = await (b.withSource ? b.f({ page: this, context: this._context, frame: world.frame }, ...args) : b.f(...args));
      await world.run(([id, r]) => { globalThis[Symbol.for('owl-headless')].done(id, r) }, [[id, r]], true);
    } catch (error) {
      const x = error instanceof Error ? { name: error.name, message: error.message, stack: error.stack } : { value: error };
      await world.run(([id, x]) => { globalThis[Symbol.for('owl-headless')].failed(id, x) }, [[id, x]], true).catch(() => {});
    }
  }

  // ---- What scripts use

  mainFrame() { return this._main }
  frames() { const out = [], walk = f => { out.push(f); for (const c of f._children) walk(c) }; if (this._main) walk(this._main); return out }
  frame(what) {
    const o = typeof what === 'string' ? { name: what } : what ?? {};
    if (o.name === undefined && o.url === undefined) throw new Error('Either name or url matcher should be specified');
    return this.frames().find(f => o.name !== undefined ? f.name() === o.name : fits(f.url(), o.url, this._context._options.baseURL)) ?? null;
  }
  context() { return this._context }
  url() { return this._main?.url() || 'about:blank' }
  async opener() { return this._opener && !this._opener.isClosed() ? this._opener : null }
  isClosed() { return this.end.over }
  viewportSize() { return this._size ? { width: this._size.width, height: this._size.height } : null }
  /** What is seen of the page, in its own measure: a phone shows a page made for a screen smaller, so more of it. */
  _view() { return own(this._main, 'view') }
  _frameOf() { return this._main }
  _make(parts) { return new Locator(this._main, parts) }
  setDefaultTimeout(ms) { this.#limits.all = ms }
  setDefaultNavigationTimeout(ms) { this.#limits.nav = ms }
  #do(name, f, timeout = 0, o) { return run(`page.${name}`, timeout, [this.end], f, o) }

  close(o) {
    const s = check('page.close', o, ['reason']);
    return run('page.close', 0, [], async () => {
      if (this.end.over) return;
      if (s.runBeforeUnload) return void await this._session.send('Page.close');
      const gone = new Promise(r => this.end.then_(r));
      this._context._browser._root.tell('Target.closeTarget', { targetId: this._target });
      await gone;
      await this._last?.();
    });
  }
  reload(o) { return this.#history('reload', o, async () => { await this._session.send('Page.reload'); return true }) }
  goBack(o) { return this.#history('goBack', o, () => this.#past(-1)) }
  goForward(o) { return this.#history('goForward', o, () => this.#past(1)) }
  async #past(by) {
    const h = await this._session.send('Page.getNavigationHistory'), e = h.entries[h.currentIndex + by];
    if (!e) return false;
    await this._session.send('Page.navigateToHistoryEntry', { entryId: e.id });
    return true;
  }
  #history(name, o, f) {
    const s = check(`page.${name}`, o, []), until = waits(s);
    return this.#do(name, async job => {
      job.log(`waiting for navigation until "${until}"`);
      let loader;
      const went = new Promise(r => { const g = (x, inside) => { if (x === this._main) { loader = inside ? null : x.loader; this._bus.off('went', g); r() } }; this._bus.on('went', g); job.stop.promise.catch(() => this._bus.off('went', g)) });
      if (!await job.race(f())) return null;
      await job.race(went);
      await this._main._until(job, until);
      return loader ? answerOf(this, loader) : null;
    }, s.timeout ?? this._navTimeout());
  }
  bringToFront() { return this.#do('bringToFront', async () => { await this._session.send('Page.bringToFront') }) }
  setViewportSize(size) {
    return this.#do('setViewportSize', async () => {
      for (const k of ['width', 'height']) if (!Number.isInteger(size?.[k])) throw new Error(`viewportSize.${k}: expected integer, got ${typeof size?.[k]}`);
      this._size = { width: size.width, height: size.height };
      this._screen = this._size;
      await this.#resize();
    });
  }
  emulateMedia(o = {}) {
    const s = check('page.emulateMedia', o, []);
    return this.#do('emulateMedia', async () => {
      oneOf('media', s.media ?? undefined, ['screen', 'print']); oneOf('colorScheme', s.colorScheme ?? undefined, ['dark', 'light', 'no-preference']); oneOf('reducedMotion', s.reducedMotion ?? undefined, ['reduce', 'no-preference']); oneOf('forcedColors', s.forcedColors ?? undefined, ['active', 'none']); oneOf('contrast', s.contrast ?? undefined, ['no-preference', 'more']);
      for (const k of ['media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast']) if (s[k] !== undefined) this.#media[k] = s[k];
      await this._each(x => this.#mediaTo(x));
    });
  }
  setExtraHTTPHeaders(h) { return this.#do('setExtraHTTPHeaders', async () => { this.#extra = headers(h); await this._sendHeaders() }) }
  addInitScript(script, arg, o) { check('page.addInitScript', o, []); return this.#do('addInitScript', async () => { const text = await early(script, arg); this.#early.push(text); await this._addEarly(text) }) }
  exposeFunction(name, f) { return this._expose(name, f, false) }
  exposeBinding(name, f, o) { check('page.exposeBinding', o, ['handle']); return this._expose(name, f, true) }
  route(what, f, o) { return this.#do('route', () => this._routes.add(what, f, check('page.route', o, []))) }
  unroute(what, f) { return this.#do('unroute', () => this._routes.remove(what, f)) }
  unrouteAll(o) { check('page.unrouteAll', o, ['behavior']); return this.#do('unrouteAll', () => this._routes.remove()) }
  waitForEvent(event, o) { return this._event('page.waitForEvent', event, o) }
  #request(name, event, what, o) {
    const own = typeof what === 'function', base = this._context._options.baseURL;
    return this._event(`page.${name}`, event, { ...check(`page.${name}`, o, []), predicate: own ? what : x => fits(x.url(), what, base) }, own ? '' : `waiting for ${event} ${what instanceof RegExp ? what : `"${what}"`}`);
  }
  waitForRequest(what, o) { return this.#request('waitForRequest', 'request', what, o) }
  waitForResponse(what, o) { return this.#request('waitForResponse', 'response', what, o) }
  screenshot(o) { return this._shot('page.screenshot', o) }
  _shot(name, o, element) { return picture(this, name, o, element) }
  pdf(o) { return pdf(this, o) }
  async [Symbol.asyncDispose]() { await this.close() }
}
for (const [name, f] of Object.entries(SHARED)) Page.prototype[name] = function (...a) { return f('page', this._main, ...a) };
giveFinders(Page);
missing(Page, 'page', ['addLocatorHandler', 'removeLocatorHandler', 'ariaSnapshot', 'ariaSnapshotJSON', 'cancelPickLocator', 'pickLocator', 'clearConsoleMessages', 'clearPageErrors', 'consoleMessages', 'pageErrors', 'requests', 'hideHighlight', 'pause', 'requestGC', 'routeFromHAR', 'routeWebSocket', 'video', 'workers', 'getByRef']);
missingThings(Page, 'page', ['clock', 'coverage', 'localStorage', 'sessionStorage', 'screencast', 'webmcp', 'accessibility']);
missing(Frame, 'frame', ['ariaSnapshot']);
missingThings(Frame, 'frame', ['webmcp']);
missing(Locator, 'locator', ['ariaSnapshot', 'ariaSnapshotJSON', 'highlight', 'hideHighlight', 'describe', 'description', 'drop', 'normalize', 'visible', 'toCode', 'getByRef', 'waitForFunction', 'within']);

// ---- Pieces

const place = (url = '', line = 0, column = 0) => ({ url, line, column, lineNumber: line, columnNumber: column });

/** An error that a page threw and nobody caught. */
function failure(d) {
  const x = d.exception, e = new Error('');
  if (x?.subtype !== 'error') {
    e.name = '';
    e.message = x ? 'value' in x ? String(x.value) : x.unserializableValue ?? x.description ?? x.type : d.text;
    e.stack = '';
    return e;
  }
  const own = k => x.preview?.properties.find(p => p.name === k)?.value, [head, ...rest] = (x.description ?? d.text).split('\n    at '), i = head.indexOf(': ');
  e.name = own('name') ?? (i >= 0 ? head.slice(0, i) : x.className ?? 'Error');
  e.message = i >= 0 ? head.slice(i + 2) : /^\w*Error$/.test(head) ? '' : head;
  e.stack = [`${e.name}: ${e.message}`, ...rest].join('\n    at ');
  return e;
}

export function headers(h) {
  const out = {};
  for (const [k, v] of Object.entries(h ?? {})) { if (typeof v !== 'string') throw new Bare(`Expected value of header "${k}" to be String, but "${typeof v}" is found.`); out[k.toLowerCase()] = v }
  return out;
}

/** The text of a script that runs before those of a page. */
export async function early(script, arg) {
  if (typeof script === 'function') return `${source(script)}(${arg === undefined ? 'undefined' : JSON.stringify(arg)})`;
  if (typeof script === 'string') return script;
  if (script?.content !== undefined) return script.content;
  if (script?.path) return await readFile(script.path, 'utf8') + `\n//# sourceURL=${script.path.replaceAll('\n', '')}`;
  throw new Error('Either path or content property must be present');
}

const CALL = '__owl_headless_call';
/** The text that puts a function of Node into a page. Arguments stay in the page until they are fetched, so they may be anything. */
export const bound = name => `(${(call, name) => {
  const key = Symbol.for('owl-headless');
  if (!globalThis[key]) {
    const send = globalThis[call], open = new Map();
    let last = 0;
    delete globalThis[call];
    Object.defineProperty(globalThis, key, { value: {
      call: (name, args) => new Promise((yes, no) => { const id = ++last; open.set(id, { args, yes, no }); send(JSON.stringify({ name, id })) }),
      args: id => open.get(id).args,
      done: (id, r) => { open.get(id).yes(r); open.delete(id) },
      failed: (id, x) => { const e = 'message' in x ? Object.assign(new Error(x.message), { name: x.name, stack: x.stack }) : x.value; open.get(id).no(e); open.delete(id) },
    } });
  }
  globalThis[name] ??= (...args) => globalThis[key].call(name, args);
}})(${JSON.stringify(CALL)}, ${JSON.stringify(name)})`;

/** What a browser with this name would say about itself in the newer headers. */
function agent(o) {
  const u = o.userAgent, m = { mobile: !!o.isMobile, model: '', architecture: 'x86', platform: 'Windows', platformVersion: '' };
  const android = /Android (\d+(?:\.\d+)?(?:\.\d+)?)?/.exec(u), ios = /(iPhone|iPad).*? OS (\d+(?:_\d+)*)/.exec(u), mac = /Mac OS X (\d+(?:_\d+)*)/.exec(u), windows = /Windows\D+(\d+(?:\.\d+)?(?:\.\d+)?)/.exec(u);
  if (android) { m.platform = 'Android'; m.platformVersion = android[1] ?? ''; m.architecture = 'arm'; m.model = /; ([^;)]+?)(?: Build\/[^)]*)?\)/.exec(u)?.[1] ?? '' }
  else if (ios) { m.platform = 'iOS'; m.platformVersion = ios[2]; m.architecture = 'arm' }
  else if (mac) { m.platform = 'macOS'; m.platformVersion = mac[1]; if (!u.includes('Intel')) m.architecture = 'arm' }
  else if (windows) m.platformVersion = windows[1];
  else if (/linux/i.test(u)) m.platform = 'Linux';
  if (u.includes('ARM')) m.architecture = 'arm';
  return m;
}
