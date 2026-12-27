// What all parts share: the files of WPT, the engine as a program, single functions of it, and a small stand-in for testharness.js.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import vm from 'node:vm';

/** The commit of web-platform-tests that all numbers in docs/WPT.md are about. */
export const COMMIT = '4ad746aa56904f76f7ae069c404c66de1e30564d';
export const HOST = 'web-platform.test', OTHER = 'not-web-platform.test';

/** Lines `checksum  path`. Nothing else is fetched or read. */
export const FILES = new Map(readFileSync(new URL('files.txt', import.meta.url), 'utf8').split('\n').filter(Boolean).map(l => [l.slice(66), l.slice(0, 64)]));
/** Files of WPT that are only counted, as left out. */
const LEFT = readFileSync(new URL('left.txt', import.meta.url), 'utf8').split('\n').filter(Boolean);
const sum = b => createHash('sha256').update(b).digest('hex');

export class Files {
  /** With --used: what was read, to keep files.txt short. */
  used;
  constructor(folder) { this.folder = folder }
  /** Gets what is not there yet. A file with another checksum is an error, never used. */
  fetch() {
    const none = [...FILES.keys()].filter(f => !existsSync(join(this.folder, f)));
    if (!none.length) return;
    console.log(`fetching ${none.length} files of web-platform-tests ${COMMIT.slice(0, 10)}`);
    mkdirSync(this.folder, { recursive: true });
    const lines = none.map(f => `url = "https://raw.githubusercontent.com/web-platform-tests/wpt/${COMMIT}/${encodeURI(f).replaceAll('#', '%23')}"\noutput = "${join(this.folder, f)}"`).join('\n');
    const r = spawnSync('curl', ['-sS', '--fail', '--create-dirs', '--retry', '3', '--parallel', '--parallel-max', '16', '-K', '-'], { input: lines, stdio: ['pipe', 'inherit', 'inherit'] });
    if (r.status) throw new Error('curl could not fetch all files');
  }
  bytes(f) {
    this.used?.add(f);
    if (!FILES.has(f)) throw new Error(`${f} is not in files.txt`);
    const b = readFileSync(join(this.folder, f));
    if (sum(b) !== FILES.get(f)) throw new Error(`${f} is not the file that files.txt names`);
    return b;
  }
  text(f) { return this.bytes(f).toString('utf8') }
  json(f) { return JSON.parse(this.text(f)) }
  /** All files with such a path, also those that are only counted. */
  under(re) { return [...FILES.keys(), ...LEFT].filter(f => re.test(f)).sort() }
}

/** Asks many single functions at once, see probe.blood. When one of them ends the program, that is its answer, and the rest is asked anew. */
export function probe(program, asks) {
  const out = [];
  let ends = 0;
  while (out.length < asks.length) {
    const r = spawnSync(program, { input: asks.slice(out.length).map(a => JSON.stringify(a)).join('\n') + '\n', maxBuffer: 1 << 30, encoding: 'utf8' });
    out.push(...r.stdout.split('\n').filter(Boolean).map(l => JSON.parse(l)));
    if (out.length >= asks.length) break;
    if (++ends > 50) throw new Error(`the probe ends again and again: ${r.stderr}`);
    out.push({ ok: false, crash: true, text: `THE ENGINE CRASHED: ${r.stderr.split('\n')[0]}`, title: '', encoding: '', list: [] });
  }
  return out;
}

/** The engine as an agent uses it. */
export class Engine {
  constructor(program, env) {
    this.p = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...env } });
    this.waits = [];
    createInterface({ input: this.p.stdout }).on('line', l => this.waits.shift()?.(JSON.parse(l)));
    this.p.on('exit', () => { this.gone = true; for (const w of this.waits.splice(0)) w({ error: { message: 'the engine is gone' } }) });
    this.n = 0;
  }
  line(x) { return new Promise(r => { if (this.gone) return r({ error: { message: 'the engine is gone' } }); this.waits.push(r); this.p.stdin.write(JSON.stringify(x) + '\n') }) }
  async start() { await this.line({ jsonrpc: '2.0', id: ++this.n, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'wpt', version: '1' } } }); return this }
  /** Uses a tool. Gives the text, whether it is an error, and why Chrome should be asked. */
  async use(name, args) {
    const r = await this.line({ jsonrpc: '2.0', id: ++this.n, method: 'tools/call', params: { name, arguments: args } });
    if (r.error) throw new Error(r.error.message);
    return { text: r.result.content[0].text, error: !!r.result.isError, reason: r.result.structuredContent?.reason };
  }
  /** The cookies, or takes others in their place. */
  async cookies(list = null) { return (await this.line({ owl_cookies: list })).cookies }
  end() { this.p.stdin.end(); this.p.kill() }
}

/** Thrown where a test needs what the engine leaves to Chrome: the test counts as left out. */
export class Left extends Error {}

/** Something of a page that only scripts have. Every use of it leaves the test out. */
export const scripted = what => new Proxy(function () {}, { get: (_, k) => { if (k === Symbol.toPrimitive || k === 'then') return undefined; throw new Left(what) }, set: () => { throw new Left(what) }, apply: () => { throw new Left(what) }, construct: () => { throw new Left(what) } });

const show = x => typeof x === 'string' ? JSON.stringify(x) : String(x);
/** Runs the scripts of one test file with stand-ins for the functions of testharness.js. */
export class Harness {
  constructor(files, more = {}) {
    this.files = files; this.jobs = []; this.out = [];
    const need = (yes, m) => { if (!yes) throw new Error(m) };
    const add = (f, name = 'the only test') => {
      const t = { cleanups: [], add_cleanup: c => t.cleanups.push(c), step: (g, me, ...a) => g.apply(me ?? t, a), step_func: g => g, unreached_func: m => () => { throw new Error(m ?? 'not to be reached') }, step_timeout: (g, ms) => setTimeout(g, ms) };
      this.jobs.push({ name, t, f });
      return t;
    };
    const g = this.global = {
      console: { log() {}, error() {} }, URL, URLSearchParams, setTimeout, clearTimeout, TextEncoder, TextDecoder, encodeURIComponent, decodeURIComponent, escape, unescape, alert() {}, TypeError,
      test: (f, name) => void add(t => f.call(t, t), name),
      promise_test: (f, name) => void add(t => f.call(t, t), name),
      async_test: (f, name) => {
        if (typeof f !== 'function') { const t = add(() => { throw new Left('steps through frames or windows') }, f); t.done = () => {}; t.step_func_done = g => g; return t }
        return add(t => new Promise((yes, no) => {
          const safe = (g, end) => (...a) => { try { const r = g?.(...a); if (end) yes(); return r } catch (e) { no(e) } };
          t.done = yes; t.step_func = g => safe(g); t.step_func_done = g => safe(g, true); f.call(t, t);
        }), name);
      },
      promise_setup: () => { throw new Left('needs a script of a page to get ready') }, setup: () => {}, done: () => {}, add_completion_callback: () => {}, add_result_callback: () => {}, token: () => crypto.randomUUID(),
      assert_equals: (a, b, m) => need(Object.is(a, b), `${m ?? ''} got ${show(a)}, expected ${show(b)}`),
      assert_not_equals: (a, b, m) => need(!Object.is(a, b), `${m ?? ''} got ${show(a)}, which is wrong`),
      assert_true: (a, m) => need(a === true, `${m ?? ''} got ${show(a)}, expected true`), assert_false: (a, m) => need(a === false, `${m ?? ''} got ${show(a)}, expected false`),
      assert_unreached: m => need(false, m ?? 'not to be reached'),
      promise_rejects_js: (t, kind, p) => p.then(() => { throw new Error('it should have failed') }, e => { if (e instanceof Left) throw e }),
      ...more,
    };
    g.window = g; g.self = g; g.globalThis = g;
    this.ctx = vm.createContext(g);
  }
  /** Runs text as a script. `const` and `let` at its top can be read with `get`. */
  run(text, name = 'script') { vm.runInContext(text, this.ctx, { filename: name, timeout: 5000 }) }
  get(expression) { return vm.runInContext(expression, this.ctx) }
  /** Does all tests that the scripts have asked for. */
  async all(file) {
    for (const { name, t, f } of this.jobs.splice(0)) {
      const id = `${file} | ${name}`;
      let r = { id, state: 'pass' };
      try { await Promise.race([f(t), new Promise((_, no) => setTimeout(() => no(new Error('took more than 8 s')), 8000).unref())]) } catch (e) { r = { id, state: e instanceof Left ? 'left' : 'fail', why: `${e?.message ?? e}`.trim() } }
      this.cleaning = true;
      for (const c of t.cleanups) try { await c() } catch {}
      this.cleaning = false;
      this.out.push(r);
    }
    return this.out;
  }
}

/** The scripts written in a page, without those that are fetched. */
export const scriptsOf = html => [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);

export const hex = b => Buffer.from(b).toString('hex');
export const folder = f => { mkdirSync(dirname(f), { recursive: true }); return f };
