// The website of the comparison: a small server on this computer, with an answer for each thing the cases need.
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';

const page = (body, title = 'Local') => `<!doctype html><meta charset="utf-8"><title>${title}</title>` + body;
/** A dot, 1 x 1. */
export const DOT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const PAGES = {
  '/': page('<h1>Home</h1><p id="where">start</p><a href="/two">two</a> <a href="#part" id="part-link">part</a><div style="height:3000px"></div><p id="part">part</p>'),
  '/two': page('<h1>Second</h1><a href="/">home</a>', 'Two'),
  '/busy': page(`<h1>Busy</h1><script>
    let n = 0; const more = async () => { await fetch('/slow?ms=150&n=' + n); document.title = 'loads ' + ++n; if (n < 3) setTimeout(more, 200) }; more();</script>`),
  '/late': page('<h1>Late</h1><img src="/slow-dot?ms=600"><script>window.at = []; addEventListener("DOMContentLoaded", () => at.push("dom")); addEventListener("load", () => at.push("load"))</script>'),
  '/frames': page('<h1>Outer</h1><iframe id="same" name="inner" src="/inner" width="400" height="200"></iframe>'),
  '/inner': page('<h2>Inner</h2><button onclick="this.textContent=\'pressed\'">Press</button><input aria-label="Word"><iframe id="deep" src="/deep" width="200" height="60"></iframe>'),
  '/deep': page('<b>Deep</b><button onclick="this.textContent=\'deep pressed\'">Dig</button>'),
  '/form': page(`<form action="/echo" method="post" enctype="multipart/form-data"><input type="file" name="one" id="one"><input type="file" multiple name="many" id="many"></form>
    <ul id="seen"></ul><script>for (const i of document.querySelectorAll('input')) i.onchange = async () => { for (const f of i.files) seen.innerHTML += '<li>' + f.name + '|' + f.type + '|' + f.size + '|' + await f.text() + '</li>' }</script>`),
  '/links': page('<a id="save" href="/file">save</a> <a id="blank" target="_blank" href="/two">new</a> <button id="open" onclick="window.w = open(\'/two\', \'\', \'width=300,height=200\')">open</button> <a id="gone" href="/nothing">none</a>'),
  '/policy': page('<h1>Strict</h1><button onclick="1">x</button>'),
  '/cookies': page('<h1>Cookies</h1>'),
  '/worker': page('<script>navigator.serviceWorker?.register("/worker.js").then(() => document.title = "registered", e => document.title = "refused: " + e.message)</script>'),
};

/** Starts the server. `other` is the same server under another name, which is another site for Chrome. */
export async function site() {
  const seen = [];
  const server = createServer((q, s) => {
    const u = new URL(q.url, 'http://x'), p = u.pathname;
    const html = (body, head = {}) => { s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...head }); s.end(body) };
    let body = Buffer.alloc(0);
    q.on('data', d => { body = Buffer.concat([body, d]) });
    q.on('error', () => {});
    q.on('end', () => {
      if (p !== '/favicon.ico') seen.push({ method: q.method, url: q.url, headers: q.headers, body: body.toString() });
      if (p === '/policy') return html(PAGES[p], { 'content-security-policy': "default-src 'self'; script-src 'self'; require-trusted-types-for 'script'" });
      if (PAGES[p]) return html(PAGES[p]);
      if (p === '/across') return html(page(`<h1>Across</h1><iframe id="far" name="far" src="http://localhost:${server.address().port}/inner" width="420" height="220" style="margin:30px;border:0"></iframe>`));
      if (p === '/echo') { s.writeHead(200, { 'content-type': 'application/json', 'x-one': 'a', 'X-Two': 'b' }); return s.end(JSON.stringify({ method: q.method, url: q.url, headers: q.headers, body: body.toString() })) }
      if (p === '/data') { s.writeHead(200, { 'content-type': 'application/json' }); return s.end('{"a":[1,2,3],"b":"ü"}') }
      if (p === '/zip') { s.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'content-encoding': 'gzip' }); return s.end(gzipSync('zipped ü')) }
      if (p === '/go') { s.writeHead(+(u.searchParams.get('code') ?? 302), { location: u.searchParams.get('to') }); return s.end() }
      if (p === '/status') { s.writeHead(+u.searchParams.get('code'), { 'content-type': 'text/html' }); return s.end(u.searchParams.get('code') === '204' ? '' : '<h1>Status</h1>') }
      if (p === '/slow') return void setTimeout(() => s.end('slow'), +u.searchParams.get('ms'));
      if (p === '/slow-page') return void setTimeout(() => html(page('<h1>Slow page</h1>')), +u.searchParams.get('ms'));
      if (p === '/slow-dot' || p === '/dot.png') return void setTimeout(() => { s.writeHead(200, { 'content-type': 'image/png' }); s.end(DOT) }, +(u.searchParams.get('ms') ?? 0));
      if (p === '/file') { s.writeHead(200, { 'content-type': 'text/plain', 'content-disposition': 'attachment; filename="notes.txt"' }); return s.end('some notes') }
      if (p === '/sign-in') return html(page('<h1>In</h1>'), { 'set-cookie': ['who=me; Path=/; HttpOnly; SameSite=Lax', 'plain=1; Path=/; Max-Age=3600'] });
      if (p === '/style.css') { s.writeHead(200, { 'content-type': 'text/css' }); return s.end('body { background: rgb(1, 2, 3) }') }
      if (p === '/script.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end('window.fromFile = 7') }
      if (p === '/worker.js') { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end('self.onfetch = () => {}') }
      if (p === '/locked') {
        if (q.headers.authorization === 'Basic ' + Buffer.from('me:secret').toString('base64')) return html(page('<h1>Unlocked</h1>'));
        s.writeHead(401, { 'www-authenticate': 'Basic realm="x"' });
        return s.end('locked');
      }
      if (p === '/cut') return q.socket.destroy();
      if (p === '/never') return;
      s.writeHead(404, { 'content-type': 'text/plain' });
      s.end('nothing here');
    });
  });
  await new Promise(r => server.listen(0, r));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, other: `http://localhost:${port}`, port, seen, close: () => { server.closeAllConnections(); server.close() } };
}
