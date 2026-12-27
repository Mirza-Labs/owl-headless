// The tabs of an agent, and what it can do with them. Chrome runs only while they are used, and only when a page needs it.
import { rmSync } from 'node:fs';
import { ASIDE, Chrome, Gone, Late, NOWHERE, old, profile, sleep, Stopped, within } from './chrome.mjs';
import { gate } from './gate.mjs';
import { fair, fits, goes, Light, toChrome, toLight, which } from './light.mjs';
import { AIM, CLICKED, EARLY, HELD, KEEP, kindOf, OUT, POKE, PRESSED, QUIET, READ, RESTORE, SAVE, SOON, TYPE, TYPED, WORLD } from './page.mjs';
import { keyOf } from './keys.mjs';

/** Longest wait for a page and for a script, in seconds. */
const LOAD = 20, SCRIPT = 30;
/** Characters of a page in one answer. */
const PART = 12000;
const BLANK = 'about:blank';
/** Longest time the mouse moves, in seconds. */
const MOVE = 30;
/** Tools that do something in the active tab without having been told which one that is. */
const ACTS = ['click', 'type', 'press', 'mouse', 'script', 'back'];
const WHY = {
  idle: s => `Chrome had ended after ${s} s without use, so this page was loaded anew. Text typed in it and the state of its scripts are gone.`,
  room: () => 'This page had been closed to save memory, so it was loaded anew. The state of its scripts is gone.',
  lost: () => 'This page had been closed because memory was short, so it was loaded anew. Text typed in it may be lost, and the state of its scripts is gone.',
  over: () => 'Chrome had been ended, so this page was loaded anew. Text typed in it and the state of its scripts are gone.',
};

/** Something to tell the agent as an error. */
export class Say extends Error {}
/** The document that was asked is gone. */
class Left extends Say { constructor() { super('the page was left') } }

/** Text of a page or a website on one line, and nothing in it that looks like a numbered item. */
const flat = (text, n = 600) => { const s = String(text); return (s.length > n ? s.slice(0, n) + '…' : s).replace(/[\s\p{Cc}]+/gu, ' ').replace(/\[(?=[\s\p{Cf}\p{M}\p{DI}\u2800]*\p{N})/gu, '［') };
/** The same inside a line of this server: in quotes that it cannot end. All words of strangers go through here. */
const said = (text, n) => `“${flat(text, n).replace(/["“”„‟«»]/g, "'")}”`;
/** An address inside a line. It has no spaces. */
const cut = url => flat(url, 2000);
const WENT = 'the page went on to another one by itself';
/** Whether two addresses are of the same page, whatever is asked of it. */
const alike = (a, b) => { try { const [x, y] = [a, b].map(u => new URL(u)); return x.origin === y.origin && x.pathname === y.pathname } catch { return a === b } };
/** Why the engine wants Chrome, where that is true of the whole website. */
const NEEDS = ['drawing', 'scripts', 'refused', 'tls'];
const FORM = 'this page is the answer to a form that was sent, and it is not sent again by itself. Open an address to go on';
const web = url => /^https?:/i.test(url);
/** An address without what comes after `#`. */
const bare = url => url.split('#')[0];
/** Where a page came from, in one word: the address, and behind a space what that page said about naming it, when it wants less told than usual.
 *  The engine writes it like this too. An address has no space in it. */
const source = (from, policy) => /^[a-z-]+$/.test(policy ?? '') && !['strict-origin-when-cross-origin', 'unsafe-url', 'no-referrer-when-downgrade'].includes(policy) ? `${from} ${policy}` : from;
const place = from => from.split(' ')[0];
/** Has Chrome tell of frames of other sites, and hold them until they are ready. It holds workers and
 *  worklets of every kind then as well, so it has to tell of all of them. */
const INSIDE = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page', exclude: true }, { type: 'tab', exclude: true }, {}] };
/** What of a page's requests this program looks at before it goes on. */
const LOOKS = [{ resourceType: 'Document', requestStage: 'Response' }, { urlPattern: NOWHERE + '*', requestStage: 'Request' }];

/** A web address, or an error. Only http and https can be opened. */
export function address(text) {
  let t = text.trim();
  if (!/^https?:\/\//i.test(t)) {
    if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(t)) throw new Say('only http and https addresses can be opened');
    if (/\s/.test(t) || !/^(localhost|\[|[^/:]+\.[^/])/i.test(t)) throw new Say('not an address: give one like https://example.com');
    t = (/^(localhost|\[|\d+\.\d+\.\d+\.\d+)/i.test(t) ? 'http://' : 'https://') + t;
  }
  try { return new URL(t).href } catch { throw new Say('not an address') }
}

export class Browser {
  tabs = [{ id: 1, url: BLANK, title: '', past: [], used: 0 }];
  active = this.tabs[0];
  #count = 1;
  #sessions = new Map();
  #found = new Map();
  /** Frames of other sites, which Chrome runs apart from their page, by their session. */
  #frames = new Map();
  /** The page that is there only while Chrome learns what to do with links to the mail program. */
  #nowhere;
  #creating = true;
  #early = '';
  /** The answer for the next question of one tab. */
  #answer;
  /** What to tell besides the answer, now or with the next one. */
  #said = [];
  #loud = 0;
  #more = 0;
  /** Why another tab became active without the agent. */
  #moved = '';
  /** Where the numbers come from that the agent knows: the place of the scripts in the document that was read last. */
  #known;
  /** The call that is being done, and how many there are. */
  #call;
  #calls = 0;
  /** Answers for documents that wait while something is pressed, see `#hold`. */
  #held;
  /** Above 0 while something is done that must not end halfway, see `#whole`. */
  #firm = 0;
  #trouble = [];
  #cookies = [];
  #lost = '';
  /** Who asked the engine for encryption only. It does not remember that by itself when it ends. */
  #safe = [];
  /** Hosts that needed Chrome once. How often the engine has failed, whether it is working on something that can be given up, and when a tab
   *  last had a page in Chrome. */
  #heavy = new Set();
  #falls = 0;
  #asking = false;
  #used = 0;
  #line = Promise.resolve();
  #jobs = 0;

  /** `o`: light (the engine, or nothing), wide, high, twice, no3d, noLocal, browser, most (MB), disk (MB), closeOver (MB), idle (seconds). */
  constructor(o) {
    this.o = o;
    setInterval(() => { if (this.chrome && !this.#jobs) this.#do(() => this.#spare() ? this.#sleep() : this.#trim()) }, 1000).unref();
  }

  // ---- One thing at a time, and nothing running when there is nothing to do.

  #do(job) {
    this.#jobs++;
    const done = this.#line.then(job);
    this.#line = done.catch(() => {}).then(() => { this.#jobs-- });
    return done;
  }

  #rest() {
    clearTimeout(this.timer);
    // Only calls put it off, not what is done between them.
    if (this.o.idle && (this.chrome || this.light) && !this.#calls) this.timer = setTimeout(() => this.#do(() => { if (!this.#calls) { this.#dim(); return this.#sleep() } }), this.o.idle * 1000);
  }

  /** Whether Chrome has had no page for so long, while others were read without it. */
  #spare() { return !!this.o.idle && !this.#calls && !this.tabs.some(t => t.session) && Date.now() - this.#used > this.o.idle * 1000 }

  /** Uses a tool. Gives the content of the answer and whether it is an error. `call` is anything that `cancel` can be given. */
  async use(name, a, call = {}) {
    clearTimeout(this.timer);
    this.#calls++;
    try {
      return await this.#do(async () => {
        if (call.stopped) return;
        this.#call = call;
        if (this.light?.dead) { this.#falls++; this.#dim(true) }
        let out, error = false;
        try {
          // What happened between two calls is told before anything else is done.
          if (this.#lost) throw new Gone();
          if (this.#moved && (ACTS.includes(name) || (name === 'open' && !a.new_tab))) throw new Say('nothing was done, because another tab is active now');
          out = await this[name](a);
        } catch (e) {
          if (!(e instanceof Say || e instanceof Gone || e instanceof Late)) console.error(e);
          // The end of Chrome is noticed a moment later than its silence.
          if (e instanceof Gone && !(e instanceof Stopped) && this.chrome) await within(this.chrome.over, 3000).catch(() => {});
          out = e instanceof Late ? 'the page did not answer' : e.message;
          error = true;
        }
        this.#call = this.#answer = undefined;
        if (this.chrome) this.chrome.stopped = false;
        // What there is to tell stays for a call whose answer is wanted.
        if (call.stopped) return this.#tidy();
        if (this.#lost) { out = this.#lost; error = true; this.#lost = '' }
        this.#tidy();
        const content = Array.isArray(out) ? out : [{ type: 'text', text: out }];
        // What dialogs said is kept apart from the text of the page.
        const said = this.#said.splice(0);
        if (this.#more) said.push(`(${this.#more} more were left out)`);
        if (this.#moved) said.push(`${this.#moved} Tab ${this.active.id} is active now: ${cut(this.active.url)}`);
        this.#more = this.#loud = 0;
        this.#moved = '';
        if (said.length) content.push({ type: 'text', text: said.join('\n') });
        return { content, isError: error };
      });
    } finally {
      // Also when the next call is already there: it waits until there is room.
      if (this.chrome) this.#do(() => this.#trim());
      this.#calls--;
      if (this.tabs.some(t => t.session)) this.#used = Date.now();
      this.#rest();
    }
  }

  /** Does something to its end, also when the call is stopped: opening a page, moving it, taking over cookies. Or a page would be left half
   *  ready, and cookies or where a tab has been would be lost. What comes after it ends then. */
  async #whole(job) {
    if (!this.#firm++ && this.chrome) this.chrome.stopped = false;
    try { return await job() } finally { if (!--this.#firm && this.#call?.stopped) this.chrome?.stop() }
  }

  /** Ends a call whose answer is not wanted any more. */
  cancel(call) {
    call.stopped = true;
    if (this.#call !== call) return;
    if (!this.#firm) this.chrome?.stop();
    // The engine cannot stop in the middle. It is ended, unless that would lose something.
    if (this.#asking && !this.tabs.some(t => t.light?.keep)) this.light?.end();
  }

  #tidy() {
    const c = this.chrome;
    if (!c || c.dead) return;
    // Logins should outlive an end of Chrome that comes without warning. They are kept in memory only.
    c.send('Storage.getCookies').then(r => { this.#cookies = r.cookies }, () => {});
    // Chrome keeps what a page has logged, with all objects in it.
    for (const s of this.#sessions.keys()) c.send('Runtime.discardConsoleEntries', {}, s).catch(() => {});
    for (const s of this.#frames.keys()) c.post('Runtime.discardConsoleEntries', {}, s);
  }

  /** `sure` is what the agent has to know. Of the rest, which pages can cause as often as they like, only some is kept. */
  #say(text, sure = false) {
    if (this.#said.includes(text)) return;
    if (sure) this.#said.unshift(text); else if (this.#loud++ < 8) this.#said.push(text); else this.#more++;
  }

  // ---- Chrome

  async #start() {
    if (this.chrome) return;
    if (!this.dir) {
      if (old(this.o.browser) && !this.warned) { this.warned = true; this.#say('This browser is Chrome for Testing, which gets no security updates. Tell the person: an installed Chrome or Brave that is kept up to date is safer.', true) }
      this.dir = profile();
    }
    if (this.o.noLocal) this.o.port ??= await gate();
    this.#creating = true;
    const c = this.chrome = new Chrome(this.o, this.dir, (s, method, p) => this.#hear(s, method, p));
    if (this.light) c.beside(this.light.p.pid);
    c.over.then(() => this.#ended(c));
    try {
      await c.send('Browser.getVersion', {}, undefined, 30000);
      await c.send('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true });
      await c.send('Target.setDiscoverTargets', { discover: true });
      // Of all kinds: one that waits and is not told to go on holds up the page that opened it.
      await c.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'browser', exclude: true }, { type: 'tab', exclude: true }, {}] });
      // A page could keep the display of the person awake.
      await c.send('Browser.setPermission', { permission: { name: 'screen-wake-lock' }, setting: 'denied' }).catch(e => { if (e instanceof Gone) throw e });
    } catch (e) {
      if (!c.why) { this.#lost = ''; await c.kill(); throw new Say(`the browser did not start: ${this.o.browser}. It also needs python3, which watches its memory`) }
      throw e;
    }
    await this.#register();
    if (this.#cookies.length) await this.#pour(this.#cookies.map(({ size, session, expires, ...k }) => session ? k : { ...k, expires }));
  }

  /** Has Chrome take a website that is nowhere for the mail program. The profile says the same, but not every browser reads it there. This is the
   *  only thing that stops a page which says itself that it has no website. A browser without such programs does not know the question. */
  async #register() {
    const c = this.chrome, { targetId } = await c.send('Target.createTarget', { url: BLANK });
    for (let i = 0; !this.#found.has(targetId) && i < 200; i++) await sleep(5);
    const session = this.#nowhere = this.#found.get(targetId)?.session, send = (m, p) => c.send(m, p, session, 3000);
    this.#found.delete(targetId);
    try {
      await Promise.all([send('Fetch.enable', { patterns: [{ urlPattern: NOWHERE + '*' }] }), send('Page.setRPHRegistrationMode', { mode: 'autoAccept' }), send('Runtime.runIfWaitingForDebugger')]);
      await send('Page.navigate', { url: NOWHERE });
      await send('Runtime.evaluate', { userGesture: true, expression: "for (const p of ['mailto', 'news', 'snews']) try { navigator.registerProtocolHandler(p, location.origin + '/%s') } catch {}" });
      // No website may do the same.
      await send('Page.setRPHRegistrationMode', { mode: 'none' });
    } catch (e) { if (e instanceof Gone) throw e } finally { this.#nowhere = undefined; c.post('Target.closeTarget', { targetId }) }
  }

  /** Puts cookies in Chrome. One that it does not take is no reason to leave out the others. */
  #pour(all) {
    const c = this.chrome;
    return c.send('Storage.setCookies', { cookies: all }).catch(() => Promise.allSettled(all.map(k => c.send('Storage.setCookies', { cookies: [k] }))));
  }

  /** After Chrome has ended, for whatever reason. */
  #ended(c) {
    if (this.chrome !== c) return;
    this.chrome = undefined;
    const busy = this.active.session;
    for (const t of this.tabs) this.#forget(t, c.quiet ? 'idle' : 'over');
    this.#sessions.clear();
    this.#frames.clear();
    this.#found.clear();
    if (c.quiet) return;
    // What pages have stored would fill the disk again.
    if (c.full) { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); this.dir = undefined }
    if (c.why) {
      this.#lost = `all pages were ended: ${c.why}. The browser can still be used; ${this.active.light ? '' : `the page ${cut(this.active.url)} is gone and `}other tabs load again when chosen${c.full ? '. What pages had stored is deleted' : ''}`;
      // It would most likely do the same again.
      if (busy && this.active.url !== BLANK) { this.active.past.push(this.#place(this.active)); this.active.url = BLANK; this.active.title = '' }
    } else this.#lost = 'the browser ended unexpectedly. It can still be used: pages load again when they are needed';
  }

  /** Ends Chrome until the next call. */
  async #sleep() {
    const c = this.chrome;
    if (!c) return;
    await Promise.all(this.tabs.filter(t => t.session).map(t => this.#save(t)));
    await c.send('Storage.getCookies').then(r => { this.#cookies = r.cookies }, () => {});
    // It may have been ended for its memory just now.
    if (c.dead) return;
    c.quiet = true;
    await c.close();
  }

  /** Ends everything. */
  async end() {
    clearTimeout(this.timer);
    this.light?.end();
    if (this.chrome) { this.chrome.quiet = true; await this.chrome.kill() }
    if (this.dir) rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }

  #hear(session, method, p) {
    if (method === 'Target.attachedToTarget') {
      if (p.targetInfo.type === 'iframe') return this.#frame(p.sessionId);
      // These wait at their start as pages do, but nothing else is done with them.
      if (p.targetInfo.type !== 'page') return this.chrome?.post('Runtime.runIfWaitingForDebugger', {}, p.sessionId);
      this.#found.set(p.targetInfo.targetId, { session: p.sessionId, info: p.targetInfo });
      if (!this.#creating) this.#adopt();
      return;
    }
    if (method === 'Target.targetInfoChanged') {
      const t = this.tabs.find(t => t.target === p.targetInfo.targetId);
      if (t?.session && !t.stand && /^https?:/.test(p.targetInfo.url)) t.url = p.targetInfo.url;
      return;
    }
    if (method === 'Browser.downloadWillBegin') return this.#say(`The page offered a file to download, which this browser cannot do: ${said(p.suggestedFilename, 100)}`);
    if (method === 'Target.detachedFromTarget') { this.#frames.delete(p.sessionId); const t = this.#sessions.get(p.sessionId); if (t && !this.chrome?.quiet) this.#remove(t, true); return }
    if (session && session === this.#nowhere && method === 'Fetch.requestPaused') return this.chrome?.post('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }], body: '' }, session);
    const t = this.#sessions.get(session) ?? this.#frames.get(session);
    if (!t) return;
    if (t.frame && !['Fetch.requestPaused', 'Runtime.exceptionThrown', 'Runtime.consoleAPICalled', 'Log.entryAdded'].includes(method)) return;
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const { id, name, auxData } = p.context;
        if (auxData?.frameId !== t.target) return;
        // Later pages can get that of the empty page too. Only the other one has what EARLY has set.
        const which = name === 'owl' || (name === 'owl-empty' && !t.own) ? 'own' : auxData.isDefault ? 'main' : '';
        if (which) { let end; const gone = new Promise((_, no) => { end = () => no(new Left()) }); gone.catch(() => {}); t[which]?.end(); t[which] = { id, name: p.context.uniqueId, gone, end } }
        return;
      }
      case 'Runtime.executionContextDestroyed':
        for (const k of ['own', 'main']) if (t[k]?.id === p.executionContextId) { t[k].end(); t[k] = undefined }
        return;
      case 'Runtime.executionContextsCleared':
        for (const k of ['own', 'main']) { t[k]?.end(); t[k] = undefined }
        return;
      case 'Page.frameRequestedNavigation':
        if (p.frameId !== t.target || p.disposition !== 'currentTab') return;
        t.leaving = true;
        // What a page loads again keeps where it came from.
        if (p.reason !== 'reload') t.next = t.stand || (web(t.at ?? '') ? t.at : t.from);
        return;
      case 'Page.frameStartedLoading': if (p.frameId === t.target) { t.leaving = true; t.fresh = false } return;
      case 'Page.frameStoppedLoading':
        if (p.frameId !== t.target) return;
        t.leaving = false;
        if (t.trip?.loader) t.trip.r ??= { errorText: 'net::ERR_ABORTED' };
        return;
      case 'Page.navigatedWithinDocument': if (p.frameId === t.target) { t.leaving = false; t.moves++ } return;
      case 'Page.frameNavigated':
        if (p.frame.parentId) return;
        // It was meant for the page before.
        if (this.#answer?.tab === t) this.#answer = undefined;
        Object.assign(t, { leaving: false, fresh: false, loader: p.frame.loaderId });
        t.moves++;
        t.loose = undefined;
        t.flights.clear();
        t.parts.clear();
        t.code.clear();
        t.meddled = false;
        if (t.trip) t.trip.r ??= { loaderId: p.frame.loaderId, errorText: p.frame.unreachableUrl && (t.trip.error ?? 'net::ERR_FAILED') };
        if (web(p.frame.url) && !p.frame.unreachableUrl && !(t.stand && !t.trip)) this.#came(t, p.frame.url);
        return;
      case 'Page.javascriptDialogOpening': return this.#dialog(t, p);
      case 'Fetch.requestPaused': return this.#paused(t, p);
      case 'Page.fileChooserOpened':
        if (t.choose) return t.choose(p);
        return this.#say(`${this.#who(t)} asked for a file. ${this.o.files ? 'To give one, use type on that button or field with the name of a file' : 'This browser cannot give one: it was started without --files'}.`);
      case 'Inspector.targetCrashed': this.#say(`${this.#who(t)} crashed. It loads again when it is used.`, true); return this.#shut(t, 'over');
      case 'Network.requestWillBeSent':
        t.addresses.set(p.requestId, p.request.url.slice(0, 600));
        if (p.type === 'Document' && p.frameId === t.target) {
          if (t.trip) t.trip.loader = p.loaderId;
          // A frame can send the whole page elsewhere. Then this tells whose doing it was.
          const by = p.request.headers.Referer;
          if (t.next) t.next = source(by && web(by) ? by : place(t.next), p.request.referrerPolicy);
        }
        if (p.type === 'XHR' || p.type === 'Fetch') t.flights.set(p.requestId, Date.now());
        if (p.type === 'Script' || p.type === 'Stylesheet') t.parts.set(p.requestId, Date.now());
        if (p.type === 'Script' && t.code.size < 30) t.code.add(p.request.url);
        return;
      case 'Network.responseReceived': if (p.response.status >= 400 && !p.response.url.endsWith('/favicon.ico')) this.#wrong(`failed request: ${p.response.status} ${p.response.url}`); return;
      case 'Network.loadingFailed':
        if (t.trip?.loader === p.requestId) t.trip.error = p.errorText;
        if (t.loose === p.requestId) t.loose = undefined;
        if (!p.canceled) this.#wrong(`failed request: ${p.errorText} ${t.addresses.get(p.requestId) ?? ''}`); // falls through
      case 'Network.loadingFinished': t.flights.delete(p.requestId); t.parts.delete(p.requestId); t.landed = Date.now(); t.addresses.delete(p.requestId); return;
      case 'Runtime.exceptionThrown': return this.#wrong('page error: ' + (p.exceptionDetails.exception?.description ?? p.exceptionDetails.exception?.value ?? p.exceptionDetails.text));
      case 'Runtime.consoleAPICalled':
        if (['error', 'warning', 'assert'].includes(p.type)) this.#wrong(`console ${p.type === 'warning' ? 'warning' : 'error'}: ` + p.args.map(plain).join(' '));
        return;
      // What Chrome itself writes to the console. Failed requests are told above.
      case 'Log.entryAdded': if (['error', 'warning'].includes(p.entry.level) && (t.frame || p.entry.source !== 'network')) this.#wrong(`browser ${p.entry.level}: ${p.entry.text}`);
    }
  }

  /** Often the same comes again with every picture. */
  #wrong(text) {
    const s = flat(text);
    if (this.#trouble.length < 60 && !this.#trouble.includes(s)) this.#trouble.push(s);
  }

  #who(t) { return t === this.active ? 'The page' : `The page in tab ${t.id}` }

  /** Only a question of the tab the call works on gets the answer, and only the first. */
  #dialog(t, p) {
    const asks = p.type === 'confirm' || p.type === 'prompt', given = asks && this.#answer?.tab === t ? this.#answer.text : undefined;
    if (given !== undefined) this.#answer = undefined;
    const text = said(p.message, 500) + (t === this.active ? '' : ` (asked by tab ${t.id})`);
    let accept = true, promptText;
    if (p.type === 'alert') this.#say(`${this.#who(t)} says: ${said(p.message, 500)}`);
    else if (p.type === 'confirm') {
      accept = given !== undefined && !/^no$/i.test(given);
      this.#say((accept ? 'Answered yes: ' : 'Answered no (to say yes, do it again with answer): ') + text);
    } else if (p.type === 'prompt') {
      accept = given !== undefined;
      promptText = given;
      this.#say((accept ? 'Answered: ' : 'Not answered (do it again with answer): ') + text);
    }
    this.chrome?.post('Page.handleJavaScriptDialog', { accept, promptText }, t.session);
  }

  /** The answer to a document's request has come. Chrome would follow it to other programs too. */
  #paused(t, p) {
    // The empty page that stands for the one before. Nothing is asked from its website.
    if (t.stand && !t.trip && p.frameId === t.target && !p.responseStatusCode && !p.responseErrorReason) return this.chrome?.post('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }, ...(t.stand.includes(' ') ? [{ name: 'referrer-policy', value: source('', t.stand.split(' ')[1]).trim() }] : [])], body: '' }, t.session);
    const to = p.responseStatusCode >= 300 && p.responseStatusCode < 400 && p.responseHeaders?.find(h => /^location$/i.test(h.name))?.value;
    let bad = p.request.url.startsWith(NOWHERE);
    try { bad ||= to && !web(new URL(to, p.request.url).href) } catch { bad = true }
    if (p.frameId === t.target && t.loose !== p.networkId) t.loose = undefined;
    // No other page comes while something is pressed in this one.
    if (this.#held) return void this.#held.push([t, p]);
    // A frame may be refused while the page itself opens well.
    if (bad) { if (p.frameId === t.target) t.refused = true; this.#other() }
    else if (p.frameId === t.target && !to) t.loose = p.networkId;
    this.chrome?.post(bad ? 'Fetch.failRequest' : 'Fetch.continueRequest', { requestId: p.requestId, ...(bad ? { errorReason: 'Aborted' } : {}) }, t.session);
  }

  #other() { this.#say('A page tried to open another program, which this browser does not do.') }

  // ---- Tabs

  /** Gives a tab a page of its own in Chrome, still empty. */
  async #give(t) {
    const c = this.chrome;
    this.#creating = true;
    try {
      // Chrome starts with one empty page.
      let id = [...this.#found].find(([, f]) => !f.info.openerId)?.[0];
      if (!id) ({ targetId: id } = await c.send('Target.createTarget', { url: BLANK }));
      for (let i = 0; !this.#found.has(id); i++) { if (i > 500) throw new Say('no tab could be opened'); await sleep(10) }
      const { session } = this.#found.get(id);
      this.#found.delete(id);
      await this.#set(t, id, session);
    } finally { this.#creating = false; this.#adopt() }
  }

  async #set(t, target, session) {
    Object.assign(t, { target, session, own: undefined, main: undefined, leaving: false, moves: 0, flights: new Map(), parts: new Map(), code: new Set(), meddled: false, addresses: new Map(), mouse: undefined, early: undefined, why: undefined, at: undefined, next: undefined, stand: undefined, trip: undefined, loose: undefined, told: undefined });
    this.#sessions.set(session, t);
    const send = (m, p) => this.chrome.send(m, p, session);
    const view = t.view || t.dark !== undefined ? await this.#show(t) : [send('Emulation.setDeviceMetricsOverride', { width: this.o.wide, height: this.o.high, deviceScaleFactor: this.o.twice ? 2 : 1, mobile: false, positionX: 0, positionY: 0 })];
    await Promise.all([
      ...view,
      this.#aside(target),
      send('Page.enable'),
      send('Page.addScriptToEvaluateOnNewDocument', { source: `{${WORLD}${EARLY}}`, worldName: 'owl' }),
      send('Fetch.enable', { patterns: LOOKS }),
      this.#prepare(t),
      send('Runtime.enable'),
      send('Log.enable'),
      // Contents are not kept: they would take memory.
      send('Network.enable', { maxTotalBufferSize: 1, maxResourceBufferSize: 1, maxPostDataSize: 0 }),
      send('Page.setInterceptFileChooserDialog', { enabled: true }),
      send('Target.setAutoAttach', INSIDE),
      send('Runtime.runIfWaitingForDebugger'),
    ]);
    // An empty page that was there before has no place of its own for the scripts yet.
    if (!t.own) await send('Page.createIsolatedWorld', { frameId: target, worldName: 'owl-empty' }).catch(() => {});
  }

  /** A frame of another site has begun, and waits. Nothing in it may lead to other programs either. What pages of the agent get, it gets too, as far
   *  as that needs no answer: a page can have very many. */
  #frame(session) {
    const f = { frame: true, session }, post = (m, p) => this.chrome?.post(m, p, session);
    this.#frames.set(session, f);
    post('Page.enable');
    post('Page.addScriptToEvaluateOnNewDocument', { source: `{${OUT}}`, worldName: 'owl' });
    if (this.#early) post('Page.addScriptToEvaluateOnNewDocument', { source: this.#early });
    post('Fetch.enable', { patterns: LOOKS });
    post('Runtime.enable');
    post('Log.enable');
    // Frames in it.
    post('Target.setAutoAttach', INSIDE);
    post('Runtime.runIfWaitingForDebugger');
  }

  /** Sets or removes the script that runs before those of a page. */
  async #prepare(t) {
    const send = (m, p) => this.chrome.send(m, p, t.session);
    if (t.early) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: t.early });
    t.early = this.#early ? (await send('Page.addScriptToEvaluateOnNewDocument', { source: this.#early })).identifier : undefined;
  }

  /** Windows that pages open become tabs. One is active at once only if the active tab opened it during a call. */
  #adopt() {
    for (const [target, { session, info }] of this.#found) {
      this.#found.delete(target);
      if (info.url && !web(info.url) && !/^(about|blob|data|javascript):/i.test(info.url)) {
        this.#other();
        this.chrome.post('Target.closeTarget', { targetId: target });
        continue;
      }
      const by = this.tabs.find(t => t.target && t.target === info.openerId), first = !!this.#call && by === this.active;
      const t = this.#add(first);
      if (first) this.#moved = `Tab ${t.id} was opened by the page.`;
      else this.#say(`${by ? `Tab ${by.id}` : 'A page'} opened tab ${t.id}, which is not active.`);
      t.fresh = true;
      Object.assign(t, { view: by?.view, dark: by?.dark });
      if (web(info.url)) t.url = info.url;
      this.#set(t, target, session).then(() => this.#front()).catch(() => {});
      if (by && web(by.url)) t.from = t.next = by.url;
    }
  }

  /** Puts the window of a page off the screen, as `flags` does: small windows of fields open beside it. Windows that pages open and the
   *  headless shell do not go by that flag. */
  async #aside(targetId) {
    const { windowId } = await this.chrome.send('Browser.getWindowForTarget', { targetId });
    await this.chrome.send('Browser.setWindowBounds', { windowId, bounds: { left: ASIDE, top: ASIDE } });
  }

  #add(first = true) {
    const t = { id: ++this.#count, url: BLANK, title: '', past: [], used: Date.now() };
    this.tabs.push(t);
    if (first) this.#choose(t);
    return t;
  }

  #choose(t) {
    const old = this.active;
    this.active = t;
    old.used = t.used = Date.now();
    // Without the keyboard and out of sight, Chrome gives a page less to do.
    if (old !== t && old.session) this.chrome?.send('Emulation.setFocusEmulationEnabled', { enabled: false }, old.session).catch(() => {});
  }

  async #front() {
    const t = this.active;
    if (!t.session) return;
    await this.chrome.send('Target.activateTarget', { targetId: t.target });
    await this.chrome.send('Emulation.setFocusEmulationEnabled', { enabled: true }, t.session);
  }

  /** The active tab with a page to work on. `empty` leaves out loading what was there. */
  async #page(empty = false) {
    if (this.active.light && !empty) {
      const t = this.active, { url } = t;
      await this.#move(t);
      // The agent has not seen the new numbers, nor another page that came in place of this one.
      this.#known = undefined;
      if (!alike(t.at, url)) t.told = undefined;
      return this.active;
    }
    return this.#whole(() => this.#ready(empty));
  }

  async #ready(empty) {
    await this.#start();
    const t = this.active;
    if (t.session) return t;
    const { why, saved, url, knew } = t;
    await this.#give(t);
    await this.#front();
    if (url === BLANK) t.told = t.own;
    if (empty || url === BLANK) return t;
    let script;
    if (saved) script = await this.chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `const SAVED = ${saved};${RESTORE}`, worldName: 'owl' }, t.session);
    if (why) this.#say(WHY[why](this.o.idle), true);
    // Left there, it would put back the old storage with every page.
    try { await this.#load(t, url, t.from) } finally { if (script) this.chrome?.post('Page.removeScriptToEvaluateOnNewDocument', script, t.session) }
    if (saved) {
      const { x, y } = JSON.parse(saved);
      if (x || y) await this.#run(t, `scrollTo({left: ${+x}, top: ${+y}, behavior: 'instant'})`).catch(() => {});
    }
    // It is the page that the agent knows, if it leads to the same place again.
    if (knew && alike(t.at, url)) t.told = t.own;
    return t;
  }

  async #save(t) {
    t.knew = !!t.own && t.told === t.own;
    if (t.url === BLANK) return;
    t.saved = await this.#run(t, SAVE, { ms: 1000, rescue: false }).catch(() => undefined);
    const h = await this.#history(t, 1000).catch(() => undefined);
    if (h) t.past = [...t.past, ...h.entries.slice(0, h.currentIndex).filter(e => web(e.url)).map(({ url }) => ({ url, from: t.froms?.get(url) ?? '' }))].slice(-20);
  }

  /** The pages a tab has been to. Just after a page was made, Chrome sometimes says that it does not know this question. */
  async #history(t, ms) {
    for (let i = 0; ; i++) {
      try { return await this.chrome.send('Page.getNavigationHistory', {}, t.session, ms) } catch (e) { if (i > 20 || !/wasn't found/.test(e.message)) throw e }
      await sleep(50);
    }
  }

  #forget(t, why) {
    if (t.own) t.knew = t.told === t.own;
    for (const k of ['own', 'main']) t[k]?.end();
    this.#sessions.delete(t.session);
    if (t.session) t.why = why;
    // A page that is loaded anew is not compared with pictures of the one before.
    Object.assign(t, { session: undefined, target: undefined, own: undefined, main: undefined, shots: undefined });
  }

  /** Where a tab is, and which page led there (see `source`): by a link, a form or by itself. Empty when the agent gave the address. When it is loaded
   *  again, the website must still see that another one began this, or that one could act in the name of the agent. */
  #place(t) { return { url: t.url, from: (t.light ? t.light.from : t.from) ?? '' } }

  /** A page is there in Chrome. One that nobody led to just now was there before, or the agent gave its address. */
  #came(t, url) {
    t.froms ??= new Map();
    t.at = url;
    t.from = t.next ?? t.froms.get(url) ?? '';
    t.next = undefined;
    t.froms.delete(url);
    t.froms.set(url, t.from);
    if (t.froms.size > 50) t.froms.delete(t.froms.keys().next().value);
  }

  /** Closes the page of a tab, which stays in the list. */
  #shut(t, why) { return this.#whole(() => this.#shut_now(t, why)) }
  async #shut_now(t, why) {
    const target = t.target, c = this.chrome;
    if (!target) return;
    this.#forget(t, why);
    // Chrome may end with its last page.
    if (!this.#sessions.size && !this.#found.size) {
      const was = this.#creating;
      this.#creating = true;
      const { targetId } = await c.send('Target.createTarget', { url: BLANK });
      for (let i = 0; !this.#found.has(targetId) && i < 200; i++) await sleep(10);
      this.#creating = was;
    }
    await c.send('Target.closeTarget', { targetId: target }).catch(() => {});
  }

  #remove(t, itself = false) {
    this.#forget(t);
    this.tabs = this.tabs.filter(x => x !== t);
    if (this.active !== t) return;
    if (itself) this.#moved = `Tab ${t.id} closed by itself.`;
    const next = this.tabs.toSorted((a, b) => b.used - a.used)[0];
    if (next) { this.#choose(next); this.#front().catch(() => {}) } else this.#add();
  }

  /** Closes pages the agent has left, the longest unused first, until all together are below the limit. */
  async #trim() {
    const c = this.chrome;
    while (this.o.closeOver && c && !c.dead) {
      const seen = c.mb;
      const { processInfo } = await c.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }));
      const pages = processInfo.filter(p => p.type === 'renderer').reduce((n, p) => n + (c.mb[p.id] ?? 0), 0);
      const short = c.total > this.o.most * .8 || c.free < 12;
      if (pages <= this.o.closeOver && !short) return;
      let closed;
      for (const t of this.tabs.filter(t => t.session && t !== this.active).sort((a, b) => a.used - b.used)) {
        // What a person or an agent has begun there would be lost. A page that does not answer may have such text too.
        const keep = await this.#run(t, KEEP, { ms: 1000, rescue: false }).catch(() => 'unknown');
        if (keep && !short) continue;
        await this.#save(t);
        await this.#shut(t, keep ? 'lost' : 'room');
        closed = true;
        break;
      }
      if (!closed) return;
      for (let i = 0; i < 40 && !c.dead && (c.mb === seen || i < 25); i++) await sleep(20);
    }
  }

  // ---- Pages

  /** Goes to an address, without Chrome if that will do. `back`: it was left before, and what is open now is not kept. `from`: see `#place`. */
  async #visit(t, url, back = false, from = '') {
    if (t.view || t.dark || !this.#may(url)) return this.#over(t, url, back, from);
    const { light } = t, was = this.#place(t), inside = !!light?.id && !back;
    const r = await this.#ask(inside ? t : undefined, 'open', { url, new_tab: !inside, from }), l = r.opened;
    if (inside || r.fell) return this.#took(t, r, url, back, from);
    // Nothing came, or Chrome is needed: then a page that is in Chrome already stays there and goes on.
    if (!l || r.reason) {
      if (l) await this.#close(l);
      const to = l?.url || r.url;
      if (!r.reason || !to) throw new Say(`Cannot open ${cut(url)}: ${r.text}`);
      if (NEEDS.includes(r.reason)) this.#heavy.add(new URL(to).host);
      return this.#over(t, to, back, l ? l.from : r.from);
    }
    if (t.session) await this.#whole(async () => { await this.#save(t); await this.#shut(t) }); else if (light) this.#fold(t);
    if (!back && was.url !== BLANK && !light?.sent) t.past.push(was);
    if (light) await this.#close(light);
    Object.assign(t, { light: l, url: l.url, title: l.title, why: undefined, saved: undefined, stays: false });
    return this.#shown(t, r.text);
  }

  /** Goes to an address in Chrome. A page that was read without Chrome is given up only when that has worked. */
  #over(t, url, back, from) { return t.light ? this.#whole(() => this.#over_now(t, url, back, from)) : this.#over_now(t, url, back, from) }
  async #over_now(t, url, back = false, from = '') {
    const { session, light } = t, was = this.#place(t), kept = t.past.length;
    if (!light && !session && !back && was.url !== BLANK) t.past.push(was);
    try {
      await this.#page(true);
      if (!await this.#moved_in(new URL(url).hostname)) {
        if (light) throw new Say('its sign-in cannot be moved to Chrome exactly');
        this.#say('Chrome did not take all cookies that this website had set before, so a sign-in there may be missing.', true);
      }
      await this.#load(t, url, from);
    } catch (e) {
      if (light && e instanceof Gone) {
        // What was added when Chrome ended comes after where the tab was without it.
        const more = t.past.splice(kept);
        this.#fold(t);
        t.past.push(...more);
        Object.assign(t, { light: undefined, from: t.url === was.url ? was.from : from });
        await this.#close(light);
      } else if (light) { await this.#shut(t); t.url = was.url }
      throw e;
    }
    if (light) {
      this.#fold(t);
      if (back && t.past.at(-1)?.url === url) t.past.pop();
      if (!back && was.url !== url && was.url !== BLANK && !light.sent) t.past.push(was);
      t.light = undefined;
      await this.#close(light);
    }
    return this.#text(t);
  }

  // ---- Pages without Chrome

  /** Whether an address may be tried without Chrome: not where Chrome was needed before, not with a name and password in it, which the engine
   *  does not take, and not while a script has to run in every page. */
  #may(url) {
    if (!this.o.light || this.#falls > 2 || this.#early || !web(url)) return false;
    const { host, username, password } = new URL(url);
    return !username && !password && !this.#heavy.has(host);
  }

  /** Has the engine use a tool in a tab. `fell`: it crashed, hung or could not be started. `opened`: the page is in a new tab of its own. */
  #ask(t, name, args) { return this.#whole(() => this.#ask_now(t, name, args)) }
  async #ask_now(t, name, args) {
    // A click may send something. Then the cookies that come back for it are needed.
    this.#asking = name !== 'click' && name !== 'type';
    try {
      const fresh = !this.light, l = this.light ??= new Light(this.o);
      if (fresh) this.chrome?.beside(l.p.pid);
      if (this.chrome) await this.chrome.send('Storage.getCookies').then(r => { this.#cookies = r.cookies }, () => {});
      const jar = this.#cookies.filter(fits).map(toLight);
      if (fresh || JSON.stringify(jar) !== JSON.stringify(l.jar)) await l.give(jar, this.#safe);
      if (t && name !== 'tab' && l.front !== t.light.id) await l.use('tab', { tab: t.light.id });
      const r = await l.use(name, args), s = await l.state();
      await this.#learn(l, s);
      r.opened = s.tabs.find(x => x.id > l.last);
      l.last = Math.max(l.last, ...s.tabs.map(x => x.id));
      return r;
    } catch (e) {
      if (!(e instanceof Gone || e instanceof Late)) throw e;
      this.#dim(true);
      if (this.#call?.stopped) throw new Stopped('stopped');
      this.#falls++;
      return { fell: true, error: true };
    } finally { this.#asking = false }
  }

  /** Takes over what a tool of the engine has changed: where its tabs are, and cookies. */
  async #learn(l, s) {
    l.front = s.front;
    this.#safe = s.safe;
    for (const t of this.tabs) {
      const x = t.light?.id && s.tabs.find(x => x.id === t.light.id);
      if (!x) continue;
      if (x.url !== t.url) t.stays = false;
      Object.assign(t, { light: x, url: x.url, title: x.title });
    }
    const had = new Map(l.jar.map(c => [which(c), JSON.stringify(c)])), has = new Set(s.cookies.map(which));
    // An unfair one is not taken over. The engine loses it with the next call, when it gets all cookies from here.
    const news = s.cookies.filter(c => had.get(which(c)) !== JSON.stringify(c) && fair(c)), gone = l.jar.filter(c => !has.has(which(c)));
    l.jar = s.cookies;
    if (!news.length && !gone.length) return;
    // Those that the engine did not touch stay as Chrome gave them.
    const old = new Set([...news, ...gone].map(which));
    this.#cookies = [...this.#cookies.filter(k => !fits(k) || !old.has(which(toLight(k)))), ...news.map(toChrome)];
    // A time in the past deletes. Chrome takes none without a name and a value. What the engine had no room for was not deleted by a website, so Chrome keeps it.
    const room = new Set(s.dropped.map(which));
    if (!this.chrome) return;
    await this.#pour([...news.map(toChrome), ...gone.filter(c => !room.has(which(c))).map(c => ({ ...toChrome(c), value: c.name ? '' : '-', expires: 1 }))]);
    if (!room.size) return;
    // Then Chrome is full as well, and makes room for these by itself: also with sign-ins of other websites, which come back here.
    const there = await this.chrome.send('Storage.getCookies').then(r => new Set(r.cookies.filter(fits).map(k => which(toLight(k)))), () => undefined);
    if (there) await this.#pour(l.jar.filter(c => fair(c) && !there.has(which(c))).map(toChrome));
  }

  /** Whether Chrome has the cookies for a computer just as they were without it. */
  async #moved_in(host) {
    const { cookies } = await this.chrome.send('Storage.getCookies'), there = new Set(cookies.filter(fits).map(k => JSON.stringify(toLight(k))));
    return !this.light || this.light.jar.every(c => !goes(c, host) || !fair(c) || (c.until !== null && c.until <= Date.now() / 1000) || there.has(JSON.stringify(c)));
  }

  /** What comes of a tool of the engine: the page as text, or Chrome goes on. `url` is what was asked for, if anything. */
  async #took(t, r, url, back = false, from = '') {
    if (r.fell) {
      this.#heavy.add(new URL(url ?? t.url).host);
      if (url) return this.#over(t, url, back, from);
      throw new Say('the program that reads simple pages ended while it did this, so it is not known whether it was done. Read the page to see');
    }
    if (r.error) {
      // An error can carry the page: it was loaded anew, and the engine did not use the old number.
      const page = r.text.split('\n')[1] === t.url;
      if (r.reason === 'action' || (page && r.reason)) return this.#move(t, 'Nothing was done yet, as that needs a script: do it again by the new numbers.');
      if (page) this.#shown(t);
      // Without a reason it was refused, or Chrome could do no better. Then Chrome is not asked.
      if (!r.reason || !r.url) throw new Say(url && !page ? `Cannot open ${cut(url)}: ${r.text}` : r.text);
      if (NEEDS.includes(r.reason)) this.#heavy.add(new URL(r.url).host);
      return this.#over(t, r.url, back, r.from);
    }
    if (r.opened) {
      t = this.#add();
      Object.assign(t, { light: r.opened, url: r.opened.url, title: r.opened.title });
      this.#moved = `Tab ${t.id} was opened by the page.`;
    }
    if (r.reason && !t.stays) {
      t.stays = true;
      if (t.light.sent) this.#say('Chrome would show more of this page, but it is the answer to a form, which is not sent again. So it stays as it is.', true);
      else {
        this.#heavy.add(new URL(t.url).host);
        try { return await this.#over(t, t.url, back, t.light.from) } catch (e) {
          if (!(e instanceof Say)) throw e;
          this.#say(`Chrome would show more of this page, but could not go on: ${e.message}`, true);
        }
      }
    }
    return this.#shown(t, r.text);
  }

  /** The numbers in this text are now those that the agent knows. */
  #shown(t, text) { this.#known = t.seen = {}; return text }

  /** Has Chrome go on with a page that the agent knows. */
  async #move(t, also = '') {
    if (t.light.sent) throw new Say(FORM);
    const typed = t.light.keep || t.light.lost;
    this.#heavy.add(new URL(t.url).host);
    const text = await this.#over(t, t.url, false, t.light.from);
    this.#say(`This page was loaded anew in Chrome. Its numbers may have changed${typed ? ', and what was typed or chosen in it is gone' : ''}.${also && ' ' + also}`, true);
    return text;
  }

  /** Uses a tool of the engine in the active tab. A page that ended with the engine is loaded again instead. */
  async #lit(name, a) {
    const t = this.active, l = t.light;
    if (l.id) return this.#took(t, await this.#ask(t, name, a));
    if (l.sent) throw new Say(FORM);
    const text = await this.#visit(t, t.url, true, l.from);
    this.#say(`This page had been closed after a time without use, or with the program that read it, so it was loaded anew.${l.lost ? ' What was typed or chosen in it is gone.' : ''}`, true);
    return text;
  }

  /** Clicks or types without Chrome. */
  async #act(name, a) {
    const t = this.active;
    // In another tab the engine would first load the page anew, if it had dropped it.
    this.#same({ own: this.light?.front === t.light.id && t.seen });
    // The page that comes next would have to run it.
    if (this.#early) return this.#move(t, 'Nothing was done yet: do it again by the new numbers.');
    return this.#lit(name, a);
  }

  /** Ends the engine. Without `sure` only if no page would be lost: the others are loaded again when they are used. */
  #dim(sure = false) {
    if (!this.light || (!sure && this.tabs.some(t => t.light?.keep))) return;
    this.light.end();
    this.light = undefined;
    for (const t of this.tabs) if (t.light) { this.#fold(t); Object.assign(t, { light: { ...t.light, id: 0, awake: false, mb: 0, past: [], keep: false, lost: t.light.keep || t.light.lost }, seen: undefined }) }
  }

  /** Where a tab was in the engine is kept for going back. The answers to forms are left out. */
  #fold(t) { t.past = [...t.past, ...t.light.past.filter(p => !p.sent).map(({ url, from }) => ({ url, from }))].slice(-20) }

  /** Closes a tab of the engine. */
  async #close(l) {
    if (!l.id || !this.light) return;
    try {
      await this.light.use('tab', { tab: l.id, close: true });
      const s = await this.light.state();
      this.light.front = s.front;
      this.light.last = Math.max(this.light.last, ...s.tabs.map(x => x.id));
    } catch { this.#dim(true) }
  }

  // ---- Scripts and input

  /** The document that is open now, by the place of the scripts in it. Numbers of places come again in other processes, their names do not. */
  async #doc(t, which = 'own') {
    for (let i = 0; t.session && !t[which]; i++) { if (i > 300) throw new Left(); await sleep(10) }
    if (!t[which]) throw this.chrome ? new Left() : new Gone();
    return t[which];
  }

  /** Runs the body of a function in a page. `own` keeps its variables apart from the page's. With `gesture` it counts as
   *  something a person did, after which a page may open windows. `of`: only in this document. */
  async #run(t, body, { own = true, ms = SCRIPT * 1000, rescue = true, gesture = false, of } = {}) {
    const at = await this.#doc(t, own ? 'own' : 'main');
    if (of && t.own !== of) throw new Left();
    let r;
    try {
      r = await Promise.race([at.gone, this.chrome.send('Runtime.evaluate', { expression: `(async () => {${own ? WORLD : ''}${body}\n})()`, uniqueContextId: at.name, awaitPromise: true, returnByValue: true, userGesture: gesture }, t.session, ms)]);
    } catch (e) {
      if (e instanceof Late) {
        const how = rescue ? await this.#rescue(t) : '';
        throw new Say(`the page did not answer within ${ms / 1000} seconds${how}`);
      }
      if (/context|navigated or closed|collected|Session with given id/i.test(e.message)) throw new Left();
      throw e;
    }
    if (r.exceptionDetails) throw new Say(`the script failed: ${said(r.exceptionDetails.exception?.description ?? r.exceptionDetails.exception?.value ?? r.exceptionDetails.text, 2000)}`);
    return r.result.value;
  }

  /** Ends a script that never lets go, or else the page. */
  async #rescue(t) {
    const alive = () => this.chrome.send('Runtime.evaluate', { expression: '1' }, t.session, 1500).then(() => true, e => { if (e instanceof Gone) throw e; return !(e instanceof Late) });
    if (await alive()) return '';
    await this.chrome.send('Runtime.terminateExecution', {}, t.session, 2000).catch(() => {});
    if (await alive()) return '. A script that never let go was ended; the page can still be used';
    await this.#shut(t, 'over');
    return '. It was stuck and has been closed; it loads again when it is used';
  }

  /** Puts an empty page with the address of another in a tab. What is loaded from there counts as begun by that website, as when somebody
   *  follows a link: `Strict` cookies of others stay here, and `Sec-Fetch-Site` tells the truth. */
  async #stand(t, from) {
    const send = (m, p) => this.chrome.send(m, p, t.session);
    t.stand = from;
    if (t.early) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: t.early }); t.early = undefined }
    // Or a script of that website could answer.
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Request' }, ...LOOKS] });
    const r = await send('Page.navigate', { url: place(from) });
    for (let i = 0; (t.loader !== r.loaderId || t.leaving) && i < 200; i++) await sleep(10);
    await send('Fetch.enable', { patterns: LOOKS });
    await send('Network.setBypassServiceWorker', { bypass: false });
    await this.#prepare(t);
  }

  /** Nothing came: takes the empty page away again, and what was there before is back. */
  async #unstand(t) {
    const { currentIndex: i, entries } = await this.#history(t);
    if (i < 1 || t.at === undefined) return;
    t.stand = t.trip = undefined;
    const { loader } = t;
    await this.chrome.send('Page.navigateToHistoryEntry', { entryId: entries[i - 1].id }, t.session);
    for (let n = 0; n < 250 && t.loader === loader; n++) await sleep(20);
    await this.#settle(t);
  }

  /** Has the page in a tab lead to an address. Gives what `Page.navigate` would. */
  async #follow(t, url) {
    const c = this.chrome, trip = t.trip = {};
    await c.send('Runtime.evaluate', { expression: `location.replace(${JSON.stringify(url)})` }, t.session);
    for (const end = Date.now() + LOAD * 1000; !trip.r; await sleep(10)) {
      if (c.dead) throw new Gone('Chrome has ended');
      if (Date.now() > end) throw new Late('no answer');
    }
    return trip.r;
  }

  /** Goes to an address and waits for the page. `from`: see `#place`. */
  async #load(t, url, from = '') {
    let r;
    // From one place to another in the same page nothing would be loaded, and it is the same website anyway.
    const led = from && bare(place(from)) !== bare(url);
    t.refused = false;
    t.next = undefined;
    try {
      if (led) r = await this.#whole(async () => { await this.#stand(t, from); return this.#follow(t, url) });
      else { t.next = from; r = await this.chrome.send('Page.navigate', { url }, t.session, LOAD * 1000) }
    } catch (e) {
      if (!(e instanceof Late)) throw e;
      await this.chrome.send('Page.stopLoading', {}, t.session, 2000).catch(() => {});
      t.leaving = false;
      if (led) await this.#unstand(t);
      throw new Say(`the page did not answer within ${LOAD} seconds`);
    } finally { t.stand = t.trip = undefined }
    if (led && !r.errorText) t.url = t.at;
    if (led && r.errorText === 'net::ERR_ABORTED') await this.#unstand(t);
    if (t.refused && r.errorText) throw new Say('that address leads to another program, which this browser does not open. The page before is still open');
    if (r.isDownload || r.errorText === 'net::ERR_ABORTED') { this.#said = this.#said.filter(s => !s.startsWith('The page offered a file')); throw new Say('no page came from there: it may be a file to download, which this browser cannot do. The page before is still open') }
    if (r.errorText) throw new Say(`Cannot open ${cut(url)}: ${r.errorText}${this.o.noLocal && /SOCKS/.test(r.errorText) ? '. It is on this computer or in its network, which --no-local forbids, or nothing answers there' : ''}`);
    for (let i = 0; r.loaderId && t.loader !== r.loaderId && i < 200; i++) await sleep(10);
    await this.#settle(t);
  }

  /** Waits until a page can be read. What is there after 20 seconds is used. `least`: how long it must have been still at least, in ms. */
  async #settle(t, least = 0) {
    const begun = Date.now(), end = begun + LOAD * 1000, late = all => [...all.values()].some(at => Date.now() - at < 3000);
    const waits = () => late(t.flights);
    while (Date.now() < end && t.session) {
      // A new window may stay empty: then its opener writes into it.
      if (t.leaving || (t.fresh && Date.now() < begun + 1500)) { await sleep(20); continue }
      let r;
      try { r = await this.#still(t, least, waits) ? 'quiet' : await this.#quiet(t, () => waits() || late(t.parts)) } catch (e) {
        if (e instanceof Left) { await sleep(20); continue }
        if (e instanceof Say) return;
        throw e;
      }
      if (r === 'checking') { await sleep(300); continue }
      if (t.leaving) continue;
      // Still, but what it asked for may come soon.
      if (!waits() || Date.now() > begun + 6000) return;
      for (let i = 0; i < 150 && waits(); i++) await sleep(20);
    }
  }

  /** Whether a page is finished because nothing in it can change any more: it has no scripts, or only such as do nothing later by themselves.
   *  When that is not sure, it is not. */
  async #still(t, least, busy) {
    let { kind, from, leads } = await this.#run(t, SOON, { ms: 12000 });
    // A page that leads on in a few seconds is only read when it has not done so.
    for (const end = Date.now() + (leads ?? -300) + 300; Date.now() < end && !t.leaving && t.session;) await sleep(20);
    if (kind === 'late' || this.#early || t.meddled) return false;
    // Scripts from elsewhere are looked at too, unless they are many: those of programs have timers anyway.
    const all = new Set([...from, ...t.code]);
    if (all.size > 12) return false;
    let long = 0;
    for (const url of all) {
      const r = await this.chrome.send('Page.getResourceContent', { frameId: t.target, url }, t.session, 1000).catch(e => { if (e instanceof Gone) throw e });
      if (!r || r.base64Encoded || (long += r.content.length) > 300000) return false;
      const k = kindOf(r.content);
      if (k === 'late') return false;
      if (k === 'net') kind = k;
    }
    // What an answer leads to may ask for the next one.
    for (let i = 0, was = -1; i < 300 && t.session && !t.leaving; i++) {
      const { ms, changes } = await this.#run(t, HELD, { ms: 5000 }), need = Math.max(least, kind === 'net' ? 150 : 0);
      if (!busy() && ms >= need && Date.now() - (t.landed ?? 0) >= (kind === 'net' ? need : 0) && (was === changes || !changes)) { await this.#sized(t); return true }
      was = changes;
      if (i > 5 && kind !== 'net') return false;
      await sleep(Math.max(0, Math.min(need - ms, 50)));
    }
    return false;
  }

  /** The window of a new tab gets its size only while the first page is there already. Until then pictures are wrong and clicks may go astray. A
   *  picture brings that to an end; it is not used. */
  async #sized(t) {
    if (t.sized === t.session) return;
    t.sized = t.session;
    await this.chrome.send('Page.captureScreenshot', { format: 'jpeg', quality: 1 }, t.session, 3000).catch(e => { if (e instanceof Gone) throw e });
    await this.#run(t, HELD, { ms: 3000 });
  }

  /** Waits until a page has stopped changing. It is told whether something is on its way. */
  async #quiet(t, busy) {
    let was;
    const tell = () => { const is = busy(); if (is !== was && t.own) this.chrome?.post('Runtime.evaluate', { expression: `globalThis.__owl.busy = ${was = is}`, uniqueContextId: t.own.name }, t.session) };
    tell();
    const again = setInterval(tell, 100);
    try { return await this.#run(t, QUIET, { ms: 12000 }) } finally { clearInterval(again) }
  }

  async #text(t, from = 0) {
    for (let i = 0; ; i++) {
      try {
        const doc = await this.#doc(t), text = await this.#run(t, `const FROM = ${from}, PART = ${PART};${READ}`, { of: doc });
        t.title = text.split('\n')[0];
        this.#known = t.told = doc;
        return text;
      } catch (e) {
        // It went on by itself just now.
        if (!(e instanceof Left) || i > 1 || !t.session) throw e;
        await this.#settle(t);
      }
    }
  }

  /** What to say after something was done to an item. A click may have opened another tab. */
  async #after(r = 'ok') {
    if (r === 'gone') throw new Say('that item is no longer there: read the page again');
    if (r !== 'ok') throw new Say(r);
    // A click needs a moment to begin a load.
    await sleep(80);
    await this.#settle(this.active, 100);
    return this.#text(await this.#page());
  }

  /** Numbers from another page would mean something else here. */
  #same(t) { if (t.own && this.#known === t.own) return t.own; throw new Say('nothing was done: this page is not the one that was read last, or it was loaded anew. Its numbers are not known: read the page again') }

  /** Keys, the mouse and scripts have no number. They are for the page that the agent was last told of. Gives that. */
  #told(t) {
    if (t.own && t.own === t.told) return t.own;
    throw new Say(`nothing was done: ${WENT}${t.own && web(t.url) ? `, ${cut(t.url)}` : ''}. Read it or take a screenshot, then decide`);
  }

  /** Presses something in a document while no other can take its place: answers for documents wait meanwhile, in all tabs and frames. */
  async #hold(t, doc, job) {
    this.#held = [];
    try {
      // One that was let go just before is still on its way.
      for (let i = 0; t.loose && i < 150; i++) await sleep(20);
      if (t.loose || t.own !== doc) throw new Say(`${WENT}, so nothing was pressed there. Read it or take a screenshot, then decide`);
      return await job();
    } finally {
      const all = this.#held;
      this.#held = undefined;
      for (const [t, p] of all) this.#paused(t, p);
    }
  }

  /** Input is answered once the page has dealt with it. A page that is being left does not answer. */
  #input(t, method, p) {
    // Nothing stays pressed after a call that was stopped.
    if (this.chrome?.stopped && ['keyUp', 'mouseReleased', 'touchEnd', 'touchCancel'].includes(p.type)) return this.chrome.post(`Input.${method}`, p, t.session);
    return this.chrome.send(`Input.${method}`, p, t.session).catch(e => { if (e instanceof Gone) throw e });
  }
  /** `mouseLost` lets the button go outside the page, where that clicks nothing. */
  #mouse(t, type, x, y, held = false) {
    // A phone has a finger, which is nowhere while it does not press.
    if (t.view?.touch) return type === 'mouseMoved' && !held ? undefined : this.#input(t, 'dispatchTouchEvent', { type: { mousePressed: 'touchStart', mouseMoved: 'touchMove', mouseReleased: 'touchEnd', mouseLost: 'touchCancel' }[type], touchPoints: /Released|Lost/.test(type) ? [] : [{ x, y }] });
    if (type === 'mouseLost') [type, x, y] = ['mouseReleased', -1, -1];
    const button = type === 'mouseMoved' && !held ? 'none' : 'left';
    return this.#input(t, 'dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' || held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  }
  async #key(t, k, down) {
    const { text, ...p } = k;
    await this.#input(t, 'dispatchKeyEvent', { ...p, type: !down ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown', ...(down && text ? { text, unmodifiedText: text } : {}) });
  }

  // ---- Views, pictures and files are in modules of their own, which are loaded when they are first used.

  /** What those modules need of a tab. */
  #hand(t) {
    const { wide, high } = t.view ?? this.o;
    return {
      t, o: this.o, wide, high, dir: this.dir, chrome: this.chrome,
      send: (method, p, ms) => this.chrome ? this.chrome.send(method, p, t.session, ms) : Promise.reject(new Gone('Chrome has ended')),
      run: (body, how) => this.#run(t, body, how),
      // Without an answer, also when the call was stopped.
      tell: body => { if (t.own) this.chrome?.post('Runtime.evaluate', { expression: `(async () => {${WORLD}${body}\n})()`, uniqueContextId: t.own.name }, t.session) },
      hold: (doc, job) => this.#hold(t, doc, job),
      say: text => this.#say(text, true), settle: () => this.#settle(t),
      // Whether the agent knows the numbers of this page, an error if not, and that it does from now on.
      known: () => !!t.own && this.#known === t.own, same: () => this.#same(t), learn: () => { this.#known = t.own },
      left: e => e instanceof Left, over: e => e instanceof Gone,
    };
  }

  async #show(t) { return (await import('./view.mjs')).show(this.#hand(t)) }

  /** Has a tab shown as a phone, in another size or dark from now on. */
  async #look(t, to) {
    Object.assign(t, to);
    if (t.session) { await Promise.all(await this.#show(t)); t.mouse = undefined }
  }

  // ---- Tools

  async open({ url, new_tab, view, dark }) {
    const to = address(url), look = view !== undefined || dark !== undefined ? (await import('./view.mjs')).parse({ view, dark }) : undefined;
    if (new_tab) {
      if (look?.view || look?.dark || !this.#may(to)) await this.#start();
      this.#add();
    }
    if (look) await this.#look(this.active, look);
    return this.#visit(this.active, to);
  }

  async read({ from = 0, until, gone, wait }) {
    if (until !== undefined || gone !== undefined) return this.#wait({ until, gone, wait }, from);
    if (wait !== undefined) throw new Say('wait is the longest time for until or gone: give one of them too');
    const { light } = this.active;
    if (!light) return this.#text(await this.#page(), from);
    const text = await this.#lit('read', { from });
    return from && !light.id ? this.read({ from }) : text;
  }

  /** Reads when a text is there or gone. */
  async #wait(a, from) {
    const { until, plain } = await import('./wait.mjs');
    let late, text;
    if (this.active.light) {
      const next = s => +(/\n\(\d+ more characters: read again with from (\d+)\)$/.exec(s)?.[1] ?? 0);
      text = await this.read({ from });
      let all = from ? await this.read({}) : text;
      for (let at; this.active.light && (at = next(all));) all += '\n' + (await this.read({ from: at })).split('\n\n').slice(1).join('\n\n');
      if (this.active.light) late = plain(all, a);
    }
    if (!this.active.light) { const t = await this.#page(); late = await until(this.#hand(t), a); text = await this.#text(t, from) }
    if (late) this.#say(late, true);
    return text;
  }

  async click({ item, answer }) {
    if (this.active.light) return this.#act('click', { item });
    const t = await this.#page();
    const doc = this.#same(t);
    this.#answer = { tab: t, text: answer };
    const aim = await this.#run(t, `const N = ${item};${AIM}`);
    const [, x, y] = /^(\d+) (\d+)$/.exec(aim) ?? [];
    if (x) {
      t.mouse = [+x, +y];
      if (await this.#hold(t, doc, () => this.#tap(t, doc, +x, +y))) return this.#after();
    } else if (aim.startsWith('program ')) throw new Say(`this link opens another program, which this browser cannot do: ${said(aim.slice(8))}`);
    else if (aim !== 'covered') return this.#after(aim);
    return this.#after(await this.#run(t, `const N = ${item};${POKE}`, { gesture: true }).catch(e => { if (e instanceof Left) return 'ok'; throw e }));
  }

  /** Clicks at a place. The button is only let go when it went down in the page itself: a page can put a frame of another website below the
   *  mouse at the last moment. Gives whether it did. */
  async #tap(t, doc, x, y) {
    // Asked before, as a page that is about to be left does not answer questions.
    const heard = what => { const p = this.#run(t, what, { of: doc, ms: 15000, rescue: false }).catch(e => e instanceof Stopped ? e : false); return () => within(p, 1000).catch(() => false) };
    const pressed = heard(PRESSED), clicked = heard(CLICKED);
    let down = false;
    try {
      await this.#mouse(t, 'mouseMoved', x, y);
      await this.#mouse(t, 'mousePressed', x, y);
      down = await pressed() === true;
    } finally { if (this.chrome) await this.#mouse(t, down ? 'mouseReleased' : 'mouseLost', x, y) }
    if (down) await clicked();
    return down;
  }

  /** Replaces the text of a field. The last character comes from a real key, for pages that listen to those. */
  async type({ item, text, submit, answer }) {
    if (this.active.light) return this.#act('type', { item, text, submit: !!submit });
    const t = await this.#page();
    const doc = this.#same(t);
    this.#answer = { tab: t, text: answer };
    const last = /[!-~]$/.exec(text)?.[0] ?? '';
    const first = `const N = ${item}, TEXT = ${JSON.stringify(text)}, LAST = ${JSON.stringify(last)};`;
    let r = await this.#run(t, first + TYPE);
    if (r === 'file') {
      if (submit) throw new Say('submit is for text: give the file first, then click the button that sends it');
      await (await import('./files.mjs')).upload(this.#hand(t), item, text, { click: () => this.click({ item, answer }), aim: () => this.#run(t, `const N = ${item};${AIM}`) });
      return this.#after();
    }
    if (r === 'key') {
      await this.#hold(t, doc, async () => { await this.#key(t, keyOf(last), true); await this.#key(t, keyOf(last), false) });
      r = await this.#run(t, first + TYPED).catch(e => { if (e instanceof Left) return 'ok'; throw e });
    }
    if (r === 'away') throw new Say('the page moved the keyboard into a frame, so not all was typed. Read the page to see');
    if (submit && r === 'ok') await this.#press(t, doc, 'Enter', 0);
    return this.#after(r);
  }

  async #press(t, doc, name, ms) {
    const k = keyOf(name);
    if (!k) throw new Say(`there is no key ${name}: use Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Home, End, PageUp, PageDown or one character`);
    try {
      await this.#hold(t, doc, () => this.#key(t, k, true));
      for (const end = Date.now() + Math.min(ms, 60000); Date.now() < end && t.own === doc && !this.chrome?.stopped;) await sleep(Math.min(50, end - Date.now()));
    } finally { if (this.chrome && t.own === doc) await this.#key(t, k, false) }
  }

  /** Who holds a key walks through a scene, and that has no new text. */
  async press({ key, ms = 0, answer }) {
    const typed = this.active.light?.keep || this.active.light?.lost, t = await this.#page();
    if (typed) throw new Say('nothing was pressed, because the text for it is gone: read the page and type it again');
    const doc = this.#told(t);
    this.#answer = { tab: t, text: answer };
    await this.#press(t, doc, key, ms);
    return ms ? 'ok' : this.#after();
  }

  /** Moves the mouse in the page as a hand would, in small steps. The mouse of the computer stays where it is. */
  async mouse({ dx = 0, dy = 0, x, y, drag, click }) {
    const t = await this.#page(), { wide, high } = t.view ?? this.o, middle = [wide / 2, high / 2];
    const held = drag || click, doc = held ? this.#told(t) : t.own;
    // With the pointer locked, or the button down, a page gets movements from beyond its edges too.
    const free = drag || await this.#run(t, 'return !!document.pointerLockElement');
    const quietly = async (x, y) => {
      await this.#run(t, 'owl.hush = true');
      await this.#mouse(t, 'mouseMoved', x, y);
      await this.#run(t, 'owl.hush = false');
    };
    let at = t.mouse ?? middle;
    if (x !== undefined || y !== undefined) await this.#mouse(t, 'mouseMoved', ...(at = [x ?? at[0], y ?? at[1]]));
    else if (!t.mouse) await quietly(...at);
    if (held) await this.#hold(t, doc, () => this.#mouse(t, 'mousePressed', ...at));
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 20);
    let done = [0, 0], late = false, left = false;
    const end = Date.now() + MOVE * 1000;
    try {
      for (let i = 1; i <= steps && !(late = Date.now() > end) && !(left = held && t.own !== doc); i++) {
        const next = [Math.round(dx * i / steps), Math.round(dy * i / steps)], by = [next[0] - done[0], next[1] - done[1]];
        let to = [at[0] + by[0], at[1] + by[1]];
        // There is no edge for a hand: it takes the mouse up and begins in the middle again.
        if (!free && (to[0] < 1 || to[1] < 1 || to[0] > wide - 1 || to[1] > high - 1)) { await quietly(...middle); to = [middle[0] + by[0], middle[1] + by[1]] }
        await this.#mouse(t, 'mouseMoved', ...to, drag);
        at = to;
        done = next;
      }
    } finally {
      // Another page gets no button that was pressed in this one.
      if (held && this.chrome) await this.#hold(t, doc, () => this.#mouse(t, 'mouseReleased', ...at)).catch(e => { if (!(e instanceof Say)) throw e; left = true; return this.#mouse(t, 'mouseLost') });
    }
    if (left) throw new Say(`${WENT} while the button was down. Read it or take a screenshot, then decide`);
    const inside = at[0] >= 0 && at[1] >= 0 && at[0] < wide && at[1] < high;
    t.mouse = drag && !inside ? undefined : at;
    if (late) throw new Say(`the page is slow: after ${MOVE} seconds the mouse had moved by ${done.join(' and ')} only`);
    await sleep(60);
    return 'ok';
  }

  async before({ code }) {
    this.#early = code;
    if (code && this.active.light && !this.active.light.sent) await this.#page();
    if (this.chrome) await Promise.all(this.tabs.filter(t => t.session).map(t => this.#prepare(t)));
    return 'ok: from the next page that loads';
  }

  async problems() {
    if (this.active.light && !this.active.light.sent) await this.#page();
    // What was just reported may still be on its way.
    await sleep(60);
    return this.#trouble.splice(0).join('\n') || 'none';
  }

  async back() {
    if (this.active.light) {
      const t = this.active, { id, past } = t.light;
      if (id && past.some(p => !p.sent)) return this.#took(t, await this.#ask(t, 'back', {}), undefined, true);
      return this.#before(t, past.length ? 'the page before this one is the answer to a form, which is not sent again' : undefined);
    }
    const t = await this.#page();
    const { currentIndex: i, entries } = await this.#history(t);
    if (i > 0 && entries[i - 1].url !== BLANK) {
      const moves = t.moves;
      t.next = undefined;
      await this.chrome.send('Page.navigateToHistoryEntry', { entryId: entries[i - 1].id }, t.session);
      for (let n = 0; n < 250 && t.moves === moves; n++) await sleep(20);
      await this.#settle(t);
    } else return this.#before(t);
    return this.#text(t);
  }

  /** Goes to where a tab was before. That is forgotten only when it has worked. */
  async #before(t, none = 'there is no page before this one') {
    const last = t.past.at(-1);
    if (!last) throw new Say(none);
    const text = await this.#visit(t, last.url, true, last.from);
    t.past = t.past.filter(p => p !== last);
    return text;
  }

  async screenshot(a) {
    const t = await this.#page(), doc = await this.#doc(t), r = await (await import('./view.mjs')).picture(this.#hand(t), a);
    // The agent sees what is there now, unless it only gets the name of a file.
    if (a.save === undefined && t.own === doc) t.told = doc;
    return r;
  }

  async script({ code }) {
    const t = await this.#page(), of = this.#told(t);
    // It may have begun something that shows only later.
    t.meddled = true;
    return this.#run(t, `const r = await (async () => {\n${code}\n})(); return typeof r === 'string' ? r : JSON.stringify(r) ?? 'undefined';`, { own: false, gesture: true, of });
  }

  async tabs_() {
    const as = this.tabs.some(t => t.view || t.dark) && (await import('./view.mjs')).words;
    const line = async t => {
      if (t.light) return `${t.id} ${t === this.active ? 'active' : t.light.awake ? 'awake' : 'closed'} ${t.light.mb} MB ${cut(t.url)} ${said(t.title)}${as && as(t) ? ` (shown as ${as(t)})` : ''}`;
      const heap = t.session && await this.chrome.send('Runtime.getHeapUsage', {}, t.session, 500).catch(() => undefined);
      return `${t.id} ${t === this.active ? 'active' : t.session ? 'awake' : 'closed'} ${heap ? Math.round((heap.totalSize + (heap.backingStorageSize ?? 0)) / 1048576) : t.session ? '?' : 0} MB ${cut(t.url)} ${said(t.title)}${as && as(t) ? ` (shown as ${as(t)})` : ''}`;
    };
    return (await Promise.all(this.tabs.map(line))).join('\n') + '\n';
  }

  async tab({ tab, close, view, dark }) {
    const t = this.tabs.find(t => t.id === tab);
    if (!t) throw new Say('there is no such tab');
    if (close) {
      if (t.session) await this.#shut(t);
      if (t.light) await this.#close(t.light);
      this.#remove(t);
      return 'closed';
    }
    const look = view !== undefined || dark !== undefined ? (await import('./view.mjs')).parse({ view, dark }) : undefined;
    this.#choose(t);
    if (look) {
      const live = !!t.session;
      await this.#look(t, look);
      if (t.light && (t.view || t.dark)) await this.#page();
      else if (live && t.url !== BLANK) this.#say('The page was not loaded anew. Some websites choose their layout only when they load: if it does not fit, open its address again.', true);
    }
    if (t.light) return this.#lit('tab', { tab: t.light.id });
    await this.#page();
    await this.#front();
    await this.#settle(t);
    return this.#text(t);
  }
}

/** A value from a page's console as text. Only the first things in an object: a page may well log its whole scene. */
function plain(a) {
  if (a.type === 'string') return a.value;
  if (a.subtype === 'error' || !a.preview) return a.description ?? String(a.value ?? a.unserializableValue ?? a.type);
  return '{' + a.preview.properties.slice(0, 12).map(p => `${p.name}: ${p.type === 'object' ? '…' : p.value}`).join(', ') + '}';
}
