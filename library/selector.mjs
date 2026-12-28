// Selectors as text, and as the parts that the code in the page works with.
// A locator is a list of parts. What a script gives as text stays text (`raw`) until it is used, so a mistake in it shows at the call that uses it.

// Lists and rules for the attributes of `role=` are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.

/** A regular expression or text in a form that can be sent. */
export const want = (x, exact = false) => x instanceof RegExp ? { re: [x.source, x.flags] } : { text: String(x), exact };

const unknown = (css, token = '') => new Error(`Unexpected token "${token}" while parsing css selector "${css}". Did you mean to CSS.escape it?`);

/** Cuts at `>>` outside of quotes. */
function pieces(text) {
  const out = [];
  let quote = '', from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (quote) { if (c === quote) quote = '' }
    else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '>' && text[i + 1] === '>') { out.push(text.slice(from, i)); from = i + 2; i++ }
  }
  return [...out, text.slice(from)].map(s => s.trim());
}

const ATTRIBUTES = ['id', 'data-testid', 'data-test-id', 'data-test'];

const cache = new Map();
/** The parts of a selector given as text. Each keeps its text for messages. */
export function parse(text) {
  if (typeof text !== 'string') throw new Error(`selector: expected string, got ${text === null ? 'null' : typeof text}`);
  let parts = cache.get(text);
  if (parts) return parts;
  parts = pieces(text).map(piece);
  // A star keeps the element of that part as the result: the same as "has the rest".
  const star = parts.findIndex(p => p.star);
  if (star >= 0) {
    if (parts.findLastIndex(p => p.star) !== star) throw new Error('Only one of the selectors can capture using * modifier');
    if (parts[star + 1]) parts = [...parts.slice(0, star + 1), { e: 'has', parts: parts.slice(star + 1), text: '' }];
  }
  if (cache.size > 500) cache.clear();
  cache.set(text, parts);
  return parts;
}

function piece(text) {
  const m = /^(\*?)([\w:-]+)=([\s\S]*)$/.exec(text);
  let e = 'css', body = text, star = false;
  if (m && !/^["'\[]/.test(text)) { star = !!m[1]; e = m[2]; body = m[3].trim() }
  else if (/^(["']).*\1$/s.test(text) && text.length > 1) e = 'text';
  else if (/^\(*\/\//.test(text) || text.startsWith('..')) e = 'xpath';
  const part = { ...engine(e, body, text), text, star };
  return part;
}

function engine(e, body, text) {
  switch (e) {
    case 'css': return { e, css: css(body) };
    case 'css:light': css(body); return { e: 'light', body };
    case 'xpath': return { e, body };
    case 'text': return { e, ...textBody(body) };
    case 'nth': return { e, n: number(body) };
    case 'visible': return { e, yes: body === 'true' };
    case 'role': return { e, ...role(body) };
    case 'internal:has': case 'internal:has-not': return { e: e.slice(9), parts: parse(JSON.parse(body)) };
  }
  if (ATTRIBUTES.includes(e)) return { e: 'attr', name: e, value: { text: body, exact: true, bare: true } };
  if (/^(_react|_vue|internal:|text:light|id:light|data-test)/.test(e)) throw new Error(`Owl Headless does not have the selector engine "${e}" yet`);
  throw new Error(`Unknown engine "${e}" while parsing selector ${text}`);
}

function number(s) {
  if (!/^-?\d+$/.test(s)) throw new Error(`nth: expected a number, got "${s}"`);
  return +s;
}

/** `text=` with lax, "exact" or /regular/ matching. */
function textBody(body) {
  const re = /^\/([\s\S]+)\/([a-z]*)$/.exec(body);
  if (re) return { value: { re: [re[1], re[2]] } };
  if (/^(["'])[\s\S]*\1$/.test(body) && body.length > 1) return { value: { text: unquote(body), exact: true, own: true } };
  return { value: { text: body, exact: false } };
}

const unquote = s => s.slice(1, -1).replace(/\\([\s\S])/g, '$1');

/** `role=button[name="x"i][pressed]` */
function role(body) {
  const bad = (why, at) => { return new Error('InvalidSelectorError: ' + (why ?? (at >= body.length ? `Unexpected end of selector while parsing selector \`${body}\`` : `Error while parsing selector \`${body}\` - unexpected symbol "${body[at]}" at position ${at}`))) };
  const name = /^[\w-]*/.exec(body)[0], out = { role: name.toLowerCase(), options: {} };
  if (!name) throw bad('Role must not be empty');
  let at = name.length;
  const space = () => { while (/\s/.test(body[at] ?? '')) at++ };
  for (space(); at < body.length; space()) {
    if (body[at] !== '[') throw bad(undefined, at);
    at++; space();
    const key = /^[\w-]+/.exec(body.slice(at))?.[0];
    if (!key) throw bad(undefined, at);
    at += key.length; space();
    let value = true;
    if (body[at] === '=') {
      at++; space();
      const rest = body.slice(at), q = /^(["'])((?:\\[\s\S]|(?!\1)[\s\S])*)\1/.exec(rest), re = /^\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\])+)\/([a-z]*)/.exec(rest), word = /^[^\]\s]+/.exec(rest);
      if (q) { at += q[0].length; space(); let i; if (/[is]/i.test(body[at] ?? '')) { i = body[at].toLowerCase() === 'i'; at++ } value = { text: unquote(q[0]), exact: !i, whole: true } }
      else if (re) { at += re[0].length; value = { re: [re[1], re[2]] } }
      else if (word) { at += word[0].length; value = word[0] === 'true' ? true : word[0] === 'false' ? false : isNaN(word[0]) ? { text: word[0], exact: true, whole: true } : +word[0] }
    }
    space();
    if (body[at] !== ']') throw bad(undefined, at);
    at++;
    const known = ['checked', 'description', 'disabled', 'expanded', 'include-hidden', 'level', 'name', 'pressed', 'selected'];
    if (!known.includes(key)) throw new Error(`Error: Unknown attribute "${key}", must be one of ${known.map(k => `"${k}"`).join(', ')}.`);
    if (key === 'description') throw new Error('Owl Headless does not have the role attribute "description" yet');
    out.options[key === 'include-hidden' ? 'hidden' : key] = value;
  }
  return out;
}

// ---- CSS. The browser checks what it knows; what goes through shadow roots or is not CSS is taken apart here.

const OWN = ['has-text', 'text', 'text-is', 'text-matches', 'visible', 'has', 'is', 'where', 'not', 'nth-match', 'scope', 'light'];
const LATER = ['right-of', 'left-of', 'above', 'below', 'near'];

/** A list of selectors, each a list of steps: how it is joined to the one before, its CSS for the browser, and what we test ourselves. */
export function css(text) {
  const list = commas(text).map(s => steps(s, text));
  if (!text.trim()) throw unknown(text);
  return list;
}

/** The end of a string or a bracket that begins at `i`. */
function close(s, i, whole = s) {
  const open = s[i], end = { '(': ')', '[': ']' }[open] ?? open;
  for (i++; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === end) return i;
    else if (end === open) continue;
    else if ('"\'(['.includes(s[i])) i = close(s, i, whole);
  }
  throw unknown(whole);
}

function commas(s) {
  const out = [];
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if ('"\'(['.includes(s[i])) i = close(s, i);
    else if (s[i] === ',') { out.push(s.slice(from, i)); from = i + 1 }
  }
  return [...out, s.slice(from)];
}

function steps(s, whole) {
  const out = [];
  let now = null, join = '';
  const step = () => { now ??= { join: join || (out.length ? ' ' : ''), css: '', own: [] }; join = '' };
  const end = () => { if (now) out.push(now); now = null };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) { end(); continue }
    if ('>+~'.includes(c)) { end(); if (join) throw unknown(whole, c); join = c; continue }
    step();
    if (c === '\\') { now.css += c + (s[++i] ?? ''); continue }
    if (c === '[') { const e = close(s, i, whole); now.css += s.slice(i, e + 1); i = e; continue }
    if (c === ')' || c === ']' || c === '"' || c === "'" || c === '(') throw unknown(whole, c);
    if (c !== ':' || s[i + 1] === ':') { if (c === ':') { now.css += ':'; i++ } now.css += s[i]; continue }
    const name = /^[\w-]*/.exec(s.slice(i + 1))[0], at = i + 1 + name.length, call = s[at] === '(';
    if (!name) throw unknown(whole, s[at] ?? '');
    const e = call ? close(s, at, whole) : at - 1, inside = call ? s.slice(at + 1, e).trim() : '';
    if (LATER.includes(name)) throw new Error(`Owl Headless does not have the selector :${name}() yet`);
    if (OWN.includes(name)) now.own.push(own(name, inside, call)); else now.css += s.slice(i, e + 1);
    i = e;
  }
  const open = join && !now;
  end();
  if (open || !out.length) throw unknown(whole);
  return out;
}

function own(name, inside, call) {
  const strings = () => commas(inside).map(a => { a = a.trim(); if (!/^(["'])[\s\S]*\1$/.test(a) || a.length < 2) throw new Error(`"${name}" engine expects ${name === 'text-matches' ? 'text and optional flags' : 'a single string'}`); return unquote(a) });
  if (name === 'scope') return { name };
  if (name === 'visible') { if (inside) throw new Error('"visible" engine expects no arguments'); return { name } }
  if (!call || !inside) throw new Error(`"${name}" engine expects non-empty selector list`);
  if (name === 'has-text' || name === 'text' || name === 'text-is') return { name, value: { text: strings()[0], exact: name === 'text-is', own: name === 'text-is' } };
  if (name === 'text-matches') { const [a, f = ''] = strings(); return { name, value: { re: [a, f] } } }
  if (name === 'light') return { name, body: inside };
  if (name === 'nth-match') { const a = commas(inside), n = +a.pop(); if (!a.length || !(n >= 1)) throw new Error('"nth-match" engine expects a one-based index as the last argument'); return { name, n, css: css(a.join(',')) } }
  return { name, css: css(inside) };
}

// ---- Locators in words, as they appear in messages.

const quote = s => `'${JSON.stringify(s).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
const say = v => v.re ? `/${v.re[0]}/${v.re[1]}` : quote(v.text);
const options = list => list.length ? `{ ${list.join(', ')} }` : '';

/** A locator as the script would write it. */
export function shown(parts) {
  const out = [];
  for (const p of parts) out.push(...(p.e === 'raw' ? rawShown(p.text) : [partShown(p)]));
  // The first and the last of a list have names of their own.
  return out.join('.').replaceAll('.nth(0)', '.first()').replaceAll('.nth(-1)', '.last()');
}

function rawShown(text) {
  let list;
  try { list = parse(text) } catch { return [`locator(${quote(text)})`] }
  return pieces(text).map((s, i) => list[i]?.e === 'nth' ? `nth(${list[i].n})` : list[i]?.e === 'visible' && list[i].yes ? 'visible()' : `locator(${quote(s)})`);
}

function partShown(p) {
  const exact = v => v.exact ? ', { exact: true }' : '';
  switch (p.e) {
    case 'nth': return `nth(${p.n})`;
    case 'visible': return p.yes ? 'visible()' : 'filter({ visible: false })';
    case 'frame': return 'contentFrame()';
    case 'has': return `filter({ has: ${shown(p.parts)} })`;
    case 'has-not': return `filter({ hasNot: ${shown(p.parts)} })`;
    case 'has-text': return `filter({ hasText: ${say(p.value)} })`;
    case 'has-not-text': return `filter({ hasNotText: ${say(p.value)} })`;
    case 'and': case 'or': return `${p.e}(${shown(p.parts)})`;
    case 'label': return `getByLabel(${say(p.value)}${exact(p.value)})`;
    case 'by-text': return `getByText(${say(p.value)}${exact(p.value)})`;
    case 'attr': return p.as === 'getByTestId' ? `getByTestId(${say(p.value)})` : `${p.as}(${say(p.value)}${exact(p.value)})`;
    case 'role': {
      const o = p.options, list = [];
      if (o.name) list.push(`name: ${say(o.name)}`, ...(o.name.exact ? ['exact: true'] : []));
      for (const k of ['checked', 'disabled', 'selected', 'expanded', 'hidden', 'level', 'pressed']) if (o[k] !== undefined) list.push(`${k === 'hidden' ? 'includeHidden' : k}: ${o[k]}`);
      return `getByRole(${quote(p.role)}${list.length ? ', ' + options(list) : ''})`;
    }
  }
}

/** The parts with all text parsed, cut where a frame is entered: one list for each document on the way. */
export function documents(parts) {
  const out = [[]], from = [[]];
  for (const p of parts) {
    if (p.e === 'frame') { out.push([]); from.push([]); continue }
    from.at(-1).push(p);
    if (p.e === 'raw') out.at(-1).push(...parse(p.text));
    else out.at(-1).push(p.parts ? { ...p, parts: inner(p.parts) } : p);
  }
  return out.map((list, i) => ({ parts: list, from: from[i] }));
}

function inner(parts) {
  const d = documents(parts);
  if (d.length > 1) throw new Error('Owl Headless cannot use a frame inside has, hasNot, and() or or() yet');
  return d[0].parts;
}
