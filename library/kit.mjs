// What runs inside a page, in a world of its own that the scripts of the page cannot see: finding elements, reading them and looking whether they can be used.
// The whole function goes to the page as text, so it may use nothing from outside.
// Lists and rules for roles, names and states are derived from Playwright, Copyright (c) Microsoft Corporation, Apache License 2.0 (LICENSE-APACHE), and were changed.
export function kit() {
  const kept = new Map(), numbers = new WeakMap();
  let last = 0;
  const keep = e => { let n = numbers.get(e); if (!n || !kept.has(n)) { n = ++last; numbers.set(e, n); kept.set(n, e) } return n };
  const el = n => kept.get(n);

  // ---- The tree with open shadow roots

  const up = e => e.parentElement ?? (e.parentNode instanceof ShadowRoot ? e.parentNode.host : null);
  const roots = root => {
    const out = [root], more = r => { for (const e of r.querySelectorAll('*')) if (e.shadowRoot) { out.push(e.shadowRoot); more(e.shadowRoot) } };
    if (root.shadowRoot) { out.push(root.shadowRoot); more(root.shadowRoot) }
    more(root);
    return out;
  };
  /** All elements below, in the order of the page; what is in a shadow root comes before the children of its host. */
  const all = root => {
    if (roots(root).length === 1) return [...root.querySelectorAll('*')];
    const out = [], walk = r => { for (const e of r.children) { out.push(e); if (e.shadowRoot) walk(e.shadowRoot); walk(e) } };
    if (root.shadowRoot) walk(root.shadowRoot);
    walk(root);
    return out;
  };
  const sorted = (list, root) => {
    const place = new Map(all(root).map((e, i) => [e, i]));
    return [...new Set(list)].sort((a, b) => (place.get(a) ?? -1) - (place.get(b) ?? -1));
  };

  // ---- Text

  const plain = s => s.replace(/[\u200b\u00ad]/g, '').trim().replace(/\s+/g, ' ');
  const skipped = e => ['SCRIPT', 'NOSCRIPT', 'STYLE'].includes(e.nodeName) || document.head?.contains(e);
  /** The whole text of an element, and the pieces of text that are its own. */
  const textOf = (texts, root) => {
    let t = texts.get(root);
    if (t) return t;
    t = { full: '', plain: '', own: [] };
    if (!skipped(root)) {
      if (root instanceof HTMLInputElement && (root.type === 'submit' || root.type === 'button')) t = { full: root.value, plain: plain(root.value), own: [root.value] };
      else {
        let now = '';
        const end = () => { if (now) t.own.push(now); now = '' };
        for (const c of root.childNodes) {
          if (c.nodeType === 3) { t.full += c.nodeValue; now += c.nodeValue; continue }
          if (c.nodeType === 8) continue;
          end();
          if (c.nodeType === 1) t.full += textOf(texts, c).full;
        }
        end();
        if (root.shadowRoot) t.full += textOf(texts, root.shadowRoot).full;
        t.plain = plain(t.full);
      }
    }
    texts.set(root, t);
    return t;
  };
  const tester = v => {
    if (v.re) { const re = new RegExp(...v.re); return t => { re.lastIndex = 0; return re.test(t.full) } }
    const text = plain(v.text);
    if (!v.exact) { const low = text.toLowerCase(); return t => t.plain.toLowerCase().includes(low) }
    if (v.own) return text ? t => t.own.some(o => plain(o) === text) : t => !t.own.length;
    return t => t.plain === text;
  };
  /** Whether an element is the smallest one with this text. */
  const smallest = (texts, e, test) => {
    if (skipped(e) || !test(textOf(texts, e))) return false;
    for (const c of e.children) if (test(textOf(texts, c))) return false;
    return !(e.shadowRoot && test(textOf(texts, e.shadowRoot)));
  };
  const value = (v, s) => v.re ? new RegExp(...v.re).test(s) : v.exact ? s === v.text : s.toLowerCase().includes(v.text.toLowerCase());

  // ---- CSS

  const cssMatch = (c, e, list) => list.some(steps => stepMatch(c, e, steps, steps.length - 1));
  const stepMatch = (c, e, steps, i) => {
    const s = steps[i];
    if (s.css && !e.matches(s.css) || !s.own.every(o => ownMatch(c, e, o))) return false;
    if (!i && !s.join) return true;
    // The first step of `:has(> b)` is joined to the element itself.
    const before = x => i ? stepMatch(c, x, steps, i - 1) : x === c.scope;
    // What is above the starting point does not count.
    const parent = x => x === c.scope ? null : up(x);
    if (s.join === '>') { const p = parent(e); return !!p && before(p) }
    if (s.join === ' ') { for (let p = parent(e); p; p = parent(p)) if (before(p)) return true; return false }
    if (e === c.scope) return false;
    if (s.join === '+') return !!e.previousElementSibling && before(e.previousElementSibling);
    for (let p = e.previousElementSibling; p; p = p.previousElementSibling) if (before(p)) return true;
    return false;
  };
  const ownMatch = (c, e, o) => {
    switch (o.name) {
      case 'scope': return c.scope.nodeType === 9 ? e === c.scope.documentElement : e === c.scope;
      case 'visible': return visible(e);
      case 'has-text': return !skipped(e) && tester(o.value)(textOf(c.texts, e));
      case 'text': case 'text-is': case 'text-matches': return smallest(c.texts, e, tester(o.value));
      case 'is': case 'where': return cssMatch(c, e, o.css);
      case 'not': return !cssMatch(c, e, o.css);
      case 'light': return e.getRootNode() === document && e.matches(o.body);
      case 'nth-match': return cssAll({ ...c }, c.scope, o.css)[o.n - 1] === e;
      case 'has': {
        const inside = { ...c, scope: e }, beside = o.css.some(s => '+~'.includes(s[0].join || ' ') && s[0].join !== ' ');
        const from = beside && up(e) || e;
        return all(from).some(x => x !== e && o.css.some(s => stepMatch(inside, x, s[0].join ? s : [{ ...s[0], join: ' ' }, ...s.slice(1)], s.length - 1)));
      }
    }
  };
  const cssAll = (c, root, list) => {
    const many = roots(root), out = [];
    c = { ...c, scope: root };
    for (const steps of list) {
      const css = steps.at(-1).css || '*';
      const candidates = many.length === 1 ? root.querySelectorAll(css) : all(root).filter(e => e.matches(css));
      const easy = steps.length === 1 && !steps[0].own.length;
      for (const e of candidates) if (easy || stepMatch(c, e, steps, steps.length - 1)) out.push(e);
    }
    return list.length > 1 ? sorted(out, root) : out;
  };

  // ---- Roles and names, after WAI-ARIA, HTML-AAM and accname

  const ROLES = new Set('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox command complementary composite contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img input insertion landmark link list listbox listitem log main marquee math meter menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option paragraph presentation progressbar radio radiogroup range region roletype row rowgroup rowheader scrollbar search searchbox section sectionhead select separator slider spinbutton status strong structure subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem widget window mark'.split(' ').filter(r => !['command', 'composite', 'input', 'landmark', 'range', 'roletype', 'section', 'sectionhead', 'select', 'structure', 'widget', 'window'].includes(r)));
  const GLOBAL = ['atomic', 'busy', 'controls', 'current', 'describedby', 'details', 'dropeffect', 'flowto', 'grabbed', 'hidden', 'keyshortcuts', 'label', 'labelledby', 'live', 'owns', 'relevant', 'roledescription'];
  const UNNAMED = ['caption', 'code', 'deletion', 'emphasis', 'generic', 'insertion', 'paragraph', 'presentation', 'strong', 'subscript', 'superscript'];
  /** Has it a property that every element may have? A name does not count where the role allows none. */
  const global = (e, r) => GLOBAL.some(a => e.hasAttribute('aria-' + a) && !(UNNAMED.includes(r) && (a === 'label' || a === 'labelledby')) && !(r === 'generic' && a === 'roledescription'));
  const named = e => e.hasAttribute('aria-label') || e.hasAttribute('aria-labelledby');
  const focusable = e => !nativeOff(e) && (['BUTTON', 'DETAILS', 'SELECT', 'TEXTAREA'].includes(e.nodeName) || (e.nodeName === 'A' || e.nodeName === 'AREA') && e.hasAttribute('href') || e.nodeName === 'INPUT' && e.type !== 'hidden' || e.hasAttribute('tabindex') && !isNaN(+e.getAttribute('tabindex')));
  const inSection = e => { for (let p = up(e); p; p = up(p)) if (['ARTICLE', 'ASIDE', 'MAIN', 'NAV', 'SECTION'].includes(p.nodeName) || ['article', 'complementary', 'main', 'navigation', 'region'].includes(p.getAttribute('role'))) return true; return false };
  const gridLike = e => ['grid', 'treegrid'].includes(role(e.closest('table')));
  const SIMPLE = {
    ARTICLE: 'article', ASIDE: 'complementary', BLOCKQUOTE: 'blockquote', BUTTON: 'button', CAPTION: 'caption', CODE: 'code', DATALIST: 'listbox', DD: 'definition', DEL: 'deletion', DETAILS: 'group', DFN: 'term', DIALOG: 'dialog', DT: 'term', EM: 'emphasis', FIELDSET: 'group', FIGURE: 'figure',
    H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading', HR: 'separator', HTML: 'document', INS: 'insertion', LI: 'listitem', MAIN: 'main', MARK: 'mark', MATH: 'math', MENU: 'list', METER: 'meter', NAV: 'navigation', OL: 'list', OPTGROUP: 'group', OPTION: 'option', OUTPUT: 'status', P: 'paragraph', PROGRESS: 'progressbar',
    SEARCH: 'search', STRONG: 'strong', SUB: 'subscript', SUP: 'superscript', SVG: 'img', TABLE: 'table', TBODY: 'rowgroup', TFOOT: 'rowgroup', THEAD: 'rowgroup', TEXTAREA: 'textbox', TIME: 'time', TR: 'row', UL: 'list',
  };
  const implicit = e => {
    const n = e.nodeName.toUpperCase();
    switch (n) {
      case 'A': case 'AREA': return e.hasAttribute('href') ? 'link' : '';
      case 'HEADER': return inSection(e) ? '' : 'banner';
      case 'FOOTER': return inSection(e) ? '' : 'contentinfo';
      case 'FORM': return named(e) ? 'form' : '';
      case 'SECTION': return named(e) ? 'region' : '';
      case 'IMG': return e.getAttribute('alt') === '' && !e.getAttribute('title') && !global(e) && !focusable(e) ? 'presentation' : 'img';
      case 'SELECT': return e.multiple || e.size > 1 ? 'listbox' : 'combobox';
      case 'TD': return gridLike(e) ? 'gridcell' : 'cell';
      case 'TH': {
        const s = e.getAttribute('scope');
        if (s === 'col' || s === 'colgroup') return 'columnheader';
        if (s === 'row' || s === 'rowgroup') return 'rowheader';
        // Without a scope: a head for its row when there is data beside it.
        const row = e.parentElement;
        return !row || [...row.children].every(c => c.nodeName === 'TH') || !e.previousElementSibling && !e.nextElementSibling ? 'columnheader' : 'rowheader';
      }
      case 'INPUT': {
        const t = e.type;
        if (['email', 'tel', 'text', 'url', 'search'].includes(t)) {
          const list = e.getAttribute('list') && e.getRootNode().getElementById?.(e.getAttribute('list'));
          return list?.nodeName === 'DATALIST' ? 'combobox' : t === 'search' ? 'searchbox' : 'textbox';
        }
        return { hidden: '', button: 'button', submit: 'button', reset: 'button', image: 'button', file: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton' }[t] ?? 'textbox';
      }
    }
    return SIMPLE[n] ?? '';
  };
  const PARENTS = { LI: ['UL', 'OL', 'MENU'], DD: ['DL', 'DIV'], DT: ['DL', 'DIV'], TBODY: ['TABLE'], THEAD: ['TABLE'], TFOOT: ['TABLE'], TR: ['TBODY', 'THEAD', 'TFOOT', 'TABLE'], TD: ['TR'], TH: ['TR'] };
  const role = e => {
    if (!e) return '';
    // In capitals it is no role, as in Playwright. The standard and browsers allow them.
    const own = (e.getAttribute('role') ?? '').split(' ').map(r => r.trim()).find(r => ROLES.has(r));
    if (own && own !== 'none' && own !== 'presentation') return own;
    const r = implicit(e);
    if (own && !global(e, r) && !focusable(e)) return own;
    // The parts of a list or table that is only there for its looks are, too.
    if (r && !own) for (let c = e; PARENTS[c.nodeName] && up(c) && PARENTS[c.nodeName].includes(up(c).nodeName); c = up(c)) {
      const p = (up(c).getAttribute('role') ?? '').trim();
      if ((p === 'none' || p === 'presentation') && !global(up(c), p) && !focusable(up(c))) return p;
    }
    return r;
  };

  const style = (e, part) => e.ownerDocument.defaultView?.getComputedStyle(e, part);
  /** Hidden for assistive technology: not shown, or marked as hidden. */
  const ariaHidden = (memo, e) => {
    if (memo.has(e)) return memo.get(e);
    let h = false;
    if (['STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE'].includes(e.nodeName)) h = true;
    else {
      const s = style(e);
      // An element without a box of its own is there when something in it is.
      if (s?.display === 'contents' && e.nodeName !== 'SLOT') h = ![...e.childNodes].some(c => c.nodeType === 1 ? !ariaHidden(memo, c) : c.nodeType === 3 && drawn(c));
      else if (s?.visibility !== 'visible' && e.nodeName !== 'SLOT') h = true;
      else if (e.nodeName !== 'OPTION' && e.nodeName !== 'OPTGROUP' && shut(e)) h = true;
      else h = away(memo, e);
    }
    memo.set(e, h);
    return h;
  };
  const drawn = t => { const r = document.createRange(); r.selectNode(t); const b = r.getBoundingClientRect(); return b.width > 0 && b.height > 0 };
  const shut = e => { const d = e.parentElement; for (let c = e, p = d; p; c = p, p = p.parentElement) if (p.nodeName === 'DETAILS' && !p.open && !(c.nodeName === 'SUMMARY' && c === p.querySelector(':scope > summary'))) return true; return false };
  const away = (memo, e) => {
    const m = memo.away ??= new Map();
    if (m.has(e)) return m.get(e);
    // A child of a shadow host that no slot takes is not shown.
    let h = !!e.parentElement?.shadowRoot && !e.assignedSlot;
    h ||= style(e)?.display === 'none' || e.getAttribute('aria-hidden')?.toLowerCase() === 'true';
    if (!h) { const p = e.assignedSlot ?? up(e); if (p) h = away(memo, p) }
    m.set(e, h);
    return h;
  };

  const ids = (e, attribute) => {
    const root = e.getRootNode(), out = [];
    for (const id of (e.getAttribute(attribute) ?? '').split(' ').filter(Boolean)) { const x = root.querySelector?.('#' + CSS.escape(id)); if (x && !out.includes(x)) out.push(x) }
    return out;
  };
  const FROM_CONTENT = new Set(['button', 'cell', 'checkbox', 'columnheader', 'gridcell', 'heading', 'link', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'row', 'rowheader', 'switch', 'tab', 'tooltip', 'treeitem']);
  const NO_NAME = new Set(['caption', 'code', 'definition', 'deletion', 'emphasis', 'generic', 'insertion', 'mark', 'paragraph', 'presentation', 'none', 'strong', 'subscript', 'superscript', 'term', 'time', 'suggestion']);
  const flat = s => s.replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ').trim();
  const name = (memo, e, hidden) => {
    const names = hidden ? memo.all ??= new Map() : memo.names ??= new Map();
    if (names.has(e)) return names.get(e);
    const n = NO_NAME.has(role(e)) ? '' : flat(part(memo, e, { seen: new Set(), top: true, bare: hidden }));
    names.set(e, n);
    return n;
  };
  /** The name of an element, or what it adds to the name of another. `via`: 'ref' for aria-labelledby, 'label' for <label>, 'inside' for content. */
  const part = (memo, e, c) => {
    if (c.seen.has(e)) return '';
    // What is hidden counts only when something points at it, and then with all that is in it.
    const pointed = c.via === 'ref' || c.via === 'label' || c.bare;
    if (!c.top && ariaHidden(memo, e) && !(pointed && (c.bare || c.via !== 'inside'))) { c.seen.add(e); return '' }
    const bare = c.bare || (c.via === 'ref' || c.via === 'label') && ariaHidden(memo, e);
    const r = role(e), n = e.nodeName.toUpperCase();
    if (c.via !== 'ref' && !c.reffed) {
      const refs = ids(e, 'aria-labelledby');
      if (refs.length) { const t = refs.map(x => part(memo, x, { seen: c.seen, via: 'ref', reffed: true })).join(' '); if (t) return t }
    }
    // A field inside a label gives its value.
    if (c.inLabel && !c.top && (c.via === 'inside')) {
      if (r === 'textbox' || r === 'searchbox') { c.seen.add(e); return 'value' in e ? e.value : e.textContent ?? '' }
      if (r === 'combobox' || r === 'listbox') { c.seen.add(e); const o = n === 'SELECT' ? [...e.selectedOptions] : [...e.querySelectorAll('[role=option][aria-selected=true]')]; if (n === 'SELECT' && !o.length && e.options.length) o.push(e.options[0]); return !o.length && n === 'INPUT' ? e.value : o.map(x => part(memo, x, { ...c, via: 'inside' })).join(' ') }
      if (['progressbar', 'scrollbar', 'slider', 'spinbutton', 'meter'].includes(r)) { c.seen.add(e); return e.getAttribute('aria-valuetext') ?? e.getAttribute('aria-valuenow') ?? e.getAttribute('value') ?? '' }
      if (r === 'menu') { c.seen.add(e); return '' }
    }
    const label = (e.getAttribute('aria-label') ?? '').trim();
    if (label) { c.seen.add(e); return label }
    if (r !== 'presentation' && r !== 'none') {
      const t = native(memo, e, n, c);
      if (t !== undefined) { c.seen.add(e); return t }
    }
    if (FROM_CONTENT.has(r) || !c.top || n === 'SUMMARY' && c.top) {
      c.seen.add(e);
      const t = content(memo, e, { ...c, top: false, via: 'inside', bare, inLabel: true, seen: c.seen });
      if (c.top ? flat(t) : t) return t;
    }
    if (r !== 'presentation' && r !== 'none' || n === 'IFRAME') { c.seen.add(e); const t = e.getAttribute('title') ?? ''; if (t.trim()) return t }
    c.seen.add(e);
    return '';
  };
  const labels = (memo, e, c) => [...e.labels ?? []].map(l => part(memo, l, { seen: new Set([e]), via: 'label', inLabel: true })).filter(Boolean).join(' ');
  const native = (memo, e, n, c) => {
    const title = e.getAttribute('title') ?? '';
    if (n === 'INPUT' && ['button', 'submit', 'reset'].includes(e.type)) { const v = e.value || ''; if (v.trim()) return v; return e.type === 'submit' ? 'Submit' : e.type === 'reset' ? 'Reset' : title }
    if (n === 'INPUT' && e.type === 'file') return labels(memo, e, c) || 'Choose File';
    if (n === 'INPUT' && e.type === 'image') { const l = labels(memo, e, c); if (l) return l; const a = e.getAttribute('alt') ?? ''; return a.trim() ? a : title.trim() ? title : 'Submit' }
    if (n === 'BUTTON') { const l = labels(memo, e, c); return c.top && l ? l : undefined }
    if (n === 'OUTPUT') { const l = labels(memo, e, c); return l || title }
    if (['TEXTAREA', 'SELECT', 'INPUT'].includes(n)) {
      const l = labels(memo, e, c);
      if (l) return l;
      const hint = n === 'TEXTAREA' || n === 'INPUT' && ['text', 'password', 'search', 'tel', 'email', 'url', 'number'].includes(e.type), p = e.getAttribute('placeholder') ?? '';
      return hint && !title ? p : title;
    }
    if (n === 'METER' || n === 'PROGRESS') return labels(memo, e, c) || title;
    const child = { FIELDSET: 'LEGEND', FIGURE: 'FIGCAPTION', TABLE: 'CAPTION' }[n];
    if (child) { for (const x of e.children) if (x.nodeName === child) return part(memo, x, { seen: c.seen, via: 'label', inLabel: true }); return n === 'TABLE' && e.getAttribute('summary') ? e.getAttribute('summary') : title }
    if (n === 'IMG' || n === 'AREA') { const a = e.getAttribute('alt') ?? ''; return a.trim() ? a : title }
    if (n === 'SVG' || e.ownerSVGElement) for (const x of e.children) if (x.nodeName.toUpperCase() === 'TITLE' && x.ownerSVGElement) return part(memo, x, { seen: new Set(), via: 'inside', inLabel: true, bare: true });
    if (e.ownerSVGElement && n === 'A') { const t = e.getAttribute('xlink:title') ?? ''; if (t.trim()) return t }
  };
  const generated = (e, which) => {
    const s = style(e, which), t = s?.content;
    if (!t || t === 'none' || t === 'normal' || s.display === 'none' || s.visibility === 'hidden') return '';
    // Texts and attributes only, or it says nothing. What stands after a slash is what is read aloud.
    let list = t.match(/"(?:[^"\\]|\\.)*"|attr\([^)]*\)|\/|[^\s"/]+/g) ?? [];
    list = list.slice(list.indexOf('/') + 1);
    if (list.some(x => x[0] !== '"' && !x.startsWith('attr('))) return '';
    const out = list.map(x => x[0] === '"' ? x.slice(1, -1).replace(/\\(?:([0-9a-f]{1,6})\s?|(.))/gi, (_, h, k) => h ? String.fromCodePoint(parseInt(h, 16)) : k) : e.getAttribute(x.slice(5, -1).trim()) ?? '').join('');
    return (s.display || 'inline') !== 'inline' ? ` ${out} ` : out;
  };
  const content = (memo, e, c) => {
    const out = [generated(e, '::before')], own = ids(e, 'aria-owns');
    const add = x => {
      if (x.nodeType === 3) return out.push(x.textContent ?? '');
      if (x.nodeType !== 1) return;
      const block = (style(x)?.display ?? 'inline') !== 'inline' || x.nodeName === 'BR', t = part(memo, x, c);
      out.push(block ? ` ${t} ` : t);
    };
    const slotted = e.nodeName === 'SLOT' ? e.assignedNodes() : [];
    if (slotted.length) slotted.forEach(add);
    else {
      for (const x of e.childNodes) if (!x.assignedSlot && !own.includes(x)) add(x);
      if (e.shadowRoot) for (const x of e.shadowRoot.childNodes) add(x);
      own.forEach(add);
    }
    out.push(generated(e, '::after'));
    return out.join('');
  };

  // ---- States

  const yes = (e, a) => { const v = e.getAttribute(a); return v === null ? undefined : v.toLowerCase() === 'true' };
  const CHECK = new Set(['checkbox', 'menuitemcheckbox', 'option', 'radio', 'switch', 'menuitemradio', 'treeitem']);
  const SELECT = new Set(['gridcell', 'option', 'row', 'tab', 'rowheader', 'columnheader', 'treeitem']);
  const EXPAND = new Set(['application', 'button', 'checkbox', 'combobox', 'gridcell', 'link', 'listbox', 'menuitem', 'row', 'rowheader', 'tab', 'treeitem', 'columnheader', 'menuitemcheckbox', 'menuitemradio', 'switch']);
  const LEVEL = new Set(['heading', 'listitem', 'row', 'treeitem']);
  const OFF = new Set(['application', 'button', 'composite', 'gridcell', 'group', 'input', 'link', 'menuitem', 'scrollbar', 'separator', 'tab', 'checkbox', 'columnheader', 'combobox', 'grid', 'listbox', 'menu', 'menubar', 'menuitemcheckbox', 'menuitemradio', 'option', 'radio', 'radiogroup', 'row', 'rowheader', 'searchbox', 'select', 'slider', 'spinbutton', 'switch', 'tablist', 'textbox', 'toolbar', 'tree', 'treegrid', 'treeitem']);
  const READONLY = new Set(['checkbox', 'combobox', 'grid', 'gridcell', 'listbox', 'radiogroup', 'slider', 'spinbutton', 'textbox', 'columnheader', 'rowheader', 'searchbox', 'switch', 'treegrid']);
  const checked = e => {
    if (e.nodeName === 'INPUT' && ['checkbox', 'radio'].includes(e.type)) return e.type === 'checkbox' && e.indeterminate ? 'mixed' : e.checked;
    if (!CHECK.has(role(e))) return 'error';
    const v = e.getAttribute('aria-checked');
    return v === 'true' ? true : v === 'mixed' && role(e) !== 'radio' ? 'mixed' : false;
  };
  const selected = e => e.nodeName === 'OPTION' ? e.selected : SELECT.has(role(e)) && yes(e, 'aria-selected') === true;
  const pressed = e => { const v = role(e) === 'button' && e.getAttribute('aria-pressed'); return v === 'true' ? true : v === 'mixed' ? 'mixed' : false };
  const expanded = e => e.nodeName === 'DETAILS' ? e.open : EXPAND.has(role(e)) && e.hasAttribute('aria-expanded') ? yes(e, 'aria-expanded') : undefined;
  const level = e => /^H[1-6]$/.test(e.nodeName) ? +e.nodeName[1] : LEVEL.has(role(e)) && Number.isInteger(+e.getAttribute('aria-level')) ? Math.max(0, +e.getAttribute('aria-level')) : 0;
  const nativeOff = e => {
    if (!['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'OPTGROUP'].includes(e.nodeName)) return false;
    if (e.hasAttribute('disabled') || e.nodeName === 'OPTION' && e.closest('optgroup[disabled]')) return true;
    const set = e.closest('fieldset[disabled]');
    // The first legend of a disabled group stays usable.
    if (set) { const legend = set.querySelector(':scope > legend'); if (!legend?.contains(e)) return true; return !!set.parentElement?.closest('fieldset[disabled]') }
    return false;
  };
  const off = (e, below = false) => {
    if (!e) return false;
    if (nativeOff(e)) return true;
    const v = (below || OFF.has(role(e))) && e.getAttribute('aria-disabled')?.toLowerCase();
    return v === 'true' ? true : v === 'false' ? false : off(up(e), true);
  };

  const seen = e => {
    const s = style(e);
    if (!s) return true;
    if (!e.checkVisibility() || s.visibility !== 'visible') return false;
    return true;
  };
  const visible = e => {
    const s = style(e);
    if (!s) return true;
    if (s.display === 'contents') {
      for (const c of e.childNodes) {
        if (c.nodeType === 1 && visible(c)) return true;
        if (c.nodeType === 3) { const r = document.createRange(); r.selectNode(c); const b = r.getBoundingClientRect(); if (b.width > 0 && b.height > 0) return true }
      }
      return false;
    }
    if (!seen(e)) return false;
    const b = e.getBoundingClientRect();
    return b.width > 0 && b.height > 0;
  };

  // ---- Finding

  const NEEDS = { checked: CHECK, pressed: new Set(['button']), expanded: EXPAND, level: LEVEL, selected: SELECT };
  const byRole = (c, root, p) => {
    for (const k of ['checked', 'pressed', 'expanded', 'level', 'selected']) if (p.text && p.options[k] !== undefined && !NEEDS[k].has(p.role)) throw new Error(`"${k}" attribute is only supported for roles: ${[...NEEDS[k]].sort().map(r => `"${r}"`).join(', ')}`);
    const o = p.options, memo = c.memo;
    return all(root).filter(e => {
      if (role(e) !== p.role || !o.hidden && ariaHidden(memo, e)) return false;
      if (o.checked !== undefined && checked(e) !== o.checked || o.pressed !== undefined && pressed(e) !== o.pressed || o.selected !== undefined && selected(e) !== o.selected) return false;
      if (o.expanded !== undefined && expanded(e) !== o.expanded || o.level !== undefined && level(e) !== o.level || o.disabled !== undefined && off(e) !== o.disabled) return false;
      if (o.name === undefined) return true;
      const n = name(memo, e, !!o.hidden);
      return o.name.re ? new RegExp(...o.name.re).test(n) : o.name.exact ? n === (o.name.whole ? o.name.text : flat(o.name.text)) : n.toLowerCase().includes(flat(o.name.text).toLowerCase());
    });
  };
  const labelled = (c, e, test) => {
    const refs = ids(e, 'aria-labelledby');
    if (e.hasAttribute('aria-labelledby') && refs.length) return refs.some(x => test(textOf(c.texts, x)));
    const own = e.getAttribute('aria-label');
    if (own !== null && own.trim()) return test({ full: own, plain: plain(own), own: [own] });
    if (e.nodeName === 'INPUT' ? e.type !== 'hidden' : ['BUTTON', 'METER', 'OUTPUT', 'PROGRESS', 'SELECT', 'TEXTAREA'].includes(e.nodeName)) return [...e.labels ?? []].some(l => test(textOf(c.texts, l)));
    return false;
  };
  const xpath = (root, body) => {
    const out = [], r = document.evaluate(body.startsWith('/') && root.nodeType !== 9 ? '.' + body : body, root, null, XPathResult.ORDERED_NODE_ITERATOR_TYPE);
    for (let n; (n = r.iterateNext());) if (n.nodeType === 1) out.push(n);
    return out;
  };
  const query = (parts, root, c = { texts: new Map(), memo: new Map() }) => {
    let now = [root];
    for (const p of parts) {
      switch (p.e) {
        case 'nth': { const x = now[p.n < 0 ? now.length + p.n : p.n]; now = x ? [x] : []; continue }
        case 'visible': now = now.filter(e => visible(e) === p.yes); continue;
        case 'has': now = now.filter(e => query(p.parts, e, c).length); continue;
        case 'has-not': now = now.filter(e => !query(p.parts, e, c).length); continue;
        case 'has-text': { const t = tester(p.value); now = now.filter(e => t(textOf(c.texts, e))); continue }
        case 'has-not-text': { const t = tester(p.value); now = now.filter(e => !t(textOf(c.texts, e))); continue }
        case 'and': { const other = new Set(query(p.parts, root, c)); now = now.filter(e => other.has(e)); continue }
        case 'or': now = sorted([...now, ...query(p.parts, root, c)], root); continue;
      }
      const out = new Set();
      for (const r of now) for (const e of start(c, r, p)) out.add(e);
      now = [...out];
    }
    return now;
  };
  const start = (c, root, p) => {
    switch (p.e) {
      case 'css': return cssAll(c, root, p.css);
      case 'light': return root.querySelectorAll(p.body);
      case 'xpath': return xpath(root, p.body);
      case 'text': case 'by-text': { const t = tester(p.value); if (p.value.own && !p.value.text) return all(root).filter(e => !skipped(e) && t(textOf(c.texts, e))); return all(root).filter(e => smallest(c.texts, e, t)) }
      case 'label': { const t = tester(p.value); return all(root).filter(e => labelled(c, e, t)) }
      case 'attr': return all(root).filter(e => e.hasAttribute(p.name) && value(p.value, e.getAttribute(p.name)));
      case 'role': return byRole(c, root, p);
    }
  };

  // ---- Showing an element in a message

  const EMPTY = ['AREA', 'BASE', 'BR', 'COL', 'COMMAND', 'EMBED', 'HR', 'IMG', 'INPUT', 'KEYGEN', 'LINK', 'MENUITEM', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR'];
  const line = s => s.replace(/\n/g, '↵').replace(/\t/g, '⇆');
  const cut = (s, n) => s.length > n ? s.slice(0, n - 1) + '…' : s;
  const show = e => {
    if (e.nodeType === 3) return line(`#text=${e.nodeValue ?? ''}`);
    if (e.nodeType !== 1) return line(`<${e.nodeName.toLowerCase()} />`);
    const list = [];
    for (const { name: k, value: v } of e.attributes) if (k !== 'style') list.push(v ? ` ${k}="${v}"` : ` ${k}`);
    const has = cut(list.sort((a, b) => a.length - b.length).join(''), 500), n = e.nodeName.toLowerCase();
    if (EMPTY.includes(e.nodeName)) return line(`<${n}${has}/>`);
    const only = e.childNodes.length <= 5 && [...e.childNodes].every(c => c.nodeType === 3), text = only ? e.textContent ?? '' : e.childNodes.length ? '…' : '';
    return line(`<${n}${has}>${cut(text, 50)}</${n}>`);
  };

  // ---- Using

  /** The field that a label belongs to, or the button around something. */
  const field = e => e.matches('input, textarea, select') || e.isContentEditable ? e : e.closest('label')?.control ?? e;
  const button = e => e.matches('input, textarea, select') || e.isContentEditable ? e : e.closest('button, [role=button], a, [role=link]') ?? e;
  const frame = () => new Promise(r => requestAnimationFrame(() => r()));
  const readonly = e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.nodeName)) return e.hasAttribute('readonly');
    if (READONLY.has(role(e))) return e.getAttribute('aria-readonly') === 'true';
    if (e.isContentEditable) return false;
    throw new Error('Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly]');
  };
  const TYPES = { auxclick: 'mouse', click: 'mouse', dblclick: 'mouse', mousedown: 'mouse', mouseenter: 'mouse', mouseleave: 'mouse', mousemove: 'mouse', mouseout: 'mouse', mouseover: 'mouse', mouseup: 'mouse', mousewheel: 'mouse', keydown: 'keyboard', keyup: 'keyboard', keypress: 'keyboard', textInput: 'keyboard', touchstart: 'touch', touchmove: 'touch', touchend: 'touch', touchcancel: 'touch', pointerover: 'pointer', pointerout: 'pointer', pointerenter: 'pointer', pointerleave: 'pointer', pointerdown: 'pointer', pointerup: 'pointer', pointermove: 'pointer', pointercancel: 'pointer', gotpointercapture: 'pointer', lostpointercapture: 'pointer', focus: 'focus', blur: 'focus', drag: 'drag', dragstart: 'drag', dragend: 'drag', dragover: 'drag', dragenter: 'drag', dragleave: 'drag', dragexit: 'drag', drop: 'drag', wheel: 'wheel' };
  const CLASSES = { mouse: MouseEvent, keyboard: KeyboardEvent, touch: window.TouchEvent, pointer: PointerEvent, focus: FocusEvent, drag: DragEvent, wheel: WheelEvent };
  const NOT_FIELD = 'Node is not an <input>, <textarea> or <select> element';
  const READ = {
    textContent: e => e.textContent,
    innerText: e => { if (e.namespaceURI !== 'http://www.w3.org/1999/xhtml') throw new Error('Node is not an HTMLElement'); return e.innerText },
    innerHTML: e => e.innerHTML,
    getAttribute: (e, n) => e.getAttribute(n),
    inputValue: e => { e = field(e); if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(e.nodeName)) throw new Error(NOT_FIELD); return e.value },
    isVisible: e => visible(e), isHidden: e => !visible(e),
    isEnabled: e => !off(button(e)), isDisabled: e => off(button(e)),
    isEditable: e => { e = field(e); const r = readonly(e); return !r && !off(e) },
    isChecked: e => { e = field(e); const c = checked(e); if (c === 'error') throw new Error('Not a checkbox or radio button'); return c === 'mixed' ? false : c },
    dispatchEvent: (e, type, init) => { const k = TYPES[type]; e.dispatchEvent(new (CLASSES[k] ?? Event)(type, { bubbles: true, cancelable: true, composed: true, ...init })) },
    focus: e => { e.focus() },
    blur: e => { e.blur() },
    show: e => show(e),
  };
  let caught, moving;
  const styles = [];

  return {
    get: n => el(n) ?? null,
    keep,
    drop: list => { for (const n of list) kept.delete(n) },
    /** Finds elements: how many, and with `one` the first of them. With `strict`, more than one is a mistake. */
    find(parts, from, strict) {
      const list = query(parts, from ? el(from) : document);
      if (strict && list.length > 1) return { many: list.length, shown: list.slice(0, 10).map(show) };
      return list.length ? { id: keep(list[0]), shown: show(list[0]), visible: visible(list[0]), tag: list[0].nodeName } : null;
    },
    count: (parts, from) => query(parts, from ? el(from) : document).length,
    ids: (parts, from) => query(parts, from ? el(from) : document).map(keep),
    list: (parts, from) => query(parts, from ? el(from) : document),
    /** Finds one element and reads it in the same moment. */
    read(parts, from, strict, what, args) {
      const list = query(parts, from ? el(from) : document);
      if (strict && list.length > 1) return { many: list.length, shown: list.slice(0, 10).map(show) };
      return list.length ? { value: READ[what](list[0], ...args) ?? null } : null;
    },
    readMany: (parts, what) => query(parts, document).map(e => what === 'innerText' && !(e instanceof HTMLElement) ? (() => { throw new Error('Node is not an HTMLElement') })() : e[what]),
    use: (id, what, args) => READ[what](el(id), ...args) ?? null,
    state: id => { const e = el(id); return { there: e.isConnected, visible: e.isConnected && visible(e) } },

    /** Waits for one more picture to see whether the element stands still, and says the first state that is missing. */
    async ready(id, states, follow) {
      const e = el(id);
      if (!e.isConnected) return 'gone';
      if (states.includes('visible') && !visible(e)) return 'visible';
      if (states.includes('stable')) {
        const box = () => { const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].join() };
        await frame();
        const a = box();
        await frame();
        if (!e.isConnected) return 'gone';
        if (a !== box()) return 'stable';
      }
      const x = follow === 'field' ? field(e) : button(e);
      if (states.includes('enabled') && off(x)) return 'enabled';
      if (states.includes('editable') && readonly(x)) return 'editable';
      return 'ok';
    },
    border: id => { const e = el(id), s = style(e); return { left: parseInt(s.borderLeftWidth || '', 10) || 0, top: parseInt(s.borderTopWidth || '', 10) || 0 } },
    /** 'ok' when a press at this point reaches the element, or what is in the way. */
    hit(id, x, y) {
      let target = button(el(id)), top, root = document;
      const inside = [];
      while (root) {
        const list = root.elementsFromPoint(x, y), one = root.elementFromPoint(x, y);
        let e = list[0];
        // Chrome names a shadow host's own box only in the second call.
        if (one && list[0] && up(one) === list[0] && getComputedStyle(one).display === 'contents') e = one;
        if (!e || e.getRootNode() !== root && e !== top) break;
        if (e === top) break;
        top = e;
        inside.push(e);
        root = e.shadowRoot;
      }
      const path = [];
      for (let e = top; e; e = e.assignedSlot ?? up(e)) { if (e === target) return 'ok'; path.push(e) }
      if (!top) return document.documentElement ? show(document.documentElement) : 'nothing';
      // Named with the nearest box that both share, as the inner thing alone says little.
      for (let e = target; e; e = up(e)) { const i = path.indexOf(e); if (i > 1) return `${show(top)} from ${show(path[i - 1])} subtree` ; if (i >= 0) break }
      return show(top);
    },
    /** Lets a press through only if it reaches the element, also when the page changes between looking and pressing. */
    guard(id, kinds) {
      const target = button(el(id)), told = { hit: null };
      const f = e => {
        if (!e.isTrusted) return;
        if (told.hit === null) { const path = e.composedPath(); told.hit = path.includes(target) ? 'ok' : show(path.find(x => x.nodeType === 1) ?? document.documentElement) }
        if (told.hit !== 'ok') { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation() }
      };
      for (const k of kinds) addEventListener(k, f, { capture: true, passive: false });
      this.guarded = () => { for (const k of kinds) removeEventListener(k, f, { capture: true }); return told.hit ?? 'ok' };
    },
    guarded: () => 'ok',
    align: (id, how) => { el(id).scrollIntoView(how) },

    /** Prepares a field for text. 'set': the value was set here, because no text can be typed into it. */
    fill(id, text) {
      const e = field(el(id));
      if (e.nodeName === 'INPUT') {
        const t = e.type.toLowerCase(), set = ['color', 'date', 'time', 'datetime-local', 'month', 'range', 'week'].includes(t);
        if (!set && !['', 'email', 'number', 'password', 'search', 'tel', 'text', 'url'].includes(t)) throw new Error(`Input of type "${t}" cannot be filled`);
        if (t === 'number' && isNaN(Number(text.trim()))) throw new Error('Cannot type text into input[type=number]');
        if (set) {
          const v = t === 'color' ? text.trim().toLowerCase() : text.trim();
          e.focus();
          e.value = v;
          if (e.value !== v) throw new Error('Malformed value');
          e.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          e.dispatchEvent(new Event('change', { bubbles: true }));
          return 'set';
        }
      } else if (e.nodeName !== 'TEXTAREA' && !e.isContentEditable) throw new Error('Element is not an <input>, <textarea> or [contenteditable] element');
      this.select(id, true);
      return 'type';
    },
    select(id, follow) {
      const e = follow ? field(el(id)) : el(id);
      if (e.nodeName === 'INPUT') { e.select(); e.focus() }
      else if (e.nodeName === 'TEXTAREA') { e.selectionStart = 0; e.selectionEnd = e.value.length; e.focus() }
      else { const r = document.createRange(), s = getSelection(); r.selectNodeContents(e); s?.removeAllRanges(); s?.addRange(r); if (follow || e.isContentEditable) e.focus() }
    },
    focusForKeys(id) { const e = el(id), root = e.getRootNode(); if (e.isContentEditable && root.activeElement !== e) root.activeElement?.blur?.(); const had = root.activeElement === e; e.focus(); e.focus(); if (!had && e.nodeName === 'INPUT') { try { e.setSelectionRange(0, 0) } catch { /* fields for numbers and dates have no caret to set */ } } },
    /** Chooses in a <select>. A text for each thing that is not ready yet. */
    choose(id, wanted) {
      const e = field(el(id));
      if (e.nodeName !== 'SELECT') throw new Error('Element is not a <select> element');
      const options = [...e.options], found = [];
      let left = wanted.slice();
      for (const [i, o] of options.entries()) {
        const fits = w => {
          if (w.id) return el(w.id) === o;
          if (w.either !== undefined) return o.value === w.either || plain(o.label) === plain(w.either);
          return (w.value === undefined || o.value === w.value) && (w.label === undefined || plain(o.label) === plain(w.label)) && (w.index === undefined || i === w.index);
        };
        if (!left.some(fits)) continue;
        if (off(o)) return 'option being selected is not enabled';
        found.push(o);
        if (!e.multiple) { left = []; break }
        left = left.filter(w => !fits(w));
      }
      if (left.length) return 'did not find some options';
      e.value = undefined;
      for (const o of found) o.selected = true;
      e.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      e.dispatchEvent(new Event('change', { bubbles: true }));
      return found.map(o => o.value);
    },
    chosen: id => checked(field(el(id))),
    radio: id => { const e = field(el(id)); return e.nodeName === 'INPUT' && e.type === 'radio' || role(e) === 'radio' },
    fileField(id, count) {
      const e = field(el(id));
      if (e.nodeName !== 'INPUT') throw new Error('Node is not an HTMLInputElement');
      if (e.type !== 'file') throw new Error('Node is not an input[type=file]');
      if (count > 1 && !e.multiple) throw new Error('Non-multiple file input can only accept single file');
      return keep(e);
    },
    /** Files that are only in memory. */
    files(id, list) {
      const d = new DataTransfer();
      for (const f of list) d.items.add(new File([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))], f.name, { type: f.type }));
      el(id).files = d.files;
      this.changed(id);
    },
    changed(id) { const e = el(id); e.dispatchEvent(new Event('input', { bubbles: true, composed: true })); e.dispatchEvent(new Event('change', { bubbles: true })) },
    multiple: id => el(id).multiple,
    /** Listens for the next move only, as a page that is written anew loses its listeners. */
    dragStart() {
      const start = e => { caught = e };
      caught = undefined;
      addEventListener('dragstart', start, { capture: true, once: true });
      moving = new Promise(r => addEventListener('mousemove', () => setTimeout(() => { removeEventListener('dragstart', start, { capture: true }); r() }), { capture: true, once: true }));
    },
    /** Answers when the mouse has moved here. Chrome starts a drag right after that. */
    async dragged() { await moving; return !!caught && !caught.defaultPrevented },

    // ---- For pictures
    async calm(o) {
      await document.fonts?.ready;
      const add = (root, css) => { const s = document.createElement('style'); s.textContent = css; (root === document ? document.documentElement : root).append(s); styles.push(() => s.remove()) };
      const css = (o.caret === 'initial' ? '' : '*, *::before, *::after { caret-color: transparent !important }') + (o.style ?? '');
      const every = roots(document);
      if (css) for (const r of every) add(r, css);
      if (o.animations === 'disabled') {
        const stop = root => {
          for (const a of root.getAnimations({ subtree: true })) {
            if (!a.effect || a.playbackRate === 0 || a.playState === 'finished') continue;
            const end = a.effect.getComputedTiming().endTime;
            // One that ends is brought to its end; one that never ends goes back to its start and runs again afterwards.
            if (Number.isFinite(end)) { try { a.finish() } catch {} } else { try { a.cancel(); styles.push(() => { try { a.play() } catch {} }) } catch {} }
          }
        };
        for (const r of every) { stop(r === document ? document.documentElement : r); }
      }
      if (o.masks?.length) {
        const host = document.createElement('div');
        host.style.cssText = 'position:absolute;top:0;left:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none';
        for (const e of o.masks.flatMap(p => query(p, document))) {
          const b = e.getBoundingClientRect(), m = document.createElement('div');
          m.style.cssText = `position:fixed;margin:0;padding:0;border:0;background:${o.color};left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px`;
          host.append(m);
        }
        document.documentElement.append(host);
        styles.push(() => host.remove());
      }
      await frame();
    },
    wake() { for (const f of styles.splice(0).reverse()) f() },
    size: () => ({ width: Math.max(document.body?.scrollWidth ?? 0, document.documentElement.scrollWidth, document.body?.offsetWidth ?? 0, document.documentElement.offsetWidth, document.body?.clientWidth ?? 0, document.documentElement.clientWidth), height: Math.max(document.body?.scrollHeight ?? 0, document.documentElement.scrollHeight, document.body?.offsetHeight ?? 0, document.documentElement.offsetHeight, document.body?.clientHeight ?? 0, document.documentElement.clientHeight) }),
    view: () => ({ width: innerWidth, height: innerHeight, x: scrollX, y: scrollY }),
    box: id => { const b = el(id).getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height } },

    // ---- The document
    write(html) { document.open(); document.write(html); document.close() },
    async tag(o) {
      const e = document.createElement(o.css ? (o.url ? 'link' : 'style') : 'script');
      if (o.url) { if (o.css) { e.rel = 'stylesheet'; e.href = o.url } else e.src = o.url }
      if (o.type) e.type = o.type;
      if (!o.url) { if (o.css) e.textContent = o.content; else e.text = o.content }
      let failed;
      const done = new Promise(r => { e.onload = () => r(); e.onerror = () => { failed = true; r() } });
      document.head.appendChild(e);
      if (o.url || o.css) await done;
      if (failed) throw new Error(`Failed to load ${o.css ? 'stylesheet' : 'script'} at ${e.src || e.href}`);
      return e;
    },
    html: () => { const d = document.doctype; return (d ? new XMLSerializer().serializeToString(d) : '') + (document.documentElement?.outerHTML ?? '') },
    title: () => document.title,
    stored: () => Object.keys(localStorage).map(k => ({ name: k, value: localStorage.getItem(k) })),
    store: list => { for (const { name: k, value: v } of list) localStorage.setItem(k, v) },
  };
}
