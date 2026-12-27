// Names and roles of elements, in the library for scripts and in the text of the engine, and the text itself.
import { pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { HOST, Harness, hex, probe } from './base.mjs';

const PAGES = /^(accname\/([^/]*|name\/.*)\.html|html-aam\/([^/]*|heading\/.*)\.html|wai-aria\/role\/.*\.html)$/;
const say = x => JSON.stringify(x)?.slice(0, 160);

const ROLES = 'alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem'.split(' ');
/** Two words for the same role: the standard has both. */
const SAME = { none: ['presentation'], presentation: ['none'], image: ['img'], img: ['image'] };

/**
 * accname/, html-aam/ and wai-aria/role/ with the library: the pages run as they are in Chrome, with the real testharness.js. Where they ask the
 * browser for the role or name of an element, the answer comes from `getByRole`: the role and name under which it finds the element. One that no role
 * finds counts as `generic`.
 */
async function withLibrary(lib, { files, server, browser }) {
  const out = [], b = await lib.chromium.launch({ executablePath: browser });
  server.own.set('/resources/testharnessreport.js', () => ({ headers: [['Content-Type', 'text/javascript']], body: 'setup({ output: false, explicit_timeout: true }); add_completion_callback(tests => { window.__done = tests.map(t => ({ name: t.name, ok: t.status === 0, why: t.message })) })' }));
  server.own.set('/resources/testdriver-actions.js', () => ({ headers: [['Content-Type', 'text/javascript']], body: '' }));
  server.own.set('/resources/testdriver-vendor.js', () => ({ headers: [['Content-Type', 'text/javascript']], body: `{
    let n = 0;
    const mark = e => { if (!e.hasAttribute('data-owl')) e.setAttribute('data-owl', ++n); return e.getAttribute('data-owl') };
    // Texts that could be the name: none of them is given as the answer unless getByRole finds the element by it.
    const texts = e => { const all = new Set(), root = e.getRootNode(), add = t => { if (typeof t === 'string') all.add(t.replace(/[\\t\\n\\f\\r ]+/g, ' ').replace(/^ | $/g, '')) };
      add(e.getAttribute('data-expectedlabel')); add('');
      for (const x of [e, ...e.querySelectorAll('*'), ...e.labels ?? [], ...(e.getAttribute('aria-labelledby') ?? '').split(' ').map(i => i && root.getElementById?.(i)).filter(Boolean), ...(e.parentElement?.children ?? [])]) { add(x.textContent); for (const a of ['aria-label', 'title', 'alt', 'value', 'placeholder', 'summary', 'label']) add(x.getAttribute(a)) }
      return [...all].slice(0, 40) };
    test_driver_internal.in_automation = true;
    test_driver_internal.get_computed_role = async e => __role(mark(e), e.getAttribute('data-expectedrole') ?? '');
    test_driver_internal.get_computed_label = async e => __name(mark(e), texts(e));
  }` }));
  try {
    for (const f of files.under(PAGES)) {
      if (!/testharness\.js/.test(files.text(f))) { out.push({ id: `${f} | (all of it)`, state: 'left', why: 'no test' }); continue }
      const page = await b.newPage(), roles = new Map();
      /** The elements that a locator finds, by their marks. */
      const marks = l => l.evaluateAll(list => list.map(e => e.getAttribute('data-owl')));
      const roleOf = async (n, first) => {
        if (roles.has(n)) return roles.get(n);
        for (const r of [...first ? [first, ...SAME[first] ?? []] : [], ...ROLES]) if ((ROLES.includes(r)) && (await marks(page.getByRole(r, { includeHidden: true }))).includes(n)) { roles.set(n, r); return r }
        roles.set(n, '');
        return '';
      };
      await page.exposeFunction('__role', async (n, want) => { const r = await roleOf(n, want); return r && SAME[want]?.includes(r) ? want : r || 'generic' });
      await page.exposeFunction('__name', async (n, texts) => {
        const r = await roleOf(n);
        if (!r) return 'NO ROLE';
        for (const includeHidden of [false, true]) {
          const there = (await marks(page.getByRole(r, { includeHidden }))).includes(n);
          if (!there) continue;
          for (const t of texts) if ((await marks(page.getByRole(r, t ? { name: t, exact: true, includeHidden } : { name: /^$/, includeHidden }))).includes(n)) return t;
          return 'another name';
        }
        return 'not found';
      });
      try {
        await page.goto(`${server.origin(false, 'localhost')}/${f}`);
        await page.waitForFunction(() => window.__done, null, { timeout: 30000 });
        for (const r of await page.evaluate(() => window.__done)) out.push({ id: `${f} | ${r.name}`, state: /NO ROLE/.test(r.why) ? 'left' : r.ok ? 'pass' : 'fail', why: /NO ROLE/.test(r.why) ? 'an element without a role, which getByRole never finds' : r.why?.replace(/<[\s\S]*$/, '') });
      } catch (e) { out.push({ id: `${f} | (all of it)`, state: 'fail', why: e.message.slice(0, 200) }) }
      await page.close();
    }
  } finally { await b.close() }
  return out;
}

export async function libraryNames(all) {
  if (!all.browser) throw new Error('this part needs --browser');
  const out = await withLibrary(await import('../../library/index.mjs'), all);
  if (!all.playwright) return out;
  const file = ['index.mjs', 'index.js'].map(f => join(all.playwright, f)).find(existsSync);
  const other = new Map((await withLibrary(await import(pathToFileURL(file).href).then(m => m.default ?? m), all)).map(r => [r.id, r]));
  for (const r of out) { const o = other.get(r.id); r.why = `${r.why ?? ''} [Playwright: ${o?.state ?? 'nothing'}]`; if (o?.state !== r.state) r.unlike = true }
  console.log(`names-library: ${out.filter(r => r.unlike).length} of ${out.length} differ from Playwright`);
  for (const r of out) if (r.unlike) console.log(`  UNLIKE ${r.id}: ${r.state} ${r.why}`);
  return out;
}

/** The names that the engine shows for links, buttons and fields. */
export async function engineNames({ files, probeAt }) {
  const out = [], pages = files.under(PAGES).filter(f => /data-expectedlabel/.test(files.text(f)));
  probe(probeAt, pages.map(f => ({ op: 'page', a: `http://${HOST}/${f}`, kind: 'text/html; charset=utf-8', hex: hex(files.bytes(f)) }))).forEach((r, k) => {
    const f = pages[k], page = files.text(f);
    if (r.crash) return out.push({ id: `${f} | (all of it)`, state: 'fail', why: r.text });
    const shown = new Set();
    r.list.forEach((l, i) => {
      const [tag, want, test, id] = l.split('\t');
      if (!want && !new RegExp(`data-testname="${test.replace(/[^\w ]/g, '\\$&')}"`).test(page)) return;
      if (!l.split('\t')[2] && !want) return;
      shown.add(test || want);
      const m = new RegExp(`\\[${i} (?:(?:button|field|choice|checkbox|radio|switch|tab|menuitem|option|link|file) ?)?(?:"([^"]*)")?([^\\]]*)\\]`).exec(r.text), link = new RegExp(`\\[${i} ([^\\]]*)\\]`).exec(r.text)?.[1];
      const got = m?.[1] ?? (/^(button|field|choice|checkbox|radio|switch|tab|menuitem|option|file)\b/.test(link ?? '') ? '' : link ?? '');
      out.push({ id: `${f} | ${test || want}`, state: got.trim() === want.trim() ? 'pass' : 'fail', why: `${tag}${id ? ` id=${id}` : ''}: got ${say(got)}, expected ${say(want)}` });
    });
    const rest = (page.match(/data-expectedlabel/g)?.length ?? 0) - shown.size;
    for (let i = 0; i < rest; i++) out.push({ id: `${f} | element ${i + 1} without a number`, state: 'left', why: 'no link, button or field that the engine shows with a name' });
  });
  return out;
}

/** innerText: the engine has marks of its own (`# `, `- `, ` | `, numbers) and no style sheets, so only the words and their lines are compared. */
export async function text({ files, probeAt }) {
  const D = 'html/dom/elements/the-innertext-and-outertext-properties/', f = `${D}getter-tests.js`, out = [], asks = [];
  const h = new Harness(files, { testText: (html, want, name) => asks.push({ html, want, name }), testTextInSVG: (html, want, name) => asks.push({ html: `<svg>${html}`, want, name }) });
  try { h.run(files.text(f), f) } catch (e) { out.push({ id: `${f} | (the end of it)`, state: 'left', why: e.message }) }
  const some = asks.filter(t => { const why = /display:none/.test(t.html) && t.want ? 'asks a hidden element for its text, which an agent never sees' : /style=|<style|class=/.test(t.html) && !/^<div style='(display:none|visibility:hidden)'>/.test(t.html) ? 'needs style sheets, which the engine does not read' : /class='poke'|\\u0000/.test(t.html) ? 'a script changes the page first' : /<(button|input|select|textarea|a href|audio|video|iframe|canvas|img|summary|details|dialog)/.test(t.html) ? 'the engine shows this with words of its own' : ''; if (why) out.push({ id: `${f} | ${t.name}: ${say(t.html)}`, state: 'left', why }); return !why });
  const plain = s => s.replace(/[\u00ad\u200b]/g, '').split('\n').map(l => l.replace(/[ \t\xa0]+/g, ' ').trim()).filter(Boolean).join('\n');
  probe(probeAt, some.map(t => ({ op: 'page', a: `http://${HOST}/`, kind: 'text/html; charset=utf-8', hex: hex(`<!doctype html><body>${t.html}`) }))).forEach((r, i) => {
    const t = some[i], got = plain(r.text.split('\n').map(l => l.replace(/^(#+|-) /, '').replace(/ \|( |$)/g, '\t$1')).join('\n')), want = plain(t.want);
    out.push({ id: `${f} | ${t.name}: ${say(t.html)}`, state: got === want ? 'pass' : 'fail', why: `got ${say(got)}, expected ${say(want)}` });
  });
  for (const g of files.under(new RegExp(`^${D}.*(html|window\\.js|setter-tests\\.js)$`))) if (!/getter\.html/.test(g)) out.push({ id: `${g} | (all of it)`, state: 'left', why: 'sets text or changes the page with a script' });
  return out;
}
