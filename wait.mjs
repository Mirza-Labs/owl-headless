// Waits in the page until a text is there or gone. Loaded with the first call that asks for it.
import { sleep } from './chrome.mjs';
import { READ } from './page.mjs';

const same = s => s.normalize().toLowerCase().replace(/\s+/g, ' ').trim();
const cut = s => `“${s.length > 60 ? s.slice(0, 60) + '…' : s}”`.replace(/\s+/g, ' ');

// Follows `const UNTIL, GONE, MS`. The page tells when something in it changes, so nothing is asked again and again. Once a second it looks anyway:
// values that scripts set, style sheets and shadow roots change without a word. A look costs time on a large page, so it takes a tenth of the time at most.
const WATCH = String.raw`
const same = ${same}, kept = owl.items, mine = owl.waits = {}, end = performance.now() + MS;
const text = async () => { const FROM = 0, PART = 1e9; ${READ} };
const has = async () => {
  const want = UNTIL && same(UNTIL), not = GONE && same(GONE), plain = same(document.body?.innerText ?? '');
  let there = !want || plain.includes(want), away = !not || !plain.includes(not);
  // Names of fields and pictures are only in the text that the agent gets.
  if (there && !not || !away) return there && away;
  const all = same((await text()).split('\n\n').slice(1).join('\n'));
  return (there || all.includes(want)) && (!not || !all.includes(not));
};
const off = new AbortController();
let wake, news = false;
const told = () => { news = true; wake?.() };
const o = new MutationObserver(told);
o.observe(globalThis.document, {subtree: true, childList: true, characterData: true, attributes: true});
for (const kind of ['input', 'change', 'load', 'toggle', 'transitionend', 'animationend']) addEventListener(kind, told, {capture: true, signal: off.signal});
const rest = ms => new Promise(r => setTimeout(r, ms));
try {
  for (;;) {
    const begun = performance.now();
    news = false;
    if (await has()) return 'yes';
    const now = performance.now();
    // A call that was stopped may have left an older one here.
    if (now >= end || owl.waits !== mine) return 'late';
    if (!news) await Promise.race([new Promise(r => { wake = r }), rest(Math.min(1000, end - now))]);
    await rest(Math.max(20, Math.min((now - begun) * 9, end - performance.now())));
  }
} finally { o.disconnect(); off.abort(); owl.items = kept }
`;

const late = ({ until, gone, wait = 20 }, why = '') => [until && `${cut(until)} did not appear`, gone && `${cut(gone)} did not disappear`].filter(x => x).join(' or ') + (why || ` within ${wait} s. This is the page as it is now.`);

/** Waits in Chrome. Gives what to tell when it was in vain. A page that goes on to another one is waited for too. */
export async function until(h, a) {
  const end = Date.now() + (a.wait ?? 20) * 1000;
  for (;;) {
    const ms = Math.max(0, end - Date.now());
    try {
      return await h.run(`const UNTIL = ${JSON.stringify(a.until ?? '')}, GONE = ${JSON.stringify(a.gone ?? '')}, MS = ${ms};${WATCH}`, { ms: ms + 5000 }) === 'yes' ? '' : late(a);
    } catch (e) {
      if (!h.left(e) || !h.t.session) throw e;
      if (Date.now() > end) return late(a);
      await sleep(20);
    }
  }
}

/** The same for a page that was read without its scripts: nothing in it can change, so the answer is there at once. */
export function plain(text, a) {
  const all = same(text.split('\n\n').slice(1).join('\n'));
  if ((!a.until || all.includes(same(a.until))) && (!a.gone || !all.includes(same(a.gone)))) return '';
  return late(a, ', and waiting would not help: this page was read without its scripts. Take a screenshot to load it with them, then read again.');
}
