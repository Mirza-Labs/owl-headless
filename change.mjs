// Finds what is different between two JPEG pictures of the same size, without turning them into pixels.
// Chrome stores a picture in blocks of 16x16 pixels. The same block always gives the same numbers, so it is enough to read the numbers:
// that needs no decoder of pictures, and the two pictures stay as small as they are.

/** The codes of one kind in order: for each length the first code that is longer, and where the values of that length begin. */
function table(counts, values) {
  const over = new Int32Array(17), from = new Int32Array(17);
  for (let n = 1, code = 0, i = 0; n <= 16; n++) { from[n] = i - code; code += counts[n - 1]; i += counts[n - 1]; over[n] = code; code <<= 1 }
  return { over, from, values };
}

/** One number for each block of a picture, and how many there are in a row. Nothing for a kind of JPEG that Chrome does not write.
 *  Older versions write brightness and colour of each block together, newer ones (161) all of one after all of the other. */
export function blocks(b) {
  const tables = {}, parts = [];
  let i = 2, wide, high, side, tall, row, out;
  if (b[0] !== 0xff || b[1] !== 0xd8) return;
  while (i + 4 <= b.length && b[i] === 0xff && b[i + 1] !== 0xd9) {
    const kind = b[i + 1], size = b.readUInt16BE(i + 2), s = b.subarray(i + 4, i + 2 + size);
    i += 2 + size;
    if (kind === 0xc0 || kind === 0xc1) {
      high = s.readUInt16BE(1); wide = s.readUInt16BE(3);
      for (let c = 0; c < s[5]; c++) parts.push({ id: s[6 + c * 3], x: s[7 + c * 3] >> 4, y: s[7 + c * 3] & 15, last: 0 });
      const [most, tallest] = ['x', 'y'].map(k => Math.max(...parts.map(p => p[k])));
      if (!wide || !high || parts.some(p => !p.x || !p.y)) return;
      side = 8 * most; tall = 8 * tallest; row = Math.ceil(wide / side); out = new Int32Array(row * Math.ceil(high / tall)).fill(17);
      // A part alone has only the blocks that the picture needs.
      for (const p of parts) { p.wide = Math.ceil(Math.ceil(wide * p.x / most) / 8); p.high = Math.ceil(Math.ceil(high * p.y / tallest) / 8) }
    } else if (kind > 0xc1 && kind < 0xd0 && ![0xc4, 0xc8, 0xcc].includes(kind)) return;
    else if (kind === 0xdd && s.readUInt16BE(0)) return;
    else if (kind === 0xc4) for (let p = 0; p + 17 <= s.length;) {
      const n = s.subarray(p + 1, p + 17).reduce((x, y) => x + y, 0);
      tables[s[p]] = table(s.subarray(p + 1, p + 17), s.subarray(p + 17, p + 17 + n));
      p += 17 + n;
    } else if (kind === 0xda) {
      const here = [];
      for (let c = 0; c < s[0]; c++) { const p = parts.find(p => p.id === s[1 + c * 2]); if (!p) return; p.dc = tables[s[2 + c * 2] >> 4]; p.ac = tables[16 | (s[2 + c * 2] & 15)]; if (!p.dc || !p.ac) return; here.push(p) }
      if (!out || (here.length !== 1 && here.length !== parts.length)) return;
      let end = i;
      while ((end = b.indexOf(0xff, end)) >= 0 && b[end + 1] === 0) end += 2;
      scan(b.subarray(i, end < 0 ? b.length : end), here, parts.length > 1 && here.length === 1, out, row);
      i = end < 0 ? b.length : end;
    }
  }
  if (!out || parts.some(p => !p.dc)) return;
  return { out, row, side, tall, wide, high };
}

/** Reads the numbers of one or all parts and adds them to those of their blocks. */
function scan(b, parts, alone, out, row) {
  let i = 0, bits = 0, have = 0;
  const need = n => { while (have < n) { const v = i < b.length ? b[i++] : 0; if (v === 0xff) i++; bits = (bits << 8 | v) & 0xffffff; have += 8 } };
  const code = ({ over, from, values }) => { need(16); for (let n = 1; n <= 16; n++) { const c = bits >> (have - n) & ((1 << n) - 1); if (c < over[n]) { have -= n; return values[c + from[n]] } } have -= 16; return 0 };
  const take = n => { if (!n) return 0; need(n); have -= n; const v = bits >> have & ((1 << n) - 1); return v < 1 << (n - 1) ? v - (1 << n) + 1 : v };
  const block = (p, sum) => {
    // Only the difference to the block before is written, but it is the block itself that counts.
    sum = Math.imul(sum, 31) + (p.last += take(code(p.dc))) | 0;
    for (let z = 1; z < 64; z++) {
      const c = code(p.ac);
      if (!c) break;
      z += c >> 4;
      sum = Math.imul(Math.imul(sum, 31) + z, 31) + take(c & 15) | 0;
    }
    return Math.imul(sum, 31) + 7 | 0;
  };
  if (alone) {
    const [p] = parts;
    for (let y = 0; y < p.high; y++) for (let x = 0; x < p.wide; x++) { const m = Math.floor(y / p.y) * row + Math.floor(x / p.x); out[m] = block(p, out[m]) }
  } else for (let m = 0; m < out.length; m++) for (const p of parts) for (let k = 0; k < p.x * p.y; k++) out[m] = block(p, out[m]);
}

/** Up to three boxes [x, y, width, height] in pixels with all that is different; `raw` is the box around it without the edge.
 *  Nothing when the pictures cannot be compared. */
export function compare(was, is) {
  if (was.equals(is)) return [];
  const a = blocks(was), b = blocks(is);
  if (!a || !b || a.wide !== b.wide || a.high !== b.high || a.side !== b.side || a.tall !== b.tall) return;
  const { row, side, tall, wide, high } = b, rows = b.out.length / row, open = new Uint8Array(b.out.length);
  for (let i = 0; i < open.length; i++) open[i] = a.out[i] !== b.out[i];
  // What is less than three blocks apart belongs together.
  const found = [];
  for (let i = 0; i < open.length; i++) {
    if (!open[i]) continue;
    const box = [i % row, Math.floor(i / row), i % row, Math.floor(i / row)], list = [i];
    open[i] = 0;
    while (list.length) {
      const j = list.pop(), x = j % row, y = Math.floor(j / row);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      for (let v = Math.max(0, y - 3); v <= Math.min(rows - 1, y + 3); v++) for (let u = Math.max(0, x - 3); u <= Math.min(row - 1, x + 3); u++) if (open[v * row + u]) { open[v * row + u] = 0; list.push(v * row + u) }
    }
    found.push(box);
  }
  const out = [];
  if (!found.length) return out;
  const join = (p, q) => [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])], room = p => (p[2] - p[0] + 1) * (p[3] - p[1] + 1);
  const all = found.reduce(join), raw = { x: all[0] * side, y: all[1] * tall, w: (all[2] - all[0] + 1) * side, h: (all[3] - all[1] + 1) * tall };
  // Many small places: the two that waste the least together become one, until three are left. Very many are not worth the search.
  let boxes = found.length > 60 ? [all] : found;
  while (boxes.length > 1) {
    let best = Infinity, pair;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const more = room(join(boxes[i], boxes[j])) - room(boxes[i]) - room(boxes[j]); if (more < best) { best = more; pair = [i, j] } }
    if (boxes.length <= 3 && best > 0) break;
    boxes = [...boxes.filter((_, i) => !pair.includes(i)), join(boxes[pair[0]], boxes[pair[1]])];
  }
  // One block around each shows where it is. Whole blocks are cut out, so they stay as sharp as they were.
  for (const [l, t, r, bottom] of boxes.sort((p, q) => p[1] - q[1])) { const x = Math.max(0, l - 1) * side, y = Math.max(0, t - 1) * tall; out.push([x, y, Math.min(wide, (r + 2) * side) - x, Math.min(high, (bottom + 2) * tall) - y]) }
  out.raw = raw;
  return out;
}
