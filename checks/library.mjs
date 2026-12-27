// Compares the library with Playwright: runs every case with one of them and writes down what came out, then sets two such records side by side.
//
//     node checks/library.mjs --playwright FOLDER [--browser PATH]      both, then the comparison
//     node checks/library.mjs --with FOLDER|owl --out DIR [--only TEXT] [--part 1/3] [--software]      one record
//     node checks/library.mjs --compare DIR DIR                                            two records
//
// FOLDER is an installed `playwright` or `playwright-core`. Both use the same browser program. Only pages of a server on this computer are opened.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { inflateSync } from 'node:zlib';

const text = { type: 'string' };
const { values: v, positionals } = parseArgs({ allowPositionals: true, options: { playwright: text, browser: text, with: text, out: text, only: text, part: text, compare: { type: 'boolean' }, show: { type: 'boolean' }, software: { type: 'boolean' } } });

/** The library in a folder, or ours. */
async function load(where) {
  if (where === 'owl') return import('../library/index.mjs');
  const file = ['index.mjs', 'index.js'].map(f => join(where, f)).find(existsSync);
  return import(pathToFileURL(file).href);
}

async function record() {
  const { site } = await import('./library-site.mjs');
  const { cases } = await import('./library-cases.mjs');
  const lib = await load(v.with);
  mkdirSync(v.out, { recursive: true });
  const web = await site(), room = mkdtempSync(join(tmpdir(), 'owl-compare-')), out = {};
  const executablePath = v.browser ?? lib.chromium.executablePath();
  // On a Mac Playwright draws without the graphics card and we with it, which gives edges a slightly different colour. Both get the same setting here.
  const args = process.platform === 'darwin' ? [`--use-angle=${v.software ? 'swiftshader' : 'metal'}`] : [];
  // What differs from run to run: ports, folders of this run, times.
  const plain = s => s.replaceAll(`127.0.0.1:${web.port}`, 'BASE').replaceAll(`localhost:${web.port}`, 'OTHER').replaceAll(String(web.port), 'PORT').replaceAll(room, 'ROOM')
    .replace(/\x1b\[\d+m/g, '').replace(/\n\s+at .*/g, '')
    // Playwright adds a guess how to name each element, and shows a handle as an element once it has looked at it.
    .replace(/ aka .*/g, '').replace(/JSHandle@<[^\n]*>/g, 'JSHandle@node');
  const tidy = x => typeof x === 'string' ? plain(x) : Array.isArray(x) ? x.map(tidy) : x instanceof Date ? x.toISOString()
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, tidy(y)])) : x === undefined ? '<undefined>' : Number.isNaN(x) ? '<NaN>' : typeof x === 'function' ? '<function>' : x;
  let names = Object.keys(cases).filter(n => !v.only || new RegExp(v.only).test(n));
  if (v.part) { const [i, n] = v.part.split('/').map(Number); names = names.filter((_, k) => k % n === i - 1) }
  let browser, stray;
  // An error that nobody waits for would end a script; here it belongs to the case that was running.
  process.on('unhandledRejection', e => { stray = plain(`${e?.stack ?? e}`).slice(0, 500) });
  const begun = Date.now();
  for (const name of names) {
    browser = browser?.isConnected() ? browser : await lib.chromium.launch({ executablePath, args });
    web.seen.length = 0;
    let context;
    const t = {
      ...lib, lib, browser, executablePath, base: web.base, other: web.other, seen: web.seen, room,
      /** A page in a context of its own. */
      async fresh(options, html) {
        context = await browser.newContext(options);
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        if (html) await page.setContent(html);
        return page;
      },
      /** What an action says when it fails. */
      fails: f => Promise.resolve().then(f).then(r => 'DID NOT FAIL: ' + String(r), e => `${e.name}: ${e.message}`),
      picture: (as, data) => { writeFileSync(join(v.out, `${name} ${as}`.replace(/[^\w.]+/g, '-')), data); return data.length > 100 },
    };
    const at = Date.now();
    let timer;
    try {
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('the case took more than 12 s')), 12000) });
      out[name] = tidy(await Promise.race([cases[name](t), late])) ?? null;
    } catch (e) { out[name] = 'CASE FAILED ' + plain(`${e.stack ?? e}`).slice(0, 700) }
    clearTimeout(timer);
    if (stray) { out[name] = { stray, was: out[name] }; stray = undefined }
    if (Date.now() - at > 3000) console.log(`slow: ${name} ${Date.now() - at} ms`);
    if (v.show) console.log(`--- ${name}\n${typeof out[name] === 'string' ? out[name] : JSON.stringify(out[name], null, 1)}`);
    for (const c of browser.contexts()) await c.close().catch(() => {});
    writeFileSync(join(v.out, 'results.json'), JSON.stringify(out, null, 1));
  }
  await browser?.close();
  web.close();
  rmSync(room, { recursive: true, force: true });
  console.log(`${names.length} cases in ${((Date.now() - begun) / 1000).toFixed(1)} s`);
}

/** The pixels of a PNG with 8 bits for each colour: width, height and RGBA. */
export function pixels(png) {
  let at = 8, wide, high, kind;
  const parts = [];
  while (at < png.length) {
    const size = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), data = png.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') { wide = data.readUInt32BE(0); high = data.readUInt32BE(4); kind = data[9]; if (data[8] !== 8 || ![2, 6].includes(kind)) throw new Error('not a PNG with 8 bits RGB(A)') }
    if (type === 'IDAT') parts.push(data);
    at += size + 12;
  }
  const n = kind === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(parts)), line = wide * n, now = Buffer.alloc(line * high), out = Buffer.alloc(wide * high * 4, 255);
  for (let y = 0; y < high; y++) {
    const how = raw[y * (line + 1)];
    for (let x = 0; x < line; x++) {
      const a = x >= n ? now[y * line + x - n] : 0, b = y ? now[(y - 1) * line + x] : 0, c = x >= n && y ? now[(y - 1) * line + x - n] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      now[y * line + x] = raw[y * (line + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][how];
    }
  }
  for (let i = 0; i < wide * high; i++) now.copy(out, i * 4, i * n, i * n + n);
  return { wide, high, data: out };
}

/** In words how two files differ, or nothing. */
function unlike(a, b, name) {
  if (a.equals(b)) return;
  if (name.endsWith('.pdf')) {
    const plain = d => d.toString('latin1').replace(/\/(CreationDate|ModDate) ?\([^)]*\)/g, '').replace(/\/ID ?\[[^\]]*\]/g, '').replace(/(127\.0\.0\.1|localhost):\d+/g, '$1');
    return plain(a) === plain(b) ? undefined : `PDF differs, ${a.length} and ${b.length} bytes`;
  }
  if (!name.endsWith('.png')) return `${a.length} and ${b.length} bytes differ`;
  const p = pixels(a), q = pixels(b);
  if (p.wide !== q.wide || p.high !== q.high) return `${p.wide} x ${p.high} and ${q.wide} x ${q.high}`;
  let n = 0;
  for (let i = 0; i < p.data.length; i += 4) if (p.data.readUInt32LE(i) !== q.data.readUInt32LE(i)) n++;
  return n ? `${n} of ${p.wide * p.high} pixels differ` : undefined;
}

function compare(one, two) {
  const read = d => JSON.parse(readFileSync(join(d, 'results.json'), 'utf8'));
  const a = read(one), b = read(two), bad = [];
  for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!isDeepStrictEqual(a[name], b[name]) || /^CASE FAILED/.test(a[name])) bad.push(`--- ${name}\n${differ(a[name], b[name])}`);
  }
  const files = d => readdirSync(d).filter(f => /\.(png|jpeg|pdf)$/.test(f)), all = new Set([...files(one), ...files(two)]);
  for (const f of all) {
    const has = [one, two].filter(d => existsSync(join(d, f)));
    const why = has.length < 2 ? `only in ${has[0]}` : unlike(...has.map(d => readFileSync(join(d, f))), f);
    if (why) bad.push(`--- file ${f}\n${why}`);
  }
  console.log(bad.join('\n'));
  console.log(`${Object.keys(a).length} cases and ${all.size} files compared, ${bad.length} differ`);
  return bad.length;
}

/** Where two values part, with the way there. */
function differ(a, b, at = '') {
  if (isDeepStrictEqual(a, b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => differ(a[k], b[k], `${at}.${k}`)).filter(Boolean).join('\n');
  }
  return `${at}\n  first:  ${JSON.stringify(a)}\n  second: ${JSON.stringify(b)}`;
}

if (v.compare) process.exit(compare(...positionals) ? 1 : 0);
else if (v.with) { await record(); process.exit(0) }
else if (v.playwright) {
  const dir = mkdtempSync(join(tmpdir(), 'owl-compare-')), me = fileURLToPath(import.meta.url);
  const run = (what, as) => spawnSync(process.execPath, [me, '--with', what === 'owl' ? what : resolve(what), '--out', join(dir, as), ...(v.browser ? ['--browser', v.browser] : []), ...(v.only ? ['--only', v.only] : []), ...(v.software ? ['--software'] : [])], { stdio: 'inherit' });
  run(v.playwright, 'playwright');
  run('owl', 'owl');
  const bad = compare(join(dir, 'playwright'), join(dir, 'owl'));
  if (bad) console.log(`records: ${dir}`); else rmSync(dir, { recursive: true, force: true });
  process.exit(bad ? 1 : 0);
} else console.log('give --playwright FOLDER; the first lines of this file say more');
