// Tests that are tables: addresses, parsing, encodings and content types.
import { HOST, Harness, Left, hex, probe, scriptsOf } from './base.mjs';

const say = x => JSON.stringify(x)?.slice(0, 200);
const same = (id, got, expected) => ({ id, state: got === expected ? 'pass' : 'fail', why: `got ${say(got)}, expected ${say(expected)}` });

/** url/: what `join` in address.blood makes of an address on a page. */
export async function url({ files, probeAt }) {
  const out = [], asks = [];
  const ask = (id, a, b, check) => { asks.push({ op: 'join', a, b, id, check }) };
  for (const t of files.json('url/resources/urltestdata.json')) {
    if (typeof t === 'string') continue;
    const id = `url/resources/urltestdata.json | ${say(t.input)} on ${t.base}`, input = t.input.toWellFormed();
    const b = t.base === null || t.base === undefined ? undefined : new URL(t.base);
    if (b && !/^https?:$/.test(b.protocol)) {
      // Without a page there is no such base. But what stands for itself must still be the same.
      if (t.failure || !/^https?:/.test(t.href)) { out.push({ id, state: 'left', why: 'the page before is no web page' }); continue }
    }
    const web = t.failure ? undefined : /^https?:/.test(t.href);
    ask(id, b && /^https?:$/.test(b.protocol) ? b.href : '', input, r => r.crash ? { id, state: 'fail', why: r.text } : web === false
      ? r.ok ? { id, state: 'fail', why: `opened as ${r.text}, but it is ${t.href}` } : { id, state: 'left', why: 'leads to another kind of address, which the engine refuses' }
      : t.failure ? { id, state: r.ok ? 'fail' : 'pass', why: `got ${r.text}, expected no address` } : { id, state: r.ok && r.text === t.href ? 'pass' : 'fail', why: `got ${r.text}, expected ${t.href}` });
  }
  for (const f of ['toascii', 'IdnaTestV2', 'IdnaTestV2-removed']) for (const t of files.json(`url/resources/${f}.json`)) {
    if (typeof t === 'string' || t.input === '') continue;
    const id = `url/resources/${f}.json | ${JSON.stringify(t.input)}`, input = t.input.toWellFormed();
    ask(id, '', `https://${input}/x`, r => t.output === null ? { id, state: r.ok ? 'fail' : 'pass', why: `got ${r.text}, expected no address` } : { id, state: r.ok && r.text === `https://${t.output}/x` ? 'pass' : 'fail', why: `got ${r.text}, expected https://${t.output}/x` });
  }
  out.push(...probe(probeAt, asks.map(({ op, a, b }) => ({ op, a, b }))).map((r, i) => asks[i].check(r)));
  // The question of a link is written in the encoding of its page, the fragment never.
  const pages = [];
  for (const t of files.json('url/resources/percent-encoding.json')) if (typeof t !== 'string') for (const [e, want] of Object.entries(t.output)) {
    const chars = [...t.input].map(c => `&#${c.codePointAt(0)};`).join('');
    pages.push({ id: `url/resources/percent-encoding.json | ${say(t.input)} in ${e}`, want: `http://${HOST}/?${want}#${t.output['utf-8']}`, ask: { op: 'page', a: `http://${HOST}/`, kind: `text/html; charset=${e}`, hex: hex(`<a id=a href="?${chars}#${chars}">x</a>`), acts: ['click a'] } });
  }
  probe(probeAt, pages.map(p => p.ask)).forEach((r, i) => out.push(same(pages[i].id, r.list[1], pages[i].want)));
  // setters_tests.json changes parts of an address from a script, which needs one.
  out.push({ id: 'url/resources/setters_tests.json | (all of it)', state: 'left', why: 'changes addresses from a script' });
  return out;
}

/** The tests in a file of html5lib. */
function dat(text) {
  const out = [];
  for (const block of text.split(/(?:^|\n)#data\n/).slice(1)) {
    const t = { data: '', off: false, on: false }, part = /^([\s\S]*?)(?:^|\n)#errors(?:\n|$)([\s\S]*)$/.exec(block);
    t.data = part[1];
    let name = 'errors', lines = {};
    for (const l of part[2].split('\n')) { if (/^#(description|new-errors|document-fragment|document|script-on|script-off)$/.test(l)) { name = l.slice(1); lines[name] = [] } else (lines[name] ??= []).push(l) }
    t.context = lines['document-fragment']?.[0]; t.on = 'script-on' in lines; t.off = 'script-off' in lines;
    t.tree = lines.document.join('\n').replace(/\n+$/, '');
    out.push(t);
  }
  return out;
}

/** html/syntax/parsing: the trees that marrow makes. Only measured. */
export async function parsing({ files, probeAt }) {
  const out = [], asks = [];
  for (const f of files.under(/^html\/syntax\/parsing\/resources\/.*\.dat$/)) {
    const base = f.split('/').pop();
    dat(files.text(f)).forEach((t, i) => {
      const id = `html/syntax/parsing/resources/${base} | ${i + 1}: ${say(t.data)}`;
      if (/^scripted_/.test(base)) return out.push({ id, state: 'left', why: 'a script changes the page while it is read' });
      asks.push({ id, want: t.tree, ask: { op: 'tree', a: t.data, kind: t.context ?? '', yes: t.on } });
    });
  }
  probe(probeAt, asks.map(a => a.ask)).forEach((r, i) => out.push(same(asks[i].id, r.text.replace(/\n+$/, ''), asks[i].want)));
  for (const f of files.under(/^html\/syntax\/parsing\/.*\.(html|window\.js)$/)) if (!/\/(resources|support)\//.test(f)) out.push({ id: `${f} | (all of it)`, state: 'left', why: 'looks at the page or changes it with scripts' });
  return out;
}

/** Runs scripts until all their questions to the engine are answered: a script cannot wait for another program, so each round answers what the last one asked. */
async function rounds(files, probeAt, load) {
  const answers = new Map();
  for (;;) {
    const asks = new Map(), out = await load(a => { const k = JSON.stringify(a); if (!answers.has(k)) asks.set(k, a); return answers.get(k) });
    if (!asks.size) return out;
    probe(probeAt, [...asks.values()]).forEach((r, i) => answers.set([...asks.keys()][i], r));
  }
}

/** encoding/ and html/syntax/charset/: names of encodings, tables, byte order marks and what a page says about itself. */
export async function encoding({ files, probeAt }) {
  const out = [], at = `http://${HOST}/`;
  // Scripts that decode bytes. `TextDecoder` is the decoder of the engine here.
  const decoders = async (f, variant = '') => out.push(...await rounds(files, probeAt, async ask => {
    const name = label => ask({ op: 'encoding', kind: `text/html; charset=${label}` })?.text ?? 'utf-8';
    class Decoder {
      constructor(label = 'utf-8', { fatal, ignoreBOM } = {}) { if (fatal || ignoreBOM) throw new Left('stops at mistakes or keeps the mark, which only scripts can ask for'); this.name = name(label); this.encoding = this.name.toLowerCase() }
      decode(b = new Uint8Array(), { stream } = {}) { if (stream) throw new Left('decodes in steps from a script'); const v = ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b); 
        // The parser wants every line break as \n and leaves out the mark at the beginning. Both are undone here, or no other difference could be seen.
        const ends = [...v].filter(b => b === 10 || b === 13);
        return (ask({ op: 'decode', kind: this.name, hex: hex(v) })?.text ?? '').replace(/^\uFEFF/, '').replace(/\n/g, () => String.fromCharCode(ends.shift() ?? 10));
      }
    }
    const h = new Harness(files, { TextDecoder: Decoder, location: { search: variant }, ArrayBuffer, Uint8Array, assert_throws_js: (k, g) => { try { g() } catch (e) { if (e instanceof Left) throw e; return } throw new Error('it should have failed') } });
    try {
      for (const [, s] of files.text(f).matchAll(/\/\/ META: script=(\S+)/g)) {
        const g = new URL(s, `http://x/${f}`).pathname.slice(1);
        h.run(files.text(g), g);
      }
      h.global.decode = async (label, url) => { const d = new Decoder(label); if (!d.name) throw new Left('a request of a script'); return d.decode(Uint8Array.from(url.match(/%..|./g) ?? [], c => c.length > 1 ? parseInt(c.slice(1), 16) : c.charCodeAt(0))) };
      h.run(files.text(f), f);
    } catch (e) { return [{ id: `${f} | (all of it)`, state: e instanceof Left ? 'left' : 'fail', why: e.message }] }
    return h.all(f);
  }));
  for (const f of ['textdecoder-labels', 'textdecoder-utf16-surrogates', 'textdecoder-mistakes', 'textdecoder-byte-order-marks', 'iso-2022-jp-decoder', 'replacement-encodings', 'unsupported-encodings', 'legacy-mb-schinese/gb18030/gb18030-decoder', 'legacy-mb-schinese/gbk/gbk-decoder']) await decoders(`encoding/${f}.any.js`);
  await decoders('encoding/single-byte-decoder.any.js', '?TextDecoder');

  const asks = [], want = (id, ask, check) => asks.push({ id, ask, check });
  // Pages with thousands of characters, each with its bytes. The decoders in script that belong to the tests say what each has to be.
  const decoders2 = new Map();
  for (const f of files.under(/^encoding\/legacy-mb.*_chars[^/]*\.html$/)) {
    const dir = f.slice(0, f.lastIndexOf('/') + 1);
    if (!decoders2.has(dir)) {
      const h = new Harness(files), page = files.text(files.under(new RegExp(`^${dir}[a-z0-9]+-decode\\.html$`))[0]);
      for (const [, src] of page.matchAll(/<script src="([^"/]+)"/g)) h.run(files.text(dir + src), src);
      decoders2.set(dir, h.get(/showNodes\((\w+)\)/.exec(page)[1]));
    }
    const decode = decoders2.get(dir), label = /charset=(\S+)/.exec(files.under(new RegExp(`^${f.replaceAll('.', '\\.')}\\.headers$`)).map(h => files.text(h))[0] ?? '')?.[1];
    for (const how of label ? ['meta', 'header'] : ['meta']) want(`${f} | all characters, named by the ${how}`, { op: 'spans', a: at, kind: how === 'meta' ? 'text/html' : `text/html; charset=${label}`, hex: hex(files.bytes(f)) }, r => {
      const bad = r.list.map(l => l.split('\t')).filter(([, bytes, ...t]) => t.join('\t') !== decode(bytes));
      return !r.list.length ? 'no characters' : bad.length ? `${bad.length} of ${r.list.length} differ, the first is ${bad[0]}` : '';
    });
  }
  for (const f of files.under(/^encoding\/legacy-mb.*-decode-errors\.html$/)) {
    const page = files.text(f), names = [...page.matchAll(/async_test\(\s*"([^"]*)"/g)].map(m => m[1]), wants = [...page.matchAll(/nodes\[\w+\]\.textContent,\s*"((?:[^"\\]|\\.)*)"/g)].map(m => JSON.parse(`"${m[1]}"`));
    const data = f.replace('-decode-errors', '_errors');
    names.forEach((n, i) => want(`${f} | ${n}`, { op: 'spans', a: at, kind: 'text/html', hex: hex(files.bytes(data)) }, r => { const got = r.list[i]?.split('\t').slice(2).join('\t'); return got === wants[i] ? '' : `got ${say(got)}, expected ${say(wants[i])}` }));
  }
  const page = (id, bytes, check, kind = 'text/html', yes = false) => want(id, { op: 'page', a: at, kind, hex: hex(bytes), yes }, check), is = (what, x) => r => r[what] === x ? '' : `${what}: got ${say(r[what])}, expected ${say(x)}`;
  const labels = new Harness(files, {});
  labels.run(files.text('encoding/unsupported-labels.window.js').replace(/\]\.forEach\([\s\S]*$/, '].forEach(l => labels.push(l))').replace(/^/, 'const labels = [];\n'));
  for (const l of labels.get('labels')) page(`encoding/unsupported-labels.window.js | ${l} is not supported by the Encoding Standard`, `<meta charset="${l}">hello encoding`, is('encoding', 'UTF-8'));
  page('encoding/bom-handling.html | document.characterSet should match the BOM', files.bytes('encoding/bom-handling.html'), is('encoding', 'UTF-8'), /charset/.test(files.text('encoding/bom-handling.html.headers')) ? files.text('encoding/bom-handling.html.headers').split(/:\s*/)[1].trim() : 'text/html');
  page('encoding/sniffing.html | No (UTF-8) sniffing allowed', files.bytes('encoding/sniffing.html'), r => is('encoding', 'windows-1252')(r) || (r.text.includes('Â€Â€ Hello World! Â€Â€') ? '' : `got ${say(r.text)}`));
  for (const s of ['big-endian-bom', 'big-endian-nobom', 'little-endian-bom', 'little-endian-nobom']) page(`encoding/utf-32-from-win1252.html | resources/utf-32-${s}.html`, files.bytes(`encoding/resources/utf-32-${s}.html`), is('encoding', s === 'little-endian-bom' ? 'UTF-16LE' : 'windows-1252'));
  for (const s of ['8', '16le', '16be']) want(`encoding/remove-only-one-bom.html | two-boms-utf-${s}`, { op: 'tree', a: '', kind: '' }, () => new Left('a mark in the text is not shown to an agent'));
  // Pages that differ only in where and how they name their encoding. All have a line "Test: " with one letter.
  for (const f of files.under(/^html\/syntax\/charset\/[^/]*\.html$/)) {
    const name = f.split('/').pop(), text = files.bytes(f).toString('latin1'), rel = /<link[^>]*rel="?(match|mismatch)/.exec(text)?.[1];
    const said = /characterSet,\s*["']([\w-]+)/.exec(text)?.[1];
    if (/^meta-/.test(name) && said) { page(`${f} | the encoding`, files.bytes(f), is('encoding', said)); continue }
    if (/document-write|^with-|^without-|xhr|inheritance/.test(name) || !rel) { out.push({ id: `${f} | (all of it)`, state: 'left', why: /document-write/.test(name) ? 'written by a script' : 'about frames or requests of scripts' }); continue }
    page(`${f} | the letter is ${rel === 'match' ? '' : 'not '}read as windows-1251`, files.bytes(f), r => { const c = /Test: (.)/.exec(`${r.title} ${r.text}`)?.[1]; return is('encoding', rel === 'match' ? 'windows-1251' : 'windows-1252')(r) || (rel !== 'match' || c === 'ж' ? '' : `got the letter ${c}`) });
  }
  probe(probeAt, asks.map(a => a.ask)).forEach((r, i) => { const why = asks[i].check(r); out.push(why instanceof Left ? { id: asks[i].id, state: 'left', why: why.message } : { id: asks[i].id, state: why ? 'fail' : 'pass', why }) });
  for (const [re, why] of [[/^encoding\/legacy.*-encode-form.*html$/, 'encoded forms are looked at in the part forms'], [/^encoding\/legacy.*-encode-href.*html$/, 'the same encoders as in url/resources/percent-encoding.json, and links are written by a script'], [/^encoding\/(streams|encodeInto|textencoder|api-|idl|shared|textdecoder-(copy|arguments|fatal|ignorebom|streaming|eof)).*(html|js)$/, 'the functions TextEncoder and TextDecoder, which only scripts have']])
    for (const f of files.under(re)) out.push({ id: `${f} | (all of it)`, state: 'left', why });
  return out;
}

/** mimesniff/mime-types: what the engine makes of `Content-Type`, over HTTP. */
export async function mime({ files, server, engine, probeAt }) {
  const { Engine } = await import('./base.mjs'), out = [], asks = [];
  for (const f of ['mime-types', 'generated-mime-types']) for (const t of files.json(`mimesniff/mime-types/resources/${f}.json`)) {
    if (typeof t === 'string') continue;
    const id = `mimesniff/mime-types/resources/${f}.json | ${say(t.input)}`;
    // The same choice as in charset-parameter.window.js: what can be a header, and what a page can be.
    if (t.navigable === undefined || t.encoding === undefined || /^[\t\n\r ]|[\t\n\r ]$|[\0\n\r]|[^\0-\xff]/.test(t.input)) { out.push({ id, state: 'left', why: 'not a page, or no header can say it' }); continue }
    asks.push({ id, t });
  }
  // A page that is read otherwise in most encodings: two bytes, and its own opinion about its encoding.
  const e = await new Engine(engine, server.env).start();
  try {
    let kind;
    server.own.set('/__mime', () => ({ headers: [['Content-Type', kind]], body: '<meta charset=utf-8>\n<title>t</title>it is a page' }));
    const said = probe(probeAt, asks.map(({ t }) => ({ op: 'page', a: `http://${HOST}/`, kind: Buffer.from(t.input, 'latin1').toString('utf8'), hex: hex('<meta charset=utf-8>') })));
    for (const [i, { id, t }] of asks.entries()) {
      kind = t.input;
      const r = await e.use('open', { url: `${server.origin(false)}/__mime` }), html = !r.error && r.text.startsWith('t\n');
      // Encodings are only asked of what is read as HTML; the rest shows its text.
      const want = t.encoding ?? 'UTF-8', page = /^text\/html/.test(t.output ?? '');
      out.push({ id, state: html === page && said[i].encoding === want ? 'pass' : 'fail', why: `${html ? 'read as HTML' : r.error ? r.text.slice(0, 100) : 'not read as HTML'}, encoding ${said[i].encoding}; expected ${page ? 'HTML' : 'no HTML'}, ${want}` });
    }
    // encoding/json-document-utf8.html
    for (const [q, k] of [['no charset', 'application/json'], ['charset=utf-8', 'application/json;charset=utf-8'], ['text/json', 'text/json'], ['APPLICATION/JSON', 'APPLICATION/JSON'], ['charset=windows-1251', 'application/json;charset=windows-1251']]) {
      server.own.set('/__json', () => ({ headers: [['Content-Type', k]], body: '{"text":"☃é"}' }));
      const r = await e.use('open', { url: `${server.origin(false)}/__json` });
      out.push({ id: `encoding/json-document-utf8.html | ${q}`, state: r.text.includes('{"text":"☃é"}') ? 'pass' : 'fail', why: `got ${say(r.text.split('\n').slice(3).join('\n'))}` });
    }
    // mimesniff/sniffing
    for (const f of ['atom', 'rss']) {
      const r = await e.use('open', { url: `${server.origin(false)}/mimesniff/sniffing/support/${f}.html` });
      out.push({ id: `mimesniff/sniffing/html.window.js | HTML is not sniffed for a "feed": ${f}`, state: !r.error && !/<\w/.test(r.text) ? 'pass' : 'fail', why: say(r.text) });
    }
    server.own.set('/__comment', () => ({ bare: true, headers: [], body: files.bytes('mimesniff/sniffing/support/html-comment') }));
    const r = await e.use('open', { url: `${server.origin(false)}/__comment` });
    out.push({ id: 'mimesniff/sniffing/html-comment.tentative.window.js | Content starting with <!-- without space or > is sniffed as HTML', state: !r.error && !r.text.includes('<!--') ? 'pass' : 'fail', why: say(r.text) });
    out.push({ id: 'mimesniff/sniffing/mislabeled-binary-resource.tentative.window.js | (all of it)', state: 'left', why: 'about downloads' });
  } finally { e.end() }
  return out;
}
