// One call of a script: how long it may take, what it has done so far, and what its error says.
// The rules for patterns of addresses and the texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLOSED = 'Target page, context or browser has been closed';
const HERE = dirname(fileURLToPath(import.meta.url));

export class TimeoutError extends Error { constructor(m) { super(m); this.name = 'TimeoutError' } }
export const errors = { TimeoutError };
/** A mistake in what the script gave: its text does not begin with the name of the call. */
export class Bare extends Error {}

/** An end that others can wait for: of a page, a context, a world of scripts. */
export class End {
  over = false;
  #calls = new Set();
  /** Calls `f` at the end, or now if it has come. Gives a function that takes it back. */
  then_(f) { if (this.over) f(this.why); else this.#calls.add(f); return () => this.#calls.delete(f) }
  now(why = CLOSED) {
    if (this.over) return;
    this.over = true;
    this.why = why;
    for (const f of this.#calls) f(why);
    this.#calls.clear();
  }
  /** The answer of `promise`, or an error when the end comes first. */
  race(promise) {
    if (this.over) { promise.catch(() => {}); return Promise.reject(new Error(this.why)) }
    let back;
    return Promise.race([promise, new Promise((_, no) => { back = this.then_(why => no(new Error(why))) })]).finally(back);
  }
}

export class Job {
  lines = [];
  over = false;
  constructor(timeout) {
    this.timeout = timeout;
    this.ends = timeout ? performance.now() + timeout : Infinity;
    this.stop = Promise.withResolvers();
    this.stop.promise.catch(() => {});
  }
  log(line, deep = 0) { this.lines.push([deep, line]) }
  left() { return this.ends - performance.now() }
  /** Waits for something, but not longer than the call may take. */
  race(promise) { return Promise.race([this.stop.promise, promise]) }
  sleep(ms) { let t; return this.race(new Promise(r => { t = setTimeout(r, ms) })).finally(() => clearTimeout(t)) }
  /** Tries again and again with these pauses, the last one for ever, until there is an answer other than undefined. */
  async again(f, pauses = [0, 20, 50, 100, 100, 500]) {
    for (let i = 0; ; i++) {
      const ms = pauses[Math.min(i, pauses.length - 1)];
      if (ms) await this.sleep(ms);
      const r = await this.race(f());
      if (r !== undefined) return r;
    }
  }
}

/** The log below an error. Repeated blocks are counted, not repeated. */
function told(lines) {
  // A block is a line with all deeper lines after it.
  const block = from => {
    const out = [];
    for (let i = from; i < lines.length;) { let e = i + 1; while (e < lines.length && lines[e][0] > lines[from][0]) e++; out.push(lines.slice(i, e)); i = e }
    return out;
  };
  const out = [];
  if (!lines.length) return '';
  for (const b of block(0)) {
    const key = JSON.stringify(b);
    if (out.at(-1)?.key === key) out.at(-1).n++; else out.push({ key, b, n: 1 });
  }
  const text = out.flatMap(({ b, n }) => b.map(([deep, line], i) => `  ${'  '.repeat(deep)}${i || n === 1 ? '- ' : `${n} × `}${line}`));
  return `\nCall log:\n${text.join('\n')}\n`;
}

const boxed = lines => lines.length ? `\n=========================== logs ===========================\n${lines.map(([d, l]) => '  '.repeat(d) + l).join('\n')}\n============================================================` : '';

/** An error with the name of the call before its text, and only the lines of the script in its stack. */
export function named(e, name, at, tail = '') {
  const message = `${name}: ${e.message}${tail}`, out = e instanceof TimeoutError ? new TimeoutError(message) : new Error(message);
  // The stack of what was thrown in the page belongs to the text already.
  out.stack = `${message}\n${at}`;
  return out;
}

export function here() {
  const o = {}, limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 30;
  Error.captureStackTrace(o);
  Error.stackTraceLimit = limit;
  return o.stack.split('\n').slice(1).filter(l => !l.includes(HERE)).join('\n');
}

/**
 * Runs a call. `ends` are ends that stop it. `o.log`: 'boxed' writes the log the way waiting for events has it, 'none' leaves it out.
 * `o.late` is added to the words about the time.
 */
export async function run(name, timeout, ends, f, o = {}) {
  const at = here(), job = new Job(timeout), tail = () => o.log === 'none' ? '' : o.log === 'boxed' ? boxed(job.lines) : told(job.lines);
  const backs = ends.filter(Boolean).map(e => e.then_(why => job.stop.reject(new Error(why))));
  // Node counts at most 2^31 ms and ends sooner for more.
  const timer = timeout > 0 && setTimeout(() => job.stop.reject(new TimeoutError(`Timeout ${timeout}ms exceeded${o.late ?? '.'}`)), Math.min(timeout, 2 ** 31 - 1));
  const closed = ends.find(e => e?.over);
  try { if (closed) throw new Error(closed.why); return await job.race(f(job)) } catch (e) {
    if (e instanceof Bare) { e.stack = `${e.name}: ${e.message}\n${at}`; throw e }
    throw named(e, name, at, tail());
  } finally {
    job.over = true;
    job.stop.reject(new Error('over'));
    clearTimeout(timer);
    for (const b of backs) b();
  }
}

/** For a function that is not there: the error names it. */
export const lacks = what => new Error(`Owl Headless does not have ${what} yet. docs/LIBRARY.md lists what is there`);

/** Refuses options that Playwright knows and we do not. Unknown ones are ignored, as there. */
export function check(name, o, missing) {
  if (o === undefined || o === null) return {};
  if (typeof o !== 'object') throw new Error(`${name}: options: expected object, got ${typeof o}`);
  for (const k of missing) if (o[k] !== undefined) throw lacks(`the option "${k}" of ${name}()`);
  // Everywhere the same two are new.
  for (const k of ['signal', 'exposeFunctions']) if (o[k] !== undefined) throw lacks(`the option "${k}" of ${name}()`);
  if (o.scroll !== undefined && o.scroll !== 'auto') throw lacks(`the option "scroll" of ${name}()`);
  return o;
}

export function oneOf(name, value, list) {
  if (value !== undefined && !list.includes(value)) throw new Error(`${name}: expected one of (${list.join('|')})`);
  return value;
}

/** Puts functions that only say they are missing on a class. */
export function missing(cls, name, list) {
  for (const k of list) if (!(k in cls.prototype)) Object.defineProperty(cls.prototype, k, { configurable: true, writable: true, value: function () { throw lacks(`${name}.${k}()`) } });
}

/** The same for objects such as `page.clock`. */
export function missingThings(cls, name, list) {
  for (const k of list) Object.defineProperty(cls.prototype, k, { configurable: true, get() { throw lacks(`${name}.${k}`) } });
}

/** Whether an address fits what a script asks for: text with stars, a regular expression, or a function. `base` is the baseURL. */
export function fits(url, what, base) {
  if (what === undefined || what === '') return true;
  if (what instanceof RegExp) { what.lastIndex = 0; return what.test(url) }
  if (typeof what === 'function') { try { return !!what(new URL(url)) } catch (e) { if (e instanceof TypeError && e.code === 'ERR_INVALID_URL') return false; throw e } }
  if (typeof what !== 'string') { if (typeof what?.test === 'function') return what.test(url); throw new Error('url parameter should be string, RegExp, URLPattern or function') }
  if (what === url) return true;
  let glob = what;
  if (!glob.startsWith('*')) { if (base) { try { glob = join(glob, base) } catch {} } else { try { glob = join(glob) } catch {} } }
  return new RegExp(stars(glob)).test(url);
}

/** A glob on a base address, with its stars kept out of the way of the URL rules. */
function join(glob, base) {
  const kept = [], put = s => { kept.push(s); return `owl${kept.length - 1}x` };
  const plain = glob.replace(/\*+|\{[^}]*\}|\\.|\[[^\]]*\]/g, put).replace(/\?/g, (m, i, s) => m);
  return new URL(plain, base).href.replace(/owl(\d+)x/g, (_, i) => kept[i]);
}

function stars(glob) {
  let out = '^', group = false;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '\\' && i + 1 < glob.length) out += esc(glob[++i]);
    else if (c === '*') { let n = 1; while (glob[i + 1] === '*') { n++; i++ } out += n > 1 ? '(.*)' : '([^/]*)' }
    else if (c === '{') { group = true; out += '(' }
    else if (c === '}') { group = false; out += ')' }
    else if (c === ',' && group) out += '|';
    else out += esc(c);
  }
  return out + '$';
}
const esc = c => c.replace(/[$^+.*()|\\?{}[\]]/g, '\\$&');
