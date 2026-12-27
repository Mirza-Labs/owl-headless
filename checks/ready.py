"""Checks that `open` waits for all of a page's text, and how long it takes: python3 checks/ready.py [--times N] [options of server.mjs].
Every page says "all is here" when it is finished. Pages come from this computer only. OWL_AT=DIR tests the server in another folder."""
import http.server,json,os,re,subprocess,sys,threading,time
here=os.path.dirname(os.path.abspath(__file__)); at=os.environ.get("OWL_AT",os.path.join(here,"..")); args=sys.argv[1:]; times=3
if "--times" in args: i=args.index("--times"); times=int(args[i+1]); del args[i:i+2]
D="all is here"; ROWS=''.join(f"<li><a href=/i{i}>Thing {i}</a> <b>{i} €</b></li>" for i in range(150)); HIDDEN="<div hidden>"+"<p>words in a menu that is closed </p>"*400+"</div>"
FRAME="const h=(t,...c)=>{const e=document.createElement(t);e.append(...c);return e};"
# name: (page, may it be read without waiting)
PAGES={
 "text":(f"<h1>Text</h1><p>{D}",1),
 "a catalogue":(f"<ul>{ROWS}</ul><p>{D}",1),
 "a catalogue with a closed menu":(f"<ul>{ROWS}</ul>{HIDDEN}<p>{D}",1),
 "pictures that take 600 ms":(f"<img src=/wait/600/a.svg><p>{D}",0),
 "a style sheet that takes 300 ms":(f"<link rel=stylesheet href=/wait/300/a.css><p>{D}",0),
 "data that is not a script":(f"<script type=application/ld+json>{{\"a\":\"setTimeout\"}}</script><p>{D}",1),
 "a script that writes at once":("<p id=o></p><script>o.textContent='all is '+'here'</script>",1),
 "a script that only waits for clicks":(f"<p>{D}<button onclick='this.remove()'>x</button><script>document.body.addEventListener('click',()=>1)</script>",1),
 "a script from elsewhere that writes at once":("<p id=o></p><script src=/now.js></script>",1),
 "a module with another module":("<p id=o></p><script type=module src=/mod.js></script>",1),
 "a list built when it is loaded":("<ul id=l></ul><script>addEventListener('load',()=>{for(let i=0;i<50;i++)l.innerHTML+='<li>'+i;l.innerHTML+='<li>all is '+'here'})</script>",1),
 "web components":("<x-a></x-a><script>class A extends HTMLElement{connectedCallback(){this.attachShadow({mode:'open'}).innerHTML='<p>all is '+'here</p>'}}customElements.define('x-a',A)</script>",0),
 "web components that come late":("<x-a>wait</x-a><script>setTimeout(()=>{customElements.define('x-a',class extends HTMLElement{connectedCallback(){this.textContent='all is '+'here'}})},350)</script>",0),
 "one fetch":("<p id=o>wait</p><script>fetch('/wait/200/a.txt').then(r=>r.text()).then(t=>o.textContent=t)</script>",0),
 "a chain of fetches":("<p id=o>wait</p><script>(async()=>{let t='';for(const x of ['all','is','here'])t+=(await (await fetch('/wait/250/'+x+'.word')).text())+' ';o.textContent=t})()</script>",0),
 "an XMLHttpRequest after the load":("<p id=o>wait</p><script>addEventListener('load',()=>{const x=new XMLHttpRequest();x.onload=()=>{o.textContent=x.responseText};x.open('GET','/wait/300/a.txt');x.send()})</script>",0),
 "a fetch by a script from elsewhere":("<p id=o>wait</p><script src=/ask.js></script>",0),
 "a timer of 400 ms":("<p id=o>wait</p><script>setTimeout(()=>o.textContent='all is '+'here',400)</script>",0),
 "a timer in a script from elsewhere":("<p id=o>wait</p><script src=/later.js></script>",0),
 "a timer of a script that removed itself":("<p id=o>wait</p><script>setTimeout(()=>o.textContent='all is '+'here',400);document.currentScript.remove()</script>",0),
 "a timer in an attribute":("<body onload=\"setTimeout(()=>o.textContent='all is '+'here',400)\"><p id=o>wait</p>",0),
 "a timer with its name put together":("<p id=o>wait</p><script>window['set'+'Timeout'](()=>o.textContent='all is '+'here',400)</script>",0),
 "requestIdleCallback":("<p id=o>wait</p><script>requestIdleCallback(()=>requestIdleCallback(()=>o.textContent='all is '+'here'))</script>",0),
 "a framework that begins after the load":("<div id=root></div><script>"+FRAME+"addEventListener('load',()=>setTimeout(()=>{root.append(h('h1','App'));queueMicrotask(()=>requestAnimationFrame(()=>setTimeout(()=>root.append(h('p','all is '+'here')),150)))},100))</script>",0),
 "a script that is loaded by a script":("<p id=o>wait</p><script>const s=document.createElement('script');s.src='/wait/300/now.js';document.body.append(s)</script>",0),
 "a part that is imported later":("<p id=o>wait</p><script type=module>const m=await import('/wait/300/part.js');o.textContent=m.t</script>",0),
 "streaming for 900 ms":("STREAM",0),
 "a spinner for 2 s, much text":(f"<ul>{ROWS}</ul><p id=o>loading</p><script>const e=new Date;fetch('/wait/2000/a.txt').then(r=>r.text()).then(t=>o.textContent=t);let k=0;setInterval(()=>{{o.className='s'+k++}},50)</script>",0),
 "a spinner for 2 s, nothing else":("<div id=o class=spin></div><script>setTimeout(()=>o.textContent='all is '+'here',2000)</script>",0),
 "hidden text shown after 900 ms":("<p>First</p><div id=b style=display:none>"+"<p>words that are shown later </p>"*200+f"<p>{D}</div><script>setTimeout(()=>b.style.display='',900)</script>",0),
 "a frame of the same website that writes":("<p id=o>wait</p><iframe srcdoc=\"<script>setTimeout(()=>parent.o.textContent='all is '+'here',300)</script>\"></iframe>",0),
 "text shown by a style sheet later":("<style>@keyframes a{from{visibility:hidden}to{visibility:visible}}#o{animation:a .3s steps(1,end) .1s both}</style>"+f"<p>First<p id=o>{D}",0),
 "a page that leads on after 300 ms":("<p>wait</p><script>setTimeout(()=>location.replace('/p/0'),300)</script>",0),
 "a meta refresh of 1 s":("<meta http-equiv=refresh content='1;url=/p/0'><p>wait",0),
}
NAMES=list(PAGES)
class Web(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        path=s.path.split('?')[0]; m=re.match(r'/wait/(\d+)/(.*)',path); 
        if m: time.sleep(int(m[1])/1000); path='/'+m[2]
        kind='text/html; charset=utf-8'; b=''
        if path.startswith('/p/'): b=PAGES[NAMES[int(path[3:])]][0]
        elif path.endswith('.js'): kind='text/javascript'; b={'/now.js':"o.textContent='all is '+'here'",'/mod.js':"import {t} from '/part.js'; o.textContent=t",'/part.js':"export const t='all is '+'here'",'/ask.js':"fetch('/wait/250/a.txt').then(r=>r.text()).then(t=>{o.textContent=t})",'/later.js':"setTimeout(()=>o.textContent='all is '+'here',400)"}[path]
        elif path.endswith('.txt'): kind='text/plain'; b=D
        elif path.endswith('.word'): kind='text/plain'; b=path[1:-5]
        elif path.endswith('.svg'): kind='image/svg+xml'; b="<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'></svg>"
        elif path.endswith('.css'): kind='text/css'; b='p{color:#333}'
        s.send_response(200); s.send_header('content-type',kind); s.end_headers(); html='<!doctype html><meta charset=utf-8><title>P</title>'
        try:
            if b=='STREAM':
                for x in (html,'<p>one',*['<p>more']*4,'<p>'+D): s.wfile.write(x.encode()); s.wfile.flush(); time.sleep(.15)
            else: s.wfile.write(((html if 'html' in kind else '')+b).encode())
        except OSError: pass
web=http.server.ThreadingHTTPServer(("127.0.0.1",0),Web); web.daemon_threads=True; threading.Thread(target=web.serve_forever,daemon=True).start(); A=f"http://127.0.0.1:{web.server_address[1]}"
p=subprocess.Popen(["node",os.path.join(at,"server.mjs"),"--no-light",*args],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); n=ok=bad=0
def rpc(m,a):
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":m,"params":a})+"\n"); p.stdin.flush(); r=json.loads(p.stdout.readline()); assert r['id']==n; return r['result']
def tool(name,**a): t=time.time(); r=rpc("tools/call",{"name":name,"arguments":a}); tool.ms=(time.time()-t)*1000; return r['content'][0].get('text','')
rpc("initialize",{"protocolVersion":"2025-11-25"}); tool("open",url=A+"/p/0")
for i,name in enumerate(NAMES):
    ms=[]; good=True
    for _ in range(times): t=tool("open",url=f"{A}/p/{i}?{n}"); ms.append(tool.ms); good&=D in t and 'still loading' not in t
    m=sorted(ms)[len(ms)//2]; soon=PAGES[name][1]; x=good and (not soon or m<(1000 if os.environ.get('CI') else 250) or "OWL_AT" in os.environ); ok+=x; bad+=not x; print('ok  ' if x else 'BAD ',f"{name}: {m:.0f} ms",'' if x else ('' if good else repr(t[-200:])),flush=True)
t=tool("open",url=A+"/p/7"); t=tool("click",item=0); check=D in t; ok+=check; bad+=not check; print('ok  ' if check else 'BAD ',f"a click that asks for nothing: {tool.ms:.0f} ms")
tool("open",url=A+"/p/0"); tool("script",code="setTimeout(()=>document.body.append('put there later'),300);return 1"); t=tool("press",key="Tab"); check='put there later' in t; ok+=check; bad+=not check; print('ok  ' if check else 'BAD ',f"what a script of the agent does later: {tool.ms:.0f} ms")
p.stdin.close(); p.wait(20); print(f"ready: {ok} passed, {bad} failed"); sys.exit(bad>0)
