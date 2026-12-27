#!/usr/bin/env python3
"""Throws random pages, addresses, headers and messages at the light engine. Nothing that a page or an agent sends may end it, hold it up or fill the memory.

    python3 checks/fuzz.py [--seconds 38] [--seed N] [--cases N] [--part NAME]... [--in DIR] [--pages DIR]

First the functions of the engine, with a network that is only made up (checks/fuzz/), then the engine itself over HTTP from this computer.
--in DIR      where to build, and what is there already is used again
--pages DIR   more pages to change: a folder with files of web-platform-tests, such as the cache of checks/wpt
The same seed gives the same cases. Needs what building the engine needs."""
import argparse, ctypes, gzip, json, os, random, re, select, shutil, socket, struct, subprocess, sys, tempfile, threading, time, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, "..", "engine")
PARTS = ["page", "change", "address", "header", "browse", "agent", "packed", "letters", "heavy"]
a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
a.add_argument("--seconds", type=float, default=38)
a.add_argument("--seed", type=int, default=1)
a.add_argument("--cases", type=int, help="this many of each part of the functions, in place of a time")
a.add_argument("--first", type=int, default=0, help="the number of the first case")
a.add_argument("--part", action="append", choices=[*PARTS, "http"])
a.add_argument("--in", dest="at")
a.add_argument("--pages")
o = a.parse_args()
os.environ["PATH"] += os.pathsep + os.path.expanduser("~/.blood/bin")
folder = o.at or tempfile.mkdtemp()
os.makedirs(folder, exist_ok=True)
program, bad = os.path.join(folder, "fuzz"), 0


def build():
    """The engine with everything open to the tests and with a made up network in place of the real one."""
    src = os.path.join(folder, "src")
    shutil.rmtree(src, ignore_errors=True)
    os.makedirs(src)
    for f in os.listdir(ENGINE):
        if not f.endswith((".blood", ".lock")) or f.endswith("_tests.blood"): continue
        s = open(os.path.join(ENGINE, f), encoding="utf-8").read().replace("priv fn ", "fn ")
        if f == "wire.blood":
            s = re.sub(r' = "owl_wire_\w+"', "", s.replace("pub extern service Wire", "pub service Wire"))
        if f == "package.blood":
            s = re.sub(r"\n    // The network part.*?\n    \}\n", "\n", s, flags=re.S).replace("caps: [.Clock,", "caps: [.Fs, .Clock,")
        open(os.path.join(src, f), "w", encoding="utf-8").write(s)
    shutil.copytree(os.path.join(ENGINE, "marrow"), os.path.join(src, "marrow"))
    for f in os.listdir(os.path.join(HERE, "fuzz")): shutil.copy(os.path.join(HERE, "fuzz", f), src)
    subprocess.run(["blood", "build", "owl.fuzz.main", "-o", "../fuzz"], cwd=src, check=True)


def pages(name, packed=False):
    """A file with pages, each with its length before it. Packed ones are gzip, brotli and deflate in turn, as fuzz.blood expects."""
    all = [open(os.path.join(HERE, "pages", f), "rb").read() for f in sorted(os.listdir(os.path.join(HERE, "pages")))]
    tests = open(os.path.join(ENGINE, "page_tests.blood"), encoding="utf-8").read()
    all += [x.encode() for x in re.findall(r'"((?:<[^"\\]|\\.|[^"\\])*<(?:[^"\\]|\\.)*)"', tests)]
    if o.pages:
        for top, _, files in sorted(os.walk(o.pages)):
            for f in sorted(files):
                b = open(os.path.join(top, f), "rb").read()
                if f.endswith(".dat"): all += [x.split(b"\n#errors")[0] for x in b.split(b"#data\n")[1:]]
                elif re.search(r"\.x?html?$", f) and len(b) < 30000: all.append(b)
    if packed:
        some = [x for x in all if len(x) < 5000][:150]
        js = "const z=require('zlib');for(const x of JSON.parse(require('fs').readFileSync(0)))console.log(z.brotliCompressSync(Buffer.from(x,'hex')).toString('hex'))"
        br = subprocess.run(["node", "-e", js], input=json.dumps([x.hex() for x in some]), capture_output=True, text=True, check=True).stdout.split()
        all = [y for x, b in zip(some, br) for y in (gzip.compress(x, mtime=0), bytes.fromhex(b), zlib.compress(x))]
    path = os.path.join(folder, name)
    with open(path, "wb") as f:
        for x in all: f.write(b"%08d" % len(x) + x)
    return path


def functions(part, seconds):
    """Runs one part, piece by piece. A case that ends the program is looked for and told, and it goes on behind it."""
    global bad
    file = pages("packed.bin", True) if part == "packed" else pages("pages.bin")
    at, end, begun, size, found = o.first, o.first + (o.cases or 1 << 40), time.time(), 5 if part == "heavy" else 200, 0
    def run(a, b, step):
        r = subprocess.Popen([program, part, str(o.seed), str(a), str(b), str(step), file], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        late = threading.Timer(60, r.kill); late.start()
        out, err = r.communicate(); late.cancel()
        return out.decode(errors="replace"), err.decode(errors="replace")
    while at < end and (o.cases or time.time() - begun < seconds) and found < 20:
        to = min(end, at + size)
        t = time.time()
        out, err = run(at, to, 1 if part == "heavy" else 50)
        for l in re.findall(r"slow (\d+) (\d+)", out): bad += 1; found += 1; print(f"BAD  {part} {l[0]} took {l[1]} ms", flush=True)
        if "done" in out:
            at = to
            if time.time() - t < 3: size = min(size * 2, 100000)
            continue
        last = int((re.findall(r"at (\d+)", out) or [at])[-1])
        out, err = run(last, to, 1)
        last = int(re.findall(r"at (\d+)", out)[-1])
        bad += 1; found += 1
        print(f"BAD  {part} {last} ended it: {' / '.join(err.split(chr(10))[:6])[:500]}", flush=True)
        at = last + 1
        size = 200
    print(f"{'ok  ' if not found else 'BAD '} {part}: {at - o.first} cases in {time.time() - begun:.0f} s", flush=True)


# What once ended the engine, held it up or filled the memory, as small as it still did. Each is a page that is opened, with its last thing clicked.
N = 150_000
KEPT = {
    "a link without a name to another program": "<a href='tel:ü'></a><a href='mailto:í '></a>",
    "a comment that begins at byte 1023": "x" * 1023 + "<!--" + "y" * 9,
    "text full of &": "& " * 3_000_000,
    "a title full of &": "<title>" + "& " * 3_000_000,
    "a long group before its legend": "<form action=/x><fieldset disabled>" + "<b></b>" * (N // 2) + "<legend>" + "<input name=a>" * (N // 2) + "</legend></fieldset><button>go",
    "a long name for many fields": "<i id=a aria-label='" + "w " * 500_000 + "'></i>" + "<input aria-labelledby='a a a a a a a a'>" * N,
    "many long names in another order": "".join(f"<i id=i{k}>{f'w{k} ' * 600}</i>" for k in range(40)) + "".join(f"<a href=/{k} aria-labelledby='i{k % 40} i{k // 40 % 40} i{k // 1600 % 40} i{k % 37} i{k % 31} i{k % 29}'>x</a>" for k in range(N // 2)),
    "a tag with a million names": "<p " + " ".join(f"a{k}" for k in range(1_000_000)) + ">x",
    "tags that have the parser look through all that is open": "<math><td/></body>" * 133_000,
    "a million lines": "<pre>" + "\nx" * 3_900_000,
}


class Web:
    """Answers with whatever a case says, byte for byte, which no web server of a library would do."""
    def __init__(self):
        self.s = socket.create_server(("127.0.0.1", 0)); self.port = self.s.getsockname()[1]; self.say = {}
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            c, _ = self.s.accept()
            threading.Thread(target=self.one, args=(c,), daemon=True).start()

    def one(self, c):
        try:
            head = b""
            while b"\r\n\r\n" not in head:
                x = c.recv(65536)
                # Nobody speaks TLS here.
                if not x or x[0] == 0x16: return
                head += x
            head, rest = head.split(b"\r\n\r\n", 1)
            m = re.search(rb"(?i)content-length: (\d+)", head)
            while m and len(rest) < int(m[1]): rest += c.recv(65536)
            path = head.split(b" ")[1].decode("latin1")
            c.sendall(self.say[path]() if path in self.say else answer(random.Random(f"{o.seed} {path}")))
        except OSError: pass
        finally:
            try: c.shutdown(socket.SHUT_WR); c.close()
            except OSError: pass


ODD = ["", " ", "ü", "€", "😀", "\0", "\x7f", "\x85", "\xa0", "\u202e", "\ufeff", "\t", "[1", "&", "&#0;", "<", ">", '"', "'", "%", "%zz", "\\", "//", "?", "#", ":", ";", "=", ",", "9" * 25, "-1", "owl-engine:", "x"]
PLACES = ["/{n}", "/{n}?ü=ü#ü", "//127.0.0.1:{p}/{n}", "http://127.0.0.1:{p}/{n}", "http://127.1:{p}/ü{n}", "http://localhost:{p}/{n}", "tel:ü", "javascript:x()", "http://a:b@127.0.0.1/", "http://[::1", "http://ü.localhost:{p}/{n}", "\\\\127.0.0.1:{p}\\{n}", "", "#", "?", "mailto:ü", "data:,x", "../{n}", "http://127.0.0.1:0/", "x" * 17000]
corpus = []


def place(r): return r.choice(PLACES).format(n=r.randrange(10 ** 6), p=web.port) + (r.choice(ODD) if r.random() < .2 else "")


def html(r):
    if corpus and r.random() < .5:
        b = bytearray(r.choice(corpus))
        for _ in range(r.randrange(8)):
            at = r.randrange(len(b) + 1)
            b[at:at + r.choice((0, 0, 1, 1, 9))] = r.choice((r.choice(ODD).encode("utf-8", "surrogatepass"), bytes([r.randrange(256)]), b"<a href='" + place(r).encode() + b"'>"))
        return bytes(b)
    out = []
    for _ in range(r.randrange(40)):
        q = place(r) if r.random() < .5 else r.choice(ODD)
        out.append(r.choice(["<a href='{}'>", "<a href='{}'>x</a>", "<form action='{}' method=post><input name='{}'><button>go</button></form>", "<form action='{}'><input name='{}' value='{}'><input type=submit>", "<form method=post enctype=multipart/form-data action='{}'><textarea name='{}'>{}</textarea><button name='{}'>", "<base href='{}'>", "<meta http-equiv=refresh content='0;url={}'>",
                             "<iframe src='{}' title='{}'></iframe>", "<select name='{}'><option>{}<option selected value='{}'>y</select>", "<label for='{}'>{}</label>", "<input id='{}' name='{}'>", "<p>{}</p>", "{}", "<pre>{}\n{}</pre>", "<details><summary>{}</summary>{}</details>", "<img alt='{}'>", "<title>{}</title>"]).replace("{}", q))
    return "".join(out).encode("utf-8", "surrogatepass")


def answer(r):
    status = r.choice(["200 OK"] * 12 + ["200", "404 ü", "500 x", "204 no", "304 x", "403 x", "999 x", "1000 x", "99 x", "ü", "", "301 x", "302 x", "303 x", "307 x", "308 x"])
    body, lines = here(html(r)), []
    put = lambda k, v: lines.append(k.encode() + b": " + v.encode("utf-8", "surrogatepass").replace(b"\r", b" ").replace(b"\n", b" "))
    if r.random() < .9: put("Content-Type", r.choice(["text/html"] * 6 + ["text/plain", "application/json", "application/xhtml+xml", "ü", "image/ü"]) + r.choice(["", "; charset=utf-8", ";charset=" + r.choice(["shift_jis", "utf-16", "gb18030", "iso-2022-jp", "ü", '"utf-8', "big5", "euc-kr"]), ";" + r.choice(ODD)]))
    if status[:2] == "30" or r.random() < .03: put("Location", place(r))
    for _ in range(r.randrange(4)): put("Set-Cookie", r.choice(["a=1", "ü=ü", "=", "x", "__Host-a=b", "a" * 5000]) + "".join("; " + r.choice(["Domain=", "Path=", "Max-Age=", "Expires=", "SameSite=", "", "Secure", "ü="]) + r.choice(ODD + ["/", "0.0.1", "é9 😀 a€ 1:2:3", "lax"]) for _ in range(r.randrange(5))))
    if r.random() < .1: put("Refresh", r.choice(["0", "0.5", "ü", "9" * 30]) + r.choice([";url=", ",", " ", ";'"]) + place(r))
    if r.random() < .15:
        how = r.choice(["gzip", "deflate", "br", "gzip, gzip", "ü", "identity"]); put("Content-Encoding", how)
        if r.random() < .7 and how != "br":
            body = bytearray(gzip.compress(body) if "gzip" in how else zlib.compress(body))
            if r.random() < .6: body[r.randrange(len(body))] ^= 1 << r.randrange(8)
            body = bytes(body[:r.randrange(len(body))] if r.random() < .3 else body)
    if r.random() < .1: put("Referrer-Policy", r.choice(["no-referrer", "ü", ",", "origin, ü"]))
    if r.random() < .05: lines.append(bytes(r.randrange(1, 256) for _ in range(20)).replace(b"\r", b"").replace(b"\n", b""))
    if r.random() < .1:
        lines.append(b"Transfer-Encoding: chunked"); size = r.choice([b"%x" % len(body), b"ffffffffffffffff", b"-1", b"zz", b"%x" % (len(body) + 5)]); body = size + b"\r\n" + body + b"\r\n0\r\n\r\n"
    elif r.random() < .7: lines.append(b"Content-Length: " + str(r.choice([len(body)] * 8 + [0, len(body) // 2, 10 ** 30, -1])).encode())
    lines.append(b"Connection: close")
    return f"HTTP/1.1 {status}\r\n".encode() + b"\r\n".join(map(here, lines)) + b"\r\n\r\n" + body


def here(b):
    """Without addresses of other programs on this computer, which a changed letter can make."""
    return re.sub(rb"(?i)(localhost|127\.[\d.]*\d)(?!:%d(?!\d))" % web.port, b"nowhere.invalid", b)


class Engine:
    """The engine that is released, started as Owl Headless does."""
    def __init__(self):
        self.p = subprocess.Popen([os.path.join(ENGINE, "bin", "owl-engine")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={**os.environ, "MallocSpaceEfficient": "1"}); self.n = 0; self.slowest = 0; self.got = b""
        self.ask("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}); self.line(b'{"jsonrpc":"2.0","method":"notifications/initialized"}')

    def line(self, b): self.p.stdin.write(b + b"\n"); self.p.stdin.flush()

    def ask(self, method, params):
        self.n += 1; t = time.time(); self.line(json.dumps({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params}).encode())
        while True:
            while b"\n" not in self.got:
                if not select.select([self.p.stdout], [], [], 40)[0]: raise TimeoutError
                b = os.read(self.p.stdout.fileno(), 1 << 20)
                if not b: raise EOFError
                self.got += b
            l, self.got = self.got.split(b"\n", 1)
            x = json.loads(l)
            if x.get("id") == self.n and ("result" in x or "error" in x): self.took = time.time() - t; self.slowest = max(self.slowest, self.took); return x

    def use(self, tool, **args): return self.ask("tools/call", {"name": tool, "arguments": args}).get("result", {})

    def most(self):
        """The most memory that it has had, in MB."""
        if sys.platform != "darwin": return int(re.search(r"VmHWM:\s+(\d+)", open(f"/proc/{self.p.pid}/status").read())[1]) // 1024
        room = ctypes.create_string_buffer(512); ctypes.CDLL("/usr/lib/libproc.dylib").proc_pid_rusage(self.p.pid, 4, room); return struct.unpack_from("<Q", room, 240)[0] // 1048576

    def end(self): self.p.kill(); self.p.wait()


def visits(seconds):
    """Opens pages with the released engine and uses what is on them. Also says nonsense to it in between, as a broken agent might."""
    global bad
    begun, i, found, e, slowest, most = time.time(), o.first, 0, Engine(), 0, 0
    def tell(what):
        nonlocal e, found
        global bad
        bad += 1; found += 1; print(f"BAD  http {what}", flush=True); e.end(); e = Engine()
    for name, page in KEPT.items():
        body = page.encode(); web.say["/kept"] = lambda: b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Encoding: gzip\r\nConnection: close\r\n\r\n" + packed
        if "byte 1023" in name: web.say["/kept"] = lambda: b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n" + body
        packed = gzip.compress(body, 1); e.end(); e = Engine()
        try:
            r = e.use("open", url=f"http://127.0.0.1:{web.port}/kept"); last = [int(x) for x in re.findall(r"\[(\d+) ", r["content"][0]["text"])]
            for item in (last[-1:] or [0]) + [N // 2]: e.use("click", item=item)
            if e.slowest > 2 or e.most() > 200: tell(f"{name}: {e.slowest:.1f} s, {e.most()} MB")
        except EOFError: tell(f"{name}: ended it: {e.p.stderr.read().decode(errors='replace')[:300]}")
        except TimeoutError: tell(f"{name}: held it up")
        slowest = max(slowest, e.slowest); most = max(most, e.most())
    e.end(); e = Engine()
    while (i < o.first + o.cases if o.cases else time.time() - begun < seconds) and found < 20:
        r = random.Random(f"{o.seed} act {i}"); did = []
        try:
            for _ in range(r.randrange(1, 5)):
                what = r.randrange(12); did.append(what); item = r.randrange(6)
                if what < 5 or len(did) == 1: e.use("open", url=f"http://127.0.0.1:{web.port}/{r.randrange(10 ** 6)}" if r.random() < .9 else place(r), new_tab=r.random() < .1)
                elif what < 7: e.use("click", item=item)
                elif what < 9: e.use("type", item=item, text=r.choice(ODD) * r.randrange(3), submit=r.random() < .6)
                elif what == 9: e.use("back")
                elif what == 10: e.use("tab", tab=r.randrange(1, 9), close=r.random() < .5); e.use("read", **{"from": r.randrange(3000)})
                else:
                    e.line(r.choice([b"\xff\xfe", b"{", b"[]", b"null", b'{"owl_cookies":null}', b'{"owl_cookies":[{}]}', b'{"jsonrpc":"2.0","id":"x","method":"tools/call","params":{"name":"click","arguments":{"item":-1}}}', b'{"jsonrpc":"2.0","id":"x","method":"tools/call","params":{"name":"read","arguments":{"from":18446744073709551615}}}', b"[" * 5000, b'{"jsonrpc":"2.0","id":1e999,"method":"\\ud800"}', b'"' + b"x" * 100000])); e.ask("ping", {})
                if e.took > 2: tell(f"case {i}: step {did} took {e.took:.1f} s")
            if e.most() > 200: tell(f"case {i}: {e.most()} MB")
        except (EOFError, BrokenPipeError): tell(f"case {i}: steps {did} ended it: {e.p.stderr.read().decode(errors='replace')[:400]}")
        except TimeoutError: tell(f"case {i}: steps {did} held it up")
        slowest = max(slowest, e.slowest); i += 1
        if i % 500 == 0: most = max(most, e.most())
    most = max(most, e.most()); e.end()
    print(f"{'ok  ' if not found else 'BAD '} http: {len(KEPT)} known pages and {i - o.first} visits in {time.time() - begun:.0f} s; slowest {slowest:.2f} s, most memory {most} MB", flush=True)


parts = o.part or [*PARTS, "http"]
if parts != ["http"] and not (o.at and os.path.exists(program)): build()
for part in parts:
    if part != "http": functions(part, o.seconds / (len(parts) + 1)); continue
    with open(pages("pages.bin"), "rb") as f:
        while n := f.read(8): corpus.append(f.read(int(n)))
    web = Web()
    # Nothing leaves this computer: links of the pages lead here too.
    corpus = [re.sub(rb"//[^/\"'\s<>?#]*", b"//127.0.0.1:%d" % web.port, x) for x in corpus]
    visits(o.seconds * 2 / (len(parts) + 1))
if not o.at: shutil.rmtree(folder, ignore_errors=True)
print(f"fuzz: {bad} found")
sys.exit(bad > 0)
