// The way to Chrome: a session for each page, frame of another site and worker, and the worlds in which scripts run.
// The texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { EventEmitter } from 'node:events';
import { Bare, CLOSED, End } from './job.mjs';
import { kit } from './kit.mjs';
import { pack, unpack } from './pack.mjs';

/** Chrome answers late when a page is busy. How long a script waits is counted elsewhere. */
const LONG = 2 ** 31 - 1;
export const LEFT = 'Execution context was destroyed, most likely because of a navigation.';

export class Session extends EventEmitter {
  end = new End();
  constructor(chrome, id) { super(); this.chrome = chrome; this.id = id; this.setMaxListeners(0) }
  /** Asks Chrome. The answer is an error when the session ends first. */
  send(method, params) {
    const asked = this.chrome.send(method, params, this.id, LONG).catch(e => {
      if (this.chrome.dead || /Session with given id not found/.test(e.message)) throw new Error(this.end.why ?? CLOSED);
      throw new Error(`Protocol error (${method}): ${e.message}`);
    });
    return this.end.race(asked);
  }
  /** Asks and does not care about the answer. */
  tell(method, params) { this.send(method, params).catch(() => {}) }
}

/** What `evaluate` needs in the page, beside the two functions of pack.mjs. */
function talk() {
  const dom = (x, own) => {
    if (typeof x !== 'object' || x === null) return;
    if (x === globalThis || typeof Window === 'function' && x instanceof Window) return 'ref: <Window>';
    if (x instanceof Document) return 'ref: <Document>';
    if (x instanceof Node) return 'ref: <Node>';
  };
  const stopped = new Set(), global = globalThis.eval;
  // Text is run as a script of the page, so it sees the names of the page and none of ours. A function comes in brackets.
  const make = (text, isFunction) => { const x = global(text); return isFunction ? x : () => x };
  return {
    run(text, isFunction, packed, back, ...handles) {
      const r = make(text, isFunction)(...unpack(packed, handles));
      if (!back) return r;
      return r && typeof r === 'object' && typeof r.then === 'function' ? Promise.resolve(r).then(x => pack(x, dom)) : pack(r, dom);
    },
    pack: x => pack(x, dom),
    async poll(text, isFunction, packed, id, every, ...handles) {
      const args = unpack(packed, handles), f = isFunction && make(text, true);
      while (!stopped.has(id)) {
        const r = await (f ? f(...args) : make(text)());
        if (r) return r;
        await new Promise(r => every ? setTimeout(r, every) : requestAnimationFrame(r));
      }
    },
    stop: id => { stopped.add(id) },
  };
}

/** Source of a function that can stand where a value is expected. */
export function source(f) {
  const s = String(f);
  for (const t of [s, 'function ' + s, s.replace(/^async\s+/, 'async function ')]) { try { new Function(`(${t})`); return `(${t})` } catch {} }
  throw new Error('Passed function is not well-serializable!');
}

/** One world of scripts of one document. */
export class World {
  end = new End();
  constructor(session, id, frame, kind) { this.session = session; this.id = id; this.frame = frame; this.kind = kind }

  #tools = {};
  /** The object with our functions in this world, made when it is first needed. */
  #tool(which) {
    return this.#tools[which] ??= this.ask('Runtime.evaluate', {
      contextId: this.id,
      expression: which === 'kit' ? `(${kit})()` : `(() => { const pack = ${pack}, unpack = ${unpack}; return (${talk})() })()`,
    }).then(r => r.result.objectId);
  }

  /** Asks Chrome about this world. */
  ask(method, params) {
    return this.end.race(this.session.send(method, params).catch(e => {
      if (/Cannot find context|Execution context was destroyed|Inspected target navigated|Cannot find object|Could not find object|Promise was collected|uniqueContextId not found/.test(e.message)) throw new Error(this.end.why ?? LEFT);
      throw e;
    }));
  }

  async #call(which, declaration, args, byValue) {
    const objectId = await this.#tool(which);
    const r = await this.ask('Runtime.callFunctionOn', { objectId, functionDeclaration: declaration, arguments: args, returnByValue: byValue, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) throw thrown(r.exceptionDetails, which === 'kit');
    return r.result;
  }

  /** Uses a function of kit.mjs. */
  async use(name, ...args) { return (await this.#call('kit', 'function(n, a) { return this[n](...a) }', [{ value: name }, { value: args }], true)).value }
  /** The same, for an answer that stays in the page. */
  hold(name, ...args) { return this.#call('kit', 'function(n, a) { return this[n](...a) }', [{ value: name }, { value: args }], false) }
  /** Takes an object of this world into the kit and gives its number. */
  async number(objectId) { return (await this.#call('kit', 'function(e) { return this.keep(e) }', [{ objectId }], true)).value }

  /** Runs what a script gave us. `args` may contain handles; `back` gives the value, otherwise the object. */
  async run(f, args, back, poll) {
    const handles = [], packed = pack(args, (x, path) => {
      if (x?.asHandle) { handles.push({ objectId: x.asHandle(this) }); return { hand: handles.length - 1 } }
      if (typeof x === 'function') { const at = path.replace(/^\[\d+\]\.?/, ''); throw new Bare(`Attempting to serialize unexpected value${at ? ` at position "${at}"` : ''}: ${x}`) }
    });
    const isFunction = typeof f !== 'string', start = [{ value: isFunction ? source(f) : f }, { value: isFunction }, { value: packed }];
    const r = poll
      ? await this.#call('talk', 'function(...a) { return this.poll(...a) }', [...start, { value: poll.id }, { value: poll.every }, ...handles], false)
      : await this.#call('talk', 'function(...a) { return this.run(...a) }', [...start, { value: !!back }, ...handles], !!back);
    return back ? unpack(r.value) : r;
  }
  stop(id) { this.#call('talk', 'function(i) { this.stop(i) }', [{ value: id }], true).catch(() => {}) }
  async value(objectId) { return unpack((await this.#call('talk', 'function(x) { return this.pack(x) }', [{ objectId }], true)).value) }
}

/** An error of the page as an error of ours. `ours`: thrown by the kit, so its stack says nothing. */
function thrown(d, ours) {
  const x = d.exception;
  if (!x) return new Error(d.text);
  if (x.subtype === 'error' || x.className?.endsWith?.('Error')) return new Error(ours ? x.description.split('\n    at ')[0] : x.description ?? d.text);
  return new Error('value' in x ? String(x.value) : x.unserializableValue ?? x.description ?? x.type);
}

/** What a value of the page looks like in a message. */
export function look(o) {
  if (o.type === 'undefined') return 'undefined';
  if (o.subtype === 'null') return 'null';
  if (o.unserializableValue) return o.unserializableValue;
  if ('value' in o && typeof o.value !== 'object') return String(o.value);
  if (o.subtype === 'node') return 'JSHandle@node';
  const p = o.preview;
  if (p && o.subtype === 'array') {
    const out = [];
    let at = 0;
    for (const { name, value } of p.properties) {
      if (!/^\d+$/.test(name)) continue;
      if (+name > at) out.push('empty');
      out.push(value ?? '');
      at = +name + 1;
    }
    return `[${out.join(', ')}]`;
  }
  if (p && o.className === 'Object' && p.description === 'Object') return `{${p.properties.map(q => `${q.name}: ${q.value ?? q.type}`).join(', ')}}`;
  return o.description ?? o.type;
}
