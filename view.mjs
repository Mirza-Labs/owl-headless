// What an agent sees: views of a tab (phone, tablet, a size, dark) and pictures of it. Loaded with the first call that needs it.
import { Buffer } from 'node:buffer';
import { Say } from './browser.mjs';
import { sleep } from './chrome.mjs';
import { compare } from './change.mjs';
import { BOXES, CARET, DRAW, ITEM, NUMBERS, PLAN, PUTBACK, SCROLLED, WALK } from './eyes.mjs';

/** The longest side of a usual picture in pixels. Models make larger ones smaller themselves, but the agent pays for sending them. */
const SIDE = 1568;
/** The longest side of a large one. */
const MOST = 4096;
/** Parts of a long page have this much in common, in points, so that a cut line is whole in one of them. */
const OVER = 32;
/** A page is made smaller by this at most to fit into one picture. */
const SQUEEZE = .75;

// ---- Views

const VIEWS = { phone: { wide: 390, high: 844 }, tablet: { wide: 820, high: 1180 } };

/** What `view` and `dark` of a call mean: what is to change in a tab. */
export function parse({ view, dark }) {
  const to = {};
  if (dark !== undefined) to.dark = dark;
  if (view === undefined) return to;
  const name = view.trim().toLowerCase(), size = /^(\d{3,4})\s*x\s*(\d{3,4})$/.exec(name);
  if (name === 'desktop') to.view = undefined;
  else if (Object.hasOwn(VIEWS, name)) to.view = { name, ...VIEWS[name], touch: true };
  else if (size && size.slice(1).every(n => n >= 200 && n <= MOST)) to.view = { name: `${+size[1]}x${+size[2]}`, wide: +size[1], high: +size[2] };
  else throw new Say(`there is no view ${name.slice(0, 40)}: use phone, tablet, desktop or a size from 200x200 to ${MOST}x${MOST}, such as 390x844`);
  return to;
}

/** How many pixels of the screen one point of a tab has. */
const dots = h => h.t.view?.touch || h.o.twice ? 2 : 1;

/** Shows a page as its tab wants it. Gives a list of what Chrome was asked, so that a new window can have it before its first load. */
export async function show(h) {
  const own = h.t.view?.touch && (await h.chrome.send('Browser.getVersion')).userAgent;
  const { view: v, dark } = h.t, { wide, high } = v ?? h.o, touch = !!v?.touch;
  const all = [
    h.send('Emulation.setDeviceMetricsOverride', { width: wide, height: high, screenWidth: wide, screenHeight: high, deviceScaleFactor: dots(h), mobile: touch, positionX: 0, positionY: 0 }),
    h.send('Emulation.setTouchEmulationEnabled', touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }),
    h.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark === undefined ? '' : dark ? 'dark' : 'light' }] }),
  ];
  // It stays the browser and the system that it is, and only says that its window is that of a mobile one. That is what websites look for.
  all.push(h.send('Emulation.setUserAgentOverride', !touch ? { userAgent: '' } : {
    userAgent: own.replace(/ Safari\//, ' Mobile Safari/'),
    userAgentMetadata: { platform: process.platform === 'darwin' ? 'macOS' : 'Linux', platformVersion: '', architecture: '', model: '', mobile: true },
  }));
  return all;
}

/** A view in words. */
export const words = ({ view: v, dark }) => [v && (v.touch ? `${v.name} ${v.wide}x${v.high}, touch` : v.name), dark && 'dark'].filter(x => x).join(', ');

// ---- Pictures

/** Pixels for each point of a picture of this size. */
function fit(h, w, high, large) {
  const long = Math.max(w, high), usual = SIDE / long;
  return large ? Math.min(Math.max(usual, 2), 4, MOST / long) : Math.min(h.o.twice ? 2 : 1, usual);
}

/** What does not go together. */
function odd(a) {
  // A long item has parts too.
  const of = [a.item !== undefined && 'item', a.area !== undefined && 'area', (a.full || (a.part !== undefined && a.item === undefined)) && 'full'].filter(x => x);
  if (of.length > 1) return `${of[0]} and ${of[1]} do not go together`;
  if (a.part < 1) return 'the first part is 1';
  if (a.replace && !a.save) return 'replace is for save';
  if (a.changes && (a.save || a.png)) return 'changes does not go with save or png';
}

/** The picture that a call of `screenshot` asks for. */
export async function picture(h, a) {
  const bad = odd(a);
  if (bad) throw new Say(bad);
  let file, png = a.png;
  if (a.save !== undefined) {
    file = await import('./files.mjs');
    const kind = file.kind(h.o, a.save, a.replace);
    if (kind === 'pdf') {
      if (Object.keys(a).some(k => !['save', 'paper', 'replace'].includes(k) && a[k])) throw new Say('a PDF is always of the whole page: give only save, paper and replace');
      return file.pdf(h, a);
    }
    if (png && kind !== 'png') throw new Say('png does not go with the name of a JPEG file');
    png = kind === 'png';
  }
  if (a.paper !== undefined) throw new Say('paper is for a PDF: give save a name that ends in .pdf');
  for (let i = 0; ; i++) {
    try { return await once(h, a, png, file) } catch (e) {
      // The page went on by itself just now.
      if (!h.left(e) || i > 1 || !h.t.session) throw e;
      await h.settle();
    }
  }
}

async function once(h, a, png, file) {
  if (a.item !== undefined) h.same();
  const type = png ? 'png' : 'jpeg', notes = [], whole = a.full || (a.part !== undefined && a.item === undefined);
  // Before anything is scrolled: numbering looks at the whole page anyway.
  if (a.marks) await number(h, notes);
  let shot, moved = false;
  try {
    let at;
    if (whole) at = await full(h, a, notes, () => { moved = true });
    else if (a.item !== undefined) at = await item(h, a, notes, () => { moved = true });
    else at = await visible(h, a);
    if (!a.marks) shot = await take(h, at, type);
    else shot = await marked(h, at, type, notes);
    if (at.placed && Math.abs(at.k - 1) > .01) notes.push(`Scale ${+at.k.toFixed(3)}: divide places in the picture by that for mouse and area.`);
    Object.assign(shot, { at });
  } finally {
    // The page looks again as the agent left it, also after an error.
    if (moved) await h.run(PUTBACK, { ms: 3000 }).catch(() => h.tell(PUTBACK));
  }
  if (type === 'jpeg' && !a.save) {
    const key = JSON.stringify([whole ? a.part ?? 1 : 0, a.item, a.area, a.item !== undefined && a.part, !!a.large, h.t.view?.name, !!h.t.dark]), last = remember(h.t, key, shot.data);
    if (a.changes) return changed(h, a, shot, last, key, notes);
  }
  const data = shot.marks ? (await draw(h, shot, type)).data[0] : shot.data;
  if (!file) return [{ type: 'image', data, mimeType: `image/${type}` }, ...tell(notes)];
  const bytes = Buffer.from(data, 'base64'), size = type === 'png' ? [bytes.readUInt32BE(16), bytes.readUInt32BE(20)] : [shot.wide, shot.high];
  notes.unshift(await file.keep(h.o, a.save, a.replace, bytes, size.join('x')));
  return tell(notes);
}

const tell = notes => notes.length ? [{ type: 'text', text: notes.join('\n') }] : [];

/** Has Chrome take a picture. `clip` is in points of the whole page, `k` the pixels for each of them. Without a clip it is what the window shows. */
async function take(h, { clip, k, beyond }, type) {
  const p = { format: type, ...(type === 'jpeg' ? { quality: 80 } : {}), ...(clip ? { clip: { ...clip, scale: k / dots(h) }, captureBeyondViewport: !!beyond } : {}) };
  const { data } = await h.send('Page.captureScreenshot', p, 15000).catch(e => { if (h.over(e)) throw e; throw new Say('no picture could be taken') });
  // Some versions of Chrome forget the touchscreen with a picture from beyond the window.
  if (beyond && h.t.view?.touch) await h.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return { data, ...(clip ? { wide: Math.round(clip.width * k), high: Math.round(clip.height * k) } : { wide: h.wide * dots(h), high: h.high * dots(h) }) };
}

/** Where the window is over the page. A phone may show a page smaller than it is: then `zoom` is below 1. */
async function eye(h) {
  const { cssVisualViewport: v } = await h.send('Page.getLayoutMetrics');
  return { x: v.pageX, y: v.pageY, zoom: v.scale || 1 };
}

/** What the window shows, or an area of it. */
async function visible(h, a) {
  // The most usual picture asks the page nothing.
  const plain = fit(h, h.wide, h.high, a.large);
  if (a.area === undefined && plain === dots(h) && !h.t.view?.touch && !a.marks) return { f: plain, k: plain, placed: true };
  const v = await eye(h);
  // In points of the page, which a phone may show smaller. Clicks and the mouse count in them too.
  let [x, y, w, high] = [0, 0, h.wide / v.zoom, h.high / v.zoom];
  if (a.area !== undefined) {
    const m = /^\s*(-?\d+(?:\.\d+)?)[\s,]+(-?\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*$/.exec(a.area);
    if (!m) throw new Say('area needs x,y,width,height in points of the visible part, such as 0,100,400,300');
    const [l, t, r, b] = [Math.max(0, +m[1]), Math.max(0, +m[2]), Math.min(w, +m[1] + +m[3]), Math.min(high, +m[2] + +m[4])].map(Math.round);
    if (!(r > l && b > t)) throw new Say(`nothing of that area is in the visible part, which is ${Math.round(w)}x${Math.round(high)}: scroll first, or use full`);
    [x, y, w, high] = [l, t, r - l, b - t];
  }
  const f = fit(h, w * v.zoom, high * v.zoom, a.large);
  // A scroll position may lie between two points.
  return { clip: { x: v.x + x, y: v.y + y, width: w, height: high }, k: f * v.zoom, f, placed: a.area === undefined };
}

/** One part of something long. */
function cutUp(h, a, { top, total, wide }, what, notes) {
  let f = fit(h, wide, wide, a.large);
  const usual = Math.min(1, SIDE / wide), high = Math.floor(SIDE / usual);
  const one = total <= high / SQUEEZE, step = high - OVER, parts = one ? 1 : Math.ceil((total - OVER) / step), part = a.part ?? 1;
  if (part > parts) throw new Say(parts > 1 ? `there are only ${parts} parts` : 'there is only one part');
  const from = (part - 1) * step, height = one ? total : Math.min(high, total - from);
  f = Math.min(f, (a.large ? MOST : SIDE) / Math.max(height, wide));
  if (parts > 1) notes.push(`Part ${part} of ${parts}: ${what} from ${from} to ${from + height} of ${total} points.${part < parts ? ` Next: part ${part + 1}.` : ''}`);
  return { clip: { x: 0, y: top + from, width: wide, height }, k: f, f };
}

/** The whole page, or one part of it. */
async function full(h, a, notes, moved) {
  const plan = await h.run(PLAN);
  if (plan.short) { if ((a.part ?? 1) > 1) throw new Say('there is only one part'); return { ...await visible(h, { large: a.large, marks: true }), placed: false } }
  if (plan.wider) notes.push(`The page is ${plan.wider} points wide; the picture shows the first ${plan.wide}.`);
  moved();
  let screens = plan.screens;
  if (!screens) {
    const before = notes.length, at = cutUp(h, a, { top: 0, total: plan.high, wide: plan.wide }, 'the page', notes);
    const r = await walk(h, at.clip);
    if (!r.built) {
      // Pictures that loaded on the way may have made the page longer.
      if (r.high !== plan.high && notes.length > before) { notes.length = before; return { ...cutUp(h, a, { top: 0, total: Math.max(r.high, at.clip.y + 1), wide: plan.wide }, 'the page', notes), beyond: true } }
      return { ...at, beyond: true };
    }
    screens = plan.each;
  }
  // Scenes that stay in the window, boxes that scroll, and lists that are only built where the person looks: then the parts are what a person sees.
  const { total, see } = screens, step = Math.max(1, Math.floor(see * .9)), parts = Math.max(1, Math.ceil((total - see) / step) + 1), part = a.part ?? 1;
  if (part > parts) throw new Say(parts > 1 ? `there are only ${parts} parts` : 'there is only one part');
  const y = await h.run(`const Y = ${(part - 1) * step};${SCROLLED}`, { ms: 10000 });
  if (parts > 1) notes.push(`Part ${part} of ${parts}: the window scrolled to ${y} of ${total - see} points, as this page draws or builds itself where one looks.${part < parts ? ` Next: part ${part + 1}.` : ''}`);
  return { ...await visible(h, { large: a.large, marks: true }), placed: false };
}

const walk = (h, clip) => h.run(`const TOP = ${clip.y}, HIGH = ${clip.height};${WALK}`, { ms: 20000 });

/** A numbered item with a little around it. */
async function item(h, a, notes, moved) {
  moved();
  const r = await h.run(`const N = ${a.item};${ITEM}`, { ms: 10000 });
  if (r === 'gone') throw new Say('that item is no longer there: read the page again');
  if (r === 'unseen') throw new Say('that item takes no room on the page, so there is nothing to see');
  if (r.fits) {
    if ((a.part ?? 1) > 1) throw new Say('there is only one part');
    const f = fit(h, r.width * r.zoom, r.height * r.zoom, a.large);
    return { clip: { x: r.x, y: r.y, width: r.width, height: r.height }, k: f * r.zoom, f };
  }
  const at = cutUp(h, a, { top: r.y, total: r.height, wide: r.width }, 'the item', notes);
  at.clip.x = r.x;
  await walk(h, at.clip);
  return { ...at, beyond: true };
}

// ---- Numbers on the picture

/** Gives new items numbers after the old ones, so that those of the last text stay right. */
async function number(h, notes) {
  const known = h.known(), { had, has, first } = await h.run(`const KNOWN = ${known};${NUMBERS}`);
  h.learn();
  if (!known) notes.push('This page had not been read since it was loaded: the numbers on the picture are new and are the ones to use now.');
  else if (has > had) notes.push(`${has - had === 1 ? `Number ${first} is` : `Numbers ${first} to ${has - 1} are`} new since the page was read. The others are the same.`);
}

/** A picture with the places of its items. When they move meanwhile, it is taken again. */
async function marked(h, at, type, notes) {
  if (!at.clip) throw new Error('marks need a clip');
  const look = async () => (await h.run(`const BEYOND = ${!!at.beyond};${BOXES}`, { ms: 10000 })).filter(([, x, y, w, high]) => x < at.clip.x + at.clip.width && y < at.clip.y + at.clip.height && x + w > at.clip.x && y + high > at.clip.y);
  let before = await look(), shot, still = false;
  for (let i = 0; i < 3 && !still; i++) {
    shot = await take(h, at, type);
    const now = await look(), old = new Map(before.map(b => [b[0], b]));
    still = now.length === before.length && now.every(b => { const o = old.get(b[0]); return o && Math.abs(o[1] - b[1]) + Math.abs(o[2] - b[2]) < 3 });
    before = now;
  }
  if (!still) notes.push('The page is moving, so some numbers may be a little beside their items.');
  // From points of the page to pixels of the picture.
  const { x, y } = at.clip, { k } = at;
  shot.marks = before.map(([n, ...b]) => [n, ...b.map((v, i) => (v - (i % 4 === 0 ? x : i % 4 === 1 ? y : 0)) * k)]);
  shot.size = at.f;
  shot.notes = notes;
  return shot;
}

/** Draws the numbers and cuts parts out. Chrome does it beside the page: in memory of its own that the page's scripts cannot see. */
async function draw(h, shot, type, parts = [[0, 0, shot.wide, shot.high]]) {
  const r = await h.run(`const DATA = '${shot.data}', KIND = '${type}', MARKS = ${JSON.stringify(shot.marks ?? [])}, SIZE = ${shot.size ?? 1}, PARTS = ${JSON.stringify(parts)};${DRAW}`, { ms: 20000 });
  if (r.left) shot.notes?.push(`${r.left} number${r.left > 1 ? 's' : ''} had no room: use large, or area for a part of it.`);
  return r;
}

// ---- What changed

/** Keeps a picture for the next comparison, and gives the one before of the same kind. Only the last three kinds are kept. */
function remember(t, key, data) {
  const all = t.shots ??= new Map(), last = all.get(key);
  all.delete(key);
  all.set(key, Buffer.from(data, 'base64'));
  if (all.size > 3) all.delete(all.keys().next().value);
  return last;
}

async function changed(h, a, shot, last, key, notes) {
  const all = async note => {
    notes.unshift(note);
    const data = shot.marks ? (await draw(h, shot, 'jpeg')).data[0] : shot.data;
    return [{ type: 'image', data, mimeType: 'image/jpeg' }, ...tell(notes)];
  };
  if (!last) return all('There was no picture of this view to compare with yet.');
  let parts = compare(last, Buffer.from(shot.data, 'base64'));
  // The caret of a field blinks. When nothing else is different, it is looked at again half a blink later, and then at uneven times: where
  // pictures take long, even ones could always meet the same half.
  for (const ms of [550, 300, 200, 450]) {
    if (!parts?.length || shot.at.beyond || !await caret(h, shot, parts)) break;
    await sleep(ms);
    const again = await take(h, shot.at, 'jpeg'), now = compare(last, Buffer.from(again.data, 'base64'));
    if (now && !now.length) { h.t.shots.set(key, last); parts = now }
  }
  if (!parts) return all('The picture has another size than the last one, so this is all of it.');
  if (!parts.length) return [{ type: 'text', text: ['Nothing changed since the last picture.', ...notes].join('\n') }];
  if (parts.reduce((n, p) => n + p[2] * p[3], 0) > shot.wide * shot.high * .6) return all('Most of it changed, so this is all of it.');
  const { data } = await draw(h, shot, 'jpeg', parts);
  // Said in points, as mouse and area take them.
  const at = v => Math.round(v / shot.at.k);
  notes.unshift(`Only what changed since the last picture: ${parts.map(([x, y, w, high]) => `${at(w)}x${at(high)} at ${at(x)},${at(y)}`).join('; ')}. The rest is the same.`);
  return [...data.map(d => ({ type: 'image', data: d, mimeType: 'image/jpeg' })), ...tell(notes)];
}

/** Whether all that is different is as narrow as a caret and in the field that has it. */
async function caret(h, shot, parts) {
  if (parts.length > 1 || parts.raw.w > 32) return false;
  const box = await h.run(CARET, { ms: 3000 }).catch(() => undefined);
  if (!box) return false;
  const v = shot.at.clip ? shot.at : { clip: await eye(h), k: shot.at.k }, [x, y, w, high] = box.map((n, i) => (n - (i === 0 ? v.clip.x : i === 1 ? v.clip.y : 0)) * v.k), r = parts.raw;
  return r.x >= x - 16 && r.y >= y - 16 && r.x + r.w <= x + w + 16 && r.y + r.h <= y + high + 16;
}
