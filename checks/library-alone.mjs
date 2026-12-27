// What the library does beyond Playwright, or on purpose otherwise: errors for what is missing, limits, and an end without leftovers.
//
//     node checks/library-alone.mjs [--playwright FOLDER]      with FOLDER also: every name of its types is there or says that it is missing
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, devices, firefox, request, selectors } from '../library/index.mjs';
import * as browserParts from '../library/browser.mjs';
import * as elementParts from '../library/element.mjs';
import * as inputParts from '../library/input.mjs';
import * as networkParts from '../library/network.mjs';
import * as pageParts from '../library/page.mjs';
import * as apiParts from '../library/api.mjs';

const { values: v } = parseArgs({ options: { playwright: { type: 'string' } } });
let bad = 0;
const ok = (yes, what, more = '') => { if (!yes) bad++; console.log(`${yes ? 'ok  ' : 'BAD '} ${what}${yes || !more ? '' : `: ${more}`}`) };
const says = async f => { try { await f(); return 'nothing' } catch (e) { return e.message } };
/** A function that only says that it is missing. */
const STUB = /^(function|get)[^{]*\{ throw lacks\(/;
const LACKS = /Owl Headless (does not have|cannot)/;
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Folders and processes of our browsers that belong to a script. */
const left = pid => [...readdirSync(tmpdir()).filter(d => d.startsWith(`owl-headless-${pid}-`)), ...spawnSync('ps', ['-Ao', 'pid=,command='], { encoding: 'utf8', maxBuffer: 1e8 }).stdout.split('\n').filter(l => l.includes(`owl-headless-${pid}-`)).map(l => l.trim().slice(0, 60))];

// ---- What is missing says so
const all = { ...browserParts, ...elementParts, ...inputParts, ...networkParts, ...pageParts, ...apiParts };
if (v.playwright) {
  const types = readFileSync(join(v.playwright, 'types/types.d.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const none = [];
  for (const [, name, body] of types.matchAll(/^export interface (\w+)[^{\n]*\{\n([\s\S]*?)^\}/gm)) {
    if (!all[name]) continue;
    const made = { Page: ['keyboard', 'mouse', 'touchscreen'], BrowserContext: ['request'] }[name] ?? [];
    for (const [, k] of body.matchAll(/^ {2}(?:readonly )?(\$?\$?\w*)\s*(?:<[^(\n]*>)?\s*[(:]/gm)) {
      if (!k || made.includes(k) || k in all[name].prototype) continue;
      none.push(`${name}.${k}`);
    }
  }
  ok(!none.length, 'every name in the types of Playwright is there or says that it is missing', [...new Set(none)].join(', '));
}
{
  // Every function in our types exists and does more than say that it is missing, and nothing public is left out of the types.
  const text = readFileSync(new URL('../library/index.d.ts', import.meta.url), 'utf8'), parts = {}, up = {};
  for (const [, name, more, body] of text.matchAll(/^(?:export )?interface (\w+)(?:<[^>{]*>)?(?: extends ([^{]*))?\s*\{([\s\S]*?)\}\n/gm)) { let flat = body; while (/\{[^{}]*\}/.test(flat)) flat = flat.replace(/\{[^{}]*\}/g, 'X'); parts[name] = [...flat.matchAll(/(?:^|; ?|\n)\s*(?:\/\*\*.*?\*\/ )?(?:readonly )?(\$?\$?\w*)(?:<[^(\n]*?>)?[(:]/g)].map(m => m[1]).filter(Boolean); up[name] = [...(more ?? '').matchAll(/\b([A-Z]\w*)/g)].map(m => m[1]).filter(n => n !== name) }
  const members = n => [...new Set([...parts[n] ?? [], ...(up[n] ?? []).flatMap(members)])], wrong = [], untold = [];
  for (const name of ['Page', 'Frame', 'Locator', 'FrameLocator', 'JSHandle', 'ElementHandle', 'Browser', 'BrowserContext', 'BrowserType', 'Request', 'Response', 'Route', 'APIRequestContext', 'APIResponse', 'Keyboard', 'Mouse', 'Touchscreen', 'ConsoleMessage', 'Dialog', 'FileChooser', 'Download', 'CDPSession']) {
    const p = all[name].prototype, told = members(name);
    for (const k of told) if (!['keyboard', 'mouse', 'touchscreen', 'request'].includes(k) && (!(k in p) || STUB.test(String(Object.getOwnPropertyDescriptor(p, k)?.value)))) wrong.push(`${name}.${k}`);
    for (let q = p; q && q !== Object.prototype && q.constructor.name !== 'EventEmitter'; q = Object.getPrototypeOf(q)) for (const k of Object.getOwnPropertyNames(q)) if (!/^(_|constructor$|asHandle$|toString$|get$|\$0)/.test(k) && !told.includes(k) && !STUB.test(String(Object.getOwnPropertyDescriptor(q, k).value ?? Object.getOwnPropertyDescriptor(q, k).get))) untold.push(`${name}.${k}`);
  }
  ok(!wrong.length, 'every function in index.d.ts exists', wrong.join(', '));
  ok(!untold.length, 'every function that exists is in index.d.ts', [...new Set(untold)].join(', '));
}

const browser = await chromium.launch(), context = await browser.newContext(), page = await context.newPage(), l = page.locator('body'), h = await page.$('body');
for (const [what, f] of Object.entries({
  'page.pause()': () => page.pause(), 'page.video()': () => page.video(), 'page.clock': () => page.clock.install(), 'page.coverage': () => page.coverage, 'page.routeFromHAR()': () => page.routeFromHAR('x'), 'page.addLocatorHandler()': () => page.addLocatorHandler(l, () => {}), 'page.ariaSnapshot()': () => page.ariaSnapshot(), 'page.workers()': () => page.workers(),
  'locator.ariaSnapshot()': () => l.ariaSnapshot(), 'locator.highlight()': () => l.highlight(), 'browserContext.tracing': () => context.tracing.start(), 'browserContext.serviceWorkers()': () => context.serviceWorkers(), 'browserType.connect()': () => chromium.connect('x'), 'browserType.connectOverCDP()': () => chromium.connectOverCDP('x'), 'browserType.launchPersistentContext()': () => chromium.launchPersistentContext('x'), 'browserType.launchServer()': () => chromium.launchServer(),
  'the event "worker"': () => page.on('worker', () => {}), 'the event "websocket"': () => page.waitForEvent('websocket'), 'the event "serviceworker"': () => context.once('serviceworker', () => {}), "devices['iPhone 13']": () => devices['iPhone 13'], 'the browser firefox': () => firefox.launch(), 'request.newContext()': () => request.newContext(), 'selectors.register()': () => selectors.register(),
  '"signal" of page.click()': () => page.click('body', { signal: AbortSignal.timeout(1) }), '"signal" of page.goto()': () => page.goto('about:blank', { signal: AbortSignal.timeout(1) }), '"scroll" of locator.click()': () => l.click({ scroll: 'none' }), '"exposeFunctions" of page.evaluate()': () => page.evaluate(() => 1, null, { exposeFunctions: true }), '"exposeFunctions" of jsHandle.evaluate()': () => h.evaluate(() => 1, null, { exposeFunctions: true }), '"signal" of page.screenshot()': () => page.screenshot({ signal: AbortSignal.timeout(1) }), 'the type "webp"': () => page.screenshot({ type: 'webp' }), '"signal" of page.waitForEvent()': () => page.waitForEvent('popup', { signal: AbortSignal.timeout(1) }), '"signal" of locator.waitFor()': () => l.waitFor({ signal: AbortSignal.timeout(1) }), '"signal" of locator.isEnabled()': () => l.isEnabled({ signal: AbortSignal.timeout(1) }), '"signal" of locator.evaluate()': () => l.evaluate(() => 1, null, { signal: AbortSignal.timeout(1) }), '"description" of getByRole()': () => page.getByRole('button', { description: 'x' }), '"includeShadow" of page.content()': () => page.content({ includeShadow: true }), '"reason" of page.close()': () => page.close({ reason: 'x' }),
  '"recordVideo" of browser.newContext()': () => browser.newContext({ recordVideo: { dir: 'x' } }), '"proxy" of browser.newContext()': () => browser.newContext({ proxy: { server: 'x' } }), '"ignoreHTTPSErrors" of browser.newContext()': () => browser.newContext({ ignoreHTTPSErrors: true }), '"strictSelectors" of browser.newContext()': () => browser.newPage({ strictSelectors: true }), 'headless: false': () => chromium.launch({ headless: false }), '"slowMo" of browserType.launch()': () => chromium.launch({ slowMo: 10 }), '"proxy" of browserType.launch()': () => chromium.launch({ proxy: { server: 'x' } }), '"env" of browserType.launch()': () => chromium.launch({ env: {} }), '"ignoreDefaultArgs" of browserType.launch()': () => chromium.launch({ ignoreDefaultArgs: true }), 'the channel "msedge"': () => chromium.launch({ channel: 'msedge' }), '"multipart" of apiRequestContext.post()': () => page.request.post('http://127.0.0.1:1', { multipart: {} }), '"indexedDB" of browserContext.storageState()': () => context.storageState({ indexedDB: true }), '"partitionKey" of browserContext.addCookies()': () => context.addCookies([{ name: 'a', value: 'b', url: 'http://x.y', partitionKey: 'z' }]), 'the selector :right-of()': () => page.locator('a:right-of(b)').count(), 'the selector engine "_react"': () => page.locator('_react=X').count(), 'request.timing()': () => new networkParts.Request({}, null, { request: { url: 'http://x', headers: {} } }, null).timing(),
})) { const s = await says(f), name = what.replace(/^"(\w+)" of/, 'the option "$1" of'); ok(LACKS.test(s) && s.includes(name.replace(/^the option /, '')), `${what} says that it is missing`, s) }
ok(/user-data-dir/.test(await says(() => chromium.launch({ args: ['--user-data-dir=/tmp/x'] }))), 'a folder of a person cannot be given');
ok(LACKS.test(await says(() => chromium.launch({ args: ['--remote-debugging-port=1'] }))), 'a port for others cannot be opened');
ok(!context.isClosed(), 'none of these errors has ended anything');
await browser.close();
ok(!left(process.pid).length, 'nothing is left after close()', left(process.pid).join('; '));

// ---- The memory limit
{
  const b = await chromium.launch({ maxMemory: 700 }), p = await b.newPage(), s = await says(() => p.evaluate(async () => { const a = []; for (;;) { a.push(new Uint8Array(20e6).fill(1)); await new Promise(r => setTimeout(r, 5)) } }));
  ok(/has been closed: Chrome was ended because .* 700 MB is the limit/.test(s), 'above maxMemory Chrome is ended, and the error says why', s);
  ok(!b.isConnected() && !left(process.pid).length, 'and nothing is left', left(process.pid).join('; '));
  await b.close();
}

// ---- However the script ends
const index = fileURLToPath(new URL('../library/index.mjs', import.meta.url));
const begin = `import { chromium } from ${JSON.stringify(index)}; const b = await chromium.launch(), p = await b.newPage(); await p.setContent('<p>x</p>'); console.log('ready');`;
for (const [what, more, signal] of [
  ['an error that nobody catches', `throw new Error('x')`], ['process.exit()', 'process.exit(3)'], ['Ctrl+C', 'await new Promise(r => setTimeout(r, 60000))', 'SIGINT'], ['a kill that cannot be caught', 'await new Promise(r => setTimeout(r, 60000))', 'SIGKILL'], ['Ctrl+C while the page is busy', 'await p.evaluate(() => { for (;;); })', 'SIGINT'], ['an error in a call', `await p.click('#none', { timeout: 100 })`], ['close() during a call', `p.click('#none').catch(() => {}); await b.close()`],
]) {
  const s = spawn(process.execPath, ['--input-type=module', '-e', begin + more], { stdio: ['ignore', 'pipe', 'ignore'] }), over = new Promise(r => s.on('exit', r));
  await new Promise(r => { s.stdout.once('data', r); s.on('exit', r) });
  if (signal) { await wait(200); s.kill(signal) }
  await Promise.race([over, wait(8000)]);
  for (let i = 0; i < 40 && left(s.pid).length; i++) await wait(100);
  ok(s.exitCode !== null || s.signalCode, `the script ends after ${what}`);
  ok(!left(s.pid).length, `nothing is left after ${what}`, left(s.pid).join('; '));
  s.kill('SIGKILL');
}
ok(existsSync(index), bad ? `${bad} BAD` : 'all as it should be');
process.exit(bad ? 1 : 0);
