// Values on their way between Node and a page. JSON has no undefined, NaN, Date or cycles, so each value that needs it travels as an object with one mark.
// Both functions also run in the page, as text: they may use nothing from outside.

/** A value as plain JSON. `odd(value, path)` answers for what is only known on one side (handles, DOM nodes); an answer other than undefined is taken as it is. */
export function pack(value, odd) {
  const seen = new Map();
  const one = (x, path) => {
    const own = odd?.(x, path);
    if (own !== undefined) return own;
    if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
    if (typeof x === 'number') return Number.isFinite(x) && !Object.is(x, -0) ? x : { num: Object.is(x, -0) ? '-0' : String(x) };
    if (typeof x === 'bigint') return { big: String(x) };
    if (typeof x !== 'object') return { non: 1 };
    const kind = Object.prototype.toString.call(x).slice(8, -1);
    // Of an invalid date this leaves null, which becomes 1970: the same as in Playwright.
    if (kind === 'Date') return { date: x.toJSON() };
    if (kind === 'RegExp') return { exp: [x.source, x.flags] };
    if (kind === 'URL') return { url: String(x) };
    if (x instanceof Error || kind === 'Error') return { err: [String(x.name), String(x.message), String(x.stack ?? '')] };
    if (ArrayBuffer.isView(x) && x.constructor?.name === kind && kind !== 'DataView') {
      let s = '';
      for (const b of new Uint8Array(x.buffer, x.byteOffset, x.byteLength)) s += String.fromCharCode(b);
      return { bytes: [kind, btoa(s)] };
    }
    if (seen.has(x)) return { ref: seen.get(x) };
    const id = seen.size;
    seen.set(x, id);
    if (Array.isArray(x)) return { id, list: Array.from(x, (y, i) => one(y, `${path}[${i}]`)) };
    const map = [];
    for (const k of Object.keys(x)) {
      let y;
      try { y = x[k] } catch { continue }
      map.push([k, k === 'toJSON' && typeof y === 'function' ? { id: -1, map: [] } : one(y, path ? `${path}.${k}` : k)]);
    }
    return { id, map };
  };
  return one(value, '');
}

/** The value again. `handles` are what `{ hand: n }` stands for. */
export function unpack(packed, handles) {
  const seen = new Map();
  const one = x => {
    if (x === null || typeof x !== 'object') return x;
    if ('non' in x) return undefined;
    if ('num' in x) return Number(x.num);
    if ('big' in x) return BigInt(x.big);
    if ('date' in x) return new Date(x.date);
    if ('exp' in x) return new RegExp(...x.exp);
    if ('url' in x) return new URL(x.url);
    if ('err' in x) { const e = new Error(x.err[1]); e.name = x.err[0]; e.stack = x.err[2]; return e }
    if ('bytes' in x) {
      const kinds = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array };
      return new kinds[x.bytes[0]](Uint8Array.from(atob(x.bytes[1]), c => c.charCodeAt(0)).buffer);
    }
    if ('hand' in x) return handles[x.hand];
    if ('ref' in x) return seen.get(x.ref);
    if ('list' in x) { const a = []; seen.set(x.id, a); for (const y of x.list) a.push(one(y)); return a }
    const o = {};
    if (x.id >= 0) seen.set(x.id, o);
    // `__proto__` as a key must stay a key.
    for (const [k, y] of x.map) Object.defineProperty(o, k, { value: one(y), enumerable: true, configurable: true, writable: true });
    return o;
  };
  return one(packed);
}
