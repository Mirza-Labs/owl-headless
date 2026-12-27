// Reads simple pages without Chrome. The engine is a small program of its own (`engine/`), which runs no scripts and says when a page needs Chrome.
// It reads pages of strangers, so what it gives back is checked here too.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Gone, lines, within } from './chrome.mjs';

/** Where the engine is, when somebody has built it. */
export const ENGINE = fileURLToPath(new URL('engine/bin/owl-engine', import.meta.url));
/** The Public Suffix List, as the engine has it. Read only when a cookie for more than one host is new. */
const LIST = fileURLToPath(new URL('engine/suffixes.blood', import.meta.url));
/** Longest wait for an answer, in milliseconds. The engine itself gives a page 20 seconds. */
const LATE = 25000;

export class Light {
  /** The cookies it has, and the highest number of a tab. */
  jar = [];
  last = 1;
  #waiting;
  #line = Promise.resolve();

  constructor(o) {
    this.p = spawn(o.light, ['--max-memory', String(o.most), ...(o.noLocal ? ['--no-local'] : [])], {
      // Or macOS keeps the memory of a very large page for the next one.
      stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, MallocSpaceEfficient: '1' },
    });
    const over = () => { this.dead = true; this.#waiting?.no(new Gone('the engine has ended')) };
    this.p.on('error', over).on('exit', over);
    this.p.stdin.on('error', over);
    lines(this.p.stdout, '\n', m => this.#waiting?.yes(m), over, 64 * 1048576, over);
    this.#ask({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'owl-headless', version: '0' } } }).catch(() => {});
    this.#line = this.#line.then(() => this.#post({ method: 'notifications/initialized' }));
  }

  #post(m) { if (!this.dead) this.p.stdin.write(JSON.stringify(m.method ? { jsonrpc: '2.0', ...m } : m) + '\n') }

  /** One question at a time, so the next line is always the answer. */
  #ask(m) {
    const answer = this.#line.then(() => {
      if (this.dead) throw new Gone('the engine has ended');
      const got = new Promise((yes, no) => { this.#waiting = { yes, no } });
      this.#post(m);
      return within(got, LATE);
    });
    this.#line = answer.catch(() => {});
    return answer;
  }

  /** Uses a tool: its text, whether it is an error, why Chrome is needed if it is, for which address, and which page led there. */
  async use(name, args) {
    const { result: r, error } = await this.#ask({ id: 1, method: 'tools/call', params: { name, arguments: args } });
    if (!r) throw new Gone(error?.message);
    return { text: honest(r.content[0].text), error: !!r.isError, reason: r.structuredContent?.reason, url: r.structuredContent?.url, from: r.structuredContent?.from };
  }

  /** Its tabs and cookies, and who wants encryption. */
  async state(cookies = null, safe) {
    const s = await this.#ask({ owl_cookies: cookies, owl_safe: safe });
    if (!s.tabs) throw new Gone('no state');
    return s;
  }

  /** Gives it cookies in place of its own. They must be there exactly as they were given. A new engine also learns who wants encryption. */
  async give(jar, safe) {
    if (JSON.stringify((await this.state(jar, safe)).cookies) !== JSON.stringify(jar)) throw new Gone('the cookies did not arrive');
    this.jar = jar;
  }

  end() { this.dead = true; this.#waiting?.no(new Gone('the engine has ended')); this.p.kill('SIGKILL') }
}

/** Text of the engine without what looks like an item or a line of the server. The engine takes out most of it. What it writes itself stays:
 *  `[3 Tea]`, and at the end how much more there is. */
export const honest = text => text.replace(/\[(?!\d)(?=[\s\p{Cf}\p{M}\p{DI}\u2800]*\p{N})/gu, '［')
  .replace(/\((?!\d+ more characters: read again with from \d+\)$)(?=[^()]{0,60}more[^()]{1,6}char|[^()]{0,20}still[^()]{1,6}load)/giu, '（');

// Cookies have two forms: that of Chrome, and that of the engine. Both keep everything that decides where a cookie goes.

/** Whether a cookie of Chrome can go with a page itself. Others belong to frames of other sites, which the engine does not load. */
export function fits({ domain, partitionKey: k }) {
  if (!k) return true;
  const site = new URL(k.topLevelSite).hostname, host = domain.replace(/^\./, '');
  return !k.hasCrossSiteAncestor && (host === site || host.endsWith('.' + site));
}

export const toLight = k => ({
  name: k.name, value: k.value, domain: k.domain.replace(/^\./, ''), path: k.path, alone: !k.domain.startsWith('.'), secure: !!k.secure, http: !!k.httpOnly,
  apart: !!k.partitionKey, site: k.sameSite ?? '', until: k.expires > 0 ? Math.floor(k.expires) : null,
});

/** Chrome finds the site for a partitioned cookie by itself. */
export const toChrome = c => ({
  name: c.name, value: c.value, domain: (c.alone ? '' : '.') + c.domain, path: c.path, secure: c.secure, httpOnly: c.http,
  ...(c.site ? { sameSite: c.site } : {}), ...(c.until === null ? {} : { expires: c.until }),
  ...(c.apart ? { partitionKey: { topLevelSite: `https://${c.domain}`, hasCrossSiteAncestor: false } } : {}),
});

/** What makes it the same cookie, with another value or not. */
export const which = c => JSON.stringify([c.name, c.domain, c.path, c.alone, c.apart]);
/** Whether it goes to a computer. */
export const goes = (c, host) => c.domain === host || (!c.alone && host.endsWith('.' + c.domain));

/** Whether the engine may set this cookie: not for an ending that strangers share, nor for a number as if it had names below it.
 *  The engine looks at the same list. It takes pages of strangers apart, so this is looked at here once more. */
export function fair({ alone, domain }) {
  if (alone) return true;
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') || isIP(domain)) return false;
  const all = existsSync(LIST) ? readFileSync(LIST, 'latin1') : '', has = rule => all.includes(`\n${rule}\n`);
  return has(`!${domain}`) || !(has(domain) || has('*' + domain.slice(domain.indexOf('.'))));
}
