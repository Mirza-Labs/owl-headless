// Handles and locators, and everything that is done with an element.
// The order of ways to scroll and the texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { CLOSED, check, here, lacks, named, oneOf, run } from './job.mjs';
import { documents, shown, want } from './selector.mjs';
import { LEFT, look } from './world.mjs';
import { typeOf } from './network.mjs';

const PAUSES = [0, 20, 100, 100, 500];
const STATES = ['attached', 'detached', 'visible', 'hidden'];
const DETACHED = 'Element is not attached to the DOM';

// ---- Handles

export class JSHandle {
  constructor(world, object) { this._world = world; this._object = object }
  /** For World.run: the object, or an error when it belongs to another world. */
  asHandle(world) {
    if (this._gone) throw new Error(CLOSED);
    if (world !== this._world) throw new Error('JSHandles can be evaluated only in the context they were created!');
    return this._object.objectId;
  }
  _run(name, f, timeout = 0) { return run(`${this._name ?? 'jsHandle'}.${name}`, timeout, [this._world.frame._page.end], f, { log: timeout ? '' : 'none' }) }
  evaluate(f, arg, o) { check('jsHandle.evaluate', o, []); return this._run('evaluate', () => this._world.run(f, [this, arg], true)) }
  evaluateHandle(f, arg, o) { check('jsHandle.evaluateHandle', o, []); return this._run('evaluateHandle', async () => handle(this._world, await this._world.run(f, [this, arg]))) }
  jsonValue() {
    return this._run('jsonValue', async () => {
      if (this._gone) throw new Error(CLOSED);
      return this._object.objectId ? this._world.value(this._object.objectId) : plain(this._object);
    });
  }
  async getProperties() {
    return this._run('getProperties', async () => {
      const map = new Map();
      if (!this._object.objectId) return map;
      const r = await this._world.ask('Runtime.getProperties', { objectId: this._object.objectId, ownProperties: true, generatePreview: true });
      for (const p of r.result) if (p.enumerable && p.value) map.set(p.name, handle(this._world, p.value));
      return map;
    });
  }
  async getProperty(name) { return this._run('getProperty', async () => handle(this._world, await this._world.run((o, k) => o[k], [this, name]))) }
  asElement() { return null }
  async dispose() {
    if (this._gone) return;
    this._gone = true;
    if (this._object.objectId) this._world.session.tell('Runtime.releaseObject', { objectId: this._object.objectId });
  }
  toString() { return look(this._object) }
}

const plain = o => o.unserializableValue ? o.unserializableValue.endsWith('n') ? BigInt(o.unserializableValue.slice(0, -1)) : Number(o.unserializableValue) : o.subtype === 'null' ? null : o.value;

/** A handle for an answer of Chrome. Plain values have no object, but can be handed on all the same. */
export function handle(world, object) {
  if (object.subtype === 'node') return new ElementHandle(world, object);
  const h = new JSHandle(world, object);
  return h;
}

// ---- What is acted on: an element that is there already, or one to be looked for

/** Looks for an element. `parts` as in selector.mjs, below `from` when that is given (an ElementHandle). */
class Search {
  constructor(frame, parts, strict, from) { this.frame = frame; this.parts = parts; this.strict = strict; this.from = from }
  get name() { return shown(this.parts) }

  /** The frame and the last parts, after going into all frames on the way. Undefined while one of them is not there. */
  async place() {
    let frame = this.frame, from;
    const docs = documents(this.parts);
    for (const [i, d] of docs.entries()) {
      const world = await frame._in('own');
      from = !i && this.from ? await this.from._number(world) : 0;
      if (i === docs.length - 1) return { frame, world, parts: d.parts, from };
      const found = await world.use('find', d.parts, from, true);
      if (!found) return;
      this.one(found);
      if (found.tag !== 'IFRAME' && found.tag !== 'FRAME') throw new Error(`Error: Selector "${docs.slice(0, i + 1).at(-1).from.map(p => p.text ?? shown([p])).join(' >> ')}" resolved to ${found.shown}, <iframe> was expected`);
      frame = await contentOf(world, found.id);
      if (!frame) return;
    }
  }
  /** An error when more than one was found where one was meant. */
  one(found) {
    if (found?.many) throw new Error(`Error: strict mode violation: ${this.name} resolved to ${found.many} elements:\n${found.shown.map((s, i) => `    ${i + 1}) ${s}`).join('\n')}${found.many > 10 ? '\n    ...' : ''}\n`);
    return found;
  }
  /** One look: the element, or undefined. */
  async look() {
    return retry(async () => {
      const p = await this.place();
      if (!p) return;
      const found = this.one(await p.world.use('find', p.parts, p.from, this.strict));
      return found ? new Found(p.frame, p.world, found.id, found.shown, found.visible) : undefined;
    });
  }
  /** Reads something from the element in the moment it is found. */
  async read(what, args) {
    return retry(async () => {
      const p = await this.place(), found = p && this.one(await p.world.use('read', p.parts, p.from, this.strict, what, args));
      return found || undefined;
    });
  }
  /** Asks about all elements. Nothing is waited for. */
  async many(ask, nothing, ...args) { return retry(async () => { const p = await this.place(); return p ? ask(p, ...args) : nothing }) }
}

/** When a page is left while we look, we look again in the new one. */
async function retry(f) {
  for (;;) {
    try { return await f() } catch (e) { if (e.message !== LEFT && !/^Frame was detached/.test(e.message)) throw e; if (/^Frame/.test(e.message)) return undefined }
  }
}

/** An element, by its number in the kit of its document. */
class Found {
  constructor(frame, world, id, text, visible) { this.frame = frame; this.world = world; this.id = id; this.shown = text; this.visible = visible }
  use(name, ...args) { return this.world.use(name, this.id, ...args) }
  async object() { return this.#object ??= (await this.world.hold('get', this.id)).objectId }
  #object;
  drop() { this.world.use('drop', [this.id]).catch(() => {}); if (this.#object) this.world.session.tell('Runtime.releaseObject', { objectId: this.#object }) }
  /** The same element for the scripts of the page. */
  async handle(kind = 'main') {
    const world = await this.frame._in(kind);
    return new ElementHandle(world, await move(this.world, await this.object(), world));
  }
}

/** An object of the DOM in another world of the same document. */
export async function move(from, objectId, to) {
  if (from === to) return { type: 'object', subtype: 'node', objectId };
  const { node } = await from.ask('DOM.describeNode', { objectId });
  try { return (await to.ask('DOM.resolveNode', { backendNodeId: node.backendNodeId, executionContextId: to.id })).object } catch { throw new Error(DETACHED) }
}

async function contentOf(world, id) {
  const { objectId } = await world.hold('get', id), { node } = await world.ask('DOM.describeNode', { objectId });
  return node.frameId && world.frame._page._frames.get(node.frameId);
}

// ---- Waiting until something can be done with an element

const WAITED = { click: ['visible', 'enabled', 'stable'], hover: ['visible', 'stable'], fill: ['visible', 'enabled', 'editable'], select: ['visible', 'enabled'], scroll: ['stable'] };
const list = a => a.length < 2 ? a.join() : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;

/** Does `act` with an element, again and again until it worked. An answer { not: text } means: not yet. */
async function until(job, el, what, act, force) {
  job.log(`attempting ${what} action`);
  for (let i = 0; ; i++) {
    if (i) {
      job.log(`retrying ${what} action`, 1);
      const ms = PAUSES[Math.min(i - 1, PAUSES.length - 1)] || 0;
      if (ms || i > 1) { job.log(`waiting ${ms || 20}ms`, 1); await job.sleep(ms || 20) }
    }
    const r = await job.race(act(i));
    if (r === 'gone') throw Object.assign(new Error(DETACHED), { gone: true });
    if (!r?.not) return r;
    if (force) throw new Error(r.not[0].toUpperCase() + r.not.slice(1));
    job.log(r.not, 2);
  }
}

/** Waits for the states of an element. 'ok', 'gone' or what is missing. */
async function ready(job, el, kind, follow) {
  const states = WAITED[kind];
  job.log(`waiting for element to be ${list(states)}`, 1);
  const s = await el.use('ready', kind === 'scroll' ? ['visible', 'stable'] : states, follow);
  if (s === 'ok' || s === 'gone') return s;
  return { not: `element is not ${s}` };
}

/** Finds an element and does something with it. When it goes away meanwhile, it is looked for again. */
async function withElement(job, target, f, quiet) {
  if (target instanceof ElementHandle) { const el = await target._found(); return f(el) }
  if (!quiet) job.log(`waiting for ${target.name}`);
  return job.again(async () => {
    const el = await target.look();
    if (!el) return;
    if (!quiet) job.log(`locator resolved to ${el.shown}`, 1);
    try { return { r: await f(el) } } catch (e) {
      if (!e.gone && e.message !== LEFT) throw e;
      job.log('element was detached from the DOM, retrying');
    } finally { el.drop() }
  }).then(x => x.r);
}

const ALIGN = [undefined, { block: 'end', inline: 'end' }, { block: 'center', inline: 'center' }, { block: 'start', inline: 'start' }];

/** Brings an element into view and gives the point to press, or why there is none. */
async function point(job, el, o, i) {
  const objectId = await el.object(), { frame, world } = el, page = frame._page;
  job.log('scrolling into view if needed', 1);
  // What lies over an element often does so only at one place: later tries scroll it elsewhere.
  const align = ALIGN[i % 4];
  if (align && !o.force) await el.use('align', align);
  else {
    const r = await world.ask('DOM.scrollIntoViewIfNeeded', { objectId, ...(o.position ? { rect: { ...await corner(el, o.position), width: 0, height: 0 } } : {}) }).catch(e => e);
    if (r instanceof Error) { if (/detached/.test(r.message)) return 'gone'; if (/layout object/.test(r.message)) return { not: 'element is not visible' }; throw r }
  }
  job.log('done scrolling', 1);
  const view = await page._view();
  let p;
  if (o.position) {
    const box = await boxOf(el), c = await corner(el, o.position);
    if (!box) return { not: 'element is not visible' };
    p = { x: box.x + c.x, y: box.y + c.y };
    if (p.x < 0 || p.y < 0 || p.x > view.width || p.y > view.height) return { not: 'element is outside of the viewport' };
  } else {
    const q = await world.ask('DOM.getContentQuads', { objectId }).catch(() => null);
    if (!q?.quads.length) return { not: 'element is not visible' };
    const shift = await frame._shift(), size = c => { let a = 0; for (let k = 0; k < 4; k++) { const m = c[k], n = c[(k + 1) % 4]; a += (m.x * n.y - n.x * m.y) / 2 } return Math.abs(a) };
    const quads = q.quads.map(k => [0, 2, 4, 6].map(n => ({ x: Math.min(Math.max(k[n] + shift.x, 0), view.width), y: Math.min(Math.max(k[n + 1] + shift.y, 0), view.height) }))).filter(c => size(c) > 0.99);
    if (!quads.length) return { not: 'element is outside of the viewport' };
    p = { x: quads[0].reduce((a, c) => a + c.x, 0) / 4, y: quads[0].reduce((a, c) => a + c.y, 0) / 4 };
  }
  return p;
}

/** A place counted from inside the border, as from the outside of it. */
async function corner(el, position) { const b = await el.use('border'); return { x: b.left + position.x, y: b.top + position.y } }

/** What is at a point of the page, seen from the outermost frame inwards: 'ok', or what is in the way. */
async function reach(el, p) {
  const { frame, world } = el;
  for (let f = frame; f.parentFrame(); f = f.parentFrame()) {
    const up = f.parentFrame(), w = await up._in('own'), owner = await f._owner(w), at = await up._origin();
    const h = await w.use('hit', owner, p.x - at.x, p.y - at.y);
    if (h !== 'ok') return h;
  }
  const at = await frame._origin();
  return world.use('hit', el.id, p.x - at.x, p.y - at.y);
}

export async function boxOf(el) {
  const r = await el.world.ask('DOM.getBoxModel', { objectId: await el.object() }).catch(() => null);
  if (!r) return null;
  const q = r.model.border, s = await el.frame._shift(), xs = [q[0], q[2], q[4], q[6]], ys = [q[1], q[3], q[5], q[7]];
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x: x + s.x, y: y + s.y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

const KEYS = ['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift'];

/** Points at an element and does `act` there, when nothing is in the way. */
async function press(job, el, what, kind, o, act) {
  const { _page: page } = el.frame, force = !!o.force;
  const pressed = await until(job, el, what, async i => {
    if (!force) { const s = await ready(job, el, kind); if (s !== 'ok') return s; job.log(`element is ${list(WAITED[kind])}`, 1) }
    const p = await point(job, el, o, force ? 0 : i);
    if (p === 'gone' || p.not) return p;
    if (!force) { const h = await reach(el, p); if (h !== 'ok') return { not: `${h} intercepts pointer events` } }
    if (o.trial) return p;
    const old = o.modifiers && page.keyboard._only(o.modifiers.map(k => oneOf('modifiers', k, KEYS)));
    if (old) await old.set;
    const guarded = !force && what !== 'hover';
    if (guarded) await el.use('guard', what === 'tap' ? ['touchstart', 'pointerdown', 'mousedown', 'click'] : ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick']);
    let h = 'ok';
    try { job.log(`performing ${what} action`, 1); await act(p) } finally {
      if (old) await page.keyboard._only(old.before).set;
      // A page that is about to leave answers only when it has left, and then the press has worked.
      if (guarded && !page._leaving) h = await el.world.use('guarded').catch(() => 'ok');
    }
    if (h !== 'ok') return { not: `${h} intercepts pointer events` };
    job.log(`${what} action done`, 1);
    return p;
  }, force);
  return pressed;
}

/** Waits for a page that the action has asked for, as a click on a link does. */
async function settled(job, page, o, f) {
  if (o.noWaitAfter || o.trial) return f();
  const watch = page._departure();
  try {
    const r = await f();
    job.log('waiting for scheduled navigations to finish', 1);
    // Chrome tells about it before it answers this.
    await page._session.send('Runtime.evaluate', { expression: '0' }).catch(() => {});
    await job.race(watch.done());
    job.log('navigations have finished', 1);
    return r;
  } finally { watch.off() }
}

async function click(job, el, o, count = o.clickCount ?? 1, what = 'click') {
  const { _page: page } = el.frame;
  await settled(job, page, o, () => press(job, el, what, 'click', o, p => page.mouse._click(p.x, p.y, { ...o, clickCount: count })));
}

async function setChecked(job, el, on, o) {
  // When the press has led to another page there is nothing left to look at.
  const now = async () => { const c = await el.use('chosen').catch(e => { if (e.message === LEFT) return on; throw e }); if (c === 'error') throw new Error('Error: Not a checkbox or radio button'); return c };
  if (await now() === on) return;
  if (!on && await el.use('radio')) throw new Error('Cannot uncheck radio button. Radio buttons can only be unchecked by selecting another radio button in the same group.');
  await click(job, el, o);
  if (!o.trial && await now() !== on) throw new Error('Clicking the checkbox did not change its state');
}

async function fill(job, el, value, o) {
  job.log(`fill("${value}")`, 1);
  const page = el.frame._page;
  await until(job, el, 'fill', async () => {
    if (!o.force) { const s = await ready(job, el, 'fill', 'field'); if (s !== 'ok') return s }
    if (await el.use('fill', value) === 'set') return;
    if (value) await page.keyboard._insert(value); else await page.keyboard._press('Delete');
  }, o.force);
}

async function select(job, el, values, o) {
  const wanted = [];
  for (const v of values === null ? [] : Array.isArray(values) ? values : [values]) {
    if (v instanceof ElementHandle) wanted.push({ id: await v._number(el.world) });
    else if (typeof v === 'string') wanted.push({ either: v });
    else if (v && typeof v === 'object') wanted.push({ value: v.value, label: v.label, index: v.index });
    else throw new Error(`options: expected string or object, got ${v === null ? 'null' : typeof v}`);
  }
  return until(job, el, 'select option', async () => {
    if (!o.force) { const s = await ready(job, el, 'select', 'field'); if (s !== 'ok') return s }
    const r = await el.use('choose', wanted);
    return typeof r === 'string' ? { not: r } : r;
  }, o.force);
}

/** Files given as paths or as { name, mimeType, buffer }. */
export function fileList(files) {
  const all = Array.isArray(files) ? files : [files];
  if (all.length && all.every(f => typeof f === 'string')) {
    for (const f of all) if (statSync(f).isDirectory()) throw lacks('uploads of folders');
    return { paths: all.map(f => resolve(f)), count: all.length };
  }
  for (const f of all) if (typeof f?.name !== 'string' || !(f.buffer instanceof Uint8Array)) throw new Error('files: expected paths, or objects with name, mimeType and buffer');
  return { data: all.map(f => ({ name: f.name, type: f.mimeType ?? typeOf(f.name), data: Buffer.from(f.buffer).toString('base64') })), count: all.length };
}

export async function upload(el, files) {
  const id = await el.use('fileField', files.count), field = id === el.id ? el : new Found(el.frame, el.world, id);
  if (files.data) return field.use('files', files.data);
  // Chrome tells the page about it by itself.
  await el.world.ask('DOM.setFileInputFiles', { objectId: await field.object(), files: files.paths });
}

const scrollTo = (job, el) => until(job, el, 'scroll into view', async () => {
  const s = await ready(job, el, 'scroll');
  if (s !== 'ok') return s;
  await el.world.ask('DOM.scrollIntoViewIfNeeded', { objectId: await el.object() });
});

// ---- The functions that pages, frames, locators and handles share. Each gets the call and where the element is.

const READS = { textContent: 0, innerText: 0, innerHTML: 0, getAttribute: 1, inputValue: 0, isEnabled: 0, isDisabled: 0, isEditable: 0, isChecked: 0 };
const ACTS = {
  async click(job, t, o) { await withElement(job, t, el => click(job, el, o)) },
  async dblclick(job, t, o) { await withElement(job, t, el => click(job, el, o, 2, 'dblclick')) },
  async tap(job, t, o) {
    if (!(t.frame ?? t._world.frame)._page.context()._options.hasTouch) throw new Error('The page does not support tap. Use hasTouch context option to enable touch support.');
    await withElement(job, t, el => settled(job, el.frame._page, o, () => press(job, el, 'tap', 'click', o, p => el.frame._page.touchscreen._tap(p.x, p.y))));
  },
  async hover(job, t, o) { await withElement(job, t, el => press(job, el, 'hover', 'hover', o, p => el.frame._page.mouse._move(p.x, p.y))) },
  async check(job, t, o) { await withElement(job, t, el => setChecked(job, el, true, o)) },
  async uncheck(job, t, o) { await withElement(job, t, el => setChecked(job, el, false, o)) },
  async setChecked(job, t, on, o) { await withElement(job, t, el => setChecked(job, el, !!on, o)) },
  async fill(job, t, value, o) {
    if (typeof value !== 'string') throw new Error(`value: expected string, got ${value === null ? 'null' : typeof value}`);
    await withElement(job, t, el => fill(job, el, value, o));
  },
  async press(job, t, key, o) {
    await withElement(job, t, el => settled(job, el.frame._page, o, async () => {
      job.log(`elementHandle.press("${key}")`);
      await el.use('focusForKeys');
      await el.frame._page.keyboard._press(key, o);
    }));
  },
  async type(job, t, text, o) { await withElement(job, t, async el => { await el.use('focusForKeys'); await el.frame._page.keyboard._type(text, o) }) },
  async selectOption(job, t, values, o) { return withElement(job, t, el => select(job, el, values, o)) },
  async setInputFiles(job, t, files, o) { await withElement(job, t, el => upload(el, files)) },
  async dispatchEvent(job, t, type, init) { await read(job, t, 'dispatchEvent', [type, init ?? {}]) },
  async focus(job, t) { await read(job, t, 'focus', []) },
  async blur(job, t) { await read(job, t, 'blur', []) },
  async scrollIntoViewIfNeeded(job, t) { await withElement(job, t, el => scrollTo(job, el)) },
  async selectText(job, t, o) {
    await withElement(job, t, el => until(job, el, 'select text', async () => {
      if (!o.force) { job.log('waiting for element to be visible', 1); const s = await el.use('ready', ['visible']); if (s === 'gone') return s; if (s !== 'ok') return { not: `element is not ${s}` } }
      await el.use('select', false);
    }));
  },
};
/** How many arguments come before the options. */
const BEFORE = { setChecked: 1, fill: 1, press: 1, type: 1, selectOption: 1, setInputFiles: 1, dispatchEvent: 2 };

async function read(job, t, what, args) {
  if (t instanceof ElementHandle) { const el = await t._found(); return el.use('use', what, args).catch(e => { throw e }) }
  job.log(`waiting for ${t.name}`);
  return (await job.again(() => t.read(what, args))).value;
}

/** Runs one of the functions above for `owner`. `first`: the arguments of the script, without the selector. */
export function act(owner, prefix, name, t, first, o) {
  const page = t.frame?._page ?? t._world.frame._page, n = READS[name] ?? BEFORE[name] ?? 0, args = Array.from({ length: n }, (_, i) => first[i]), given = check(`${prefix}.${name}`, o ?? first[n], []);
  if (/click/.test(name)) { try { oneOf('button', given.button, ['left', 'right', 'middle']) } catch (e) { throw named(e, `${prefix}.${name}`, here()) } }
  if (name === 'setInputFiles') args[0] = fileList(args[0]);
  if (t instanceof Search && given.strict !== undefined) t.strict = given.strict;
  return run(`${prefix}.${name}`, given.timeout ?? page._timeout(), [page.end, t.frame?.end], job => name in READS ? read(job, t, name, args) : ACTS[name](job, t, ...args, given));
}

/** Things that are only looked at once. */
export function peek(prefix, name, t) {
  const page = t.frame._page;
  return run(`${prefix}.${name}`, 0, [page.end], async job => {
    job.log(`checking visibility of ${t.name}`, 1);
    const r = await t.read('isVisible', []);
    return name === 'isVisible' ? !!r?.value : !r?.value;
  });
}

/** Waits for a state of an element. */
export function waitFor(prefix, t, o, wantHandle) {
  const page = t.frame._page;
  return run(prefix, o.timeout ?? page._timeout(), [page.end, t.frame.end], async job => {
    const state = oneOf('state', o.state, STATES) ?? 'visible';
    job.log(`waiting for ${t.name}${state === 'attached' ? '' : ` to be ${state}`}`);
    return (await job.again(async () => {
      const el = await t.look(), there = !!el, visible = !!el?.visible;
      if (el) job.log(`locator resolved to ${visible ? 'visible' : 'hidden'} ${el.shown}`, 1);
      if (!{ attached: there, detached: !there, visible, hidden: !visible }[state]) { el?.drop(); return }
      return { r: wantHandle && el && state !== 'hidden' && state !== 'detached' ? await el.handle() : null };
    })).r;
  });
}

export class ElementHandle extends JSHandle {
  _name = 'elementHandle';
  asElement() { return this }
  /** The number of this element in the kit of `world`, another world of the same document. */
  async _number(world) {
    if (this._gone) throw new Error(CLOSED);
    if (this._kept?.world === world) return this._kept.id;
    const o = await move(this._world, this._object.objectId, world), id = await world.number(o.objectId);
    this._kept = { world, id };
    return id;
  }
  async _found() { const { frame } = this._world, world = await frame._in('own'); return new Found(frame, world, await this._number(world)) }
  _search(selector, strict) { return new Search(this._world.frame, [{ e: 'raw', text: selector }], strict, this) }
  $(selector) { return this._run('$', async () => await (await this._search(selector).look())?.handle() ?? null) }
  $$(selector) { return this._run('$$', () => handles(this._search(selector))) }
  $eval(selector, f, arg) { return this._run('$eval', () => evalOne(this._search(selector), selector, f, arg)) }
  $$eval(selector, f, arg) { return this._run('$$eval', () => evalAll(this._search(selector), f, arg)) }
  isVisible() { return this._run('isVisible', async () => (await this._found()).use('use', 'isVisible', [])) }
  isHidden() { return this._run('isHidden', async () => (await this._found()).use('use', 'isHidden', [])) }
  boundingBox() { return this._run('boundingBox', async () => boxOf(await this._found())) }
  contentFrame() { return this._run('contentFrame', async () => { const { node } = await this._world.ask('DOM.describeNode', { objectId: this._object.objectId }); return node.frameId && this._world.frame._page._frames.get(node.frameId) || null }) }
  ownerFrame() {
    return this._run('ownerFrame', async () => {
      const doc = await this._world.run(e => e.ownerDocument?.documentElement ?? e.documentElement, [this]), { node } = await this._world.ask('DOM.describeNode', { objectId: doc.objectId });
      return this._world.frame._page._frames.get(node.frameId) ?? this._world.frame;
    });
  }
  waitForSelector(selector, o) { const s = check('elementHandle.waitForSelector', o, []); return waitFor('elementHandle.waitForSelector', this._search(selector, s.strict), s, true) }
  waitForElementState(state, o) {
    const { _page: page } = this._world.frame, s = check('elementHandle.waitForElementState', o, []);
    oneOf('state', state, ['visible', 'hidden', 'stable', 'enabled', 'disabled', 'editable']);
    return run('elementHandle.waitForElementState', s.timeout ?? page._timeout(), [page.end], async job => {
      const el = await this._found();
      job.log(`attempting wait for ${state} action`);
      await job.again(async () => {
        const r = state === 'hidden' ? (await el.use('state')).visible ? 'hidden' : 'ok' : state === 'disabled' ? await el.use('use', 'isDisabled', []) ? 'ok' : 'disabled' : await el.use('ready', [state], state === 'editable' ? 'field' : undefined);
        if (r === 'ok') return true;
        if (r === 'gone') throw new Error(DETACHED);
        job.log(`element is not ${r}`, 1);
        job.log(`retrying wait for ${state} action`, 1);
      }, PAUSES);
    });
  }
  screenshot(o) { return this._world.frame._page._shot('elementHandle.screenshot', o, this) }
}
for (const name of [...Object.keys(READS), ...Object.keys(ACTS)]) if (name !== 'blur') ElementHandle.prototype[name] = function (...a) { return act(this, 'elementHandle', name, this, a) };

async function handles(search) {
  return search.many(async p => {
    const list = await p.world.hold('list', p.parts, p.from), r = await p.world.ask('Runtime.getProperties', { objectId: list.objectId, ownProperties: true }), main = await p.frame._in('main'), out = [];
    for (const x of r.result) if (/^\d+$/.test(x.name)) out.push(move(p.world, x.value.objectId, main).then(o => new ElementHandle(main, o)));
    return Promise.all(out);
  }, []);
}

async function evalOne(search, selector, f, arg) {
  const el = await search.look();
  if (!el) throw new Error(`Failed to find element matching selector "${selector}"`);
  const h = await el.handle();
  try { return await h._world.run(f, [h, arg], true) } finally { h.dispose(); el.drop() }
}

async function evalAll(search, f, arg) {
  const all = await handles(search), world = all[0]?._world ?? await search.frame._in('main');
  // All elements arrive as arguments of their own and are put into one list there.
  const list = handle(world, await world.run((...a) => a, all));
  try { return await world.run(f, [list, arg], true) } finally { list.dispose(); for (const h of all) h.dispose() }
}

export const search = (frame, selector, strict) => new Search(frame, typeof selector === 'string' ? [{ e: 'raw', text: selector }] : selector, strict);
export { evalAll, evalOne, handles, Found };

// ---- Locators

let testId = 'data-testid';
export const setTestId = name => { testId = name };

/** The functions that make a locator from something inside a page, a frame or another locator. */
const FINDERS = {
  locator(what, o) {
    if (what instanceof Locator) {
      if (what._frame !== this._frameOf()) throw new Error('Locators must belong to the same frame.');
      return this._make([...what._parts, ...filters(this, o)]);
    }
    return this._make([{ e: 'raw', text: what }, ...filters(this, o)]);
  },
  getByRole(role, o) {
    const p = check('getByRole', o, ['description']);
    if (typeof role !== 'string') throw new Error(`role: expected string, got ${typeof role}`);
    return this._make([{ e: 'role', role, options: { checked: p.checked, disabled: p.disabled, selected: p.selected, expanded: p.expanded, hidden: p.includeHidden, level: p.level, name: p.name === undefined ? undefined : want(p.name, p.exact), pressed: p.pressed } }]);
  },
  getByText(t, o) { return this._make([{ e: 'by-text', value: want(t, !!o?.exact) }]) },
  getByLabel(t, o) { return this._make([{ e: 'label', value: want(t, !!o?.exact) }]) },
  getByPlaceholder(t, o) { return this._make([{ e: 'attr', as: 'getByPlaceholder', name: 'placeholder', value: want(t, !!o?.exact) }]) },
  getByAltText(t, o) { return this._make([{ e: 'attr', as: 'getByAltText', name: 'alt', value: want(t, !!o?.exact) }]) },
  getByTitle(t, o) { return this._make([{ e: 'attr', as: 'getByTitle', name: 'title', value: want(t, !!o?.exact) }]) },
  getByTestId(t) { return this._make([{ e: 'attr', as: 'getByTestId', name: testId, value: want(t, true) }]) },
  frameLocator(selector) { return new FrameLocator(this._make([{ e: 'raw', text: selector }])) },
};
export const giveFinders = cls => { for (const [k, f] of Object.entries(FINDERS)) cls.prototype[k] ??= f };

function filters(owner, o) {
  const p = check('locator', o, ['hasNotVisible']), out = [], own = x => { if (x._frame !== owner._frameOf()) throw new Error('Inner "has" locator must belong to the same frame.'); return x._parts };
  if (p.hasText !== undefined) out.push({ e: 'has-text', value: want(p.hasText) });
  if (p.hasNotText !== undefined) out.push({ e: 'has-not-text', value: want(p.hasNotText) });
  if (p.has) out.push({ e: 'has', parts: own(p.has) });
  if (p.hasNot) out.push({ e: 'has-not', parts: own(p.hasNot) });
  if (p.visible !== undefined) out.push({ e: 'visible', yes: p.visible });
  return out;
}

export class Locator {
  constructor(frame, parts) { this._frame = frame; this._parts = parts }
  _frameOf() { return this._frame }
  _make(more) { return new Locator(this._frame, [...this._parts, ...more]) }
  _search(strict = true) { return new Search(this._frame, this._parts, strict) }
  _run(name, o, f) { const { _page: page } = this._frame, p = check(`locator.${name}`, o, []); return run(`locator.${name}`, p.timeout ?? page._timeout(), [page.end, this._frame.end], f) }
  toString() { return shown(this._parts) }
  page() { return this._frame._page }
  first() { return this.nth(0) }
  last() { return this.nth(-1) }
  nth(n) { return this._make([{ e: 'nth', n }]) }
  filter(o) { return this._make(filters(this, o)) }
  and(l) { return this._make([{ e: 'and', parts: this.#same(l, 'and') }]) }
  or(l) { return this._make([{ e: 'or', parts: this.#same(l, 'or') }]) }
  #same(l) { if (l._frame !== this._frame) throw new Error('Locators must belong to the same frame.'); return l._parts }
  contentFrame() { return new FrameLocator(this) }

  count() { return this._run('count', { timeout: 0 }, () => this._search().many(p => p.world.use('count', p.parts, p.from), 0)) }
  async all() { return Array.from({ length: await this.count() }, (_, i) => this.nth(i)) }
  allInnerTexts() { return this._run('allInnerTexts', { timeout: 0 }, () => this._search().many(p => p.world.use('readMany', p.parts, 'innerText'), [])) }
  allTextContents() { return this._run('allTextContents', { timeout: 0 }, () => this._search().many(p => p.world.use('readMany', p.parts, 'textContent'), [])) }
  isVisible() { return peek('locator', 'isVisible', this._search()) }
  isHidden() { return peek('locator', 'isHidden', this._search()) }
  waitFor(o) { return waitFor('locator.waitFor', this._search(), check('locator.waitFor', o, [])).then(() => {}) }
  boundingBox(o) { return this._run('boundingBox', o, job => this.#one(job, boxOf)) }
  /** Waits for the element and does `f` with it. */
  #one(job, f) { job.log(`waiting for ${this}`); return job.again(async () => { const el = await this._search().look(); if (el) return { r: await f(el) } }).then(x => x.r) }
  #handle(job, f) { return this.#one(job, async el => { const h = await el.handle(); el.drop(); return f(h) }) }
  evaluate(f, arg, o) { return this._run('evaluate', o, job => this.#handle(job, async h => { try { return await h._world.run(f, [h, arg], true) } finally { h.dispose() } })) }
  evaluateHandle(f, arg, o) { return this._run('evaluateHandle', o, job => this.#handle(job, async h => handle(h._world, await h._world.run(f, [h, arg])))) }
  evaluateAll(f, arg) { return this._run('evaluateAll', { timeout: 0 }, () => evalAll(this._search(), f, arg)) }
  elementHandle(o) { return this._run('elementHandle', o, job => this.#handle(job, h => h)) }
  elementHandles() { return this._run('elementHandles', { timeout: 0 }, () => handles(this._search())) }
  clear(o) { return act(this, 'locator', 'fill', this._search(), ['', o]).catch(e => { e.message = e.message.replace('locator.fill', 'locator.clear'); throw e }) }
  pressSequentially(text, o) { return act(this, 'locator', 'type', this._search(), [text, o]) }
  dragTo(target, o) { return this._frame._drag('locator.dragTo', this._search(), target._search(), o) }
  screenshot(o) { return this._frame._page._shot('locator.screenshot', o, this._search()) }
}
for (const name of [...Object.keys(READS), ...Object.keys(ACTS)]) Locator.prototype[name] = function (...a) { return act(this, 'locator', name, this._search(), a) };
giveFinders(Locator);

/** Elements inside a frame. */
export class FrameLocator {
  constructor(locator) { this._locator = locator; this._frame = locator._frame }
  _frameOf() { return this._frame }
  _make(more) { return new Locator(this._frame, [...this._locator._parts, { e: 'frame' }, ...more]) }
  first() { return new FrameLocator(this._locator.first()) }
  last() { return new FrameLocator(this._locator.last()) }
  nth(n) { return new FrameLocator(this._locator.nth(n)) }
  owner() { return this._locator }
}
giveFinders(FrameLocator);

/** Moves something from one element to another with the button held. */
export async function drag(job, from, to, o) {
  await withElement(job, from, el => press(job, el, 'hover', 'hover', { ...o, position: o.sourcePosition }, async p => { const { mouse } = el.frame._page; await mouse._move(p.x, p.y); await mouse._down() }));
  await withElement(job, to, el => press(job, el, 'hover', 'hover', { ...o, position: o.targetPosition }, async p => { const { mouse } = el.frame._page; await mouse._move(p.x, p.y, o.steps ?? 1); await mouse._move(p.x, p.y); await mouse._up() }));
}

export async function scrolled(job, t) { return withElement(job, t, async el => { await scrollTo(job, el); return boxOf(el) }, true) }
export { withElement };
