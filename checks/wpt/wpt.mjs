// Tests our own parts with files of web-platform-tests: see docs/WPT.md.
//
//     node checks/wpt/wpt.mjs --fetch [--cache DIR]      only gets the files
//     node checks/wpt/wpt.mjs --build DIR                builds the engine for tests and the probe in DIR
//     node checks/wpt/wpt.mjs --in DIR [--part NAME,NAME] [--cache DIR] [--show] [--out FILE] [--used FILE]
//     the part `names-library` also needs a browser: --browser PATH. With --playwright FOLDER it also says where Playwright gives another result
//
// Ends with 0 when the results are those of known.json, and with 1 when something new fails, or passes that is said to fail.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { COMMIT, Files } from './base.mjs';
import { Server } from './server.mjs';

const text = { type: 'string' }, flag = { type: 'boolean' };
const { values: v } = parseArgs({ options: { build: text, in: text, part: text, cache: text, out: text, browser: text, playwright: text, show: flag, fetch: flag, used: text } });
const HERE = fileURLToPath(new URL('.', import.meta.url)), ENGINE = join(HERE, '../../engine');

/** The engine as `build.sh test` makes it, and beside it the probe from the same source. */
function build(dir) {
  const run = (cmd, args, cwd) => { const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' }); if (r.status) throw new Error(`${cmd} failed`) };
  run('./build.sh', ['test', resolve(dir)], ENGINE);
  const src = resolve(dir, 'src-probe');
  mkdirSync(src, { recursive: true });
  for (const f of readdirSync(resolve(dir, 'src'))) cpSync(resolve(dir, 'src', f), join(src, f), { recursive: true });
  for (const f of ['probe.blood', 'probe_page.blood']) cpSync(join(HERE, f), join(src, f));
  // Two functions that only their own file may use.
  const page = readFileSync(join(src, 'page.blood'), 'utf8');
  writeFileSync(join(src, 'page.blood'), page.replace('priv fn charset(', 'pub fn charset(').replace('priv fn Page.after(', 'pub fn Page.after('));
  run('blood', ['build', 'owl.probe.main', '-o', '../probe'], src);
}

/** What is known to fail: `{ part, reason, tests: [...] }`. The names of tests are those that --show prints. */
const known = JSON.parse(readFileSync(join(HERE, 'known.json'), 'utf8'));

const PARTS = {
  url: () => import('./data.mjs').then(m => m.url), cookies: () => import('./cookies.mjs').then(m => m.cookies), parsing: () => import('./data.mjs').then(m => m.parsing),
  encoding: () => import('./data.mjs').then(m => m.encoding), mime: () => import('./data.mjs').then(m => m.mime), forms: () => import('./forms.mjs').then(m => m.forms),
  moves: () => import('./moves.mjs').then(m => m.moves), text: () => import('./names.mjs').then(m => m.text), 'names-engine': () => import('./names.mjs').then(m => m.engineNames),
  'names-library': () => import('./names.mjs').then(m => m.libraryNames),
};

async function main() {
  if (v.build) return build(v.build);
  const files = new Files(v.cache ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), `owl-wpt-${COMMIT.slice(0, 10)}`));
  files.fetch();
  if (v.used) files.used = new Set();
  if (v.fetch) return;
  const names = v.part?.split(',') ?? Object.keys(PARTS).filter(p => v.browser || p !== 'names-library'), all = {};
  const server = await new Server(files).start();
  let bad = 0;
  try {
    for (const p of names) {
      const out = await (await PARTS[p]())({ files, server, engine: join(v.in, 'owl-engine'), probeAt: join(v.in, 'probe'), browser: v.browser, playwright: v.playwright });
      const why = new Map(known.filter(k => k.part === p).flatMap(k => k.tests.map(t => [t, k.reason]))), count = { pass: 0, fail: 0, left: 0 }, seen = new Set();
      for (const r of out) { while (seen.has(r.id)) r.id += '\''; seen.add(r.id); count[r.state]++ }
      const fresh = out.filter(r => r.state === 'fail' && !why.has(r.id)), better = out.filter(r => r.state === 'pass' && why.has(r.id)), gone = [...why.keys()].filter(t => !seen.has(t));
      console.log(`${p}: ${count.pass + count.fail} tests, ${count.pass} passed, ${count.fail} failed (${count.fail - fresh.length} known), ${count.left} left out`);
      for (const r of fresh) console.log(`  FAILS     ${r.id}\n            ${`${r.why}`.replace(/\s+/g, ' ').slice(0, 300)}`);
      for (const r of better) console.log(`  PASSES NOW, but known.json says it fails: ${r.id}`);
      for (const t of gone) console.log(`  NOT THERE, but in known.json: ${t}`);
      if (v.show) for (const r of out) console.log(`  ${r.state} ${r.id}${r.state === 'pass' ? '' : `: ${r.why}`}`);
      bad += fresh.length + better.length + gone.length;
      all[p] = out;
    }
  } finally { server.end() }
  if (v.used) writeFileSync(v.used, [...files.used].sort().join('\n') + '\n');
  if (v.out) writeFileSync(v.out, JSON.stringify(all, null, 1));
  if (bad) process.exitCode = 1;
}
await main();
