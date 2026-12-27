// What runs inside pages for pictures. Like all scripts of page.mjs it runs apart from the page's own, and none of it changes the page,
// except that long pages are scrolled and put back.
import { READ } from './page.mjs';

// Shared by the scripts that scroll. `stuck`: stays in the window when the page is scrolled.
const TOOLS = String.raw`
const rest = ms => new Promise(r => setTimeout(r, ms));
const frames = () => Promise.race([new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))), rest(250)]);
const up = e => of(e, 'parentElement') ?? of(of(e, 'getRootNode').call(e), 'host') ?? null;
// A form can have fields that are called like its own properties, so it is no good to ask.
const odd = e => e instanceof HTMLFormElement;
const stuck = e => { for (; e && e.nodeType === 1; e = up(e)) if (/fixed|sticky/.test(getComputedStyle(e).position)) return true; return false };
// Pictures get up to three seconds, and movements that end up to one: many things fade in when they are first seen.
const loaded = async (top, bottom) => {
  const late = [...document.images].filter(e => { const r = e.getBoundingClientRect(); return !e.complete && r.bottom + scrollY > top && r.top + scrollY < bottom });
  await Promise.race([Promise.all([document.fonts.ready, ...late.map(e => e.decode().catch(() => {}))]), rest(3000)]);
  const ends = document.getAnimations().filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime));
  if (ends.length) await Promise.race([Promise.allSettled(ends.map(a => a.finished)), rest(1000)]);
};
const note = more => { owl.was ??= {x: scrollX, y: scrollY, boxes: []}; for (const e of more ?? []) owl.was.boxes.push([e, e.scrollLeft, e.scrollTop]) };
`;

// How long a page is, and whether its parts can be taken without scrolling. A large drawing that stays in the window is different at every place.
export const PLAN = TOOLS + String.raw`
owl.was = undefined;
const root = document.scrollingElement ?? document.documentElement, high = Math.max(root.scrollHeight, innerHeight), room = innerWidth * innerHeight;
note();
owl.box = undefined;
const wide = root.scrollWidth > innerWidth * 1.3 ? innerWidth : Math.max(root.scrollWidth, innerWidth), out = {wide, high, wider: root.scrollWidth > wide ? root.scrollWidth : 0, each: {total: high, see: innerHeight}};
if (high - innerHeight < 2) {
  // Many programs in pages keep the page still and scroll a box in it.
  let best = room * .4;
  for (const e of document.querySelectorAll('*')) {
    const size = e.clientWidth * e.clientHeight;
    if (size > best && !odd(e) && e.scrollHeight > e.clientHeight * 1.1 && /auto|scroll/.test(getComputedStyle(e).overflowY) && e.checkVisibility({visibilityProperty: true})) { best = size; owl.box = e }
  }
  if (!owl.box) { out.short = !out.wider && wide <= innerWidth; return out }
  note([owl.box]);
  out.screens = {total: owl.box.scrollHeight, see: owl.box.clientHeight};
} else for (const e of document.querySelectorAll('canvas, video')) {
  const r = e.getBoundingClientRect();
  if (r.width * r.height > room * .4 && stuck(e)) out.screens = out.each;
}
return out;
`;

// Follows `const TOP = <n>, HIGH = <n>;`. Goes along a part of the page as a person would, so that everything in it loads, and then to the top, where
// headers that follow the window are in their own place. When the call was stopped the page is back already, and it must stay there.
// `built`: what was seen on the way is not there any more, as the page only holds what is looked at.
export const WALK = TOOLS + String.raw`
const seen = [], end = TOP + HIGH;
for (let y = TOP; y < end; y += innerHeight) {
  scrollTo({left: 0, top: y, behavior: 'instant'});
  await frames();
  await rest(30);
  if (!owl.was) return;
  for (const k of [.3, .7]) {
    const e = document.elementsFromPoint(innerWidth / 2, innerHeight * k).find(e => !odd(e) && !stuck(e));
    if (e && e !== document.body && e !== document.documentElement) seen.push([e, e.getBoundingClientRect().top + scrollY, e.textContent.slice(0, 80)]);
  }
}
await loaded(TOP, end);
if (!owl.was) return;
scrollTo({left: 0, top: 0, behavior: 'instant'});
await frames();
const gone = seen.filter(([e, y, text]) => !e.isConnected || !e.checkVisibility() || e.textContent.slice(0, 80) !== text || Math.abs(e.getBoundingClientRect().top + scrollY - y) > innerHeight / 2);
return {built: seen.length > 0 && gone.length * 2 >= seen.length, high: Math.max((document.scrollingElement ?? document.documentElement).scrollHeight, innerHeight)};
`;

// Follows `const Y = <n>;`. Scrolls the page, or the box in it, and gives how far that went.
export const SCROLLED = TOOLS + String.raw`
if (owl.box) owl.box.scrollTo({top: Y, behavior: 'instant'}); else scrollTo({left: 0, top: Y, behavior: 'instant'});
await frames();
// Scenes often follow the scrolling a little later.
await rest(document.querySelector('canvas') ? 400 : 60);
await loaded(scrollY, scrollY + innerHeight);
await frames();
return Math.round(owl.box ? owl.box.scrollTop : scrollY);
`;

export const PUTBACK = String.raw`
const was = owl.was;
owl.was = owl.box = undefined;
if (!was) return;
for (const [e, x, y] of was.boxes) e.scrollTo({left: x, top: y, behavior: 'instant'});
if (scrollX !== was.x || scrollY !== was.y) scrollTo({left: was.x, top: was.y, behavior: 'instant'});
`;

// Follows `const N = <n>;`. The place of an item in points of the whole page. It is scrolled to only if it cannot be seen whole.
export const ITEM = TOOLS + String.raw`
owl.was = undefined;
let e = owl.items[N];
if (!e?.isConnected) return 'gone';
const rect = () => e.getBoundingClientRect();
// Pretty boxes to tick are often drawn beside the real one.
if (rect().width * rect().height < 16 && e.labels?.[0]) e = e.labels[0];
const boxes = [];
for (let p = up(e); p; p = up(p)) if (p.scrollHeight > p.clientHeight || p.scrollWidth > p.clientWidth) boxes.push(p);
note(boxes);
const inside = r => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth;
const seen = () => new Promise(done => { const o = new IntersectionObserver(l => { o.disconnect(); done(l[0].intersectionRatio > .99) }); o.observe(e) });
if (!inside(rect()) || !await Promise.race([seen(), rest(500)])) { e.scrollIntoView({block: 'center', inline: 'center', behavior: 'instant'}); await frames() }
let r = rect();
await loaded(r.top + scrollY, r.bottom + scrollY);
r = rect();
if (r.width < 1 || r.height < 1) return 'unseen';
const v = visualViewport, fits = r.height <= innerHeight && r.width <= innerWidth, x = Math.max(0, Math.floor(r.left + scrollX - 4)), y = Math.max(0, Math.floor(r.top + scrollY - 4));
let right = Math.ceil(r.right + scrollX + 4), bottom = Math.ceil(r.bottom + scrollY + 4);
if (fits) { right = Math.min(right, scrollX + innerWidth); bottom = Math.min(bottom, scrollY + innerHeight) }
return {x, y, width: right - x, height: bottom - y, fits, zoom: v.scale};
`;

// Follows `const KNOWN = <whether the agent has the numbers>;`. Reads the page again for items that have come since, and leaves the old numbers as they are.
// `owl.shown` are those that the text names: some, such as the second link to the same place, are left out there.
export const NUMBERS = String.raw`
const old = KNOWN ? owl.items : [];
const text = await (async () => { const FROM = 0, PART = 1e9; ${READ} })();
const now = owl.items, had = new Set(old), more = [];
const shown = new Set();
for (const m of text.matchAll(/\[(\d+) /g)) { const e = now[m[1]]; if (e) { shown.add(e); if (!had.has(e)) more.push(e) } }
owl.items = [...old, ...more];
owl.shown = owl.items.map((e, i) => [i, e]).filter(([, e]) => shown.has(e));
return {had: old.length, has: owl.items.length, first: old.length};
`;

// Follows `const BEYOND = <whether the picture goes beyond the window>;`. Gives [number, box, first line of the item], boxes in points of the whole page.
export const BOXES = String.raw`
const small = r => r.width * r.height < 16;
const all = new Map();
for (const [n, e] of owl.shown ?? []) if (e.isConnected) { const l = small(e.getBoundingClientRect()) && e.labels?.[0]; all.set(l || e, n) }
if (!all.size) return [];
// Chrome knows best what is left of an item in boxes that scroll, are turned or cut.
const seen = await new Promise(done => {
  const o = new IntersectionObserver(l => { o.disconnect(); done(l) }, BEYOND ? {rootMargin: '1000000px'} : {});
  for (const e of all.keys()) o.observe(e);
});
const at = (x, y) => { let h = document.elementFromPoint(x, y); for (let k; h && of(h, 'shadowRoot') && (k = of(h, 'shadowRoot').elementFromPoint(x, y)) && k !== h;) h = k; return h };
const under = (h, e) => { for (; h; h = of(h, 'parentNode') ?? of(h, 'host')) if (h === e || of(h, 'control') === e) return true; return false };
const out = [];
for (const {target: e, intersectionRect: r} of seen) {
  if (r.width < 1 || r.height < 1) continue;
  let first = r;
  for (const c of e.getClientRects()) {
    const x = Math.max(c.left, r.left), y = Math.max(c.top, r.top), w = Math.min(c.right, r.right) - x, h = Math.min(c.bottom, r.bottom) - y;
    if (w >= 1 && h >= 1) { first = {x, y, width: w, height: h}; break }
  }
  // What lies under something else is not in the picture. That can only be asked where the window is.
  if (!BEYOND && ![[.5, .5], [.1, .5], [.9, .5], [.5, .1], [.5, .9]].some(([a, b]) => under(at(first.x + first.width * a, first.y + first.height * b), e))) continue;
  out.push([all.get(e), r.x + scrollX, r.y + scrollY, r.width, r.height, first.x + scrollX, first.y + scrollY, first.width, first.height]);
}
return out;
`;

// Where the caret may be, in points of the whole page.
export const CARET = String.raw`
let e = document.activeElement;
while (e && of(e, 'shadowRoot')?.activeElement) e = of(e, 'shadowRoot').activeElement;
if (!e || !(e.isContentEditable || /^(INPUT|TEXTAREA)$/.test(e.tagName))) return;
const r = e.getBoundingClientRect();
return [r.x + scrollX, r.y + scrollY, r.width, r.height];
`;

// Follows `const DATA, KIND, MARKS, SIZE, PARTS`, all in pixels of the picture. Gives the parts with the numbers on them.
export const DRAW = String.raw`
const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(DATA), c => c.charCodeAt(0))]));
const W = picture.width, H = picture.height, sheet = new OffscreenCanvas(W, H), g = sheet.getContext('2d', {willReadFrequently: true});
g.drawImage(picture, 0, 0);
picture.close();
let left = 0;
if (MARKS.length) {
  const u = Math.min(2, Math.max(1, SIZE)), high = Math.round(14 * u), placed = [];
  g.font = 'bold ' + Math.round(12 * u) + 'px Helvetica, Arial, sans-serif';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  const meets = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  const shares = (a, b) => meets(a, b) ? (Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * (Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])) : 0;
  const inside = a => a[0] >= 0 && a[1] >= 0 && a[0] + a[2] <= W && a[1] + a[3] <= H;
  const lines = MARKS.map(m => m.slice(5));
  const find = ([n, , , , , x, y, w, h], i) => {
    const wide = Math.ceil(g.measureText(n).width + 6 * u);
    // First beside or over the item, then further and further away.
    const near = [[x - wide, y + (h - high) / 2], [x, y - high], [x + w, y + (h - high) / 2], [x + w - wide, y - high], [x, y + h], [x + w - wide, y + h], [x, y], [x + w - wide, y], [x, y + h - high]];
    let best, least = Infinity;
    for (const [k, [a, b]] of near.entries()) {
      const box = [Math.round(a), Math.round(b), wide, high];
      if (!inside(box) || placed.some(p => meets(p, box))) continue;
      let cost = k * high;
      for (const [j, l] of lines.entries()) cost += shares(box, l) * (j === i ? w * h > wide * high * 6 ? .3 : 1 : 2);
      if (cost < least) { least = cost; best = box }
    }
    if (best) return [best];
    for (let d = 1; d <= 8; d++) for (const [a, b] of [[-1, 0], [0, -1], [1, 0], [0, 1], [-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const box = [Math.round(x + a * d * wide), Math.round(y + b * d * high), wide, high];
      if (inside(box) && !placed.some(p => meets(p, box))) return [box, true];
    }
  };
  const labels = [];
  for (const [i, m] of MARKS.entries()) {
    const at = find(m, i);
    if (!at) { left++; continue }
    placed.push(at[0]);
    labels.push([m, ...at]);
  }
  g.strokeStyle = '#e0007a';
  g.lineWidth = u;
  for (const [[, x, y, w, h, fx, fy, fw, fh], [a, b, c, d], far] of labels) {
    g.strokeRect(Math.round(x) + u / 2, Math.round(y) + u / 2, Math.max(1, Math.round(w) - u), Math.max(1, Math.round(h) - u));
    if (far) { g.beginPath(); g.moveTo(a + c / 2, b + d / 2); g.lineTo(fx + fw / 2, fy + fh / 2); g.stroke() }
  }
  for (const [[n], [a, b, c, d]] of labels) {
    g.fillStyle = '#000';
    g.fillRect(a, b, c, d);
    g.fillStyle = '#ffe100';
    g.fillRect(a + u, b + u, c - 2 * u, d - 2 * u);
    g.fillStyle = '#000';
    g.fillText(n, a + c / 2, b + d / 2 + u * .5);
  }
}
const text = async canvas => {
  const u = new Uint8Array(await (await canvas.convertToBlob({type: 'image/' + KIND, quality: .8})).arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768));
  return btoa(s);
};
const data = [];
for (const [x, y, w, h] of PARTS) {
  let canvas = sheet;
  if (w !== W || h !== H) { canvas = new OffscreenCanvas(w, h); canvas.getContext('2d').drawImage(sheet, x, y, w, h, 0, 0, w, h) }
  data.push(await text(canvas));
}
return {data, left};
`;
