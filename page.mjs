// What runs inside pages.
// All of it runs apart from the page's own scripts, which cannot see these variables.

// Comes before everything else here. Elements with a name (<form id=x>, <input name=childNodes>) show up as properties of the
// window, the document and forms, also in here. So what is kept is an own property of the window, made before the page is read,
// and `of` and `document` give only what the prototypes have.
export const WORLD = String.raw`
const of = (e, k) => Reflect.get(Object.getPrototypeOf(e), k, e);
const document = new Proxy(globalThis.document, {get: (d, k) => { const v = of(d, k); return typeof v === 'function' ? v.bind(d) : v }});
if (!Object.hasOwn(globalThis, '__owl')) {
  Object.defineProperty(globalThis, '__owl', {value: {items: [], kept: new Set(), hush: false}});
  // Before the page has any script that could keep these from being heard.
  for (const kind of ['mousedown', 'touchstart', 'click']) addEventListener(kind, e => { if (e.isTrusted) globalThis.__owl.heard?.(kind) }, {capture: true, passive: true});
}
const owl = globalThis.__owl;
`;

// Writes a page as text with numbered things to use. Follows `const FROM = <n>, PART = <n>;`.
export const READ = String.raw`
const items = owl.items = [];
// What cannot be seen is left out. \u0001 stands for the bracket of a real item until the end, so that the page cannot write one.
const bare = s => String(s ?? '').replace(/[\u0001\u00ad\u200b\u2060-\u2064\ufeff]/g, '');
const one = s => s.replace(/\s+/g, ' ').trim();
const tidy = s => one(bare(s));
const honest = s => s.replace(/\[(?=[\s\p{Cf}\p{M}\p{DI}\u2800]*\p{N})/gu, '［').replace(/\((?=[^()]{0,60}more[^()]{1,6}char|[^()]{0,20}still[^()]{1,6}load)/giu, '（').replace(/\u0001/g, '[');
const cut = (s, n) => s.length > n ? s.slice(0, n) + '…' : s;
// Lines are kept until the end, when it is known which nameless links and which pictures have a named twin.
let lines = [], line = [], only = true;
const flush = () => { if (line.some(x => typeof x !== 'string' || x.trim())) lines.push([line, only]); line = []; only = true };
const say = s => { line.push(bare(s)); if (s.trim() && s !== '- ') only = false };
// Names that stand elsewhere in the page count more than all others. What is hidden there is said too, but not what is hidden inside of it.
// The light engine (engine/page.blood) does the same.
const called = new Map();
const words = e => {
  if (e.checkVisibility()) return e.innerText ?? '';
  let s = '';
  for (const c of of(e, 'childNodes')) {
    if (c.nodeType === 3) s += c.data;
    else if (c.nodeType === 1 && !['SCRIPT', 'STYLE', 'TEMPLATE', 'svg'].includes(c.tagName) && getComputedStyle(c).display !== 'none') s += inline.has(c.tagName) ? words(c) : ' ' + words(c) + ' ';
  }
  return s;
};
const elsewhere = e => {
  const ids = e.getAttribute('aria-labelledby') ?? '', out = [];
  if (!ids || ids.length > 2400) return '';
  for (const id of ids.trim().split(/\s+/)) {
    const x = of(e, 'getRootNode').call(e).getElementById?.(id);
    if (!x) continue;
    if (!called.has(x)) called.set(x, cut(tidy(x.getAttribute('aria-label') || words(x)) || tidy(x.getAttribute('alt')), 300));
    out.push(called.get(x));
    if (out.length === 8) break;
  }
  return cut(out.filter(s => s).join(' '), 300);
};
const name = e => elsewhere(e) || tidy(e.getAttribute('aria-label') || e.innerText || e.getAttribute('alt') || e.title || e.querySelector?.('img[alt]')?.alt || e.querySelector?.('svg title')?.textContent);
const label = e => cut(elsewhere(e) || tidy(e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || e.title || e.name), 80);
const role = e => {
  const t = e.tagName, r = e.getAttribute('role');
  if (t === 'A' && e.href) return 'link';
  if (t === 'BUTTON' || t === 'SUMMARY' || (t === 'INPUT' && ['button', 'submit', 'reset', 'image'].includes(e.type))) return 'button';
  if (t === 'INPUT') return ['checkbox', 'radio', 'file'].includes(e.type) ? e.type : e.type === 'hidden' ? '' : 'field';
  if (t === 'TEXTAREA' || (e.isContentEditable && !e.parentElement?.isContentEditable)) return 'field';
  if (t === 'SELECT') return 'choice';
  return ['button', 'link', 'tab', 'menuitem', 'checkbox', 'switch', 'option'].includes(r) ? r : '';
};
const inline = new Set(['A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'CODE', 'SMALL', 'SUB', 'SUP', 'LABEL', 'BUTTON', 'INPUT', 'IMG', 'TIME', 'ABBR', 'MARK', 'S', 'U', 'KBD', 'BR', 'SELECT', 'TEXTAREA']);
const named = new Set(), pictures = new Set();
let last = '', mute = false;
const item = (n, r) => {
  const href = r === 'link' && n.href || '';
  let s = '';
  if (r === 'link') {
    const text = name(n);
    if (href.startsWith(location.href.split('#')[0] + '#')) {
      // Notes in brackets lead to the foot of the same page, and from there others lead back.
      if (/^\[.{1,8}\]$/.test(text)) { say(' ^' + text.slice(1, -1) + ' '); return }
      if (!text && n.hash.length > 1 || n.getAttribute('role') === 'doc-backlink' || /#(cite_ref|fnref)/.test(href)) return;
    }
    // A picture and a title often lead to the same place, one after the other.
    const same = href + '\n' + text;
    if (href && same === last) return;
    last = same;
    if (text) { named.add(href); named.add(text) }
    const id = items.push(n) - 1;
    if (text) line.push(' \u0001' + id + ' ' + cut(text, 300) + '] ');
    else line.push({href, text: ' \u0001' + id + ' ' + cut((n.host && n.host !== location.host ? n.host + '/' : '') + ((n.pathname ?? '').split('/').filter(x => x).pop() ?? ''), 60) + '] '});
    return;
  }
  const id = items.push(n) - 1;
  if (r === 'field') {
    const l = label(n), v = n.type === 'password' ? (n.value ? '***' : '') : cut(n.value ?? n.innerText ?? '', 200);
    s = (l ? ' "' + l + '"' : '') + (v ? ' = "' + v + '"' : '');
  } else if (r === 'choice') s = ' "' + label(n) + '" = "' + tidy(n.selectedOptions[0]?.text) + '" of ' + [...n.options].slice(0, 20).map(o => tidy(o.text)).join(' | ') + (n.options.length > 20 ? ' and ' + (n.options.length - 20) + ' more' : '');
  else if (r === 'checkbox' || r === 'radio' || r === 'switch') s = ' "' + (elsewhere(n) || tidy(n.labels?.[0]?.innerText) || name(n)) + '"' + ((n.checked ?? n.getAttribute('aria-checked') === 'true') ? ' on' : ' off');
  else { const text = cut(name(n) || tidy(n.value), 300); if (text) s = ' "' + text + '"' }
  if (n.disabled) s += ' disabled';
  line.push(' \u0001' + id + ' ' + r + bare(s) + '] ');
};
const walk = n => {
  if (n.nodeType === 3) { if (!mute && n.data) say(n.data); return }
  if (n instanceof HTMLFormElement) {
    if (!of(n, 'checkVisibility').call(n, {visibilityProperty: true}) && getComputedStyle(n).display !== 'contents') return;
    flush();
    for (const c of of(n, 'childNodes')) walk(c);
    flush();
    return;
  }
  if (n.nodeType !== 1) return;
  const t = n.tagName;
  if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'svg'].includes(t)) return;
  if (t === 'BR') { flush(); return }
  // Fields for files are often hidden behind a button of the page. They can be given files all the same.
  if (t === 'INPUT' && n.type === 'file' && !n.disabled) { item(n, 'file'); return }
  if (n.checkVisibility && !n.checkVisibility({visibilityProperty: true}) && getComputedStyle(n).display !== 'contents') return;
  const r = role(n);
  if (r) { item(n, r); return }
  const block = !inline.has(t);
  if (block) flush();
  if (/^H[1-6]$/.test(t)) say('#'.repeat(+t[1]) + ' ');
  if (t === 'LI') say('- ');
  // The item itself says what its label says.
  const was = mute;
  if (t === 'LABEL' && n.control && role(n.control) && n.control.checkVisibility() && n.control.labels[0] === n && (['checkbox', 'radio'].includes(n.control.type) || label(n.control) === tidy(n.innerText))) mute = true;
  if (t === 'IMG') { const a = tidy(n.alt); if (a && !pictures.has(a)) { pictures.add(a); only = false; line.push({alt: a, text: ' (picture: ' + cut(a, 160) + ') '}) } }
  else if (t === 'CANVAS') say(' (canvas ' + n.width + 'x' + n.height + ': take a screenshot to see it) ');
  else if (t === 'VIDEO') say(' (video) ');
  else if (t === 'IFRAME') { if (n.clientWidth > 1 && n.clientHeight > 1) say(' (frame: ' + tidy(cut(n.title, 80) + ' ' + cut(n.src, 200)) + ') ') }
  else for (const c of (n.shadowRoot ?? n).childNodes) walk(c);
  if (t === 'SLOT') for (const c of n.assignedNodes()) walk(c);
  mute = was;
  if (t === 'TD' || t === 'TH') say(' | '); else if (block) flush();
};
if (document.body) walk(document.body);
flush();
let out = '', list = false;
for (const [parts, items] of lines) {
  let s = one(parts.map(x => typeof x === 'string' ? x : named.has(x.href ?? x.alt) ? '' : x.text).join('')).replace(/( \|)+$/, '').replace(/\] (?=[.,;:!?)])/g, ']');
  s = honest(s);
  if (!s || /^[-|#\s]*$/.test(s)) continue;
  // Entries that are only links or buttons share a line.
  if (items) { s = s.replace(/^- /, ''); out += (list ? s.length > 60 ? '\n' : ' ' : '') + s; list = true; continue }
  if (list) out += '\n';
  list = false;
  out += s + '\n';
}
if (list) out += '\n';
const end = FROM + PART;
return honest(cut(tidy(document.title), 200)) + '\n' + cut(honest(location.href), 2000) + (document.readyState === 'complete' ? '' : '\n(still loading: read again for the rest)') + '\n\n' + out.slice(FROM, end) + (out.length > end ? '\n(' + (out.length - end) + ' more characters: read again with from ' + end + ')' : '');
`;

// Follows `const N = <n>;`. Gives the point to click, or says why there is none.
export const AIM = String.raw`
const e = owl.items[N];
if (!e?.isConnected) return 'gone';
e.scrollIntoView({block: 'center', behavior: 'instant'});
if (e.tagName === 'A' && /^(?!https?:|javascript:|blob:|data:)/.test(e.href)) return 'program ' + e.href.slice(0, 200);
if (e.tagName === 'SELECT') return 'this is a choice: use type with the name of one';
const inside = h => { for (; h; h = of(h, 'parentNode') ?? of(h, 'host')) if (h === e || of(h, 'control') === e) return true; return false };
const at = (x, y) => { let h = document.elementFromPoint(x, y); for (let k; h && of(h, 'shadowRoot') && (k = of(h, 'shadowRoot').elementFromPoint(x, y)) && k !== h;) h = k; return h };
owl.pressed = new Promise(down => { owl.clicked = new Promise(click => { owl.heard = kind => (kind === 'click' ? click : down)(true) }) });
// Pickers of dates and colours would open a window of their own.
if (!['date', 'time', 'datetime-local', 'month', 'week', 'color'].includes(e.type))
  for (const r of [...e.getClientRects()].slice(0, 5)) for (const [a, b] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]]) {
    const x = Math.round(r.x + r.width * a), y = Math.round(r.y + r.height * b);
    if (r.width && r.height && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && inside(at(x, y))) return x + ' ' + y;
  }
// Something lies over it.
return 'covered';
`;

/** Answer when the button went down in this page, and not in a frame or another page, and when the click has arrived. */
export const PRESSED = 'return owl.pressed', CLICKED = 'return owl.clicked';

// Clicks by script, for what no real click can reach. Follows `const N = <n>;`.
export const POKE = String.raw`
const e = owl.items[N];
if (!e?.isConnected) return 'ok';
const r = e.getBoundingClientRect(), at = {bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2};
for (const [kind, Of] of [['pointerdown', PointerEvent], ['mousedown', MouseEvent], ['pointerup', PointerEvent], ['mouseup', MouseEvent]]) e.dispatchEvent(new Of(kind, at));
e.focus?.();
e.click();
return 'ok';
`;

// Whether the page has given the keyboard to a frame. What is typed for the page would go there.
const AWAY = String.raw`(() => { let a = document.activeElement; for (let s; a && (s = of(a, 'shadowRoot')?.activeElement);) a = s; return /^(I?FRAME|OBJECT|EMBED|FENCEDFRAME)$/.test(a?.tagName) })()`;

// Follows `const N = <n>, TEXT = <string>, LAST = <string>;`. Writes all but the last character, which is
// left for a real key (`key`), or everything (`ok`).
export const TYPE = String.raw`
const e = owl.items[N];
if (!e?.isConnected) return 'gone';
// Files are given by files.mjs, also through a button that asks for one.
if (e.type === 'file') { owl.kept.add(e); return 'file' }
if (!e.isContentEditable && (['A', 'BUTTON', 'SUMMARY'].includes(e.tagName) || ['button', 'submit', 'image', 'reset'].includes(e.type) || !('value' in e))) return 'file';
owl.kept.add(e);
e.scrollIntoView({block: 'center', behavior: 'instant'});
e.focus();
const told = () => { e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})) };
if (e.tagName === 'SELECT') {
  const i = [...e.options].findIndex(o => o.text.trim() === TEXT || o.value === TEXT);
  if (i < 0) return 'no such choice';
  e.selectedIndex = i;
  told();
  return 'ok';
}
const rich = e.isContentEditable;
if (!rich && !('value' in e)) return 'not a field';
if (!rich && (e.readOnly || e.disabled)) return 'this field cannot be changed';
if (!rich && ['date', 'time', 'datetime-local', 'month', 'week', 'color', 'range'].includes(e.type)) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, TEXT);
  told();
  return 'ok';
}
if (rich) getSelection().selectAllChildren(e); else e.select();
const head = LAST ? TEXT.slice(0, -LAST.length) : TEXT;
if (head) document.execCommand('insertText', false, head); else document.execCommand('delete');
owl.typed = new Promise(r => addEventListener('keyup', x => { if (x.isTrusted) r(true) }, {capture: true, once: true}));
return ${AWAY} ? 'away' : LAST ? 'key' : 'ok';
`;

// Follows the same. Makes sure that the text is there after the key.
export const TYPED = String.raw`
if (!owl.typed) return 'ok';
const real = await Promise.race([owl.typed, new Promise(r => setTimeout(r, 1000, false))]);
const e = owl.items[N];
if (!e?.isConnected) return 'ok';
if (!real) document.execCommand('insertText', false, LAST);
if (!e.isContentEditable && !e.value && TEXT) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, TEXT);
  e.dispatchEvent(new Event('input', {bubbles: true}));
}
e.dispatchEvent(new Event('change', {bubbles: true}));
return ${AWAY} ? 'away' : 'ok';
`;

/** What a script can still do once its page is complete: nothing by itself (`still`), only what an answer from the network leads to (`net`),
 *  or something later that nobody can see from outside (`late`), such as a timer. Whatever is not surely one of the first two is `late`. */
export function kindOf(code) {
  // Timers, other threads, watchers, devices, and code that is not here: names put together, or made from text.
  if (/set(Timeout|Interval|Immediate)|requestIdleCallback|requestAnimationFrame|requestVideoFrame|scheduler|postTask|Worker|Worklet|WebSocket|WebTransport|EventSource|\bRTC|Observer|Channel|postMessage|indexedDB|\bcaches\b|cookieStore|crypto|WebAssembly|FileReader|FontFace|\.fonts|navigator|whenDefined|createImageBitmap|\.decode|\.play\b|\.animate|startViewTransition|AudioContext|MediaSource|speechSynthesis|geolocation|atob|\beval\b|\bFunction\b|\bimport\s*[(.]|createElement\s*\(\s*(?!['"`](?!script|iframe|link|img|video|audio)\w+['"`])|\b(window|globalThis|self|top|parent|frames|document)\s*(\?\.)?\[|\bReflect\b|\bwith\s*\(|\\u|\\x/.test(code)) return 'late';
  // Events that do not come from a person, or whose name is not written there.
  const person = /^(click|dblclick|auxclick|contextmenu|input|beforeinput|change|submit|reset|invalid|select|search|key\w+|mouse\w+|pointer(?!lock)\w+|touch\w+|focus|focusin|focusout|blur|scroll|scrollend|wheel|drag\w*|drop|copy|cut|paste|resize|hashchange|popstate|beforeunload|unload|pagehide|domcontentloaded|load|error|toggle|close|cancel)$/i;
  for (const m of code.matchAll(/addEventListener\s*(\?\.)?\(\s*(?:['"`](\w+)['"`])?/g)) if (!person.test(m[2] ?? '')) return 'late';
  for (const m of code.matchAll(/\.\s*on(\w+)\s*=(?!=)/g)) if (!person.test(m[1])) return 'late';
  return /fetch|XMLHttpRequest|Promise|async|await|\bthen\b|sendBeacon|queueMicrotask|\.src\b|insertAdjacentHTML|innerHTML|setHTML|srcdoc|location|history|document\.write|\.reload/i.test(code) ? 'net' : 'still';
}

// Waits until a page is there and tells what its scripts can still do. From now on `owl.watch` knows when it last changed.
// `kind`: see kindOf, for what stands in the page itself. `from`: the scripts that stand elsewhere.
export const SOON = String.raw`
owl.watch?.off();
const w = owl.watch = {begun: performance.now(), last: performance.now(), changes: 0};
const moved = l => { w.last = performance.now(); w.changes += l.length ?? 1 };
const o = new MutationObserver(moved);
const loaded = () => moved([]);
o.observe(globalThis.document, {subtree: true, childList: true, characterData: true, attributeFilter: ['class', 'hidden']});
addEventListener('load', loaded, {once: true});
w.off = () => { o.disconnect(); removeEventListener('load', loaded) };
if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r, {once: true}));
// All waits count from here: a page can take long to arrive.
w.begun = w.last = performance.now();
const kindOf = ${kindOf};
const look = () => {
  // Another page may write into a window that it has opened.
  if (location.protocol === 'about:' || globalThis.opener || /^(just a moment|checking your browser)/i.test(document.title)) return {kind: 'late'};
  let code = (owl.lost ?? '').trim();
  const from = [];
  for (const e of document.scripts) {
    if (!/^$|^module$|(java|ecma)script/i.test((e.getAttribute('type') ?? '').trim())) { if (/importmap|speculation/i.test(e.type)) return {kind: 'late'}; continue }
    if (e.src) from.push(e.src); else if (e.hasAttribute('src') || code.length > 200000) return {kind: 'late'}; else code += '\n' + e.textContent;
  }
  const on = document.evaluate('//@*[starts-with(name(), "on")]', globalThis.document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE);
  for (let i = 0; i < on.snapshotLength; i++) { code += '\n' + on.snapshotItem(i).value; if (code.length > 400000) return {kind: 'late'} }
  // A page that leads on by itself, scripts in frames of the same website and scripts in the shadow of an element.
  for (const m of document.querySelectorAll('meta[http-equiv=refresh i]')) if (!(parseFloat(m.content) > 5)) return {kind: 'late', leads: Math.max(0, parseFloat(m.content) || 0) * 1000};
  for (const f of document.querySelectorAll('iframe, frame, object, embed, portal, fencedframe')) if (f.tagName !== 'IFRAME' || f.contentDocument) return {kind: 'late'};
  for (const e of document.querySelectorAll('*')) if (of(e, 'shadowRoot')?.querySelector('script')) return {kind: 'late'};
  // Style sheets can show something later too.
  for (const a of document.getAnimations()) if (a.playState === 'running' && a.effect?.getKeyframes().some(k => 'visibility' in k || 'display' in k || 'contentVisibility' in k)) return {kind: 'late'};
  return {kind: code ? kindOf(code) : 'still', from};
};
let r = look();
if (r.kind !== 'late' && document.readyState !== 'complete') {
  await Promise.race([new Promise(r => addEventListener('load', r, {once: true})), new Promise(r => setTimeout(r, 1000))]);
  r = document.readyState === 'complete' ? look() : {kind: 'late'};
}
return r;
`;

// Gives how long a page has been as it is, in milliseconds, after it has had the time for two pictures. What waits for that is done then, too.
export const HELD = String.raw`
const two = new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
await Promise.race([two, new Promise(r => setTimeout(r, 100))]);
await new Promise(r => setTimeout(r));
return owl.watch ? {ms: performance.now() - owl.watch.last, changes: owl.watch.changes} : {ms: 0, changes: -1};
`;

// Answers when a page has its text and has stopped changing, or changes for ever. Comes after SOON. `owl.busy`: scripts, style sheets or
// other answers for the page are on their way.
export const QUIET = String.raw`
await new Promise(done => {
  // Pages often build themselves just after loading. One that never finishes loading is read once it
  // has been still for a second, one with almost no text but many scripts gets longer, and an
  // empty one is most likely about to be replaced.
  const w = owl.watch, begun = w.begun, load = performance.getEntriesByType('navigation')[0]?.loadEventEnd || begun;
  let size = -1, since = performance.now(), slow = 1, thin = false;
  // What stands in the shadow of elements is not in the text of the page.
  const inner = () => { let n = 0; for (const e of document.querySelectorAll('*')) n += of(e, 'shadowRoot')?.textContent.trim().length ?? 0; return n };
  const need = () => {
    const now = performance.now(), whole = document.readyState === 'complete', seen = document.body?.innerText.trim().length ?? 0, text = seen < 200 ? seen + inner() : seen;
    if (text !== size) { size = text; since = now }
    if (!whole) return 1000;
    // Players and animations never hold still, but their text does. Sooner when there is much text and nothing is on its way.
    if (text >= 200 && now - since > (text >= 1000 && !owl.busy && now - load > 400 * slow ? 1000 : 1500) * slow) return 0;
    if (!text && !document.querySelector('canvas, video, img, input, button')) return 4900;
    thin = text < 200 && document.scripts.length > 5;
    if (thin) return 3000;
    // Much text that is there but hidden is often shown a moment later.
    let all = document.body.textContent.length;
    for (const e of document.body.querySelectorAll('script, style, noscript')) all -= e.textContent.length;
    return all > text * 1.5 + 2000 ? 1500 : 500;
  };
  // On a busy Mac everything takes longer, also the timers here: waits grow with their delay.
  const later = ms => { const at = performance.now(); setTimeout(() => { slow = Math.min(Math.max(1, slow * .7, (performance.now() - at) / ms), 4); check() }, ms) };
  const check = () => {
    const more = need() * slow - (performance.now() - w.last);
    if (more <= 0 || performance.now() - begun > (thin ? 10000 : 5000)) done(); else later(Math.min(Math.max(more, 50), 300));
  };
  later(Math.max(50, 300 - (performance.now() - begun)));
});
// Some sites first show a page that checks the browser and then goes on by itself.
if (/^(just a moment|checking your browser)/i.test(document.title)) return 'checking';
owl.watch.off();
return 'quiet';
`;

/** What frames may show: no other programs. */
export const FRAMES = 'frame-src http: https: data: blob: about:';
// Runs in every document before its own scripts, also in frames.
export const OUT = String.raw`
// Chrome looks at this before a frame leaves for another program, whoever sends it there. It counts for frames whose own scripts cannot be watched,
// as they belong to no website or are still empty. A new document is empty here: it gets a head for a moment, and the policy stays when that is gone.
{
  const d = globalThis.document, m = d.createElementNS('http://www.w3.org/1999/xhtml', 'meta');
  m.httpEquiv = 'Content-Security-Policy';
  m.content = '${FRAMES}';
  if (d.head) { d.head.prepend(m); m.remove() } else if (!d.documentElement) {
    const [html, head] = ['html', 'head'].map(x => d.createElementNS('http://www.w3.org/1999/xhtml', x));
    head.append(m);
    html.append(head);
    d.append(html);
    html.remove();
  }
}
// Links to other programs (mailto: and the like) could open a window on this computer.
const other = url => { try { return !/^(https?|javascript|blob|data|about):$/.test(new URL(url, location.href).protocol) } catch { return false } };
addEventListener('click', e => { const a = e.composedPath().find(x => x.tagName === 'A' || x.tagName === 'AREA'); if (a?.href && other(a.href)) e.preventDefault() }, true);
globalThis.navigation?.addEventListener('navigate', e => { if (e.cancelable && other(e.destination.url)) e.preventDefault() });
`;

// Runs in every page itself before its own scripts.
export const EARLY = String.raw`
// Fields a person or an agent has written in. A page with such text is not closed to save memory.
addEventListener('input', e => { if (e.isTrusted) owl.kept.add(e.composedPath()[0]) }, true);
// A script that takes itself out of the page can still have begun something. What it says is kept until the page is complete. Brave puts empty
// ones in and out by itself.
owl.lost = '';
{
  const gone = n => { if (n.nodeName === 'SCRIPT') owl.lost += n.textContent + '\n'; else for (const e of n.querySelectorAll?.('script') ?? []) owl.lost += e.textContent + '\n' };
  const o = new MutationObserver(l => { for (const m of l) if (owl.lost.length < 200000) for (const n of m.removedNodes) gone(n) });
  o.observe(globalThis.document, {childList: true, subtree: true});
  addEventListener('load', () => setTimeout(() => o.disconnect()), {once: true});
}
// Puts the mouse back in the middle without the page taking it for a movement.
for (const kind of ['mousemove', 'pointermove', 'pointerrawupdate']) addEventListener(kind, e => { if (owl.hush) e.stopImmediatePropagation() }, true);
${OUT}`;

// Says why a page should stay open, or nothing.
export const KEEP = String.raw`
for (const e of owl.kept) if (e.isConnected && (e.isContentEditable ? e.innerText.trim() : e.type === 'checkbox' || e.type === 'radio' ? e.checked !== e.defaultChecked : e.value)) return 'typed text';
for (const c of document.querySelectorAll('canvas')) if (c.width * c.height >= 250000) return 'a large canvas';
return '';
`;

// What comes back with a page that was closed: the storage of its tab, and how far it was scrolled.
export const SAVE = String.raw`
let store = '{}';
try { store = JSON.stringify({...sessionStorage}) } catch {}
return JSON.stringify({origin: location.origin, store: store.length < 1e6 ? store : '{}', x: scrollX, y: scrollY});
`;
// Follows `const SAVED = <what SAVE gave>;`.
export const RESTORE = String.raw`
if (self === top && location.origin === SAVED.origin) try { for (const [k, v] of Object.entries(JSON.parse(SAVED.store))) sessionStorage.setItem(k, v) } catch {}
`;
