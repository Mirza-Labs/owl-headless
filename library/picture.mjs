// Pictures of a page or an element, and pages on paper.
// The sizes of paper and the texts of errors are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { check, lacks, oneOf, run } from './job.mjs';
import { ElementHandle, scrolled } from './element.mjs';
import { documents } from './selector.mjs';

async function save(path, data) {
  if (!path) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data);
}

const KINDS = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp' };
const OTHERS = { '.bmp': 'image/bmp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.txt': 'text/plain', '.avif': 'image/avif', '.tiff': 'image/tiff', '.tif': 'image/tiff' };

/** The kind of a picture, from the options or the name of its file, with everything about it checked. */
function kindOf(o, name) {
  let type;
  try { type = oneOf('type', o.type, ['png', 'jpeg', 'webp']) } catch (e) { throw new Error(`${name}: ${e.message}`) }
  if (!type && o.path) { const e = extname(o.path).toLowerCase(); type = KINDS[e]; if (!type) throw new Error(`path: unsupported mime type "${OTHERS[e] ?? null}"`) }
  type ??= 'png';
  if (type === 'webp') throw lacks('pictures of the type "webp"');
  oneOf('animations', o.animations, ['disabled', 'allow']); oneOf('caret', o.caret, ['hide', 'initial']); oneOf('scale', o.scale, ['css', 'device']);
  if (o.quality !== undefined) {
    if (type === 'png') throw new Error(`${name}: options.quality is unsupported for the png screenshots`);
    if (!Number.isInteger(o.quality)) throw new Error(`${name}: Expected options.quality to be an integer`);
    if (o.quality < 0 || o.quality > 100) throw new Error(`${name}: Expected options.quality to be between 0 and 100 (inclusive), got ${o.quality}`);
  }
  if (o.clip) for (const k of ['width', 'height']) if (!(o.clip[k] > 0)) throw new Error(`${name}: Expected options.clip.${k} to be greater than 0.`);
  return type;
}

/** The part of `a` that lies in a box from 0, 0 with this size. */
function inside(a, size) {
  const x = Math.max(0, Math.min(a.x, size.width)), y = Math.max(0, Math.min(a.y, size.height)), r = { x, y, width: Math.max(0, Math.min(a.x + a.width, size.width)) - x, height: Math.max(0, Math.min(a.y + a.height, size.height)) - y };
  if (!(r.width > 0 && r.height > 0)) throw new Error('Clipped area is either empty or outside the resulting image');
  return r;
}
/** The smallest box of whole points around another. What is only a rounding error over the edge does not count. */
const whole = b => { const x = Math.floor(b.x + 1e-3), y = Math.floor(b.y + 1e-3); return { x, y, width: Math.ceil(b.x + b.width - 1e-3) - x, height: Math.ceil(b.y + b.height - 1e-3) - y } };

/** Two pictures at once would undo each other's preparations. */
export async function picture(page, name, given, element) {
  const o = check(name, given, []), type = kindOf(o, name);
  const mine = (page._shooting ?? Promise.resolve()).then(() => shoot(page, name, o, type, element));
  page._shooting = mine.catch(() => {});
  return mine;
}

function shoot(page, name, o, type, element) {
  return run(name, o.timeout ?? page._timeout(), [page.end, page._crash], async job => {
    const s = page._session, main = await page.mainFrame()._in('own'), frames = page.frames();
    if (element && !(element instanceof ElementHandle)) {
      job.log(`waiting for ${element.name}`);
      await job.again(async () => { const el = await element.look(); if (el) { job.log(`locator resolved to ${el.shown}`, 1); el.drop(); return true } });
      job.lines.length = 0;
    }
    job.log(`taking ${element ? 'element' : 'page'} screenshot`);
    const each = f => Promise.all(frames.map(async x => { try { return await f(await x._in('own'), x) } catch { /* a frame that has gone meanwhile needs nothing */ } }));
    const masks = f => (o.mask ?? []).filter(l => l._frame === f).map(l => { const d = documents(l._parts); if (d.length > 1) throw lacks('masks inside frames, given as frameLocator()'); return d[0].parts });
    let clear = false;
    try {
      job.log('waiting for fonts to load...');
      await job.race(each((w, f) => w.use('calm', { caret: o.caret, animations: o.animations, style: o.style, masks: masks(f), color: o.maskColor ?? '#F0F' })));
      job.log('fonts loaded');
      let box = element && await scrolled(job, element);
      if (element && !box) throw new Error('Node is either not visible or not an HTMLElement');
      const view = await main.use('view'), size = page._size ?? view;
      let clip, zoom = 1;
      if (box) { if (!box.width) throw new Error('Node has 0 width.'); if (!box.height) throw new Error('Node has 0 height.'); clip = whole({ ...box, x: box.x + view.x, y: box.y + view.y }) }
      else if (o.fullPage) { const all = await main.use('size'); clip = o.clip ? inside(o.clip, all) : { x: 0, y: 0, ...all } }
      else {
        // A phone may show the page smaller than it is.
        const { cssVisualViewport: v } = await s.send('Page.getLayoutMetrics'), c = o.clip ? inside(o.clip, size) : { x: 0, y: 0, width: size.width, height: size.height };
        zoom = v.scale ?? 1;
        clip = { x: c.x + v.pageX, y: c.y + v.pageY, width: Math.floor(c.width / zoom + 1e-3), height: Math.floor(c.height / zoom + 1e-3) };
      }
      const seen = !box && !o.fullPage || clip.x >= view.x && clip.y >= view.y && clip.x + clip.width <= view.x + view.width && clip.y + clip.height <= view.y + view.height;
      if (o.omitBackground && type === 'png') { clear = true; await s.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } }) }
      const scale = o.scale === 'css' ? 1 / (page.context()._options.deviceScaleFactor ?? 1) : 1;
      const r = await job.race(s.send('Page.captureScreenshot', { format: type, quality: type === 'jpeg' ? o.quality ?? 80 : undefined, clip: { ...clip, scale: scale * zoom }, captureBeyondViewport: !seen }));
      // A picture beyond the edge makes Chrome forget that there is a touchscreen.
      if (!seen && page.context()._options.hasTouch) await s.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      const data = Buffer.from(r.data, 'base64');
      await save(o.path, data);
      return data;
    } finally {
      if (clear) await s.send('Emulation.setDefaultBackgroundColorOverride', {}).catch(() => {});
      await each(w => w.use('wake'));
    }
  });
}

// ---- Paper

const SHEETS = { letter: [8.5, 11], legal: [8.5, 14], tabloid: [11, 17], ledger: [17, 11], a0: [33.1, 46.8], a1: [23.4, 33.1], a2: [16.54, 23.4], a3: [11.7, 16.54], a4: [8.27, 11.7], a5: [5.83, 8.27], a6: [4.13, 5.83] };
const UNITS = { px: 1, in: 96, cm: 37.8, mm: 3.78 };

/** A length in inches: a number is points of the screen. */
function inches(v) {
  if (v === undefined) return;
  if (typeof v === 'number') return v / 96;
  const text = String(v), unit = text.slice(-2).toLowerCase(), n = Number(unit in UNITS ? text.slice(0, -2) : text);
  if (text.trim() === '' || isNaN(n)) throw new Error('Failed to parse parameter value: ' + text);
  return n * (UNITS[unit] ?? 1) / 96;
}

export function pdf(page, given) {
  const o = check('page.pdf', given, []);
  return run('page.pdf', 0, [page.end, page._crash], async () => {
    let [wide, high] = SHEETS.letter;
    if (o.format) { const f = SHEETS[String(o.format).toLowerCase()]; if (!f) throw new Error('Unknown paper format: ' + o.format); [wide, high] = f }
    else { wide = inches(o.width) || wide; high = inches(o.height) || high }
    const m = o.margin ?? {}, s = page._session;
    const r = await s.send('Page.printToPDF', {
      landscape: o.landscape ?? false, displayHeaderFooter: o.displayHeaderFooter ?? false, headerTemplate: o.headerTemplate ?? '', footerTemplate: o.footerTemplate ?? '', printBackground: o.printBackground ?? false, scale: o.scale ?? 1,
      paperWidth: wide, paperHeight: high, marginTop: inches(m.top) || 0, marginBottom: inches(m.bottom) || 0, marginLeft: inches(m.left) || 0, marginRight: inches(m.right) || 0,
      pageRanges: o.pageRanges ?? '', preferCSSPageSize: o.preferCSSPageSize ?? false, generateTaggedPDF: o.tagged ?? false, generateDocumentOutline: o.outline ?? false, transferMode: 'ReturnAsStream',
    });
    // In pieces, as a long document may be larger than one message may be.
    const parts = [];
    for (let end = false; !end;) { const p = await s.send('IO.read', { handle: r.stream }); parts.push(Buffer.from(p.data, p.base64Encoded ? 'base64' : 'utf8')); end = p.eof }
    s.tell('IO.close', { handle: r.stream });
    const data = Buffer.concat(parts);
    await save(o.path, data);
    return data;
  }, { log: 'none' });
}
