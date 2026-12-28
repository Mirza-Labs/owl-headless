// Files in the one folder that the person allows with --files: pictures and PDFs are written there, uploads are read from there.
// Names come from an agent that reads pages of strangers, so a name is only ever a name: no folders, no links, nothing hidden.
import { randomUUID } from 'node:crypto';
import { constants as C, lstatSync, statSync } from 'node:fs';
import { copyFile, link, mkdir, open, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Say } from './browser.mjs';
import { sleep } from './chrome.mjs';

/** The largest file that is written or given to a page, in MB, and the most files at once. */
const LARGE = 100, MANY = 20;
/** On a Mac no part of a path may be a link; elsewhere at least the last. For the rest see `within`. */
const PLAIN = process.platform === 'darwin' ? 0x20000000 : C.O_NOFOLLOW;
const ALLOW = 'The person can allow one folder for it: start the server with --files FOLDER';
const KINDS = { jpg: 'jpeg', jpeg: 'jpeg', png: 'png', pdf: 'pdf' };

/** Stops when this is not the folder that was allowed. Something else may have been put in its place. */
function same(f, s) {
  if (!s?.isDirectory() || s.dev !== f.dev || s.ino !== f.ino) throw new Say('the folder of --files is not there any more, or it is another one now. Nothing was done');
}
function home({ files: f }) {
  let s;
  try { s = lstatSync(f.path) } catch { /* told by `same` */ }
  same(f, s);
  return f.path;
}

/** Does something in the folder, and gives it the path for that. On Linux the folder is held open and files are reached through it, so it does
 *  not matter what is put in its place meanwhile. A Mac cannot do that, but there `PLAIN` refuses links in the whole path. */
async function within(o, job) {
  const path = home(o);
  if (process.platform !== 'linux') return job(path);
  const d = await open(path, C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW).catch(() => undefined);
  try {
    same(o.files, await d?.stat());
    return await job(`/proc/self/fd/${d.fd}`);
  } finally { await d?.close() }
}

/** The path of a name in the folder. */
function place(o, name) {
  if (!o.files) throw new Say(`this browser may not use files. ${ALLOW}`);
  if (/[/\\]/.test(name) || name === '..' || name === '.') throw new Say('give only the name of a file, without a folder: all files are in the one folder that is allowed');
  // Signs that cannot be seen, or that turn the text around, would hide what a file is.
  if (!name || name.startsWith('.') || name !== name.trim() || /[\p{C}\p{Zl}\p{Zp}:]/u.test(name) || Buffer.byteLength(name) > 200) throw new Say('that is not a name for a file: use letters, digits, spaces, - and _, and an ending such as .png');
  return join(home(o), name);
}

const there = path => { try { return lstatSync(path) } catch { return undefined } };
const size = n => n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const taken = name => new Say(`there is a file ${name} already, and it was left as it is: take another name, or say replace`);

/** What is to be written under a name, before any work is done for it. */
export function kind(o, name, replace) {
  const path = place(o, name), k = KINDS[/\.([a-z]+)$/i.exec(name)?.[1].toLowerCase()];
  if (!k) throw new Say('the name must end in .jpg, .png or .pdf');
  const s = there(path);
  if (s && !replace) throw taken(name);
  if (s && !s.isFile()) throw new Say(`${name} is not a plain file, so it is not replaced`);
  return k;
}

/** Writes a file. It gets its name only when it is complete, so there is never half of one, and never one written over by chance. */
async function put(o, name, replace, fill) {
  const told = place(o, name), n = await within(o, dir => write(o, dir, name, replace, fill));
  return { path: told, n };
}
async function write(o, dir, name, replace, fill) {
  const path = join(dir, name), part = join(dir, `.owl-${randomUUID()}.part`);
  const f = await open(part, C.O_WRONLY | C.O_CREAT | C.O_EXCL | PLAIN).catch(e => { throw new Say(`the file could not be written: ${e.code}`) });
  let n = 0;
  try {
    // Only now is it sure where the file is.
    const mine = await f.stat();
    home(o);
    if (there(part)?.ino !== mine.ino) throw new Say('the folder of --files changed meanwhile. Nothing was written');
    await fill(async data => {
      if ((n += data.length) > LARGE * 1048576) throw new Say(`it would be larger than ${LARGE} MB, so it was not written`);
      await f.writeFile(data);
    });
    if (replace) await rename(part, path);
    // A second name for the same file: this fails when the name is taken, also if that happened just now. Some disks cannot do it.
    else await link(part, path).catch(e => { if (e.code === 'EEXIST') throw e; return copyFile(part, path, C.COPYFILE_EXCL) });
  } catch (e) {
    if (e.code === 'EEXIST') throw taken(name);
    throw e.code && e.syscall ? new Say(`the file could not be written: ${e.code}`) : e;
  } finally {
    await f.close();
    await rm(part, { force: true }).catch(() => {});
  }
  return n;
}

/** Writes a picture and says so. */
export async function keep(o, name, replace, data, what) {
  const { path, n } = await put(o, name, replace, write => write(data));
  return `Saved the picture, ${what} pixels, ${size(n)}: ${path}`;
}

// ---- Paper

const SHEETS = { a3: [11.7, 16.54], a4: [8.27, 11.7], a5: [5.83, 8.27], letter: [8.5, 11], legal: [8.5, 14], tabloid: [11, 17] };

/** Prints the page to a file. It comes from Chrome in pieces, so a long one takes no memory here. */
export async function pdf(h, { save, paper, replace }) {
  const words = (paper ?? '').toLowerCase().split(/[\s,]+/).filter(x => x), wide = words.includes('landscape'), names = words.filter(w => w !== 'landscape' && w !== 'portrait');
  if (names.length > 1 || (names[0] && !Object.hasOwn(SHEETS, names[0]))) throw new Say(`paper is one of ${Object.keys(SHEETS).join(', ')}, and landscape if wanted: such as "a4 landscape"`);
  const [paperWidth, paperHeight] = SHEETS[names[0] ?? 'a4'];
  // A page may have a size of its own for paper. That counts when the agent has not asked for one.
  const { stream } = await h.send('Page.printToPDF', { paperWidth, paperHeight, landscape: wide, printBackground: true, preferCSSPageSize: !paper, transferMode: 'ReturnAsStream' }, 60000)
    .catch(e => { if (h.over(e)) throw e; throw new Say('the page could not be printed') });
  let pages = 0, tail = '';
  try {
    const { path, n } = await put(h.o, save, replace, async write => {
      for (let end = false; !end;) {
        const r = await h.send('IO.read', { handle: stream, size: 1048576 }), data = Buffer.from(r.data, r.base64Encoded ? 'base64' : 'latin1');
        // Chrome writes one of these for each sheet. One may lie across two pieces.
        const text = tail + data.toString('latin1'), all = [...text.matchAll(/\/Type \/Page(?!s)[^\w]/g)];
        pages += all.length;
        const last = all.at(-1);
        tail = text.slice(Math.max(text.length - 16, last ? last.index + last[0].length : 0));
        if (data.length) await write(data);
        end = r.eof;
      }
    });
    return `Saved the page as PDF, ${pages || '?'} page${pages === 1 ? '' : 's'}, ${size(n)}: ${path}`;
  } finally { h.send('IO.close', { handle: stream }).catch(() => {}) }
}

// ---- Uploads

let given;
/** Copies a file to where only this server writes, and gives the path of that. Chrome reads a file when the page wants it, which may be much
 *  later. What it gets then is what was looked at here, and not even Chrome knows the folder. */
async function lend(h, name) {
  place(h.o, name);
  const no = why => new Say(`${name} ${why}. Nothing was given to the page`);
  // Without waiting: a pipe would keep the server until somebody writes into it.
  const f = await within(h.o, dir => open(join(dir, name), C.O_RDONLY | C.O_NONBLOCK | PLAIN)).catch(e => { if (e instanceof Say) throw e; throw no(e.code === 'ENOENT' ? 'is not in the folder of --files' : e.code === 'ELOOP' ? 'is a link, and links are not followed' : `could not be read: ${e.code}`) });
  try {
    const s = await f.stat();
    home(h.o);
    if (!s.isFile()) throw no('is not a plain file');
    if (s.nlink > 1) throw no('has another name elsewhere on this disk, so it may belong outside the folder');
    if (s.size > LARGE * 1048576) throw no(`is larger than ${LARGE} MB`);
    // Those of an earlier Chrome are of no use any more.
    if (given?.chrome !== h.chrome) { given = { chrome: h.chrome, dir: join(h.dir, 'given') }; await rm(given.dir, { recursive: true, force: true }) }
    const dir = join(given.dir, randomUUID()), to = join(dir, name);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const out = await open(to, 'wx', 0o600);
    try {
      const part = Buffer.allocUnsafe(1048576);
      let n = 0;
      for (let r; (r = await f.read(part, 0, part.length)).bytesRead;) { if ((n += r.bytesRead) > LARGE * 1048576) throw no(`is larger than ${LARGE} MB`); await out.writeFile(part.subarray(0, r.bytesRead)) }
      await out.utimes(s.atime, s.mtime);
      return { to, says: `${name} (${size(n)})` };
    } finally { await out.close() }
  } finally { await f.close() }
}

/** Which field an item is, or that it is only a way to one. */
const FIELD = String.raw`
const e = owl.items[N];
return {file: e.type === 'file', many: !!e.multiple, folder: !!e.webkitdirectory, off: !!e.disabled, site: location.origin};
`;
const EMPTY = String.raw`
const e = owl.items[N];
e.value = '';
for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, {bubbles: true}));
`;
// Whether something at a place takes what is dropped there: only then has the page answered the movement over it.
const OVER = String.raw`
owl.takes = undefined;
addEventListener('dragover', e => { setTimeout(() => { owl.takes = e.defaultPrevented }) }, {capture: true, once: true});
`;

/** Gives files to a numbered field, or to what a button opens, or drops them on it. `click` clicks the item, `aim` finds its middle. */
export async function upload(h, item, text, { click, aim }) {
  const doc = h.same(), names = text.split('\n').map(s => s.trim()).filter(x => x), at = await h.run(`const N = ${item};${FIELD}`);
  if (!at.file && !names.length) throw new Say('not a field');
  if (!h.o.files) throw new Say(at.file ? `this is a field for files, and this browser may not use files. ${ALLOW}` : `not a field. If it asks for a file: ${ALLOW}`);
  if (at.off) throw new Say('this field cannot be changed');
  if (names.length > MANY) throw new Say(`at most ${MANY} files at once`);
  const files = [], check = many => { if (names.length > 1 && !many) throw new Say('this field takes only one file. Nothing was given to the page') };
  const lent = async () => { if (!files.length) for (const n of names) files.push(await lend(h, n)); return files.map(f => f.to) };
  const said = how => h.say(`${how} ${files.map(f => f.says).join(', ')} to ${at.site}.`);
  if (at.file) {
    if (at.folder) throw new Say('this field takes a whole folder, which this browser does not give');
    check(at.many);
    // Chrome does not take an empty list.
    if (!names.length) { await h.run(`const N = ${item};${EMPTY}`); h.say('Took all files out of the field.'); return }
    const paths = await lent(), { result } = await h.send('Runtime.evaluate', { expression: `globalThis.__owl.items[${item}]`, uniqueContextId: h.t.own.name });
    await h.send('DOM.setFileInputFiles', { files: paths, objectId: result.objectId });
    said('Gave');
    return;
  }
  // Before the click, so that a wrong name does nothing.
  await lent();
  let asked;
  h.t.choose = p => { asked ??= p };
  try {
    await click();
    for (let i = 0; i < 50 && !asked; i++) await sleep(20);
  } finally { h.t.choose = undefined }
  if (asked) {
    if (!asked.backendNodeId) throw new Say('the page asked for a file in a way that this browser cannot answer');
    check(asked.mode === 'selectMultiple');
    await h.send('DOM.setFileInputFiles', { files: files.map(f => f.to), backendNodeId: asked.backendNodeId });
    said('Gave');
    return;
  }
  const spot = await aim().catch(() => ''), [x, y] = (/^\d+ \d+$/.test(spot) ? spot : '').split(' ').map(Number);
  if (y !== undefined) {
    const drag = type => h.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files: files.map(f => f.to), dragOperationsMask: 1 } });
    await h.run(OVER);
    await drag('dragEnter');
    await drag('dragOver');
    // Chrome would open a file that is dropped where nobody takes it.
    if (await h.run('await new Promise(r => setTimeout(r, 50)); return !!owl.takes')) {
      await h.hold(doc, () => drag('drop'));
      said('Dropped');
      h.say('Look in the text whether the page took it.');
      return;
    }
    await drag('dragCancel');
  }
  throw new Say('it was clicked, but it did not ask for a file, and nothing there takes one that is dropped. No file was given. Read the page: there may be a field now');
}
