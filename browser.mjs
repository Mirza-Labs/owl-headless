// The tabs of an agent, and what it can do with them. Chrome runs only while they are used.
import { rmSync } from 'node:fs';
import { Chrome, Gone, Late, NOWHERE, old, profile, sleep, Stopped, within } from './chrome.mjs';
import { gate } from './gate.mjs';
import { AIM, EARLY, KEEP, LANDED, POKE, QUIET, READ, RESTORE, SAVE, TYPE, TYPED, WORLD } from './page.mjs';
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

/** Text of a page on one line, and nothing in it that looks like a numbered item. */
const flat = (text, n = 600) => String(text).slice(0, n).replace(/[\s\p{Cc}]+/gu, ' ').replace(/\[(?=[\s\p{Cf}\p{M}\p{DI}\u2800]*\p{N})/gu, '［');
const cut = (text, n = 2000) => text.length > n ? text.slice(0, n) + '…' : text;
const web = url => /^https?:/i.test(url);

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
  /** The call that is being done, how many there are, and whether a page is being opened for it. */
  #call;
  #calls = 0;
  #opening = false;
  #trouble = [];
  #cookies = [];
  #lost = '';
  #line = Promise.resolve();
  #jobs = 0;

  /** `o`: wide, high, twice, no3d, noLocal, browser, most (MB), disk (MB), closeOver (MB), idle (seconds). */
  constructor(o) {
    this.o = o;
    setInterval(() => { if (this.chrome && !this.#jobs) this.#do(() => this.#trim()) }, 1000).unref();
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
    if (this.o.idle && this.chrome && !this.#calls) this.timer = setTimeout(() => this.#do(() => this.#calls ? undefined : this.#sleep()), this.o.idle * 1000);
  }

  /** Uses a tool. Gives the content of the answer and whether it is an error. `call` is anything that `cancel` can be given. */
  async use(name, a, call = {}) {
    clearTimeout(this.timer);
    this.#calls++;
    try {
      return await this.#do(async () => {
        if (call.stopped) return;
        this.#call = call;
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
        const content = [typeof out === 'string' ? { type: 'text', text: out } : out];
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
      this.#rest();
    }
  }

  /** Ends a call whose answer is not wanted any more. A page is opened to the end first, or it would be left half ready. */
  cancel(call) {
    call.stopped = true;
    if (this.#call === call && !this.#opening) this.chrome?.stop();
  }

  #tidy() {
    const c = this.chrome;
    if (!c || c.dead) return;
    // Logins should outlive an end of Chrome that comes without warning. They are kept in memory only.
    c.send('Storage.getCookies').then(r => { this.#cookies = r.cookies }, () => {});
    // Chrome keeps what a page has logged, with all objects in it.
    for (const s of this.#sessions.keys()) c.send('Runtime.discardConsoleEntries', {}, s).catch(() => {});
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
    c.over.then(() => this.#ended(c));
    try {
      await c.send('Browser.getVersion', {}, undefined, 30000);
      await c.send('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true });
      await c.send('Target.setDiscoverTargets', { discover: true });
      await c.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: 'page' }, { type: 'service_worker' }, { type: 'shared_worker' }] });
    } catch (e) {
      if (!c.why) { this.#lost = ''; await c.kill(); throw new Say(`the browser did not start: ${this.o.browser}. It also needs python3, which watches its memory`) }
      throw e;
    }
    if (this.#cookies.length) {
      const all = this.#cookies.map(({ size, session, expires, ...k }) => session ? k : { ...k, expires });
      await c.send('Storage.setCookies', { cookies: all }).catch(() => Promise.allSettled(all.map(k => c.send('Storage.setCookies', { cookies: [k] }))));
    }
  }

  /** After Chrome has ended, for whatever reason. */
  #ended(c) {
    if (this.chrome !== c) return;
    this.chrome = undefined;
    const busy = this.active.session;
    for (const t of this.tabs) this.#forget(t, c.quiet ? 'idle' : 'over');
    this.#sessions.clear();
    this.#found.clear();
    if (c.quiet) return;
    // What pages have stored would fill the disk again.
    if (c.full) { rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); this.dir = undefined }
    if (c.why) {
      this.#lost = `all pages were ended: ${c.why}. The browser can still be used; the page ${cut(this.active.url)} is gone and other tabs load again when chosen${c.full ? '. What pages had stored is deleted' : ''}`;
      // It would most likely do the same again.
      if (busy && this.active.url !== BLANK) { this.active.past.push(this.active.url); this.active.url = BLANK; this.active.title = '' }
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
    if (this.chrome) { this.chrome.quiet = true; await this.chrome.kill() }
    if (this.dir) rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }

  #hear(session, method, p) {
    if (method === 'Target.attachedToTarget') {
      // These wait at their start as pages do, but nothing else is done with them.
      if (p.targetInfo.type !== 'page') return this.chrome?.post('Runtime.runIfWaitingForDebugger', {}, p.sessionId);
      this.#found.set(p.targetInfo.targetId, { session: p.sessionId, info: p.targetInfo });
      if (!this.#creating) this.#adopt();
      return;
    }
    if (method === 'Target.targetInfoChanged') {
      const t = this.tabs.find(t => t.target === p.targetInfo.targetId);
      if (t?.session && /^https?:/.test(p.targetInfo.url)) t.url = p.targetInfo.url;
      return;
    }
    if (method === 'Browser.downloadWillBegin') return this.#say(`The page offered a file to download (${flat(p.suggestedFilename, 100)}), which this browser cannot do.`);
    if (method === 'Target.detachedFromTarget') { const t = this.#sessions.get(p.sessionId); if (t && !this.chrome?.quiet) this.#remove(t, true); return }
    const t = this.#sessions.get(session);
    if (!t) return;
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const { id, name, auxData } = p.context;
        if (auxData?.frameId !== t.target) return;
        // Later pages can get that of the empty page too. Only the other one has what EARLY has set.
        const which = name === 'owl' || (name === 'owl-empty' && !t.own) ? 'own' : auxData.isDefault ? 'main' : '';
        if (which) { let end; const gone = new Promise((_, no) => { end = () => no(new Left()) }); gone.catch(() => {}); t[which]?.end(); t[which] = { id, gone, end } }
        return;
      }
      case 'Runtime.executionContextDestroyed':
        for (const k of ['own', 'main']) if (t[k]?.id === p.executionContextId) { t[k].end(); t[k] = undefined }
        return;
      case 'Runtime.executionContextsCleared':
        for (const k of ['own', 'main']) { t[k]?.end(); t[k] = undefined }
        return;
      case 'Page.frameRequestedNavigation': if (p.frameId === t.target && p.disposition === 'currentTab') t.leaving = true; return;
      case 'Page.frameStartedLoading': if (p.frameId === t.target) { t.leaving = true; t.fresh = false } return;
      case 'Page.frameStoppedLoading': if (p.frameId === t.target) t.leaving = false; return;
      case 'Page.navigatedWithinDocument': if (p.frameId === t.target) { t.leaving = false; t.moves++ } return;
      case 'Page.frameNavigated':
        if (p.frame.parentId) return;
        // It was meant for the page before.
        if (this.#answer?.tab === t) this.#answer = undefined;
        Object.assign(t, { leaving: false, fresh: false, loader: p.frame.loaderId });
        t.moves++;
        t.flights.clear();
        return;
      case 'Page.javascriptDialogOpening': return this.#dialog(t, p);
      case 'Fetch.requestPaused': return this.#paused(t, p);
      case 'Page.fileChooserOpened': return this.#say(`${this.#who(t)} asked for a file, which this browser cannot give.`);
      case 'Inspector.targetCrashed': this.#say(`${this.#who(t)} crashed. It loads again when it is used.`, true); return this.#shut(t, 'over');
      case 'Network.requestWillBeSent':
        t.addresses.set(p.requestId, p.request.url.slice(0, 600));
        if (p.type === 'XHR' || p.type === 'Fetch') t.flights.set(p.requestId, Date.now());
        return;
      case 'Network.responseReceived': if (p.response.status >= 400 && !p.response.url.endsWith('/favicon.ico')) this.#wrong(`failed request: ${p.response.status} ${p.response.url}`); return;
      case 'Network.loadingFailed': if (!p.canceled) this.#wrong(`failed request: ${p.errorText} ${t.addresses.get(p.requestId) ?? ''}`); // falls through
      case 'Network.loadingFinished': t.flights.delete(p.requestId); t.addresses.delete(p.requestId); return;
      case 'Runtime.exceptionThrown': return this.#wrong('page error: ' + (p.exceptionDetails.exception?.description ?? p.exceptionDetails.exception?.value ?? p.exceptionDetails.text));
      case 'Runtime.consoleAPICalled':
        if (['error', 'warning', 'assert'].includes(p.type)) this.#wrong(`console ${p.type === 'warning' ? 'warning' : 'error'}: ` + p.args.map(plain).join(' '));
        return;
      // What Chrome itself writes to the console. Failed requests are told above.
      case 'Log.entryAdded': if (['error', 'warning'].includes(p.entry.level) && p.entry.source !== 'network') this.#wrong(`browser ${p.entry.level}: ${p.entry.text}`);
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
    const text = flat(p.message, 500) + (t === this.active ? '' : ` (asked by tab ${t.id})`);
    let accept = true, promptText;
    if (p.type === 'alert') this.#say(`${this.#who(t)} says: ${flat(p.message, 500)}`);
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
    const to = p.responseStatusCode >= 300 && p.responseStatusCode < 400 && p.responseHeaders?.find(h => /^location$/i.test(h.name))?.value;
    let bad = p.request.url.startsWith(NOWHERE);
    try { bad ||= to && !web(new URL(to, p.request.url).href) } catch { bad = true }
    // A frame may be refused while the page itself opens well.
    if (bad) { if (p.frameId === t.target) t.refused = true; this.#other() }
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
    Object.assign(t, { target, session, own: undefined, main: undefined, leaving: false, moves: 0, flights: new Map(), addresses: new Map(), mouse: undefined, early: undefined, why: undefined });
    this.#sessions.set(session, t);
    const send = (m, p) => this.chrome.send(m, p, session);
    await Promise.all([
      send('Page.enable'),
      send('Page.addScriptToEvaluateOnNewDocument', { source: `{${WORLD}${EARLY}}`, worldName: 'owl' }),
      send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Response' }, { urlPattern: NOWHERE + '*', requestStage: 'Request' }] }),
      this.#prepare(t),
      send('Runtime.enable'),
      send('Log.enable'),
      // Contents are not kept: they would take memory.
      send('Network.enable', { maxTotalBufferSize: 1, maxResourceBufferSize: 1, maxPostDataSize: 0 }),
      send('Page.setInterceptFileChooserDialog', { enabled: true }),
      send('Emulation.setDeviceMetricsOverride', { width: this.o.wide, height: this.o.high, deviceScaleFactor: this.o.twice ? 2 : 1, mobile: false }),
      send('Runtime.runIfWaitingForDebugger'),
    ]);
    // An empty page that was there before has no place of its own for the scripts yet.
    if (!t.own) await send('Page.createIsolatedWorld', { frameId: target, worldName: 'owl-empty' }).catch(() => {});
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
      if (web(info.url)) t.url = info.url;
      this.#set(t, target, session).then(() => this.#front()).catch(() => {});
    }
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
    this.#opening = true;
    try { return await this.#ready(empty) } finally {
      this.#opening = false;
      if (this.#call?.stopped) this.chrome?.stop();
    }
  }

  async #ready(empty) {
    await this.#start();
    const t = this.active;
    if (t.session) return t;
    const { why, saved, url } = t;
    await this.#give(t);
    await this.#front();
    if (empty || url === BLANK) return t;
    let script;
    if (saved) script = await this.chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: `const SAVED = ${saved};${RESTORE}`, worldName: 'owl' }, t.session);
    if (why) this.#say(WHY[why](this.o.idle), true);
    // Left there, it would put back the old storage with every page.
    try { await this.#load(t, url) } finally { if (script) this.chrome?.post('Page.removeScriptToEvaluateOnNewDocument', script, t.session) }
    if (saved) {
      const { x, y } = JSON.parse(saved);
      if (x || y) await this.#run(t, `scrollTo({left: ${+x}, top: ${+y}, behavior: 'instant'})`).catch(() => {});
    }
    return t;
  }

  async #save(t) {
    if (t.url === BLANK) return;
    t.saved = await this.#run(t, SAVE, { ms: 1000, rescue: false }).catch(() => undefined);
    const h = await this.#history(t, 1000).catch(() => undefined);
    if (h) t.past = [...t.past, ...h.entries.slice(0, h.currentIndex).map(e => e.url).filter(u => /^https?:/.test(u))].slice(-20);
  }

  /** The pages a tab has been to. Just after a page was made, Chrome sometimes says that it does not know this question. */
  async #history(t, ms) {
    for (let i = 0; ; i++) {
      try { return await this.chrome.send('Page.getNavigationHistory', {}, t.session, ms) } catch (e) { if (i > 20 || !/wasn't found/.test(e.message)) throw e }
      await sleep(50);
    }
  }

  #forget(t, why) {
    for (const k of ['own', 'main']) t[k]?.end();
    this.#sessions.delete(t.session);
    if (t.session) t.why = why;
    Object.assign(t, { session: undefined, target: undefined, own: undefined, main: undefined });
  }

  /** Closes the page of a tab, which stays in the list. */
  async #shut(t, why) {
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

  /** Runs the body of a function in a page. `own` keeps its variables apart from the page's. With `gesture` it counts as
   *  something a person did, after which a page may open windows. */
  async #run(t, body, { own = true, ms = SCRIPT * 1000, rescue = true, gesture = false } = {}) {
    const which = own ? 'own' : 'main';
    for (let i = 0; t.session && !t[which]; i++) { if (i > 300) throw new Left(); await sleep(10) }
    const at = t[which];
    if (!at) throw this.chrome ? new Left() : new Gone();
    let r;
    try {
      r = await Promise.race([at.gone, this.chrome.send('Runtime.evaluate', { expression: `(async () => {${own ? WORLD : ''}${body}\n})()`, contextId: at.id, awaitPromise: true, returnByValue: true, userGesture: gesture }, t.session, ms)]);
    } catch (e) {
      if (e instanceof Late) {
        const how = rescue ? await this.#rescue(t) : '';
        throw new Say(`the page did not answer within ${ms / 1000} seconds${how}`);
      }
      if (/context|navigated or closed|collected|Session with given id/i.test(e.message)) throw new Left();
      throw e;
    }
    if (r.exceptionDetails) throw new Say(r.exceptionDetails.exception?.description ?? String(r.exceptionDetails.exception?.value ?? r.exceptionDetails.text));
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

  /** Goes to an address and waits for the page. */
  async #load(t, url) {
    let r;
    t.refused = false;
    try {
      r = await this.chrome.send('Page.navigate', { url }, t.session, LOAD * 1000);
    } catch (e) {
      if (!(e instanceof Late)) throw e;
      await this.chrome.send('Page.stopLoading', {}, t.session, 2000).catch(() => {});
      t.leaving = false;
      throw new Say(`the page did not answer within ${LOAD} seconds`);
    }
    if (t.refused && r.errorText) throw new Say('that address leads to another program, which this browser does not open. The page before is still open');
    if (r.isDownload || r.errorText === 'net::ERR_ABORTED') { this.#said = this.#said.filter(s => !s.startsWith('The page offered a file')); throw new Say('no page came from there: it may be a file to download, which this browser cannot do. The page before is still open') }
    if (r.errorText) throw new Say(`Cannot open ${cut(url)}: ${r.errorText}${this.o.noLocal && /SOCKS/.test(r.errorText) ? '. It is on this computer or in its network, which --no-local forbids, or nothing answers there' : ''}`);
    for (let i = 0; r.loaderId && t.loader !== r.loaderId && i < 200; i++) await sleep(10);
    await this.#settle(t);
  }

  /** Waits until a page can be read. What is there after 20 seconds is used. */
  async #settle(t) {
    const begun = Date.now(), end = begun + LOAD * 1000;
    const waits = () => [...t.flights.values()].some(at => Date.now() - at < 3000);
    while (Date.now() < end && t.session) {
      // A new window may stay empty: then its opener writes into it.
      if (t.leaving || (t.fresh && Date.now() < begun + 1500)) { await sleep(20); continue }
      let r;
      try { r = await this.#run(t, QUIET, { ms: 12000 }) } catch (e) {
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

  async #text(t, from = 0) {
    for (let i = 0; ; i++) {
      try {
        const text = await this.#run(t, `const FROM = ${from}, PART = ${PART};${READ}`);
        t.title = text.split('\n')[0];
        this.#known = t.own;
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
    await this.#settle(this.active);
    return this.#text(await this.#page());
  }

  /** Numbers from another page would mean something else here. */
  #same(t) { if (!t.own || this.#known !== t.own) throw new Say('nothing was done: this page is not the one that was read last, or it was loaded anew. Its numbers are not known: read the page again') }

  /** Input is answered once the page has dealt with it. A page that is being left does not answer. */
  #input(t, method, p) {
    // Nothing stays pressed after a call that was stopped.
    if (this.chrome?.stopped && ['keyUp', 'mouseReleased'].includes(p.type)) return this.chrome.post(`Input.${method}`, p, t.session);
    return this.chrome.send(`Input.${method}`, p, t.session).catch(e => { if (e instanceof Gone) throw e });
  }
  #mouse(t, type, x, y, held = false) {
    const button = type === 'mouseMoved' && !held ? 'none' : 'left';
    return this.#input(t, 'dispatchMouseEvent', { type, x, y, button, buttons: type === 'mousePressed' || held ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
  }
  async #key(t, k, down) {
    const { text, ...p } = k;
    await this.#input(t, 'dispatchKeyEvent', { ...p, type: !down ? 'keyUp' : text ? 'keyDown' : 'rawKeyDown', ...(down && text ? { text, unmodifiedText: text } : {}) });
  }

  // ---- Tools

  async open({ url, new_tab }) {
    const to = address(url);
    let t;
    if (new_tab) {
      await this.#start();
      this.#add();
      t = await this.#page();
    } else {
      const { session, url: was } = this.active;
      t = await this.#page(true);
      if (!session && was !== BLANK) t.past.push(was);
    }
    await this.#load(t, to);
    return this.#text(t);
  }

  async read({ from }) { return this.#text(await this.#page(), from) }

  async click({ item, answer }) {
    const t = await this.#page();
    this.#same(t);
    this.#answer = { tab: t, text: answer };
    const aim = await this.#run(t, `const N = ${item};${AIM}`);
    const [, x, y] = /^(\d+) (\d+)$/.exec(aim) ?? [];
    if (x) {
      t.mouse = [+x, +y];
      await this.#mouse(t, 'mouseMoved', +x, +y);
      await this.#mouse(t, 'mousePressed', +x, +y);
      await this.#mouse(t, 'mouseReleased', +x, +y);
      const got = await this.#run(t, LANDED).catch(e => { if (e instanceof Left) return 'left'; throw e });
      if (got !== 'missed') return this.#after();
    } else if (aim !== 'covered') return this.#after(aim);
    return this.#after(await this.#run(t, `const N = ${item};${POKE}`, { gesture: true }).catch(e => { if (e instanceof Left) return 'ok'; throw e }));
  }

  /** Replaces the text of a field. The last character comes from a real key, for pages that listen to those. */
  async type({ item, text, submit, answer }) {
    const t = await this.#page();
    this.#same(t);
    this.#answer = { tab: t, text: answer };
    const last = /[!-~]$/.exec(text)?.[0] ?? '';
    const first = `const N = ${item}, TEXT = ${JSON.stringify(text)}, LAST = ${JSON.stringify(last)};`;
    let r = await this.#run(t, first + TYPE);
    if (r === 'key') {
      await this.#key(t, keyOf(last), true);
      await this.#key(t, keyOf(last), false);
      r = await this.#run(t, first + TYPED).catch(e => { if (e instanceof Left) return 'ok'; throw e });
    }
    if (submit && r === 'ok') await this.#press(t, 'Enter', 0);
    return this.#after(r);
  }

  async #press(t, name, ms) {
    const k = keyOf(name);
    if (!k) throw new Say(`there is no key ${name}: use Enter, Tab, Escape, Backspace, Delete, Space, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Home, End, PageUp, PageDown or one character`);
    try {
      await this.#key(t, k, true);
      for (const end = Date.now() + Math.min(ms, 60000); Date.now() < end && this.chrome && !this.chrome.stopped;) await sleep(Math.min(50, end - Date.now()));
    } finally { if (this.chrome) await this.#key(t, k, false) }
  }

  /** Who holds a key walks through a scene, and that has no new text. */
  async press({ key, ms = 0, answer }) {
    const t = await this.#page();
    this.#answer = { tab: t, text: answer };
    await this.#press(t, key, ms);
    return ms ? 'ok' : this.#after();
  }

  /** Moves the mouse in the page as a hand would, in small steps. The mouse of the computer stays where it is. */
  async mouse({ dx = 0, dy = 0, x, y, drag, click }) {
    const t = await this.#page(), { wide, high } = this.o, middle = [wide / 2, high / 2];
    const held = drag || click;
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
    if (held) await this.#mouse(t, 'mousePressed', ...at);
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 20);
    let done = [0, 0], late = false;
    const end = Date.now() + MOVE * 1000;
    try {
      for (let i = 1; i <= steps && !(late = Date.now() > end); i++) {
        const next = [Math.round(dx * i / steps), Math.round(dy * i / steps)], by = [next[0] - done[0], next[1] - done[1]];
        let to = [at[0] + by[0], at[1] + by[1]];
        // There is no edge for a hand: it takes the mouse up and begins in the middle again.
        if (!free && (to[0] < 1 || to[1] < 1 || to[0] > wide - 1 || to[1] > high - 1)) { await quietly(...middle); to = [middle[0] + by[0], middle[1] + by[1]] }
        await this.#mouse(t, 'mouseMoved', ...to, drag);
        at = to;
        done = next;
      }
    } finally { if (held && this.chrome) await this.#mouse(t, 'mouseReleased', ...at) }
    const inside = at[0] >= 0 && at[1] >= 0 && at[0] < wide && at[1] < high;
    t.mouse = drag && !inside ? undefined : at;
    if (late) throw new Say(`the page is slow: after ${MOVE} seconds the mouse had moved by ${done.join(' and ')} only`);
    await sleep(60);
    return 'ok';
  }

  async before({ code }) {
    this.#early = code;
    if (this.chrome) await Promise.all(this.tabs.filter(t => t.session).map(t => this.#prepare(t)));
    return 'ok: from the next page that loads';
  }

  async problems() {
    // What was just reported may still be on its way.
    await sleep(60);
    return this.#trouble.splice(0).join('\n') || 'none';
  }

  async back() {
    const t = await this.#page();
    const { currentIndex: i, entries } = await this.#history(t);
    if (i > 0 && entries[i - 1].url !== BLANK) {
      const moves = t.moves;
      await this.chrome.send('Page.navigateToHistoryEntry', { entryId: entries[i - 1].id }, t.session);
      for (let n = 0; n < 250 && t.moves === moves; n++) await sleep(20);
      await this.#settle(t);
    } else {
      const url = t.past.pop();
      if (!url) throw new Say('there is no page before this one');
      await this.#load(t, url);
    }
    return this.#text(t);
  }

  async screenshot() {
    const t = await this.#page();
    const { data } = await this.chrome.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 }, t.session, 15000).catch(e => { if (e instanceof Gone) throw e; throw new Say('no picture could be taken') });
    return { type: 'image', data, mimeType: 'image/jpeg' };
  }

  async script({ code }) {
    return this.#run(await this.#page(), `const r = await (async () => {\n${code}\n})(); return typeof r === 'string' ? r : JSON.stringify(r) ?? 'undefined';`, { own: false, gesture: true });
  }

  async tabs_() {
    const line = async t => {
      const heap = t.session && await this.chrome.send('Runtime.getHeapUsage', {}, t.session, 500).catch(() => undefined);
      return `${t.id} ${t === this.active ? 'active' : t.session ? 'awake' : 'closed'} ${heap ? Math.round((heap.totalSize + (heap.backingStorageSize ?? 0)) / 1048576) : t.session ? '?' : 0} MB ${cut(t.url)} ${t.title}`;
    };
    return (await Promise.all(this.tabs.map(line))).join('\n') + '\n';
  }

  async tab({ tab, close }) {
    const t = this.tabs.find(t => t.id === tab);
    if (!t) throw new Say('there is no such tab');
    if (close) {
      if (t.session) await this.#shut(t);
      this.#remove(t);
      return 'closed';
    }
    this.#choose(t);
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
