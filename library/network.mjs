// Requests of a page, what came back, and routes: requests that a script answers, changes or stops.
// The texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { readFile } from 'node:fs/promises';
import { STATUS_CODES } from 'node:http';
import { extname } from 'node:path';
import { check, fits, missing } from './job.mjs';

const TYPES = { html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', map: 'application/json', txt: 'text/plain', csv: 'text/csv', xml: 'text/xml', md: 'text/markdown', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', bmp: 'image/bmp', pdf: 'application/pdf', zip: 'application/zip', gz: 'application/gzip', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
export const typeOf = path => TYPES[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream';

const lower = h => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
/** Chrome joins values of the same header with a line break. */
const listed = h => Object.entries(h ?? {}).flatMap(([name, v]) => (name.toLowerCase() === 'set-cookie' ? String(v).split('\n') : [String(v)]).map(value => ({ name, value })));
const joined = h => lower(Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k, k.toLowerCase() === 'set-cookie' ? v : String(v).replaceAll('\n', ', ')])));

export class Request {
  _done = Promise.withResolvers();
  _answer = Promise.withResolvers();
  _extra = Promise.withResolvers();
  constructor(net, session, e, frame, from) {
    this._net = net; this._session = session; this._id = e.requestId; this._frame = frame; this._from = from ?? null;
    if (from) from._to = this;
    this._url = e.request.url + (e.request.urlFragment ?? '').replace(/^#.*/, '');
    this._method = e.request.method;
    this._type = (e.type ?? 'Other').toLowerCase();
    this._headers = lower(e.request.headers);
    this._body = e.request.postDataEntries?.length ? Buffer.concat(e.request.postDataEntries.map(p => Buffer.from(p.bytes ?? '', 'base64'))) : e.request.postData !== undefined ? Buffer.from(e.request.postData) : null;
    this._navigation = e.requestId === e.loaderId && e.type === 'Document';
  }
  url() { return this._url }
  method() { return this._method }
  resourceType() { return this._type }
  headers() { return { ...this._sent?.headers ?? this._headers } }
  postData() { return this.postDataBuffer()?.toString() ?? null }
  postDataBuffer() { return this._sent?.body !== undefined ? this._sent.body : this._body }
  postDataJSON() {
    const text = this.postData();
    if (!text) return null;
    if (this.headers()['content-type']?.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
    try { return JSON.parse(text) } catch { throw new Error('POST data is not a valid JSON object: ' + text) }
  }
  isNavigationRequest() { return this._navigation }
  frame() {
    if (!this._frame) throw new Error('Service Worker requests do not have an associated frame.');
    return this._frame;
  }
  redirectedFrom() { return this._from }
  redirectedTo() { return this._to ?? null }
  failure() { return this._failed ? { errorText: this._failed } : null }
  async response() { return this._net.page.end.race(this._answer.promise) }
  /** The headers as they were really sent, with cookies. */
  async allHeaders() { return joined(await this.#real()) }
  async headersArray() { return listed(await this.#real()) }
  async headerValue(name) { return (await this.allHeaders())[name.toLowerCase()] ?? null }
  async #real() { return await this._net.page.end.race(this._extra.promise) ?? this.headers() }
}
missing(Request, 'request', ['timing', 'sizes', 'serviceWorker', 'existingResponse']);

export class Response {
  _extra = Promise.withResolvers();
  constructor(request, r) { this._request = request; this._r = r; this._headers = joined(Object.fromEntries(Object.entries(r.headers).filter(([k]) => k.toLowerCase() !== 'set-cookie'))) }
  url() { return this._request.url() }
  status() { return this._r.status }
  statusText() { return this._r.statusText }
  ok() { return this._r.status === 0 || this._r.status >= 200 && this._r.status <= 299 }
  headers() { return { ...this._headers } }
  request() { return this._request }
  frame() { return this._request.frame() }
  fromServiceWorker() { return !!this._r.fromServiceWorker }
  async allHeaders() { return joined(await this.#real()) }
  async headersArray() { return listed(await this.#real()) }
  async headerValue(name) { return (await this.allHeaders())[name.toLowerCase()] ?? null }
  async headerValues(name) { return (await this.headersArray()).filter(h => h.name.toLowerCase() === name.toLowerCase()).map(h => h.value) }
  async #real() { return await this._request._net.page.end.race(this._extra.promise) ?? this._r.headers }
  /** Null when it has come completely, an error when it broke off. */
  async finished() { const why = await this._request._net.page.end.race(this._request._done.promise); return why ? new Error(why) : null }
  async body() {
    if (this._r.status >= 300 && this._r.status < 400 && this._request._to) throw new Error('Response body is unavailable for redirect responses');
    return this._data ??= this.finished().then(async e => {
      if (e) throw e;
      const r = await this._request._session.send('Network.getResponseBody', { requestId: this._request._id });
      return Buffer.from(r.body, r.base64Encoded ? 'base64' : 'utf8');
    });
  }
  async text() { return (await this.body()).toString() }
  async json() { return JSON.parse(await this.text()) }
}
missing(Response, 'response', ['securityDetails', 'serverAddr', 'httpVersion']);

const REASONS = { aborted: 'Aborted', accessdenied: 'AccessDenied', addressunreachable: 'AddressUnreachable', blockedbyclient: 'BlockedByClient', blockedbyresponse: 'BlockedByResponse', connectionaborted: 'ConnectionAborted', connectionclosed: 'ConnectionClosed', connectionfailed: 'ConnectionFailed', connectionrefused: 'ConnectionRefused', connectionreset: 'ConnectionReset', internetdisconnected: 'InternetDisconnected', namenotresolved: 'NameNotResolved', timedout: 'TimedOut', failed: 'Failed' };

export class Route {
  #handled = Promise.withResolvers();
  constructor(request, session, id, owner) { this._request = request; this._session = session; this._id = id; this._owner = owner }
  request() { return this._request }
  /** Whether a handler has answered; false when it passed the request on. */
  _waited() { return this.#handled.promise }
  _again() { this.#handled = Promise.withResolvers(); this._over = false }
  #once() { if (this._over) throw new Error('Route is already handled!'); this._over = true }
  /** A page that is gone, or a request that the page has given up, needs no answer. */
  async #answer(method, params) {
    try { await this._session.send(method, { requestId: this._id, ...params }) } catch (e) {
      if (!this._owner.end.over && !/Invalid InterceptionId|closed/.test(e.message)) throw e;
    } finally { this.#handled.resolve(true) }
  }
  async abort(code = 'failed') {
    if (this._over) throw new Error('Route is already handled!');
    if (!REASONS[code]) throw new Error(`route.abort: Unknown error code: ${code}`);
    this.#once();
    await this.#answer('Fetch.failRequest', { errorReason: REASONS[code] });
  }
  async fulfill(o) {
    this.#once();
    const p = check('route.fulfill', o, []);
    let { status, headers, body } = p;
    if (p.json !== undefined) { if (body !== undefined) throw new Error('Can specify either body or json parameters'); body = JSON.stringify(p.json) }
    if (p.response) { status ??= p.response.status(); headers ??= p.response.headers(); if (body === undefined && !p.path) body = await p.response.body() }
    const data = p.path ? await readFile(p.path) : body === undefined ? Buffer.alloc(0) : Buffer.from(body), h = {};
    for (const [k, v] of Object.entries(headers ?? {})) h[k.toLowerCase()] = String(v);
    if (p.contentType) h['content-type'] = String(p.contentType);
    else if (p.json !== undefined) h['content-type'] = 'application/json';
    else if (p.path) h['content-type'] = typeOf(p.path);
    if (data.length && !('content-length' in h) || p.response) h['content-length'] = String(data.length);
    // What was unpacked must not be unpacked again.
    if (p.response) { delete h['content-encoding']; delete h['transfer-encoding'] }
    Object.assign(h, cors(this._request, h));
    await this.#answer('Fetch.fulfillRequest', { responseCode: status ?? 200, responsePhrase: STATUS_CODES[status ?? 200] ?? 'Unknown', responseHeaders: listed(h), body: data.toString('base64') });
  }
  #change(o) {
    const s = this._request._sent ??= {};
    if (o.headers) s.headers = Object.fromEntries(Object.entries(o.headers).filter(([, v]) => v !== undefined).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if (o.postData !== undefined) s.body = typeof o.postData === 'string' ? Buffer.from(o.postData) : Buffer.isBuffer(o.postData) ? o.postData : Buffer.from(JSON.stringify(o.postData));
    if (o.method) s.method = o.method;
    if (o.url) s.url = o.url;
  }
  async continue(o) {
    this.#once();
    this.#change(check('route.continue', o, []));
    await this._continue();
  }
  async _continue() {
    const s = this._request._sent ?? {};
    await this.#answer('Fetch.continueRequest', { url: s.url, method: s.method, headers: s.headers && listed(s.headers), postData: s.body?.toString('base64') });
  }
  async fallback(o) { this.#once(); this.#change(check('route.fallback', o, [])); this.#handled.resolve(false) }
  /** Gets the answer without giving it to the page. */
  fetch(o) {
    const r = this._request, p = check('route.fetch', o, []);
    return this._owner.context().request._fetch('route.fetch', p.url ?? r.url(), { method: p.method ?? r.method(), headers: p.headers ?? r.headers(), data: p.postData ?? r.postDataBuffer() ?? undefined, maxRedirects: p.maxRedirects, timeout: p.timeout });
  }
}

/** A made-up answer for another site needs its permission, or the page may not read it. */
function cors(request, h) {
  if (request._navigation || 'access-control-allow-origin' in h) return {};
  let { origin } = request.headers();
  // Chrome does not always say it, but then it is the one of the page.
  try { origin ??= new URL(request._frame.url()).origin } catch { return {} }
  try { if (new URL(request.url()).origin === origin) return {} } catch { return {} }
  return { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true', vary: 'Origin' };
}

/** The routes of a page or a context. */
export class Routes {
  list = [];
  constructor(changed) { this.changed = changed }
  async add(what, handler, o) {
    if (typeof handler !== 'function') throw new Error('handler: expected function');
    this.list.unshift({ what, handler, left: o.times ?? Infinity });
    await this.changed();
  }
  async remove(what, handler) { this.list = this.list.filter(r => what !== undefined && (String(r.what) !== String(what) || handler && r.handler !== handler)); await this.changed() }
}

/** The requests of one page, from all its sessions. */
export class Network {
  #all = new Map();
  #early = new Map();
  constructor(page) { this.page = page }

  get #on() { const c = this.page.context(); return !!(this.page._routes.list.length || c._routes.list.length || c._options.httpCredentials) }

  async start(session, frame) {
    session.on('Network.requestWillBeSent', e => this.#sent(session, e, frame));
    session.on('Network.requestWillBeSentExtraInfo', e => this.#sentExtra(e));
    session.on('Network.responseReceived', e => this.#received(e.requestId, e.response, e.hasExtraInfo));
    session.on('Network.responseReceivedExtraInfo', e => this.#receivedExtra(e));
    session.on('Network.loadingFinished', e => this.#finished(e));
    session.on('Network.loadingFailed', e => this.#failed(e));
    session.on('Fetch.requestPaused', e => this.#paused(session, e).catch(() => {}));
    session.on('Fetch.authRequired', e => this.#asked(session, e));
    await Promise.all([session.send('Network.enable', { maxPostDataSize: 65536 }), this.settle(session, true)]);
  }

  /** Has Chrome stop at each request, or not, as routes and passwords need it. */
  async settle(session, fresh = false) {
    if (fresh && !this.#on) return;
    const on = this.#on;
    if (session.stops === on) return;
    session.stops = on;
    await Promise.all([
      session.send(on ? 'Fetch.enable' : 'Fetch.disable', on ? { patterns: [{ urlPattern: '*' }], handleAuthRequests: !!this.page.context()._options.httpCredentials } : {}),
      // What comes from the cache would pass by the routes.
      session.send('Network.setCacheDisabled', { cacheDisabled: on }),
    ]).catch(e => { if (!session.end.over) throw e });
  }

  last(id) { return this.#all.get(id) }

  #sent(session, e, frame) {
    // Questions of Chrome whether it may ask, and the script of a worker that was made on the spot, are not requests of the page.
    if (e.request.url.startsWith('data:') || e.type === 'Preflight' || e.initiator?.type === 'preflight' || e.type === 'Script' && e.request.url === e.documentURL) return;
    let from;
    if (e.redirectResponse) {
      from = this.#all.get(e.requestId);
      if (from) { this.#answer(from, e.redirectResponse, e.redirectHasExtraInfo); this.#end(from) }
    }
    const r = new Request(this, session, e, this.page._frames.get(e.frameId) ?? frame, from);
    // Chrome asks for the icon of a page by itself.
    r._hidden = e.type === 'Other' && /\/favicon\.ico($|\?)/.test(r._url);
    this.#all.set(e.requestId, r);
    r.chain = from ? from.chain : { requests: [], sent: [], got: [] };
    r.chain.requests.push(r);
    const extra = r.chain.sent[r.chain.requests.length - 1];
    if (extra) r._extra.resolve(extra);
    if (!r._hidden) { r._frame?._flying(r, true); this.page._tell('request', r) }
    const early = this.#early.get(e.requestId);
    if (early) { this.#early.delete(e.requestId); early() }
  }
  #sentExtra(e) {
    const c = this.#all.get(e.requestId)?.chain;
    if (!c) { this.#early.set('x' + e.requestId, e.headers); return }
    c.sent.push(e.headers);
    c.requests[c.sent.length - 1]?._extra.resolve(e.headers);
  }
  #received(id, response, extra) { const r = this.#all.get(id); if (r) this.#answer(r, response, extra) }
  #answer(r, response, extra) {
    if (r._response) return;
    const early = this.#early.get('x' + r._id);
    if (early) { this.#early.delete('x' + r._id); r.chain.sent.push(early); r._extra.resolve(early) }
    const a = r._response = new Response(r, response), i = r.chain.requests.indexOf(r);
    if (r.chain.got[i]) a._extra.resolve(r.chain.got[i]);
    else if (!extra) { a._extra.resolve(null); r._extra.resolve(null) }
    r._answer.resolve(a);
    if (!r._hidden) this.page._tell('response', a);
  }
  #receivedExtra(e) {
    const c = this.#all.get(e.requestId)?.chain;
    if (!c) return;
    c.got.push(e.headers);
    c.requests[c.got.length - 1]?._response?._extra.resolve(e.headers);
  }
  #finished(e) { const r = this.#all.get(e.requestId); if (r) this.#end(r) }
  #end(r, why) {
    if (r._ended) return;
    r._ended = true;
    r._failed = why;
    r._done.resolve(why);
    r._answer.resolve(null);
    // What has not come by now does not come.
    r._extra.resolve(null);
    r._response?._extra.resolve(null);
    if (r._hidden) return;
    this.page._tell(why ? 'requestfailed' : 'requestfinished', r);
    r._frame?._flying(r, false);
  }
  #failed(e) { const r = this.#all.get(e.requestId); if (r) this.#end(r, e.errorText || (e.canceled ? 'net::ERR_ABORTED' : 'net::ERR_FAILED')) }
  /** A document is gone: its requests need no waiting any more, only what they were stays. */
  forget(frame) { for (const [id, r] of this.#all) if (r._ended && r._frame === frame && id !== frame.loader) this.#all.delete(id) }

  #asked(session, e) {
    const c = this.page.context()._options.httpCredentials, tried = this.tried ??= new Set();
    let response = 'Default';
    if (tried.has(e.requestId)) response = 'CancelAuth';
    else if (c && (!c.origin || new URL(e.request.url).origin.toLowerCase() === c.origin.toLowerCase())) { response = 'ProvideCredentials'; tried.add(e.requestId) }
    session.tell('Fetch.continueWithAuth', { requestId: e.requestId, authChallengeResponse: { response, ...(response === 'ProvideCredentials' ? { username: c.username, password: c.password } : {}) } });
  }

  async #paused(session, e) {
    const go = () => session.tell('Fetch.continueRequest', { requestId: e.requestId });
    const { page } = this, context = page.context();
    if (!page._routes.list.length && !context._routes.list.length) return go();
    const h = lower(e.request.headers);
    // Before some requests to another site Chrome asks whether they are allowed. A route answers the request itself, so the question is answered here.
    if (e.request.method === 'OPTIONS' && h['access-control-request-method']) {
      return session.tell('Fetch.fulfillRequest', { requestId: e.requestId, responseCode: 204, responseHeaders: listed({ 'access-control-allow-origin': h.origin ?? '*', 'access-control-allow-methods': `${h['access-control-request-method']}, GET, POST, OPTIONS, DELETE`, 'access-control-allow-headers': h['access-control-request-headers'] ?? '*', 'access-control-allow-credentials': 'true' }) });
    }
    if (e.request.url.startsWith('data:')) return go();
    // The two messages about a request come in either order.
    if (!this.#all.has(e.networkId)) await page.end.race(new Promise(r => this.#early.set(e.networkId, r)));
    const r = this.#all.get(e.networkId);
    if (!r || r._from || r._hidden) return go();
    const route = new Route(r, session, e.requestId, page);
    for (const routes of [page._routes, context._routes]) {
      for (const one of routes.list.slice()) {
        if (!routes.list.includes(one) || !fits(r.url(), one.what, context._options.baseURL)) continue;
        if (--one.left <= 0) { routes.list = routes.list.filter(x => x !== one); }
        route._again();
        // An error in a handler is an error of the script, so nobody catches it here.
        const did = one.handler(route, r);
        if (await route._waited()) return void await did;
        await did;
      }
    }
    await route._continue();
  }
}
