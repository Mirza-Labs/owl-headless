// What runs inside pages.
// All of it runs apart from the page's own scripts, which cannot see these variables.

// Comes before everything else here. Elements with a name (<form id=x>, <input name=childNodes>) show up as properties of the
// window, the document and forms, also in here. So what is kept is an own property of the window, made before the page is read,
// and `of` and `document` give only what the prototypes have.
export const WORLD = String.raw`
const of = (e, k) => Reflect.get(Object.getPrototypeOf(e), k, e);
const document = new Proxy(globalThis.document, {get: (d, k) => { const v = of(d, k); return typeof v === 'function' ? v.bind(d) : v }});
if (!Object.hasOwn(globalThis, '__owl')) Object.defineProperty(globalThis, '__owl', {value: {items: [], kept: new Set(), hush: false}});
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
const name = e => tidy(e.getAttribute('aria-label') || e.innerText || e.getAttribute('alt') || e.title || e.querySelector?.('img[alt]')?.alt || e.querySelector?.('svg title')?.textContent);
const label = e => cut(tidy(e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || e.title || e.name), 80);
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
  else if (r === 'checkbox' || r === 'radio' || r === 'switch') s = ' "' + (tidy(n.labels?.[0]?.innerText) || name(n)) + '"' + ((n.checked ?? n.getAttribute('aria-checked') === 'true') ? ' on' : ' off');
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
return honest(cut(tidy(document.title), 200)) + '\n' + cut(location.href, 2000) + (document.readyState === 'complete' ? '' : '\n(still loading: read again for the rest)') + '\n\n' + out.slice(FROM, end) + (out.length > end ? '\n(' + (out.length - end) + ' more characters: read again with from ' + end + ')' : '');
`;

// Follows `const N = <n>;`. Gives the point to click, or says why there is none.
export const AIM = String.raw`
const e = owl.items[N];
if (!e?.isConnected) return 'gone';
e.scrollIntoView({block: 'center', behavior: 'instant'});
if (e.tagName === 'A' && /^(?!https?:|javascript:|blob:|data:)/.test(e.href)) return 'this link opens another program, which this browser cannot do: ' + e.href.slice(0, 200);
if (e.tagName === 'SELECT') return 'this is a choice: use type with the name of one';
const inside = h => { for (; h; h = of(h, 'parentNode') ?? of(h, 'host')) if (h === e || of(h, 'control') === e) return true; return false };
const at = (x, y) => { let h = document.elementFromPoint(x, y); for (let k; h && of(h, 'shadowRoot') && (k = of(h, 'shadowRoot').elementFromPoint(x, y)) && k !== h;) h = k; return h };
owl.got = '';
owl.clicked = new Promise(done => {
  addEventListener('mousedown', x => { if (x.isTrusted) owl.got = 'down' }, {capture: true, once: true});
  addEventListener('click', x => { if (x.isTrusted) { owl.got = 'click'; done() } }, {capture: true, once: true});
});
// Pickers of dates and colours would open a window of their own.
if (!['date', 'time', 'datetime-local', 'month', 'week', 'color'].includes(e.type))
  for (const r of [...e.getClientRects()].slice(0, 5)) for (const [a, b] of [[.5, .5], [.2, .5], [.8, .5], [.5, .2], [.5, .8]]) {
    const x = Math.round(r.x + r.width * a), y = Math.round(r.y + r.height * b);
    if (r.width && r.height && x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && inside(at(x, y))) return x + ' ' + y;
  }
// Something lies over it.
return 'covered';
`;

// Waits until a click has arrived. `left` is a new document.
export const LANDED = String.raw`
if (!owl.clicked) return 'left';
await Promise.race([owl.clicked, new Promise(r => setTimeout(r, 1000))]);
return owl.got || 'missed';
`;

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

// Follows `const N = <n>, TEXT = <string>, LAST = <string>;`. Writes all but the last character, which is
// left for a real key (`key`), or everything (`ok`).
export const TYPE = String.raw`
const e = owl.items[N];
if (!e?.isConnected) return 'gone';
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
return LAST ? 'key' : 'ok';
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
return 'ok';
`;

// Answers when a page has its text and has stopped changing, or changes for ever.
export const QUIET = String.raw`
if (document.readyState === 'loading') await new Promise(r => addEventListener('DOMContentLoaded', r, {once: true}));
await new Promise(done => {
  // Pages often build themselves just after loading. One that never finishes loading is read once it
  // has been still for a second, one with almost no text but many scripts gets longer, and an
  // empty one is most likely about to be replaced.
  let last = performance.now(), size = -1, since = last, slow = 1, thin = false;
  const begun = last;
  const moved = () => { last = performance.now() };
  const need = () => {
    if (document.readyState !== 'complete') return 1000;
    const text = document.body?.innerText.trim().length ?? 0;
    // Players and animations never hold still, but their text does.
    if (text !== size) { size = text; since = performance.now() } else if (text >= 200 && performance.now() - since > 1500 * slow) return 0;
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
    const now = performance.now(), more = need() * slow - (now - last);
    if (more <= 0 || now - begun > (thin ? 10000 : 5000)) done(); else later(Math.min(Math.max(more, 50), 300));
  };
  later(300);
  addEventListener('load', moved, {once: true});
  new MutationObserver(moved).observe(globalThis.document, {subtree: true, childList: true, characterData: true, attributeFilter: ['class', 'hidden']});
});
// Some sites first show a page that checks the browser and then goes on by itself.
if (/^(just a moment|checking your browser)/i.test(document.title)) return 'checking';
return 'quiet';
`;

// Runs in every document before its own scripts.
export const EARLY = String.raw`
// Fields a person or an agent has written in. A page with such text is not closed to save memory.
addEventListener('input', e => { if (e.isTrusted) owl.kept.add(e.composedPath()[0]) }, true);
// Puts the mouse back in the middle without the page taking it for a movement.
for (const kind of ['mousemove', 'pointermove', 'pointerrawupdate']) addEventListener(kind, e => { if (owl.hush) e.stopImmediatePropagation() }, true);
// Links to other programs (mailto: and the like) could open a window on this computer.
const other = url => { try { return !/^(https?|javascript|blob|data|about):$/.test(new URL(url, location.href).protocol) } catch { return false } };
addEventListener('click', e => { const a = e.composedPath().find(x => x.tagName === 'A' || x.tagName === 'AREA'); if (a?.href && other(a.href)) e.preventDefault() }, true);
globalThis.navigation?.addEventListener('navigate', e => { if (e.cancelable && other(e.destination.url)) e.preventDefault() });
`;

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
