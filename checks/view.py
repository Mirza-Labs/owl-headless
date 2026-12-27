"""Checks pictures, numbers on them, changes, PDF, files, uploads, views and waiting: python3 checks/view.py [--part NAME]... [options of server.mjs].
Pages come from this computer only. Pictures are compared by their pixels, which the browser itself reads."""
import base64,card,http.server,json,os,re,shutil,signal,struct,subprocess,sys,tempfile,threading,time,zlib
here=os.path.dirname(os.path.abspath(__file__)); owl=os.path.join(here,".."); args=sys.argv[1:]; parts=[]
while "--part" in args: i=args.index("--part"); parts.append(args[i+1]); del args[i:i+2]
ok=bad=n=0; p=None; HITS=[]; SENT=[]; AGENTS=[]
ROW=lambda i:(i,255-i,i*37%256)
SCENE="""<script type=module>const c=document.querySelector('canvas'),q=location.search;window.f=0;window.sizes=0;new ResizeObserver(()=>sizes++).observe(c);addEventListener('resize',()=>{window.resized=(window.resized??0)+1});
const colour=()=>q.includes('scroll')?[scrollY/4000,0,1-scrollY/4000,1]:[1,.5,0,1];let draw;
if(q.includes('gpu')){const a=await navigator.gpu.requestAdapter(),d=await a.requestDevice(),x=c.getContext('webgpu');x.configure({device:d,format:navigator.gpu.getPreferredCanvasFormat()});draw=()=>{const e=d.createCommandEncoder();e.beginRenderPass({colorAttachments:[{view:x.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store',clearValue:colour()}]}).end();d.queue.submit([e.finish()])}}
else{const g=c.getContext('webgl2');draw=()=>{g.clearColor(...colour());g.clear(16384)}}
window.gaps=[];let last=0;const loop=t=>{if(last)gaps.push(t-last);last=t;draw();f++;if(!q.includes('once'))requestAnimationFrame(loop)};requestAnimationFrame(loop)</script>"""
PAGES={
 '/four':"<title>Four</title><style>body{margin:0}div{position:absolute;width:640px;height:400px}</style><div style='background:#f00'></div><div style='background:#0f0;left:640px'></div><div style='background:#00f;top:400px'></div><div style='background:#ff0;left:640px;top:400px'></div><button style='position:absolute;left:100px;top:100px;width:200px;height:50px;border:0;background:#f0f'>In</button><button style='position:absolute;left:300px;top:2000px;width:200px;height:50px;border:0;background:#0ff'>Below</button><button hidden>No</button>",
 '/box':"<title>Box</title><div id=b style='width:300px;height:100px;overflow:auto'><div style=height:900px></div><button style='width:120px;height:40px;border:0;background:#0ff'>Deep</button><div style=height:900px></div></div>",
 '/long':"<title>Long</title><style>body{margin:0}.r{height:100px}header{position:sticky;top:0;height:40px;margin-bottom:-40px;background:#000;z-index:2}img{position:absolute;left:0;width:100px;height:100px}</style><header></header>"+''.join(f"<div class=r style='background:rgb{ROW(i)}'></div>" for i in range(200))+"<img loading=lazy src=/blue.svg style='top:9000px'><img data-src=/blue.svg id=own style='top:12000px'><a href=/four style='position:absolute;top:15000px;left:50px'>Far link</a><script>new IntersectionObserver((l,o)=>{if(l[0].isIntersecting){own.src=own.dataset.src;o.disconnect()}}).observe(own)</script>",
 '/virtual':"<title>Virtual</title><style>body{margin:0}</style><div id=v style='height:20000px;position:relative'></div><script>const draw=()=>{const a=Math.floor(scrollY/100);v.innerHTML='';for(let i=a;i<Math.min(200,a+9);i++){const d=document.createElement('div');d.style.cssText=`position:absolute;top:${i*100}px;height:100px;width:100%;background:rgb(${i},${255-i},${i*37%256})`;d.textContent='row '+i;v.append(d)}};draw();addEventListener('scroll',draw)</script>",
 '/inner':"<title>Inner</title><style>body{margin:0;height:100vh;overflow:hidden;display:flex}main{flex:1;overflow:auto}aside{width:200px;background:#333}.r{height:100px}</style><aside></aside><main>"+''.join(f"<div class=r style='background:rgb{ROW(i)}'>row {i}</div>" for i in range(60))+"</main>",
 '/grows':"<title>Grows</title><style>body{margin:0}.r{height:500px;background:#ddd;border-bottom:1px solid}</style><div id=l></div><script>let k=0;const more=()=>{for(let i=0;i<8&&k<60;i++){const d=document.createElement('div');d.className='r';d.textContent=k++;l.append(d)}};more();addEventListener('scroll',()=>{if(innerHeight+scrollY>document.body.scrollHeight-300)more()})</script>",
 '/marks':"<title>Marks</title><style>body{margin:0;height:3000px}a,button,input{position:absolute;background:#ccd;border:0;margin:0}</style><a href=/four style='left:300px;top:100px;width:80px;height:20px'>One</a><button style='left:600px;top:100px;width:100px;height:40px;transform:rotate(90deg) translate(60px,0)'>Two</button><input placeholder=Three style='left:900px;top:300px;width:200px;height:30px'><button style='left:300px;top:1200px;width:100px;height:40px'>Four</button><div style='position:absolute;left:300px;top:400px;width:200px;height:60px;overflow:auto'><button style='left:0;top:0;width:100px;height:30px'>Five</button><button style='left:0;top:500px;width:100px;height:30px'>Six</button></div><button style='left:700px;top:500px;width:100px;height:30px'>Seven</button><div style='position:absolute;left:650px;top:480px;width:200px;height:80px;background:#fff'>over it</div><iframe srcdoc='<button>Inner</button>' style='position:absolute;left:20px;top:550px;width:200px;height:80px'></iframe><script>window.seen=[];new MutationObserver(l=>seen.push(l.length)).observe(document,{subtree:true,childList:true,attributes:true,characterData:true});for(const k of ['scroll','resize','focusin','blur','pointermove'])addEventListener(k,()=>seen.push(k),true)</script>",
 '/crowd':"<title>Crowd</title><style>body{margin:0;font:12px/14px Arial}a{margin-right:4px}</style><div style='width:600px;padding:100px'>"+' '.join(f"<a href='/p{i}'>w{i}</a>" for i in range(150))+"</div>",
 '/moves':"<title>Moves</title><button id=b style='position:absolute;top:100px;left:0;width:80px;height:30px'>Run</button><script>const t0=performance.now();(function f(){b.style.left=(performance.now()-t0)/2%900+'px';requestAnimationFrame(f)})()</script>",
 '/change':"<title>Change</title><style>body{margin:0;background:#fff}div{position:absolute;width:60px;height:40px;background:#ccc}</style><div id=a style='left:100px;top:100px'></div><div id=b style='left:1100px;top:700px'></div><input id=i style='position:absolute;left:400px;top:300px;width:300px;height:40px;font-size:30px' placeholder=Name>",
 '/paper':"<title>Paper</title><style>.p{height:200px;break-after:page}</style>"+"<div class=p>page</div>"*6+"<div>last</div>",
 '/files':"<title>Files</title><input type=file id=one aria-label=One><input type=file id=many multiple aria-label=Many><button onclick=hid.click()>Choose</button><input type=file id=hid style=display:none aria-label=Hidden><button id=late>Later</button><button id=zone style='width:200px;height:80px'>Drop here</button><button>Nothing</button><input placeholder=Text><p id=out></p><script>const say=async(k,l)=>{const t=[];for(const f of l)t.push(f.name+':'+f.size+':'+(await f.text()).slice(0,20)+':'+f.webkitRelativePath);out.textContent=k+' '+t.join(' ')};for(const e of [one,many,hid])e.onchange=()=>say(e.id+' '+e.value,e.files);late.onclick=()=>{const e=document.createElement('input');e.type='file';e.onchange=()=>say('late',e.files);e.click()};zone.ondragover=e=>e.preventDefault();zone.ondrop=e=>{e.preventDefault();say('zone '+e.dataTransfer.types+e.dataTransfer.getData('text/uri-list'),e.dataTransfer.files)}</script>",
 '/view':"<title>View</title><meta name=viewport content='width=device-width'><style>body{margin:0;background:#fff}#s{background:#0f0;height:100px}@media(max-width:500px){#s{background:#f00}}@media(prefers-color-scheme:dark){body{background:#000}}</style><div id=s></div><input placeholder=Keep><button id=t>Touch me</button><a href=/view target=_blank>Window</a><p id=out></p><script>for(const k of ['touchstart','click'])t.addEventListener(k,e=>out.textContent+=k+e.isTrusted+(e.pointerType??'')+' ')</script>",
 '/wide':"<title>Wide</title><style>body{margin:0;width:980px;height:1500px}button{position:absolute;left:800px;top:900px;width:100px;height:60px;background:#0ff;border:0}</style><button onclick=\"document.title='hit '+event.isTrusted\">Corner</button>",
 '/wait':"<title>Wait</title><p id=o>start</p><div id=h style=display:none>was hidden</div><input id=v placeholder=Value><p id=g>Loading things</p><script>setTimeout(()=>o.textContent='Now it is Done',700);setTimeout(()=>g.remove(),1000);setTimeout(()=>h.style.display='',1200);setTimeout(()=>v.value='by script',1300);window.looks=0</script>",
 '/goes':"<title>Goes</title><p>first</p><script>setTimeout(()=>location.href='/four?arrived',900)</script>",
 '/busy':"<title>Busy</title><p id=o></p>"+"<p>text of a long page</p>"*3000+"<script>let k=0;setInterval(()=>o.textContent=k++,1);window.f=0;(function r(){f++;requestAnimationFrame(r)})()</script>",
 '/plain':"<title>Plain</title><p>simple text</p><a href=/four>Link one</a> <a href=/box>Link two</a>"+"<p>more words here</p>"*20,
 '/scene':"<title>Scene</title><style>body{margin:0}canvas{position:absolute;left:300px;top:300px}</style><canvas width=600 height=300></canvas><div style=height:3000px></div>"+SCENE,
 '/fixed':"<title>Fixed</title><style>body{margin:0;height:4800px}canvas{position:fixed;inset:0;width:100vw;height:100vh}</style><canvas width=1280 height=800></canvas>"+SCENE,
}
class Web(http.server.BaseHTTPRequestHandler):
    def log_message(s,*a): pass
    def do_GET(s):
        path=s.path.split('?')[0]; HITS.append(path); AGENTS.append(s.headers.get('user-agent','')+' | '+s.headers.get('sec-ch-ua-mobile','')+s.headers.get('sec-ch-ua-platform',''))
        kind,body='text/html; charset=utf-8',PAGES.get(path)
        if path=='/blue.svg': kind,body='image/svg+xml',"<svg xmlns='http://www.w3.org/2000/svg' width='100' height='100'><rect width='100' height='100' fill='#00f'/></svg>"; time.sleep(.3)
        s.send_response(200 if body else 404); s.send_header('content-type',kind); s.end_headers()
        try: s.wfile.write((('<!doctype html><meta charset=utf-8>' if 'html' in kind else '')+(body or 'none')).encode())
        except OSError: pass
web=http.server.ThreadingHTTPServer(("127.0.0.1",0),Web); web.daemon_threads=True; threading.Thread(target=web.serve_forever,daemon=True).start(); A=f"http://127.0.0.1:{web.server_address[1]}"
def check(name,x,info=''):
    global ok,bad; ok+=bool(x); bad+=not x; print('ok  ' if x else 'BAD ',name,'' if x else repr(info)[:900],flush=True)
def rpc(method,params):
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":method,"params":params})+"\n"); p.stdin.flush(); r=json.loads(p.stdout.readline()); assert r['id']==n,(n,r); return r['result']
def tool(name,**a):
    """All texts together, whether it is an error, and the pictures."""
    t=time.time(); r=rpc("tools/call",{"name":name,"arguments":a}); tool.ms=int((time.time()-t)*1000); c=r['content']; return '\n'.join(x['text'] for x in c if x['type']=='text'),bool(r.get('isError')),[x['data'] for x in c if x['type']=='image']
def begin(*flags):
    global p; p=subprocess.Popen(["node",os.path.join(owl,"server.mjs"),*args,*flags],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); rpc("initialize",{"protocolVersion":"2025-11-25"})
def finish(): p.stdin.close(); p.wait(20)
def js(code): return tool("script",code=code)[0]
def item(text,word): return int(next(l for l in text.replace(' [','\n[').splitlines() if l.startswith('[') and word in l)[1:].split()[0])
def size(d):
    b=base64.b64decode(d)
    if b[:4]==b'\x89PNG': return struct.unpack('>II',b[16:24])
    i=2
    while b[i+1] not in (0xc0,0xc1,0xc2): i+=2+struct.unpack('>H',b[i+2:i+4])[0]
    return struct.unpack('>HH',b[i+5:i+9])[::-1]
LOAD="const b=await createImageBitmap(new Blob([Uint8Array.from(atob('%s'),c=>c.charCodeAt(0))])),g=new OffscreenCanvas(b.width,b.height).getContext('2d',{willReadFrequently:true}); g.drawImage(b,0,0); const d=g.getImageData(0,0,b.width,b.height).data,W=b.width,H=b.height;"
def at(d,*points): return json.loads(js(LOAD%d+f"return JSON.stringify({json.dumps(points)}.map(([x,y])=>[...d.slice((y*W+x)*4,(y*W+x)*4+3)]))"))
def near(a,b,by=14): return all(abs(x-y)<=by for x,y in zip(a,b))
def labels(d):
    """The boxes of the numbers on a picture: yellow areas."""
    return json.loads(js(LOAD%d+"const y=i=>d[i*4]>200&&d[i*4+1]>180&&d[i*4+2]<130,s=new Uint8Array(W*H),o=[];for(let i=0;i<W*H;i++){if(s[i]||!y(i))continue;const q=[i];s[i]=1;let a=W,b=H,c=0,e=0,n=0;while(q.length){const j=q.pop(),x=j%W,v=(j-x)/W;n++;a=Math.min(a,x);b=Math.min(b,v);c=Math.max(c,x);e=Math.max(e,v);for(const [k,l] of [[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0]]){const X=x+k,Y=v+l,t=Y*W+X;if(X>=0&&Y>=0&&X<W&&Y<H&&!s[t]&&y(t)){s[t]=1;q.push(t)}}}if(n>25)o.push([a,b,c-a+1,e-b+1])}return JSON.stringify(o)"))
def beside(l,x,y,w,h,by=24): return l[0]<x+w+by and l[0]+l[2]>x-by and l[1]<y+h+by and l[1]+l[3]>y-by
def alone(all): return not any(a is not b and a[0]<b[0]+b[2] and b[0]<a[0]+a[2] and a[1]<b[1]+b[3] and b[1]<a[1]+a[3] for a in all for b in all)

def pictures():
    begin("--no-light"); t,_,_=tool("open",url=A+"/four"); t,e,(d,)=tool("screenshot"); check(f"the usual picture is the window ({tool.ms} ms, {len(d)*3//4096} KB)",size(d)==(1280,800) and t=='' and base64.b64decode(d)[:2]==b'\xff\xd8',(size(d),t))
    c=at(d,[50,50],[1000,50],[50,700],[1000,700]); check("with the right colours",all(map(near,c,([255,0,0],[0,255,0],[0,0,255],[255,255,0]))),c)
    _,_,(d,)=tool("screenshot",png=True); c=at(d,[50,50],[1000,700]); check("also as PNG",base64.b64decode(d)[1:4]==b'PNG' and near(c[0],[255,0,0],2) and near(c[1],[255,255,0],2),c)
    _,_,(d,)=tool("screenshot",area="600,380,100,60"); c=at(d,[10,5],[90,5],[10,50],[90,50]); check("an area",size(d)==(100,60) and all(map(near,c,([255,0,0],[0,255,0],[0,0,255],[255,255,0]))),(size(d),c))
    t,_,(d,)=tool("screenshot",area="600,380,100,60",large=True); check("an area enlarged",size(d)==(400,240) and near(at(d,[390,230])[0],[255,255,0]),size(d))
    t,_,(d,)=tool("screenshot",large=True); check("a large one has its scale said",size(d)==(2560,1600) and 'Scale 2' in t,(size(d),t))
    r=tool("read")[0]; js("scrollTo(0,30);return 1"); _,_,(d,)=tool("screenshot",item=item(r,'In')); w,h=size(d); check("an item, with a little around it",(w,h)==(208,58) and near(at(d,[20,20])[0],[255,0,255]) and near(at(d,[1,1])[0],[255,0,0]),(w,h))
    _,_,(d,)=tool("screenshot",item=item(r,'Below')); check("one below the window, and the page is put back",size(d)==(208,54) and near(at(d,[20,20])[0],[0,255,255]) and js("return scrollY")=="30",(size(d),js("return scrollY")))
    for a,w in (({"item":99},'no longer there'),({"area":"a lot"},'area needs'),({"area":"2000,0,10,10"},'nothing of that area'),({"item":0,"area":"0,0,9,9"},'do not go together'),({"full":True,"item":0},'do not go together'),({"part":0},'first part is 1'),({"paper":"a4"},'paper is for'),({"replace":True},'replace is for'),({"changes":True,"png":True},'does not go'),({"save":"x.png"},'--files FOLDER'),({"full":1},'type boolean')): t,e,d=tool("screenshot",**a); check(f"told: {json.dumps(a)}",e and w in t and not d,t)
    r=tool("open",url=A+"/box")[0]; _,_,(d,)=tool("screenshot",item=item(r,'Deep')); check("an item in a box that scrolls, which is put back",near(at(d,[20,14])[0],[0,255,255]) and js("return b.scrollTop")=="0",size(d))
    tool("open",url=A+"/four"); t,e,_=tool("screenshot",item=0); check("numbers of another page are refused only when they are unknown",not e,t); js("location.href='/box';return 1"); time.sleep(1); t,e,_=tool("screenshot",item=0); check("and then they are",e and 'Its numbers are not known' in t,t); finish()
    begin("--no-light","--2x"); tool("open",url=A+"/four"); t,_,(d,)=tool("screenshot"); check("--2x stays within 1568 pixels",size(d)==(1568,980) and 'Scale 1.225' in t and near(at(d,[1000,50])[0],[0,255,0]),(size(d),t)); finish()

def full():
    begin("--no-light"); tool("open",url=A+"/long"); js("scrollTo(0,777);return 1"); seen=set(); wrong=[]; blue=0; times=[]; k=1
    while True:
        t,e,d=tool("screenshot",part=k); times.append(tool.ms); m=re.match(r'Part (\d+) of (\d+): the page from (\d+) to (\d+) of (\d+)',t)
        if not m: check("a part",0,t); break
        a,b,all=map(int,m.group(3,4,5)); assert size(d[0])==(1280,b-a),(size(d[0]),t)
        rows=[y for y in range(-(-(a-50)//100)*100+50,b,100)]; c=at(d[0],*[[640,y-a] for y in rows])
        for y,x in zip(rows,c): seen.add(y//100); near(x,ROW(y//100)) or wrong.append((y,x))
        head=at(d[0],[640,5])[0]; (near(head,[0,0,0])==(k==1)) or wrong.append(('header',k,head))
        for y in (9050,12050): blue+=a<=y<b and near(at(d[0],[50,y-a])[0],[0,0,255])
        if k==int(m[2]): break
        k+=1
    check(f"20,000 points in {k} parts, every row where it belongs, the header once (middle {sorted(times)[len(times)//2]} ms)",not wrong and seen==set(range(200)),(wrong[:5],len(seen))); check("pictures that load late are there",blue>=2,blue); check("the last part names no next one",'Next' not in t and all==20000,t); check("the page is put back",js("return scrollY")=="777",js("return scrollY"))
    t,_,d=tool("screenshot",full=True); check("full is the first part, and says how to go on",'Part 1 of 13' in t and 'Next: part 2.' in t,t); t,e,_=tool("screenshot",part=14); check("a part too many is told",e and 'only 13 parts' in t,t)
    t,_,(d,)=tool("screenshot",part=2,large=True); check("a large part shows the same, sharper",size(d)==(2560,3136) and near(at(d,[1280,2*(1550-1536)])[0],ROW(15)),(size(d),t))
    r=tool("read")[0]; t,_,(d,)=tool("screenshot",part=10,marks=True); l=labels(d); y=15000-(10-1)*1536; check("numbers are right in a far part",len(l)==1 and beside(l[0],50,y,60,18),(l,y,t))
    tool("open",url=A+"/four"); t,_,(d,)=tool("screenshot",full=True); check("a page a little longer than one picture stays one",size(d)[1]==1568 and 'Part' not in t,(size(d),t))
    tool("open",url=A+"/virtual"); t,_,(d,)=tool("screenshot",part=5); y=int(re.search(r'scrolled to (\d+)',t)[1]) if 'scrolled' in t else 0; check("a list that is built where one looks is shown so",y==2880 and near(at(d,[900,70])[0],ROW(29)) and near(at(d,[900,670])[0],ROW(35)),t)
    tool("open",url=A+"/inner"); js("document.querySelector('main').scrollTop=55;return 1"); t,_,(d,)=tool("screenshot",part=3); check("a page that scrolls in a box",'scrolled to 1440 of 5200' in t and near(at(d,[900,110])[0],ROW(15)) and near(at(d,[50,300])[0],[51,51,51]),t); check("and the box is put back",js("return document.querySelector('main').scrollTop")=="55")
    t,_,(d,)=tool("screenshot",part=8); check("its last part ends at the end",'scrolled to 5040' in t or 'scrolled to 5200' in t,t); t,e,_=tool("screenshot",part=9); check("and there is none after it",e or 'Part 9 of 9' in t,t)
    js("document.body.insertAdjacentHTML('beforeend','<form><input name=textContent><input name=checkVisibility><input name=scrollHeight><input name=clientWidth></form>');return 1"); t,e,d=tool("screenshot",full=True); check("fields with odd names do no harm",not e and d,t)
    tool("open",url=A+"/long"); js("scrollTo(0,777);return 1")
    for wait in (.03,.08,.15):
        global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":"tools/call","params":{"name":"screenshot","arguments":{"part":4}}})+"\n"); p.stdin.flush(); time.sleep(wait); p.stdin.write(json.dumps({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":n}})+"\n"); p.stdin.flush()
        n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":"ping"})+"\n"); p.stdin.flush()
        while json.loads(p.stdout.readline())['id']!=n: pass
        time.sleep(.3); y=js("return scrollY"); check(f"a call that is stopped after {wait} s leaves the page where it was",y=="777",y)
    tool("open",url=A+"/grows"); a=re.search(r'of (\d+) points',tool("screenshot",part=1)[0]); t,_,_=tool("screenshot",part=3); b=re.search(r'of (\d+) points',t); check("a page that grows says its new length",a and b and int(b[1])>=int(a[1]),(a and a[0],t))
    tool("open",url=A+"/scene?"); js("document.body.insertAdjacentHTML('beforeend','<div style=\"width:9000px;height:5px\">');return 1"); t,_,(d,)=tool("screenshot",full=True); check("a page that is far too wide is told",'9000 points wide' in t and size(d)[0]==1280,t); finish()

def marks():
    begin("--no-light"); r=tool("open",url=A+"/marks")[0]; before=js("return seen.length+' '+document.documentElement.outerHTML.length"); t,_,(d,)=tool("screenshot",marks=True); l=labels(d)
    # The turned button lies at 630..670 x 130..230; Six is scrolled away, Seven is covered, Inner is in a frame, Four is below.
    spots={'One':(300,100,80,20),'Two':(630,130,40,100),'Three':(900,300,200,30),'Five':(300,400,100,30)}; check(f"numbers beside what can be seen, and nowhere else ({tool.ms} ms)",len(l)==4 and all(any(beside(x,*s) for x in l) for s in spots.values()) and alone(l),l); check("nothing is said when the numbers are known",t=='',t)
    check("the page has not noticed",js("return seen.length+' '+document.documentElement.outerHTML.length")==before,js("return seen.join()"))
    js("scrollTo(0,1000);return 1"); _,_,(d,)=tool("screenshot",marks=True); l=labels(d); check("right after scrolling",len(l)==1 and beside(l[0],300,200,100,40),l); js("scrollTo(0,0);document.querySelector('div').scrollTop=480;return 1"); _,_,(d,)=tool("screenshot",marks=True); l=labels(d); check("and in a box that was scrolled",len(l)==4 and any(beside(x,300,420,100,30) for x in l),l)
    js("document.body.insertAdjacentHTML('afterbegin','<button id=new style=\"left:100px;top:300px;width:80px;height:30px\" onclick=\"document.title=1234\">New</button>');return 1"); t,_,(d,)=tool("screenshot",marks=True); m=re.search(r'Number (\d+) is new',t); check("a new item gets a new number, the others keep theirs",m and int(m[1])==len(re.findall(r'\[\d+ ',r)) and any(beside(x,100,300,80,30) for x in labels(d)),t)
    t,e,_=tool("click",item=int(m[1])); check("which can be clicked",t.startswith('1234'),t)
    _,_,(d,)=tool("screenshot",marks=True,area="850,250,300,150"); l=labels(d); check("in an area",len(l)==1 and beside(l[0],50,50,200,30),l); _,_,(d,)=tool("screenshot",marks=True,large=True); l=labels(d); check("in a large picture",any(beside(x,1800,600,400,60) and x[3]>20 for x in l),l)
    r=tool("open",url=A+"/crowd")[0]; t,_,(d,)=tool("screenshot",marks=True); l=labels(d); check(f"150 links close together: {len(l)} numbers, none over another ({tool.ms} ms)",len(l)>=140 and alone(l),(len(l),t)); open(os.path.join(tempfile.gettempdir(),'owl-crowd.jpg'),'wb').write(base64.b64decode(d)) if os.environ.get('KEEP') else 0
    tool("open",url=A+"/moves"); t,_,d=tool("screenshot",marks=True); check("a page that moves meanwhile says so",'moving' in t and d,t)
    js("location.href='/marks';return 1"); time.sleep(1); t,_,_=tool("screenshot",marks=True); check("numbers of a page that was not read are new, and that is told",'the ones to use now' in t,t); t,e,_=tool("click",item=0); check("and can be used at once",not e and t.startswith('Four'),t)
    r=tool("open",url=A+"/wide",view="phone")[0]; t,_,(d,)=tool("screenshot",marks=True); l=labels(d); k=size(d)[0]/980; check("right on a phone that shows a wide page small",len(l)==1 and beside(l[0],800*k,900*k,100*k,60*k),(l,size(d))); t,e,_=tool("click",item=0); check("and a touch arrives there",t.startswith('hit true'),t); finish()

def changes():
    begin("--no-light"); tool("open",url=A+"/change"); t,_,d=tool("screenshot",changes=True); check("the first time all is given",len(d)==1 and size(d[0])==(1280,800) and 'no picture' in t,t); t,_,d=tool("screenshot",changes=True); check(f"then: nothing changed ({tool.ms} ms)",not d and 'Nothing changed' in t,t)
    js("a.style.background='#f00';return 1"); t,_,d=tool("screenshot",changes=True); check(f"only the part that did ({tool.ms} ms)",len(d)==1 and size(d[0])[0]<=128 and size(d[0])[1]<=112,(t,d and size(d[0]))); m=re.search(r'at (\d+),(\d+)',t); check("in the right place",near(at(d[0],[130-int(m[1]),120-int(m[2])])[0],[255,0,0]) and near(at(d[0],[2,2])[0],[255,255,255]),t)
    tool("screenshot"); js("a.style.background='#0f0';b.style.background='#00f';return 1"); t,_,d=tool("screenshot",changes=True); check("two places far apart are two small pictures, compared with a usual one",len(d)==2 and all(size(x)[0]<200 for x in d),(t,list(map(size,d))))
    r=tool("read")[0]; tool("screenshot"); tool("type",item=item(r,'Name'),text="Ada"); t,_,d=tool("screenshot",changes=True,marks=True); check("what was typed, with its number",len(d)==1 and size(d[0])[0]<400 and labels(d[0]),t)
    t,_,d=tool("screenshot",changes=True); a=t; time.sleep(.5); t,_,d=tool("screenshot",changes=True); time.sleep(.3); t2,_,d2=tool("screenshot",changes=True); check("a blinking caret is no change",'Nothing' in t and 'Nothing' in t2,(a,t,t2))
    js("document.body.style.background='#ff8';return 1"); t,_,d=tool("screenshot",changes=True); check("when most changed it is all given",len(d)==1 and size(d[0])==(1280,800) and 'Most' in t,t)
    tool("open",url=A+"/change",new_tab=True); t,_,d=tool("screenshot",changes=True); check("another tab is not compared with this one",'no picture' in t,t); tool("tab",tab=1); t,_,d=tool("screenshot",changes=True); check("and this one still has its own",'no picture' not in t,t); tool("tab",tab=1,view="600x500"); t,_,d=tool("screenshot",changes=True); check("another view has its own too",'no picture' in t and size(d[0])==(600,500),t)
    # The same places as a comparison of all pixels would find.
    tool("open",url=A+"/four",view="desktop"); tool("screenshot"); tool("open",url=A+"/four"); t,_,_=tool("screenshot",changes=True); check("a page opened again looks the same",'Nothing changed' in t,t); finish()

def folder(): d=os.path.realpath(tempfile.mkdtemp()); f=os.path.join(d,'files'); os.mkdir(f); return d,f
def files():
    d,f=folder(); begin("--no-light","--files",f); tool("open",url=A+"/four"); t,e,x=tool("screenshot",save="a picture.png"); path=os.path.join(f,"a picture.png"); check("a picture is saved, its path told, and no picture sent",not e and not x and path in t and '1280x800' in t and size(base64.b64encode(open(path,'rb').read()))==(1280,800),t)
    t,e,_=tool("screenshot",save="b.jpg",full=True,marks=True); check("also a full one with numbers as JPEG",not e and open(f+"/b.jpg",'rb').read(2)==b'\xff\xd8' and '980x1568' in t or '1568' in t,t)
    was=open(path,'rb').read(); t,e,_=tool("screenshot",save="a picture.png"); check("a file is not written over",e and 'already' in t and open(path,'rb').read()==was,t); tool("open",url=A+"/box"); t,e,_=tool("screenshot",save="a picture.png",replace=True); check("only when asked",not e and open(path,'rb').read()!=was,t)
    open(d+'/secret.png','w').write('secret'); os.symlink(d+'/secret.png',f+'/link.png'); os.symlink(d,f+'/up'); os.mkdir(f+'/dir.png'); os.link(d+'/secret.png',f+'/hard.png'); os.mkfifo(f+'/pipe.png')
    for name in ("../secret.png","/etc/x.png",d+"/secret.png","up/secret.png","up\\x.png","..",".","",".hidden.png","a\nb.png","a\u202egnp.png"," a.png","a.png ","x"*300+".png","a\0b.png","a:b.png","shell.sh","noending","x.PNG/../../y.png"): t,e,_=tool("screenshot",save=name); check(f"not saved as {name[:30]!r}",e and 'Saved' not in t,t)
    for name in ("link.png","dir.png"): t,e,_=tool("screenshot",save=name,replace=True); check(f"{name} is left alone",e,t)
    check("nothing is outside, nothing half written",open(d+'/secret.png').read()=='secret' and sorted(os.listdir(d))==['files','secret.png'] and not [x for x in os.listdir(f) if '.part' in x],(os.listdir(d),os.listdir(f)))
    # PDF
    tool("open",url=A+"/paper"); t,e,_=tool("screenshot",save="p.pdf"); b=open(f+"/p.pdf",'rb').read(); check(f"a PDF with its pages ({tool.ms} ms)",b[:5]==b'%PDF-' and '7 pages' in t and f+"/p.pdf" in t and b'595' in b,t)
    t,e,_=tool("screenshot",save="q.pdf",paper="letter landscape"); m=re.search(rb'MediaBox \[0 0 ([\d.]+) ([\d.]+)\]',open(f+"/q.pdf",'rb').read()); check("on the paper asked for",m and [round(float(x)) for x in m.groups()]==[792,612],m and m.groups())
    for a,w in (({"save":"r.pdf","paper":"napkin"},'paper is one of'),({"save":"p.pdf"},'already'),({"save":"r.pdf","marks":True},'give only save')): t,e,_=tool("screenshot",**a); check(f"told: {json.dumps(a)}",e and w in t and not os.path.exists(f+"/r.pdf"),t)
    # Uploads
    open(f+'/tea.txt','w').write('green tea'); open(f+'/two.txt','w').write('second'); r=tool("open",url=A+"/files")[0]; check("a hidden field is in the text",'file "Hidden"' in r,r)
    def give(word,text): t,e,_=tool("type",item=item(r,word),text=text); return t,e
    t,e=give('"One"','tea.txt'); check("a file is given, and it is told what went where",'tea.txt:9:green tea:' in t and f'Gave tea.txt (9 bytes) to {A}.' in t and f not in js("return document.body.innerText+one.value"),t); t,e=give('"Many"','tea.txt\ntwo.txt'); check("several",'tea.txt:9' in t and 'two.txt:6:second' in t,t); t,e=give('"One"','tea.txt\ntwo.txt'); check("not several for a field that takes one",e and 'only one' in t,t)
    t,e=give('"Hidden"','two.txt'); check("to a hidden field",'hid C:\\fakepath\\two.txt two.txt:6' in t,t); t,e=give('"Choose"','tea.txt'); check("to the field behind a button",'hid' in t and 'tea.txt:9' in t and 'Gave' in t,t); t,e=give('"Later"','tea.txt'); check("to one that a button makes",'late tea.txt:9' in t,t)
    t,e=give('"Drop here"','two.txt'); check("dropped on a place that takes files",'two.txt:6:second' in t and 'Dropped' in t and 'file:' not in t and f not in t,t); t,e=give('"Nothing"','tea.txt'); check("a button that wants no file is told",e and 'No file was given' in t and js("return location.pathname")=='/files',t); t,e=give('"One"',''); check("a field is emptied",js("return one.files.length")=="0",t)
    for name in ("../secret.png","link.png","hard.png","pipe.png","dir.png","none.txt","/etc/passwd","up/secret.png"): t,e=give('"One"',name); check(f"{name} is not given",e and js("return one.files.length")=="0",t)
    give('"One"','tea.txt'); os.unlink(f+'/tea.txt'); os.symlink(d+'/secret.png',f+'/tea.txt'); check("the page keeps what was given when the file is swapped",js("return await one.files[0].text()")=='green tea',js("return await one.files[0].text()"))
    t,e,_=tool("click",item=item(r,'"Choose"')); check("a click on such a button says how to give one",'use type' in t,t)
    os.rename(f,f+'2'); os.symlink(d,f); t,e,_=tool("screenshot",save="n.png"); check("another folder in its place is refused",e and 'another one now' in t and not os.path.exists(d+'/n.png'),t); t,e=give('"One"','secret.png'); check("also for uploads",e,t); finish()
    # A swap again and again while files are written: none may land outside.
    os.unlink(f); os.rename(f+'2',f); os.mkdir(d+'/out'); begin("--no-light","--files",f); tool("open",url=A+"/box"); go=True
    def swap():
        while go:
            try: os.rename(f,f+'2'); os.symlink(d+'/out',f); time.sleep(.0003); os.unlink(f); os.rename(f+'2',f); time.sleep(.0007)
            except OSError: pass
    th=threading.Thread(target=swap); th.start(); done=[tool("screenshot",save=f"s{i}.jpg",area="0,0,50,50") for i in range(60)]; go=False; th.join(); check(f"none lands outside while the folder is swapped ({sum(not e for _,e,_ in done)} of 60 written)",not os.listdir(d+'/out'),os.listdir(d+'/out')); finish()
    begin("--no-light"); r=tool("open",url=A+"/files")[0]; t,e=give('"One"','tea.txt'); check("without --files the way to allow it is told",e and '--files FOLDER' in t,t); t,e=give('"Choose"','x'); check("also at a button",e and '--files FOLDER' in t,t); finish(); shutil.rmtree(d,ignore_errors=True)
    x=subprocess.run(["node",os.path.join(owl,"server.mjs"),*args,"--files","/not/there"],capture_output=True,text=True,stdin=subprocess.DEVNULL); check("a folder that is not there is refused at the start",x.returncode==2 and 'needs a folder' in x.stderr,x.stderr)

def views():
    begin("--no-light","--idle","3"); t,_,_=tool("open",url=A+"/view",view="phone",dark=True); check("the website sees a phone that is still this browser",'Mobile Safari' in AGENTS[-1] and 'Android' not in AGENTS[-1] and 'iPhone' not in AGENTS[-1] and '?1' in AGENTS[-1],AGENTS[-1])
    S="return [innerWidth,innerHeight,devicePixelRatio,navigator.maxTouchPoints,'ontouchstart' in window,matchMedia('(pointer:coarse)').matches,matchMedia('(prefers-color-scheme:dark)').matches].join()"; check("the page is a phone's",js(S)=="390,844,2,5,true,true,true",js(S)); _,_,(d,)=tool("screenshot"); c=at(d,[200,50],[380,600]); check("so is the picture, still small",size(d)==(390,844) and near(c[0],[255,0,0]) and near(c[1],[0,0,0]),(size(d),c))
    r=tool("read")[0]; t,_,_=tool("click",item=item(r,'Touch me')); check("a click is a touch",'touchstarttrue' in t and 'clicktruetouch' in t,t); t,_,_=tool("click",item=item(r,'Window')); check("a window it opens is one too",js(S).startswith("390,844,2"),(t,js(S))); check("from its first load on",'Mobile' in AGENTS[-1],AGENTS[-1]); t=tool("tabs")[0]; check("the list of tabs says it",t.count('shown as phone 390x844, touch, dark')==2,t)
    time.sleep(6); t,_,_=tool("tab",tab=1); check("it stays after the pause",'loaded anew' in t and js(S)=="390,844,2,5,true,true,true",(t,js(S)))
    r=tool("read")[0]; tool("type",item=item(r,'Keep'),text="stays"); hits=len(HITS); t,_,_=tool("tab",tab=1,view="desktop",dark=False); check("back to the desktop without loading",len(HITS)==hits and '"stays"' in t and 'not loaded anew' in t and js(S).startswith("1280,800,1,0"),(t,js(S))); _,_,(d,)=tool("screenshot"); c=at(d,[200,50],[380,600]); check("which shows",size(d)==(1280,800) and near(c[0],[0,255,0]) and near(c[1],[255,255,255]),c)
    tool("tab",tab=1,view="tablet"); check("a tablet",js(S).startswith("820,1180,2,5"),js(S)); tool("tab",tab=1,view="390x844"); check("a size",js(S).startswith("390,844,1,0"),js(S)); t,e,_=tool("mouse",dx=20); check("the mouse knows the size",not e,t)
    for v in ("phones","10x10","99999x100",""): t,e,_=tool("tab",tab=1,view=v); check(f"no view {v!r}",e and 'phone, tablet' in t,t)
    pid=[int(l.split()[0]) for l in subprocess.run(["ps","-axo","pid=,command="],capture_output=True,text=True).stdout.splitlines() if f"owl-headless-{p.pid}-" in l and '--type=' not in l and 'watch.py' not in l]; [os.kill(x,signal.SIGKILL) for x in pid]; time.sleep(1); tool("read"); tool("read"); check("it stays after a crash",js(S).startswith("390,844,1,0"),js(S))
    tool("open",url=A+"/view",new_tab=True); check("a new tab is an ordinary one",js(S).startswith("1280,800,1,0"),js(S)); finish()

def waits():
    begin("--no-light"); tool("open",url=A+"/four"); go=lambda **a:(js("location.href='/wait';return 1"),time.sleep(.25),tool("read",**a))[2]
    t,e,_=go(until="now it  is done"); check(f"waits for a text ({tool.ms} ms)",'Now it is Done' in t and 200<tool.ms<900,t); t,e,_=go(gone="Loading things"); check(f"until one is gone ({tool.ms} ms)",'Loading things' not in t and tool.ms<1200,t); t,e,_=go(until="was hidden"); check(f"for one that is only shown ({tool.ms} ms)",'was hidden' in t and tool.ms<1400,t); t,e,_=go(until="by script"); check(f"for the value of a field ({tool.ms} ms)",'by script' in t and tool.ms<2600,t); t,e,_=go(until="done",gone="loading"); check("for both",'Done' in t and 'Loading' not in t,t)
    t,e,_=tool("read",until="Never",wait=1); check(f"says when it was in vain ({tool.ms} ms)",'“Never” did not appear within 1 s' in t and 'Done' in t and 900<tool.ms<1800,t); t,e,_=tool("read",until="done"); check(f"at once when it is there ({tool.ms} ms)",tool.ms<300 and 'did not' not in t,t)
    js("location.href='/goes';return 1"); time.sleep(.3); t,e,_=tool("read",until="Below"); check(f"also over to another page ({tool.ms} ms)",t.startswith('Four') and 'did not' not in t,t); t,e,_=tool("read",wait=3); check("wait alone is told",e,t); r=tool("read")[0]; tool("read",until="nope",wait=1); t,e,_=tool("click",item=0); check("the numbers after waiting are good",not e,t)
    tool("open",url=A+"/busy"); a=int(js("return f")); t0=time.time(); tool("read",until="nope",wait=5); f=(int(js("return f"))-a)/(time.time()-t0); check(f"a page that never holds still goes on meanwhile ({f:.0f} pictures a second)",f>=card.least(card.kind(js(card.LOOK)),25),f)
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":"tools/call","params":{"name":"read","arguments":{"until":"nope","wait":60}}})+"\n"); p.stdin.write(json.dumps({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":n}})+"\n"); p.stdin.flush(); t,_,_=tool("read"); check(f"a wait can be stopped ({tool.ms} ms)",tool.ms<3000 and 'Busy' in t,t[:100]); finish()

def light():
    if not os.path.exists(os.path.join(owl,"engine/bin/owl-engine")) or "--no-light" in args: return print("ok   (without the light engine there is nothing to check here)")
    chrome=lambda:f"owl-headless-{p.pid}-" in subprocess.run(["ps","-axo","command="],capture_output=True,text=True).stdout
    begin(); r=tool("open",url=A+"/plain")[0]; t,e,_=tool("read",until="simple text"); check(f"a page without scripts answers at once ({tool.ms} ms)",tool.ms<300 and 'did not' not in t,t); t,e,_=tool("read",until="never",wait=30); check(f"also when the text is not there ({tool.ms} ms)",tool.ms<300 and 'would not help' in t,t); check("both without Chrome",not chrome())
    t,_,(d,)=tool("screenshot",marks=True); check("numbers on its picture are new and told so",'loaded anew in Chrome' in t and 'the ones to use now' in t and len(labels(d))==2,t); t,e,_=tool("click",item=0); check("and can be used",not e and t.startswith('Four'),t); finish()
    begin(); tool("open",url=A+"/plain"); t,e,_=tool("screenshot",item=0); check("an item by its old number is refused",e and 'numbers' in t,t); finish()
    begin(); r=tool("open",url=A+"/plain")[0]; t,e,_=tool("tab",tab=1,view="phone"); check("a view needs Chrome, and it is told that the page was loaded anew; it has no layout for phones, so it is shown small",not e and chrome() and 'loaded anew in Chrome' in t and js("return innerWidth")=="980",t); finish()
    begin(); tool("open",url=A+"/plain",dark=True); check("dark opens in Chrome directly",chrome() and js("return matchMedia('(prefers-color-scheme:dark)').matches")=="true"); finish()
    d,f=folder(); open(f+'/tea.txt','w').write('green tea'); begin("--files",f); r=tool("open",url=A+"/files")[0]
    t,e,_=tool("type",item=item(r,'"One"'),text="tea.txt")
    if 'Nothing was done yet' in t: t,e,_=tool("type",item=item(t,'"One"'),text="tea.txt")
    check("a file goes to a page that was read without Chrome",'tea.txt' in t and 'Gave' in t,t); finish(); shutil.rmtree(d,ignore_errors=True)

def scenes():
    d,f=folder(); begin("--no-light","--files",f); orange=[255,128,0]; tool("open",url=A+"/four"); soft=card.kind(js(card.LOOK))
    if soft=='software': print("note  WebGPU is black in pictures without a graphics card, so only WebGL is checked")
    for kind in ('gl','gpu','gl&once','gpu&once'):
        if soft=='software' and 'gpu' in kind: continue
        tool("open",url=f"{A}/scene?{kind}"); time.sleep(.5); got={}
        _,_,(x,)=tool("screenshot"); got['usual']=at(x,[600,450])[0]; _,_,(x,)=tool("screenshot",area="400,400,100,100"); got['area']=at(x,[50,50])[0]; _,_,(x,)=tool("screenshot",large=True); got['large']=at(x,[1200,900])[0]; _,_,(x,)=tool("screenshot",full=True); got['full']=at(x,[600,450])[0]; _,_,(x,)=tool("screenshot",marks=True); got['marks']=at(x,[600,450])[0]; _,_,(x,)=tool("screenshot"); got['usual again']=at(x,[600,450])[0]
        js("scrollTo(0,500);return 1"); _,_,(x,)=tool("screenshot",full=True); got['full from below']=at(x,[600,450])[0]
        t,_,_=tool("screenshot",save=f"{kind.replace('&','-')}.pdf"); check(f"{kind}: right in every picture",all(near(c,orange,16) for c in got.values()),got); check(f"{kind}: the drawing keeps its size",js("return sizes+' '+document.querySelector('canvas').width")=="1 600",js("return sizes+' '+document.querySelector('canvas').width"))
        if sys.platform=='darwin': subprocess.run(["sips","-s","format","png",f"{f}/{kind.replace('&','-')}.pdf","--out",f+"/pdf.png"],capture_output=True); x=base64.b64encode(open(f+"/pdf.png",'rb').read()).decode(); w,h=size(x); c=json.loads(js(LOAD%x+"let k=0;for(let i=0;i<d.length;i+=4)if(Math.abs(d[i]-255)<30&&Math.abs(d[i+1]-128)<40&&d[i+2]<60)k++;return JSON.stringify(k/(W*H))")); check(f"{kind}: also on paper",c>.05,c)
    tool("open",url=A+"/fixed?gl&scroll"); t,_,(x,)=tool("screenshot",part=4); y=int(re.search(r'scrolled to (\d+)',t)[1]); c=at(x,[640,400])[0]; check("a scene that follows the scrolling is taken at each place",y==2160 and near(c,[int(255*y/4000),0,int(255*(1-y/4000))],16),(t,c)); check("and put back",js("return scrollY")=="0")
    tool("open",url=A+"/scene?gl"); time.sleep(.5)
    for a in ({},{"area":"0,0,1280,800"},{"marks":True},{"full":True},{"changes":True}): js("gaps.length=0;return 1"); tool("screenshot",**a); g=[float(v) for v in js("return gaps.join()").split(',')]; check(f"the longest pause of a running scene with {json.dumps(a)}: {max(g):.0f} ms",max(g)<(150 if soft=='real' else 1500),g)
    finish(); shutil.rmtree(d,ignore_errors=True)

ALL=dict(pictures=pictures,full=full,marks=marks,changes=changes,files=files,views=views,waits=waits,light=light,scenes=scenes)
try:
    for name in parts or ALL: print(f"-- {name}"); ALL[name]()
finally:
    if p and p.poll() is None: p.stdin.close(); p.wait(20)
print(f"view: {ok} passed, {bad} failed"); sys.exit(bad>0)
