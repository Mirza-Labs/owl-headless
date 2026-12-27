"""Checks the server as an agent uses it: python3 checks/agent.py [options of server.mjs]. Pages come from this computer only."""
import base64,card,re,functools,http.server,json,os,subprocess,sys,threading,time
here=os.path.dirname(os.path.abspath(__file__)); start=["node",os.path.join(here,"../server.mjs")]+sys.argv[1:]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path=="/file.zip":
            s.send_response(200); s.send_header("content-type","application/zip"); s.send_header("content-disposition","attachment"); s.end_headers(); s.wfile.write(b"PK"); return
        if s.path.startswith("/late"):
            time.sleep(1.2); s.send_response(200); s.send_header("content-type","text/html"); s.end_headers()
            s.wfile.write(b"<!doctype html><title>Late</title><p>Late text<p id=x></p><script>setTimeout(()=>x.textContent='Built by script',200)</script>"); return
        if s.path in("/framed","/inframe"):
            s.send_response(200); s.send_header("content-type","text/html"); s.end_headers()
            s.wfile.write((f"<!doctype html><title>Framed</title><p>outside<iframe src='http://localhost:{port}/inframe'></iframe>" if s.path=="/framed" else "<!doctype html><p>inside<script>console.error('inside a frame '+window.early);alert('frame asks');nothere.x</script>").encode()); return
        if s.path=="/never": time.sleep(24)
        if s.path=="/data.json": time.sleep(1.5); s.path="/shop.html"
        if s.path=="/slow.png": time.sleep(9)
        super().do_GET()
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=os.path.join(here,"pages"))); server.daemon_threads=True
threading.Thread(target=server.serve_forever,daemon=True).start(); port=server.server_address[1]; site=f"http://127.0.0.1:{port}"
p=subprocess.Popen(start,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); n=0
def rpc(method,params):
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":method,"params":params})+"\n"); p.stdin.flush()
    r=json.loads(p.stdout.readline()); assert r['id']==n,r; return r
def tool(name,**a):
    t=time.time(); r=rpc("tools/call",{"name":name,"arguments":a}); tool.ms=int((time.time()-t)*1000); r=r['result']; x=r['content'][0].get('text',r['content'][0])
    # As an agent does: when Chrome took over the page first, once more by the new number of the same thing.
    if 'Nothing was done yet' in r['content'][-1].get('text','') and name in ('click','type'): moves.append(name); return tool(name,**{**a,'item':alike(tool.seen,a['item'],x)})
    if isinstance(x,str) and not r.get('isError') and '\n\n' in x: tool.seen=x
    return x,bool(r.get('isError'))
moves=[]
def alike(old,n,new):
    what=lambda s: s.split(' = ')[0]
    was=what(re.search(rf'\[{n} ([^\]]*)\]',old)[1]); return next(int(m[1]) for m in re.finditer(r'\[(\d+) ([^\]]*)\]',new) if what(m[2])==was)
ok=bad=0
def check(name,x,info=''):
    global ok,bad; ok+=bool(x); bad+=not x; print('ok  ' if x else 'BAD ',name,'' if x else info)
r=rpc("initialize",{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}); check("an agent can connect",'result' in r,r)
p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); p.stdin.flush()
names=[t['name'] for t in rpc("tools/list",{})['result']['tools']]; check("it finds 13 tools",len(names)==13,names)
t,e=tool("open",url=site+"/shop.html"); check(f"opens a page ({tool.ms} ms)",'# Tea' in t and '- Green, 4 €' in t and 'HIDDEN' not in t,t); print('\n'.join('      '+l for l in t.splitlines()))
item=lambda text,word:int(next(l for l in text.replace(' [','\n[').splitlines() if l.startswith('[') and word in l)[1:].split()[0])
t,e=tool("type",item=item(t,'Your name'),text="Ada"); check("types into a field",'= "Ada"' in t,t)
t,e=tool("type",item=item(t,'choice'),text="Black"); check("picks a choice",'= "Black"' in t,t)
t,e=tool("click",item=item(t,'Gift')); check("ticks a box",'"Gift" on' in t,t)
t,e=tool("click",item=item(t,'"Order"')); check("presses a button",'Ordered Black for Ada, gift true' in t,t)
t,e=tool("type",item=item(t,'Search'),text="oolong",submit=True); check("searches with Return",'You searched for oolong' in t,t)
t,e=tool("click",item=99); check("says when an item is gone",e and 'read the page again' in t,t)
t,e=tool("open",url=site+"/gpu.html",new_tab=True); check("opens a WebGPU page in a new tab",'canvas' in t,t)
CARD=card.kind(tool("script",code=card.LOOK)[0])
t,e=tool("script",code="const a=frames3d; await new Promise(r=>setTimeout(r,1000)); return frames3d-a"); check(f"WebGPU draws without a window ({t} pictures a second, {CARD} card)",t.isdigit() and int(t)>=card.least(CARD,31),t)
t,e=tool("screenshot"); b=base64.b64decode(t['data']); check(f"takes a screenshot ({len(b)//1024} KB, {tool.ms} ms)",b[:2]==b'\xff\xd8')
def both(name,**a):
    r=rpc("tools/call",{"name":name,"arguments":a})['result']; return [c.get('text','') for c in r['content']]
t,e=tool("open",url=site+"/real.html",new_tab=True); R=t
t,e=tool("click",item=item(R,'Trusted click')); check(f"a click is real ({tool.ms} ms)",'- trusted click' in t and 'fake' not in t,t)
t,e=tool("click",item=item(R,'Position')); check("and lands in the middle",'off by 0' in t or 'off by 1' in t,t)
t,e=tool("type",item=item(R,'Keys'),text="Tea 7"); check(f"typing ends with a real key ({tool.ms} ms)",'real key 7 Digit7' in t and '= "Tea 7"' in t and 'fake' not in t,t); check("the page has the keyboard",'focus true' in t,t)
t,e=tool("type",item=item(R,'Keys'),text="Žuta šolja ä"); check("types other letters",'= "Žuta šolja ä"' in t,t)
t,e=tool("type",item=item(R,'Keys'),text=""); check("empties a field",'field "Keys"]' in t,t)
t,e=tool("type",item=item(R,'Notes'),text="one\ntwo"); check("types two lines",'one\ntwo' in t or 'one two' in t,t)
t,e=tool("type",item=item(R,'Rich'),text="new text"); check("types into rich text",'new text' in t and 'old' not in t,t)
t,e=tool("type",item=item(R,'Day'),text="2026-12-24"); check("sets a date",'2026-12-24' in t,t)
t,e=tool("open",url=site+"/scene.html"); tool("press",key="w",ms=50); tool("mouse",dx=20,drag=True); t,e=tool("script",code="return document.hasFocus()+' '+turn"); check("walking and looking work at once",t.endswith(" 20"),t)
for k in range(5): tool("press",key="a"); tool("open",url=site+"/real.html")
t,e=tool("press",key="Escape"); check(f"presses Escape ({tool.ms} ms)",'page key Escape true' in t,t)
t,e=tool("press",key="ArrowDown"); check("presses an arrow",'page key ArrowDown true' in t,t)
t,e=tool("press",key="Hyper"); check("says which keys there are",e and 'Escape' in t,t)
t,e=tool("click",item=item(R,'Under')); check("clicks what is covered",'covered click' in t,t)
t,e=tool("click",item=item(R,'Far')); check("scrolls to what it clicks",'far true' in t,t)
x=both("click",item=item(R,'Remove')); check("a question is told and answered no",'- kept' in x[0] and 'Delete it?' in x[-1] and 'answer' in x[-1],x)
x=both("click",item=item(R,'Remove'),answer="yes"); check("or yes",'- deleted' in x[0] and 'Answered yes' in x[-1],x)
x=both("click",item=item(R,'Name'),answer="Ada"); check("a prompt gets its text",'name Ada' in x[0],x)
x=both("click",item=item(R,'Save')); check("a message is told",'- told' in x[0] and 'The page says: “Saved!”' in x[-1],x)
x=both("read"); check("and only once",len(x)==1,x)
t,e=tool("click",item=item(R,'Next page')); check("a click opens a page",'You searched for next' in t,t)
t,e=tool("back"); check(f"goes back ({tool.ms} ms)",'Trusted click' in t and not e,t)
t,e=tool("click",item=item(t,'New window')); check("a link for a new window opens a tab",'You searched for blank' in t,t)
t,e=tool("back"); check("says when there is nothing before",e,t)
t,e=tool("before",code="window.early=(window.early??0)+1; window.first=document.scripts.length"); check("takes a script that runs first",not e,t)
tool("problems"); t,e=tool("open",url=site+"/scene.html"); t,e=tool("script",code="return early+' '+first+' '+seen"); check("it runs once before the page's own",t=="1 0 1",t)
t,e=tool("problems"); check("console errors and warnings are told","console error: bad thing" in t and "console warning: odd {a: 1, b: …}" in t and "said" not in t,t)
check("page errors are told","page error" in t and "broken" in t and "promised" in t,t); check("failed requests are told","404" in t and "gone.json" in t and "gone.png" in t,t)
t,e=tool("problems"); check("and only once",t=="none",t)
t,e=tool("script",code="return devicePixelRatio+' '+innerWidth+' '+innerHeight"); check(f"the page has its size and 1x ({t})",t=="1 1280 800",t)
tool("press",key="w",ms=700); t,e=tool("read"); check(f"holds a key",(m:=re.search(r'KeyW held (\d+)',t)) and 650<int(m[1])<1100 and 'downs 1' in t,t)
t,e=tool("mouse",dx=200,dy=-60,drag=True); t,e=tool("script",code="return [turn,lift,places,trusted].join(' ')"); check(f"drags by an amount ({t})",t.split()[:2]==['200','-60'] and t.endswith('true'),t)
t,e=tool("mouse",dx=30,dy=10); t,e=tool("script",code="return hover+' '+turn"); check("moves without a button",t=="30 200",t)
t,e=tool("script",code="turn=lift=0;return 1"); t,e=tool("mouse",dx=3000,drag=True); t,e=tool("script",code="return turn+' '+lift"); check("also further than the page is wide",t=="3000 0",t)
t,e=tool("mouse",x=100,y=120,click=True); t,e=tool("script",code="return last"); check("clicks at a place",t=="100 120",t)
x=both("open",url=site+"/framed"); time.sleep(.2); t,e=tool("problems"); check("frames of other sites get the first script and their problems are told","inside a frame 1" in t and "nothere" in t,t); check("and so are their messages",any("frame asks" in l for l in x[1:]),x)
tool("before",code=""); t,e=tool("open",url=site+"/scene.html"); t,e=tool("script",code="return typeof early"); check("the first script can be removed",t=="undefined",t); tool("problems")
t,e=tool("open",url=site+"/list.html")
check("links of a list share a line",'[0 Tea] [1 Coffee]' in t,t); check("a picture with the name of its link is left out",'picture: Green tea' not in t and '[3 Green tea]' in t and 'picture: A cup' in t,t)
check("a nameless link next to a named one is left out",t.count('Green tea')==1 and 'green' not in t,t); check("notes are marked",'Good ^1 tea' in t,t)
check("a nameless link alone keeps its address",'[4 basket]' in t,t); check("links back from notes are left out",'Jump up' not in t,t); check("a nameless link to another site names it",'social.example/@shop]' in t,t); check("a label is said once",t.count('Milk')==1,t)
t,e=tool("script",code="setTimeout(()=>location.href='/shop.html',10); await new Promise(r=>setTimeout(r,60000))"); check(f"leaving a page ends its script ({tool.ms} ms)",tool.ms<5000,t)
t,e=tool("open",url=site+"/shop.html"); t,e=tool("script",code="""const at=s=>URL.createObjectURL(new Blob([s],{type:'text/javascript'})),soon=p=>Promise.race([p,new Promise(r=>setTimeout(r,4000,'hangs'))]),said=(w,p=w)=>new Promise(r=>p.onmessage=e=>r(e.data));
return (await Promise.all([soon(said(new Worker(at('postMessage(1)')))),soon(said(new Worker(at("const w=new Worker(URL.createObjectURL(new Blob(['postMessage(2)'])));w.onmessage=e=>postMessage(e.data)")))),soon((()=>{const w=new SharedWorker(at('onconnect=e=>e.ports[0].postMessage(3)'));return said(w,w.port)})()),soon(new OfflineAudioContext(1,128,44100).audioWorklet.addModule(at('1')).then(()=>4))])).join()"""); check("workers and worklets of every kind start",t=="1,2,3,4",t)
t,e=tool("open",url=site+"/file.zip"); check(f"a download is told ({tool.ms} ms)",e and 'download' in t,t)
t,e=tool("open",url=site+"/never"); check(f"an address that does not answer is told ({tool.ms} ms)",e and 'did not answer' in t,t)
t,e=tool("open",url=site+"/never",new_tab=True); check("in a new tab too",e and 'did not answer' in t,t)
t,e=tool("open",url=site+"/still.html"); check(f"a page that still loads says so ({tool.ms} ms)",'still loading' in t and 'Here already' in t,t)
t,e=tool("open",url=site+"/app.html"); t,e=tool("click",item=item(t,'Load')); check(f"waits for what a click asked for ({tool.ms} ms)",'Two kinds' in t,t)
t,e=tool("open",url=site+"/app.html"); t,e=tool("type",item=item(t,'Go'),text="oolong",submit=True); check("Return may leave the page at once",not e and 'You searched for oolong' in t,t)
t,e=tool("open",url=site+"/shown.html"); check(f"text shown by a later class is waited for ({tool.ms} ms)",'Second part' in t,t)
t,e=tool("open",url=site+"/shown.html#b"); check("an address inside the same page opens",not e and 'Second part' in t,t)
t,e=tool("open",url=site+"/empty.html"); check(f"waits for a page that is empty at first ({tool.ms} ms)",'Tea' in t and tool.ms<5000,t)
t,e=tool("tabs"); [tool("tab",tab=int(l.split()[0]),close=True) for l in t.splitlines()[-2:]]
t,e=tool("script",code="return nope.x"); check("a script error is told",e and 'nope' in t,t)
t,e=tool("open",url="file:///etc/passwd"); check("local files stay closed",e and 'only http' in t,t[:200])
t,e=tool("open",url="http://127.0.0.1:1/"); check("a failed page is told",e and 'Cannot open' in t,t)
t,e=tool("open",url=site+"/late",new_tab=True); check(f"waits for a slow page in a new tab ({tool.ms} ms)","Late text" in t and "Built by script" in t,t)
t,e=tool("open",url=site+"/late2"); check(f"and in the same tab ({tool.ms} ms)","late2" in t and "Built by script" in t,t)
t,e=tool("tabs"); check("lists its tabs",len(t.splitlines())==4,t); print('\n'.join('      '+l for l in t.splitlines()))
p.stdin.close(); check("ends with the agent",p.wait(10)==0,p.returncode)
# The memory stop, with a low limit. Each page takes some 20 MB at a time; none may get far above it.
def again(*flags):
    global p,n; n=0
    p=subprocess.Popen([*start,*flags],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    rpc("initialize",{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}); p.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'); p.stdin.flush()
again("--max-memory","400","--size","1288x858")
def stopped(what,t,e):
    m=re.search(r'took (\d+) MB',t); check(f"{what} ({m[1] if m else '?'} MB, {tool.ms} ms)",e and m and 400<=int(m[1])<900,t)
t,e=tool("open",url=site+"/shop.html"); check("a small page is left alone",not e and 'Tea' in t,t)
t,e=tool("script",code="return innerWidth+' '+innerHeight"); check("the page has the size asked for",t=="1288 858",t)
t,e=tool("script",code="const k=[]; for(;;){k.push(new Uint8Array(2e7).fill(1)); await new Promise(r=>setTimeout(r,20))}"); stopped("a page that takes too much is ended",t,e)
t,e=tool("open",url=site+"/shop.html"); check("and the browser goes on",not e and 'Tea' in t,t)
t,e=tool("script",code="const k=[]; for(;;) k.push(new Uint8Array(2e7).fill(1))"); stopped("also when it never lets go",t,e)
t,e=tool("open",url=site+"/hog.html"); time.sleep(3); t,e=tool("read"); stopped("also between two calls",t,e)
t,e=tool("open",url=site+"/gpu.html"); t,e=tool("script",code="const d=await (await navigator.gpu.requestAdapter()).requestDevice(),k=[],x=new Uint8Array(2e7).fill(1); for(;;){const b=d.createBuffer({size:2e7,usage:8}); d.queue.writeBuffer(b,0,x); k.push(b); await d.queue.onSubmittedWorkDone()}"); stopped("also in the graphics process",t,e)
t,e=tool("open",url=site+"/gpu.html"); t,e=tool("script",code="const a=frames3d; await new Promise(r=>setTimeout(r,1000)); return frames3d-a"); check(f"WebGPU works again ({t} pictures a second)",t.isdigit() and int(t)>=card.least(CARD,21),t)
p.stdin.close(); check("ends with the agent again",p.wait(10)==0,p.returncode)
x=subprocess.run([*start,"--read",site+"/hog.html","--max-memory","300"],capture_output=True,text=True); check("reading one page is stopped too or was done before",x.returncode in(0,1),x.stderr)
print(f"agent: {ok} passed, {bad} failed"); sys.exit(bad>0)
