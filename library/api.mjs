// Requests that Node makes itself, with the cookies and headers of a context: `page.request` and `context.request`.
// The texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import http from 'node:http';
import https from 'node:https';
import { STATUS_CODES } from 'node:http';
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync, constants } from 'node:zlib';
import { check, lacks, missing, run } from './job.mjs';

const lower = h => Object.fromEntries(Object.entries(h ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => [k.toLowerCase(), String(v)]));

/** The body of a request and its type, from the options data and form. */
function bodyOf(o, h) {
  if (o.data !== undefined && o.form) throw new Error('Only one of \'data\', \'form\' or \'multipart\' can be specified');
  if (o.form) { h['content-type'] ??= 'application/x-www-form-urlencoded'; return Buffer.from(String(new URLSearchParams(Object.entries(o.form).map(([k, v]) => [k, String(v)])))) }
  const d = o.data;
  if (d === undefined || d === null) return;
  if (d instanceof Uint8Array) { h['content-type'] ??= 'application/octet-stream'; return Buffer.from(d) }
  if (typeof d === 'string') {
    // Text for a JSON address that is not JSON yet becomes a JSON text.
    if (h['content-type']?.includes('application/json')) { try { JSON.parse(d); return Buffer.from(d) } catch { return Buffer.from(JSON.stringify(d)) } }
    h['content-type'] ??= 'application/octet-stream';
    return Buffer.from(d);
  }
  if (typeof d === 'object' || typeof d === 'number' || typeof d === 'boolean') { h['content-type'] ??= 'application/json'; return Buffer.from(JSON.stringify(d)) }
  throw new Error(`Unexpected 'data' type`);
}

function unzip(data, how) {
  const all = { finishFlush: constants.Z_SYNC_FLUSH };
  if (!data.length) return data;
  if (how === 'gzip' || how === 'x-gzip') return gunzipSync(data, all);
  if (how === 'br') return brotliDecompressSync(data);
  if (how === 'deflate') { try { return inflateSync(data, all) } catch { return inflateRawSync(data, all) } }
  return data;
}

/** A cookie as a server writes it, or nothing when it may not set it. */
export function cookieOf(text, url) {
  const [first, ...rest] = text.split(';').map(s => s.trim()), at = first.indexOf('='), c = { name: at < 0 ? '' : first.slice(0, at).trim(), value: first.slice(at + 1).trim(), domain: url.hostname, path: url.pathname.replace(/\/[^/]*$/, '') || '/', httpOnly: false, secure: false };
  for (const r of rest) {
    const [k, ...v] = r.split('='), x = v.join('=').trim();
    switch (k.trim().toLowerCase()) {
      case 'domain': { const d = x.toLowerCase().replace(/^\./, ''); if (d) { if (url.hostname !== d && !url.hostname.endsWith('.' + d)) return; c.domain = '.' + d; if (url.hostname === d && /^[\d.]+$/.test(d)) c.domain = d } break }
      case 'path': if (x.startsWith('/')) c.path = x; break;
      case 'max-age': if (/^-?\d+$/.test(x)) c.expires = +x > 0 ? Date.now() / 1000 + +x : 0; break;
      case 'expires': if (c.expires === undefined) { const t = Date.parse(x); if (!isNaN(t)) c.expires = Math.max(0, t / 1000) } break;
      case 'secure': c.secure = true; break;
      case 'httponly': c.httpOnly = true; break;
      case 'samesite': if (/^(lax|strict|none)$/i.test(x)) c.sameSite = x[0].toUpperCase() + x.slice(1).toLowerCase(); break;
    }
  }
  return c;
}

export class APIResponse {
  constructor(url, r, body) { this._url = url; this._r = r; this._body = body }
  url() { return this._url }
  status() { return this._r.statusCode }
  statusText() { return this._r.statusMessage || STATUS_CODES[this._r.statusCode] || '' }
  ok() { return this._r.statusCode >= 200 && this._r.statusCode <= 299 }
  headersArray() { const out = []; for (let i = 0; i < this._r.rawHeaders.length; i += 2) out.push({ name: this._r.rawHeaders[i], value: this._r.rawHeaders[i + 1] }); return out }
  headers() { const h = {}; for (const { name, value } of this.headersArray()) { const k = name.toLowerCase(); h[k] = k in h ? h[k] + (k === 'set-cookie' ? '\n' : ', ') + value : value } return h }
  async body() { return this.#read('body', b => b) }
  async text() { return this.#read('text', b => b.toString()) }
  async json() { return this.#read('json', b => JSON.parse(b.toString())) }
  #read(name, f) { if (!this._body) throw new Error(`apiResponse.${name}: Response has been disposed`); return f(this._body) }
  async dispose() { this._body = null }
}
missing(APIResponse, 'apiResponse', ['securityDetails', 'serverAddr', 'timing']);

export class APIRequestContext {
  constructor(context) { this._context = context }
  #call(name, method, url, o) { return this._fetch(`apiRequestContext.${name}`, url, { ...o, method }) }
  get(u, o) { return this.#call('get', 'GET', u, o) }
  post(u, o) { return this.#call('post', 'POST', u, o) }
  put(u, o) { return this.#call('put', 'PUT', u, o) }
  patch(u, o) { return this.#call('patch', 'PATCH', u, o) }
  delete(u, o) { return this.#call('delete', 'DELETE', u, o) }
  head(u, o) { return this.#call('head', 'HEAD', u, o) }
  fetch(what, o) {
    if (typeof what === 'string') return this._fetch('apiRequestContext.fetch', what, o ?? {});
    return this._fetch('apiRequestContext.fetch', what.url(), { method: what.method(), headers: what.headers(), data: what.postDataBuffer() ?? undefined, ...o });
  }

  _fetch(name, url, given) {
    const o = check(name, given, ['multipart', 'ignoreHTTPSErrors', 'maxRetries']), c = this._context;
    return run(name, o.timeout ?? c._timeout(), [c.end], async job => {
      let at = new URL(url, c._options.baseURL), method = (o.method ?? 'GET').toUpperCase(), left = o.maxRedirects ?? 20;
      if (!/^https?:$/.test(at.protocol)) throw new Error(`Protocol "${at.protocol}" not supported. Expected "http:"`);
      const p = o.params;
      if (p) for (const [k, v] of typeof p === 'string' || p instanceof URLSearchParams ? new URLSearchParams(p) : Object.entries(p)) if (v !== undefined) at.searchParams[typeof p === 'object' && !(p instanceof URLSearchParams) ? 'set' : 'append'](k, String(v));
      const h = { 'user-agent': c._options.userAgent ?? c._browser._agent, accept: '*/*', 'accept-encoding': 'gzip,deflate,br', ...lower(c._options.extraHTTPHeaders), ...lower(o.headers) };
      let body = bodyOf(o, h);
      const own = h.cookie, start = at.origin;
      for (;;) {
        job.log(`→ ${method} ${at}`);
        if (own === undefined) { const all = await c.cookies(at.href); if (all.length) h.cookie = all.map(k => `${k.name}=${k.value}`).join('; '); else delete h.cookie }
        const { r, data } = await job.race(ask(job, at, method, h, body));
        job.log(`← ${r.statusCode} ${r.statusMessage}`);
        const set = (r.headers['set-cookie'] ?? []).map(t => cookieOf(t, at)).filter(Boolean);
        if (set.length) await c._take(set);
        const to = r.headers.location;
        if ([301, 302, 303, 307, 308].includes(r.statusCode) && to && left !== 0) {
          if (--left < 0) throw new Error('Max redirect count exceeded');
          const next = new URL(to, at);
          if (r.statusCode === 303 && method !== 'HEAD' && method !== 'GET' || r.statusCode < 303 && method === 'POST') { method = 'GET'; body = undefined; delete h['content-type']; delete h['content-length'] }
          // A password is not for another site.
          if (next.origin !== start) { delete h.authorization; if (own !== undefined) delete h.cookie }
          at = next;
          if (left === 0) left = -1;
          continue;
        }
        const auth = c._options.httpCredentials;
        if (r.statusCode === 401 && auth && !h.authorization && (!auth.origin || auth.origin.toLowerCase() === at.origin.toLowerCase())) { h.authorization = 'Basic ' + Buffer.from(`${auth.username}:${auth.password}`).toString('base64'); continue }
        const answer = new APIResponse(at.href, r, unzip(data, r.headers['content-encoding']));
        if (o.failOnStatusCode && !answer.ok()) throw new Error(`${r.statusCode} ${answer.statusText()}\nResponse text:\n${(await answer.text()).slice(0, 1000)}`);
        return answer;
      }
    });
  }
}
missing(APIRequestContext, 'apiRequestContext', ['addCookies', 'clearCookies', 'cookies', 'dispose', 'storageState', 'tracing']);

function ask(job, url, method, headers, body) {
  return new Promise((yes, no) => {
    const q = (url.protocol === 'https:' ? https : http).request(url, { method, headers: { ...headers, ...(body ? { 'content-length': body.length } : {}) }, agent: false }, r => {
      const parts = [];
      r.on('data', d => parts.push(d));
      r.on('error', no);
      r.on('end', () => yes({ r, data: Buffer.concat(parts) }));
    });
    q.on('error', e => no(e.message ? e : new Error(e.errors?.[0]?.message ?? e.code)));
    // Out of time or closed: the connection must not stay.
    job.stop.promise.catch(() => q.destroy());
    q.end(body);
  });
}
