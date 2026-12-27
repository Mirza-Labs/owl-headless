// Starts Chrome, talks to it through a pipe that no other program can reach, and ends it.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export class Late extends Error {}
export class Gone extends Error {}
/** The agent does not want the answer any more. */
export class Stopped extends Gone {}

/** The answer of `promise`, or `Late` after `ms`. */
export function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Late('no answer')), ms) })]).finally(() => clearTimeout(timer));
}

const MAC = process.platform === 'darwin';
const NAME = 'owl-headless-';
/** MB of the disk that must stay free. */
const FREE = 2000;
/** The most bytes in one message of Chrome. A page can make it as long as it likes by writing to the console. */
const MUCH = 64 * 1048576;
/** Where windows are put: far from every screen. Without a window Chrome still opens the small ones for dates and colours, beside where its own would be. */
export const ASIDE = -20000;
/** Where addresses for the mail program are sent instead. There is no such computer, and nothing is loaded from there. */
export const NOWHERE = 'https://owl-headless.invalid/';

/** The browser to use: $CHROME, or one that is kept up to date: Chrome, Brave. Only then the newest Chrome for Testing that Playwright has loaded. */
export function find() {
  if (process.env.CHROME) return process.env.CHROME;
  const store = MAC ? join(homedir(), 'Library/Caches/ms-playwright') : join(homedir(), '.cache/ms-playwright');
  const tests = existsSync(store) ? readdirSync(store).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => b.slice(9) - a.slice(9)) : [];
  const inside = MAC
    ? ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac'].flatMap(d => ['Google Chrome for Testing', 'Chromium'].map(n => `${d}/${n}.app/Contents/MacOS/${n}`))
    : ['chrome-linux64/chrome', 'chrome-linux/chrome'];
  const others = MAC
    ? ['Google Chrome', 'Brave Browser'].map(n => `/Applications/${n}.app/Contents/MacOS/${n}`)
    : ['/usr/bin/google-chrome', '/usr/bin/brave-browser', '/usr/bin/chromium'];
  return [...others, ...tests.flatMap(d => inside.map(i => join(store, d, i)))].find(existsSync);
}

/** Whether a browser is one for tests, which gets no security updates. */
export const old = path => /for testing|ms-playwright/i.test(path);

/** An empty profile. Those of servers that were killed while Chrome was not running are deleted. */
export function profile() {
  for (const d of readdirSync(tmpdir())) {
    const pid = d.startsWith(NAME) && parseInt(d.slice(NAME.length));
    if (!pid) continue;
    try { process.kill(pid, 0) } catch (e) { if (e.code === 'ESRCH') try { rmSync(join(tmpdir(), d), { recursive: true, force: true }) } catch { /* another person's */ } }
  }
  return mkdtempSync(join(tmpdir(), `${NAME}${process.pid}-`));
}

/** Settings for the profile. Not every browser reads them: Google Chrome leaves out the first, a headless shell both. So nothing may depend on them
 *  alone: see `kept` in browser.mjs and `flags`. */
function settle(o, dir) {
  const file = join(dir, 'Default/Preferences');
  if (existsSync(file)) return;
  mkdirSync(join(dir, 'Default'), { recursive: true });
  // Chrome opens mail programs without a question, but not when a website is registered for that.
  const handlers = ['mailto', 'news'].map(protocol => ({ default: true, protocol, title: 'none', url: NOWHERE + '%s' }));
  writeFileSync(file, JSON.stringify({
    custom_handlers: { enabled: true, registered_protocol_handlers: handlers },
    ...(o.port ? { webrtc: { ip_handling_policy: 'disable_non_proxied_udp' } } : {}),
  }));
}

// Chrome on a Mac draws in the rhythm of the display, and nothing at all while that is off. A timer keeps the rhythm of 60 a
// second. Newer versions do this by themselves.
const TIMER = '--enable-features=ForceMacVSyncTimerForDebugging';

const flags = (o, dir) => [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, `--window-size=${o.wide},${o.high}`, `--window-position=${ASIDE},${ASIDE}`,
  '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-speech-api', '--deny-permission-prompts',
  // Never asks for the person's keychain.
  '--use-mock-keychain', '--password-store=basic',
  // What a person would want in the background and an agent does not.
  '--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-default-apps', '--disable-sync',
  '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--metrics-recording-only', '--no-pings',
  // Pages kept for going back, or loaded before they are needed, take memory.
  '--disable-features=BackForwardCache,SpareRendererForSitePerProcess,Prerender2,Translate,MediaRouter,OptimizationHints,GlobalMediaControls,DialMediaRouteProvider',
  '--disable-backgrounding-occluded-windows',
  // What would show something on the screen of the person: the colour sampler, windows for sharing, for the screen, for passkeys and sign-ins of the system, and pages in small windows.
  `--disable-blink-features=EyeDropperAPI,WebShare,GetDisplayMedia,DocumentPictureInPictureAPI,WebAuth,FedCm,WebIdentityDigitalCredentials${o.no3d ? ',WebGPU' : ''}`,
  ...(o.no3d ? ['--disable-gpu', '--disable-3d-apis', '--disable-software-rasterizer', ...(MAC ? [TIMER] : [])] : MAC ? ['--use-angle=metal', TIMER] : ['--enable-unsafe-webgpu', '--enable-features=Vulkan']),
  // `<-loopback>`: also what is on this computer, or it would be reached directly.
  ...(o.port ? [`--proxy-server=socks5://127.0.0.1:${o.port}`, '--proxy-bypass-list=<-loopback>',
    // The small browser does not read the setting for this in the profile.
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] : []),
  'about:blank',
];

export class Chrome {
  /** Memory in MB of each process, as last seen. */
  mb = {};
  free = 100;
  looks = 0;
  /** Why it was ended, in words for the agent. */
  why = '';
  /** Whether nothing more is to be done in the current call. */
  stopped = false;
  #waiting = new Map();
  #last = 0;

  /** `hear(session, method, params)` gets every event. With `o.flags(dir)` Chrome gets other arguments: the library needs its own. */
  constructor(o, dir, hear) {
    // Or it would open the pages of last time by itself, all at once.
    rmSync(join(dir, 'Default/Sessions'), { recursive: true, force: true });
    settle(o, dir);
    this.watcher = spawn('python3', ['-I', '-S', fileURLToPath(new URL('watch.py', import.meta.url)), String(o.most), String(o.disk), String(FREE), dir, '--', o.browser, ...(o.flags ?? (d => flags(o, d)))(dir)],
      { stdio: ['pipe', 'pipe', 'ignore', 'pipe', 'pipe'] });
    this.to = this.watcher.stdio[3];
    for (const s of this.watcher.stdio) s?.on('error', () => {});
    lines(this.watcher.stdio[4], '\0', m => {
      if (!m.id) return hear(m.sessionId, m.method, m.params);
      const w = this.#waiting.get(m.id);
      this.#waiting.delete(m.id);
      if (m.error) w?.no(new Error(m.error.message)); else w?.yes(m.result);
    }, undefined, MUCH, () => { this.why ||= 'a page sent more than 64 MB at once'; this.#end() });
    lines(this.watcher.stdout, '\n', m => {
      if (m.chrome) this.pid = m.chrome;
      if (m.mb) { this.mb = m.mb; this.free = m.free; this.looks = m.looks }
      if (m.ended) this.why = `together they took ${m.ended} MB, and ${o.most} MB is the limit (--max-memory)`;
      if (m.wrote) { this.why = `they had written ${m.wrote} MB to the disk, and ${o.disk} MB is the limit (--max-disk)`; this.full = true }
      if (m.left !== undefined) { this.why = `only ${m.left} MB of the disk are free, and ${FREE} MB must stay free`; this.full = true }
    });
    // Without the watcher a page could take all memory of the computer.
    this.watcher.on('exit', () => { if (this.pid) try { process.kill(-this.pid, 'SIGKILL') } catch {} });
    this.over = new Promise(done => {
      const over = () => {
        this.dead = true;
        for (const w of this.#waiting.values()) w.no(new Gone('Chrome has ended'));
        this.#waiting.clear();
        done();
      };
      this.watcher.on('error', over);
      this.watcher.on('close', over);
    });
  }

  send(method, params = {}, sessionId, ms = 10000) {
    if (this.dead) return Promise.reject(new Gone('Chrome has ended'));
    if (this.stopped) return Promise.reject(new Stopped('stopped'));
    const id = this.post(method, params, sessionId);
    const answer = new Promise((yes, no) => this.#waiting.set(id, { yes, no }));
    return within(answer, ms).finally(() => this.#waiting.delete(id));
  }

  /** Sends without waiting, also when the call is stopped. Gives the number of the message. */
  post(method, params, sessionId) {
    if (!this.dead) this.to.write(JSON.stringify({ id: ++this.#last, method, params, sessionId }) + '\0');
    return this.#last;
  }

  /** Has the watcher count another program of ours too. */
  beside(pid) { if (!this.dead) this.watcher.stdin.write(pid + '\n') }

  /** Ends all waiting of the current call. */
  stop() {
    this.stopped = true;
    for (const w of this.#waiting.values()) w.no(new Stopped('stopped'));
  }

  get total() { return Object.values(this.mb).reduce((a, b) => a + b, 0) }

  /** Ends it and leaves the profile as it is. */
  async close() {
    this.send('Browser.close').catch(() => {});
    if (await within(this.over, 4000).then(() => false, () => true)) await this.#end();
  }

  /** Has the watcher end it. One that does not answer is killed, and then Chrome is ended here. */
  async #end() {
    this.watcher.kill('SIGTERM');
    await within(this.over, 4000).catch(() => this.watcher.kill('SIGKILL'));
    await this.over;
  }

  /** Ends it at once, for good. */
  async kill() {
    this.watcher.stdin.end();
    await within(this.over, 4000).catch(() => this.watcher.kill('SIGKILL'));
  }
}

/** Calls `use` with every message of a stream, and `bad` for what is not JSON. After `most` bytes without an end it stops and calls `much`. */
export function lines(stream, end, use, bad = () => {}, most = Infinity, much = () => {}) {
  let parts = [], size = 0;
  stream.on('data', data => {
    for (let at; (at = data.indexOf(end)) >= 0; data = data.subarray(at + 1)) {
      const line = Buffer.concat([...parts, data.subarray(0, at)]).toString();
      parts = [];
      size = 0;
      if (!line.trim()) continue;
      let m;
      try { m = JSON.parse(line) } catch { bad(); continue }
      use(m);
    }
    parts.push(data);
    size += data.length;
    if (size > most) { parts = []; stream.destroy(); much() }
  });
}
