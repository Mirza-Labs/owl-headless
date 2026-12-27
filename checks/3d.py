"""Checks that WebGPU and WebGL2 draw on the graphics card: python3 checks/3d.py [options of server.mjs]. Pages come from this computer only.
Without a card WebGL2 has to be drawn in software and be in pictures, and WebGPU is only told about. See card.py."""
import card,functools,http.server,json,os,re,subprocess,sys,threading,time
here=os.path.dirname(os.path.abspath(__file__)); owl=os.environ.get("OWL") or os.path.join(here,"..")
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=os.path.join(here,"pages"))); server.daemon_threads=True
threading.Thread(target=server.serve_forever,daemon=True).start(); site=f"http://127.0.0.1:{server.server_address[1]}"
ok=bad=n=0; p=None
def check(name,x,info=''):
    global ok,bad; ok+=bool(x); bad+=not x; print('ok  ' if x else 'BAD ',name,'' if x else repr(info)[:600],flush=True)
def rpc(method,params):
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":method,"params":params})+"\n"); p.stdin.flush(); r=json.loads(p.stdout.readline()); assert r['id']==n,(n,r); return r['result']
def tool(name,**a):
    """The text or the picture, whether it is an error, and what was said apart from it."""
    r=rpc("tools/call",{"name":name,"arguments":a}); c=r['content']; return c[0].get('text',c[0].get('data')),bool(r.get('isError')),' '.join(x['text'] for x in c[1:])
def begin(*flags):
    global p; p=subprocess.Popen(["node",os.path.join(owl,"server.mjs"),*sys.argv[1:],*flags],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); rpc("initialize",{"protocolVersion":"2025-11-25"})
def running(): return f"owl-headless-{p.pid}-" in subprocess.run(["ps","-axo","command="],capture_output=True,text=True).stdout
def finish(): p.stdin.close(); p.wait(15)
def middle():
    """The colour in the middle of a screenshot. The browser reads its own picture."""
    b,e,_=tool("screenshot")
    return b if e else tool("script",code=f"const b=await createImageBitmap(new Blob([Uint8Array.from(atob('{b}'),c=>c.charCodeAt(0))])),c=new OffscreenCanvas(b.width,b.height).getContext('2d'); c.drawImage(b,0,0); return [...c.getImageData(b.width/2,b.height/2,1,1).data].join(' ')")[0]
def orange(c): x=[int(v) for v in c.split()] if re.fullmatch(r'[\d ]+',c) else [0]*4; return abs(x[0]-255)<12 and abs(x[1]-128)<12 and x[2]<12
def draws(when,kind,t):
    how=next((l for l in t.splitlines() if l.startswith('drawn by')),t); c=middle(); f,_,_=tool("script",code="const a=frames3d; await new Promise(r=>setTimeout(r,1000)); return frames3d-a")
    what=f"{kind} {when}: {how}, colour {c}, {f} pictures a second"
    if CARD=='software' and kind=='WebGPU': return print("note ",what,"(there is no graphics card, so this is not checked)",flush=True)
    check(what,('drawn by card' in how or CARD=='software' and 'drawn by software' in how) and orange(c) and f.isdigit() and card.least(CARD,31)<=int(f)<300,(t,c,f))
KINDS=(('WebGPU','gpu'),('WebGL2','gl'))
begin("--no-light"); tool("open",url=site+"/list.html"); NAME=tool("script",code=card.LOOK)[0]; CARD=card.kind(NAME); print(f"note  the graphics card: {NAME} ({CARD})"); finish()
begin("--idle","6","--close-over","1")
for kind,q in KINDS:
    t,_,_=tool("open",url=f"{site}/triangle.html?{q}",new_tab=q=='gl'); draws("draws",kind,t); t,_,_=tool("script",code="return await sum"); check("a worker from a blob: address runs WebAssembly",t=="42",t)
tool("open",url=site+"/list.html",new_tab=True); end=time.time()+5
while (l:=tool("tabs")[0]).count(' closed ')<2 and time.time()<end: time.sleep(.2)
check("both tabs were closed",l.count(' closed ')==2,l)
for i,(kind,q) in enumerate(KINDS): t,_,s=tool("tab",tab=i+1); check("the tab is loaded anew",'to save memory' in s,s); draws("draws in it",kind,t)
end=time.time()+20
while running() and time.time()<end: time.sleep(.1)
check("Chrome ended after a time without a call",not running())
for i,(kind,q) in enumerate(KINDS): t,_,s=tool("tab",tab=i+1); draws("draws after that",kind,t)
finish(); begin("--no-3d")
for kind,q in KINDS: t,_,_=tool("open",url=f"{site}/triangle.html?{q}"); c=middle(); check(f"--no-3d turns {kind} off",'drawn by none' in t and not orange(c),(t,c))
finish()
if "no-local" in open(os.path.join(owl,"server.mjs")).read():
    # No page of this computer opens there: the script of the page runs in the empty one, which has no WebGPU, as it has no address.
    begin("--no-local"); code=re.search(r'<script type=module>(.*)</script>',open(os.path.join(here,"pages/triangle.html")).read(),re.S)[1]
    t,e,_=tool("script",code="document.body.innerHTML='<p id=state></p><canvas width=400 height=400 style=\"position:fixed;left:calc(50% - 200px);top:calc(50% - 200px)\"></canvas>';"+code+"; return document.querySelector('#state').textContent"); draws("draws with --no-local",'WebGL2',t); t,_,_=tool("script",code="return await sum"); check("where the worker runs too",t=="42",t); finish()
print(f"3d: {ok} passed, {bad} failed"); sys.exit(bad>0)
