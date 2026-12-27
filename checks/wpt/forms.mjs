// html/semantics/forms: what a form sends. The tests there submit from a script; here the same form gets a button, which the engine clicks.
import { HOST, Harness, Left, hex, probe, scriptsOf } from './base.mjs';

const say = x => JSON.stringify(x)?.slice(0, 220), F = 'html/semantics/forms/';
const safe = s => String(s).replace(/[&"<>\r\n]/g, c => `&#${c.charCodeAt(0)};`);
const noScripts = html => html.replace(/<script[\s\S]*?<\/script>/g, '');

export async function forms({ files, probeAt }) {
  const out = [], asks = [];
  /** A page, what is done on it, and what must come out: `check` gets the list of the probe (`go`, address, kind, content) and gives what is wrong. */
  const ask = (id, html, acts, check, a = `http://${HOST}/x/page.html`) => asks.push({ id, check, ask: { op: 'page', a, kind: 'text/html; charset=utf-8', hex: hex(html), acts } });
  const is = (at, want) => r => r[at] === want ? '' : `got ${say(r[at] ?? r)}, expected ${say(want)}`;
  const question = want => r => is(0, want)([r[1]?.split('?')[1] ?? say(r)]);
  const left = (id, why) => out.push({ id, state: 'left', why });

  // ---- One field with every kind of character: urlencoded, multipart, text/plain
  for (const f of ['urlencoded2', 'multipart-formdata', 'text-plain']) {
    const file = `${F}form-submission-0/${f}.window.js`, list = [];
    const h = new Harness(files, { File: class { constructor() { this.file = true } }, formSubmissionTemplate: (kind, build = x => x) => t => list.push({ ...t, kind, build }) });
    h.run(files.text(file), file);
    for (const t of list) {
      const id = `${file} | ${t.description}`;
      left(`${id} (formdata event)`, 'a script adds the field');
      if (t.value?.file) { left(id, 'a file, which the engine does not send'); continue }
      if (/\0/.test(t.name + t.value)) { left(id, 'a zero cannot be written in HTML, only a script can put it there'); continue }
      ask(id, `<form action=/to method=post enctype="${t.kind}" accept-charset="${t.formEncoding ?? 'utf-8'}"><input type=hidden name="${safe(t.name.toWellFormed())}" value="${safe(t.value.toWellFormed())}"><button id=go>go</button></form>`, ['click go'], r => {
        const got = r[3], want = t.build(t.expected, got ?? '');
        // The expected text has a character for each byte.
        const bytes = t.kind.startsWith('multi') || t.kind.startsWith('text') ? Buffer.from(got ?? '', 'utf8').toString('latin1') : got;
        return bytes === want ? '' : `got ${say(got ?? r)}, expected ${say(want)}`;
      });
    }
  }

  // ---- Small forms in tables
  const table = (file, expression, more = {}) => { const h = new Harness(files, { document: { getElementById: () => ({}) }, async_test: () => ({}), ...more }); try { for (const s of scriptsOf(files.text(file))) h.run(s) } catch {} return h.get(expression) };
  for (const t of table(`${F}form-submission-0/url-encoded.html`, 'simple_tests')) ask(`${F}form-submission-0/url-encoded.html | ${t.name}`, `<form action="/common/blank.html">${t.input}<button id=go>go</button></form>`, ['click go'], question(t.output));
  for (const t of table(`${F}form-submission-0/submit-entity-body.html`, 'simple_tests')) {
    let how;
    t.submitaction({ getElementById: id => ({ submit: () => { how = 'go' }, click: () => { how = id } }) });
    const plain = { 'application/x-www-form-urlencoded': 'foo=bara', 'text/plain': 'qux=baz\r\n', 'multipart/form-data': '--MARK\r\nContent-Disposition: form-data; name="foo"\r\n\r\nbar\r\n--MARK--\r\n' };
    ask(`${F}form-submission-0/submit-entity-body.html | ${t.name}`, `<form action=/to method=post enctype="${t.enctype}">${t.input}${t.submitelement}${how === 'go' ? '<button id=go>go</button>' : ''}</form>`, [`click ${how}`], is(3, t.expected_body ?? plain[t.enctype]));
  }
  {
    const file = `${F}form-submission-0/form-submit-action.html`;
    for (const kind of ['button', 'input']) for (const t of table(file, 'test_cases', { top: null })) {
      const at = (name, x) => x === null ? '' : ` ${name}="${x}"`, own = t.formOwnerAction !== null;
      ask(`${file} | ${kind} - ${t.name}`, `${own ? `<form id=other${at('action', t.formOwnerAction)}></form>` : ''}<form${at('action', t.formAction)}><${kind} type=submit id=go${at('formaction', t.submitterFormAction)}${own ? ' form=other' : ''}>x${kind === 'button' ? '</button>' : ''}</form>`, ['click go'], r => is(0, `/x/${t.expected ?? 'page.html'}`)([r[1] && new URL(r[1]).pathname]));
    }
  }
  // The pages with forms that these tests load in a frame.
  for (const [file, src, action, want] of [
    ['form-action-submission.html', 'form-with-action.sub.html', 'target/form-action-url-target.html', 'target/form-action-url-target.html'], ['form-action-submission.html', 'form-with-action.sub.html', '', 'form-with-action.sub.html'], ['form-action-submission.html', 'form-no-action.html', '', 'form-no-action.html'],
    ['form-action-submission-with-base-url.html', 'form-with-action-and-base.sub.html', 'form-action-url-target.html', 'target/form-action-url-target.html'], ['form-action-submission-with-base-url.html', 'form-with-action-and-base.sub.html', '', 'form-with-action-and-base.sub.html'], ['form-action-submission-with-base-url.html', 'form-no-action-with-base.html', '', 'form-no-action-with-base.html'],
  ]) {
    const dir = `http://${HOST}/${F}the-form-element/resources/`;
    ask(`${F}the-form-element/${file} | ${src} with "${action}"`, noScripts(files.text(`${F}the-form-element/resources/${src}`)).replaceAll('{{GET[action]}}', action).replace('type="submit"', 'type=submit id=go'), ['click go'], is(1, `${dir}${want}?name=value`), `${dir}${src}?action=${encodeURIComponent(action)}`);
  }
  {
    const file = `${F}form-submission-0/constructing-form-data-set.html`, page = noScripts(files.text(file)).replace('</form>', '<button id=go>go</button></form>');
    ask(`${file} | _charset_ control sets the expected encoding name.`, page, ['click go'], question('_charset_=windows-1252'));
    ask(`${file} | The button cannot be setted if it is not a submitter.`, page, ['click submit'], question('foo=&submit=true'));
    left(`${file} | (the rest)`, 'asks FormData in a script');
    const other = `${F}the-input-element/hidden-charset-case-sensitive.html`;
    ask(`${other} | keyword _charset_`, noScripts(files.text(other)).replace('</form>', '<button id=go>go</button></form>'), ['click go'], question('_charset_=UTF-8&_CHARSET_=UTF-8&_ChArSeT_=UTF-8&_char%C5%BFet_='));
    ask(`${F}form-submission-0/action-encoding.html | Encoding of form action URL`, '<meta charset=windows-1252><form method=post action="?end=&#xDF;"><button id=go>go</button></form>', ['click go'], r => is(0, 'end=%DF')([r[1]?.split('?')[1]]));
    asks.at(-1).ask.kind = 'text/html';
  }
  // ---- Which form a field belongs to. What each form sends tells it.
  {
    const file = `${F}form-control-infrastructure/form_owner_and_table`, named = h => noScripts(h).replace(/id='?"?(input\d)'?"?/g, 'id=$1 name=$1').replace("form='form1'></td></tr>", "form='form1'></td></tr><tr><td><button id=go>go</button><button id=go1 form=form1>go</button></td></tr>");
    ask(`${file}.html | input1 and input3 belong to form2`, named(files.text(`${file}.html`)), ['click go'], question('input1=&input3='));
    ask(`${file}.html | input2 belongs to form1`, named(files.text(`${file}.html`)), ['click go1'], question('input2='));
    ask(`${file}_3.html | a form between the rows of a table has the field in them`, noScripts(files.text(`${file}_3.html`)).replace('<input>', '<input name=a><button id=go>go</button>'), ['click go'], question('a='));
    left(`${file}_2.html | (all of it)`, 'a script removes the form while the page is read');
    left(`${file}_3.html | (the rest)`, 'moves elements by a script');
  }
  // ---- Disabled groups. Which fields these pages say are disabled is read from their own checks.
  for (const file of files.under(/the-fieldset-element\/disabled-00[12]\.x?html$/)) {
    const page = files.text(file), say = [...page.matchAll(/assert_(true|false)\((?:document\.getElementById\(['"]([\w-]+)['"]\)|(\w+))\.willValidate/g)].map(m => [m[2] ?? m[3], m[1] === 'true' ? 'on' : 'off']);
    // What is asked again comes after a change by a script.
    for (const [id, want] of say.filter(([id], i) => say.findIndex(x => x[0] === id) === i)) ask(`${file} | ${id} is ${want}`, noScripts(page), [`off ${id}`], is(0, want));
    if (!say.length) left(`${file} | (all of it)`, 'disables groups by a script');
  }

  // ---- Fields that are not filled in as the page wants. A browser does not send such a form.
  for (const [file, what] of [['valueMissing', 'valueMissing'], ['valueMissing-weekmonth', 'valueMissing'], ['typeMismatch', 'typeMismatch'], ['patternMismatch', 'patternMismatch'], ['rangeOverflow', 'rangeOverflow'], ['rangeOverflow-weekmonth', 'rangeOverflow'], ['rangeUnderflow', 'rangeUnderflow'], ['rangeUnderflow-weekmonth', 'rangeUnderflow'], ['stepMismatch', 'stepMismatch']]) {
    const f = `${F}constraints/form-validation-validity-${file}.html`;
    let list = [];
    const h = new Harness(files, { File: class {}, Date, document: { getElementById: () => ({}) }, validator: { run_test: x => { list = x } } });
    h.run(scriptsOf(files.text(f)).join('\n'), f);
    for (const g of list) for (const type of g.types?.length ? g.types : ['']) for (const t of g.testData) {
      const c = t.conditions, id = `${f} | ${t.name.replace('[target]', `[${g.tag}${type ? ` type=${type}` : ''}]`)}`;
      if (t.expected === undefined || c.files !== undefined || g.tag === 'select' && c.value === undefined && !c.innerHTML) { left(id, 'needs a script'); continue }
      const at = Object.entries(c).filter(([k, x]) => !['value', 'checked', 'name', 'innerHTML'].includes(k) && x !== false && x !== null).map(([k, x]) => x === true ? k : `${k}="${safe(x)}"`).join(' ');
      const value = c.value === undefined || c.value === null ? undefined : String(c.value);
      const field = g.tag === 'textarea' ? `<textarea name=a ${at}>${safe(value ?? '')}</textarea>` : g.tag === 'select' ? `<select name=a ${at}><option value="${safe(value ?? '')}">x</select>` : `<input name="${c.name ?? 'a'}" ${type ? `type=${type}` : ''} ${at} ${value === undefined ? '' : `value="${safe(value)}"`}${c.checked ? ' checked' : ''}>`;
      ask(id, `<form action=/to method=post>${field}<button id=go>go</button></form>`, ['click go'], r => (r[0] === 'go') !== t.expected ? '' : r[0] === 'go' ? 'the form was sent' : `the form was not sent: ${r}`);
    }
  }
  for (const f of files.under(new RegExp(`^${F}(constraints|form-submission-0|form-submission-target|form-control-infrastructure|the-form-element|the-label-element|the-button-element|the-option-element|the-textarea-element|attributes-common-to-form-controls)/[^/]*\\.(html|window\\.js)$`)))
    if (!asks.some(a => a.id.startsWith(f)) && !out.some(r => r.id.startsWith(f)) && !/-ref\.html$/.test(f)) left(`${f} | (all of it)`, /manual/.test(f) ? 'for a person to try' : 'watches or makes the form with scripts');

  probe(probeAt, asks.map(a => a.ask)).forEach((r, i) => { const why = r.crash ? r.text : asks[i].check(r.list); out.push({ id: asks[i].id, state: why ? 'fail' : 'pass', why }) });
  return out;
}
