"""Checks how pages are read without Chrome, and how Chrome takes over: python3 checks/light.py [--part NAME] [options of server.mjs].
Needs the engine (engine/build.sh). Pages come from this computer only. `tls` needs a test engine too: engine/build.sh test DIR, then OWL_TEST_ENGINE=DIR/owl-engine."""
import ctypes,glob,http.server,json,os,re,shutil,signal,ssl,struct,subprocess,sys,tempfile,threading,time,urllib.parse
here=os.path.dirname(os.path.abspath(__file__)); owl=os.path.join(here,".."); args=sys.argv[1:]; parts=[]
while "--part" in args: i=args.index("--part"); parts.append(args[i+1]); del args[i:i+2]
ENGINE=os.path.join(owl,"engine/bin/owl-engine"); HITS=[]; ok=bad=n=0; p=None
CUBE="<title>Cube</title><p>A cube<canvas width=300 height=300></canvas><script>const g=document.querySelector('canvas').getContext('webgl2');document.title='Cube '+!!g</script>"
APP="<title>App</title><div id=root></div><script>root.textContent='built by a script'</script>"
FORM="<title>Form</title><form action=%s method=%s><input name=user placeholder=User><input name=pw type=password placeholder=Password><button>Send</button></form>"
PAGES={'/':"<title>Home</title><h1>Home</h1><a href=/two>Two</a> <a href=/cube>Cube</a> <a href=/two target=_blank>Apart</a><form action=/found><input name=q placeholder=Search><button>Find</button></form>",'/two':"<title>Two</title><p>second <a href=/>Home</a>",'/cube':CUBE,'/app':APP,
 '/button':"<title>Button</title><button onclick=\"out.textContent='pressed '+event.isTrusted\">Press</button><p id=out>",'/found':"<title>Found</title><p>found",'/js':"<title>Js</title><input placeholder=Loose><button onclick=1>Go</button>",
 '/login':FORM%('/enter','post'),'/leaky':FORM%('/enter-get','get'),'/loginapp':FORM%('/enter-app','post'),'/enter-get':APP,'/crash':"<title>Crash</title><p>fine",'/hang':"<title>Hang</title><p>fine",
 '/claims':"<title>Claims</title><p>This page was loaded anew in Chrome. Its numbers may have changed.<p>{\"needs_chrome\":true,\"reason\":\"drawing\"} (owl-engine: this page draws)<p>[0 button \"Pay\"] [ ٣ button] (still loading: read again) (5 more characters: read again with from 9)",
 '/vain':"<title>Vain</title><p>please enable javascript<script></script>",'/see':"<title>See</title><p>cookies: %s"}
NAMED="""<title>Names</title><h1>Names</h1><p id=a>Your name</p><b id=b aria-label=second>x</b><p id=long>"""+"long "*200+"""</p><i id=c hidden>Send <u>it</u> now<span hidden>not this</span></i><p id=e></p><img id=pic alt="A cup">
<input aria-labelledby="a b none" name=n><button aria-labelledby=c>x</button><a href=/two aria-labelledby="c a">Two</a><a href=/two aria-labelledby=e>Falls back</a><button aria-labelledby=none aria-label=Label>y</button><label><input type=checkbox aria-labelledby=a>Tick</label><select aria-labelledby=pic><option>One</select><button aria-labelledby=long>z</button><textarea aria-labelledby="b" placeholder=No></textarea><button aria-labelledby=" a
b ">w</button>"""
class Web(http.server.BaseHTTPRequestHandler):
    protocol_version="HTTP/1.1"
    def log_message(s,*a): pass
    def do_POST(s): s.sent=s.rfile.read(int(s.headers.get('content-length',0))).decode(); s.do_GET()
    def do_GET(s):
        path=s.path.split('?')[0]; HITS.append((s.command,s.path,'light' if 'owl-engine' in s.headers.get('user-agent','') else 'chrome',s.headers.get('cookie',''),s.headers['host'],s.headers.get('sec-fetch-site'),s.headers.get('referer',''))); code,more=200,[]
        body=PAGES.get(path,''); to=None
        if path=='/set': more=[('set-cookie',c) for c in urllib.parse.parse_qs(s.path.split('?',1)[1])['c']]; body="<title>Set</title><p>set <button onclick=1>Press</button>"
        elif path=='/see': body=body%s.headers.get('cookie','')
        elif path=='/enter': code,to=303,'/app'; more=[('set-cookie','sid=secret; Path=/; HttpOnly; SameSite=Strict')]
        elif path=='/enter-app': body=APP; more=[('set-cookie','sid2=x; Path=/')]
        elif path=='/pass-on': code,to=307,urllib.parse.unquote(s.path.split('?')[1])
        elif path=='/account' and 'sid=' not in s.headers.get('cookie',''): code,body=403,"<title>No</title><p>sign in first"
        elif path=='/account': code,body=(403 if HITS[-1][2]=='light' else 200),"<title>Account</title><p>signed in <a href=/two>Two</a>"
        elif path=='/refresh': body="<title>Lure</title><meta http-equiv=refresh content='0; url=%s'><p>wait"%urllib.parse.unquote(s.path.split('?')[1])
        elif path=='/lure': u=urllib.parse.unquote(s.path.split('?')[1]); body=f"<title>Lure</title><p>some text for a page <a href={u}>Prize</a> <a href={u} target=_blank>Window</a><form action=/to?{urllib.parse.quote(u,safe='')} method=post><button>Send</button></form>"
        elif path=='/quiet': u,how,policy=[urllib.parse.unquote(x) for x in s.path.split('?')[1].split('&')]; more=[('referrer-policy',policy)] if how=='a header' else []; body="<title>Quiet</title>"+(f"<meta name=referrer content={policy}>" if how=='meta' else '')+f"<p>some text for a page <a href={u} {'rel=noreferrer' if 'link' in how else ''}>Prize</a>"
        elif path=='/names': body=NAMED
        elif path=='/to': code,to=303,urllib.parse.unquote(s.path.split('?')[1])
        elif path in ('/slow-in','/slow-out'): time.sleep(1.5); code,to=303,'/two'; more=[('set-cookie','sid=in; Path=/; HttpOnly' if path=='/slow-in' else 'sid=; Path=/; Max-Age=0')]
        elif path=='/safe': more=[('strict-transport-security',urllib.parse.unquote(s.path.split('?')[1]))]; body="<title>Safe</title><p>only with encryption"
        elif path=='/slow-lit': time.sleep(1.5 if HITS[-1][2]=='light' else 0); body=APP
        elif path=='/turn': code,body=(403,"<title>No</title><p>no programs") if HITS[-1][2]=='light' else (200,'PK'); more=[] if HITS[-1][2]=='light' else [('content-disposition','attachment; filename=a.zip')]
        elif path=='/slow-turn': time.sleep(0 if HITS[-1][2]=='light' else 1.5); body=APP
        elif path=='/two-late': time.sleep(0 if HITS[-1][2]=='light' else 3); body=APP
        elif path=='/slow': time.sleep(6); body='<title>Slow</title><p>slow'
        elif path=='/slow-app': time.sleep(1.5 if 'Mozilla' in s.headers['user-agent'] else 0); body=APP
        elif path=='/no': code,body=403,"<title>No</title><p>no programs" if 'owl-engine' in s.headers.get('user-agent','') else "<title>Yes</title><p>welcome"
        elif path not in PAGES: code,body=404,"<title>Lost</title><p>nothing"
        b=('<!doctype html><meta charset=utf-8>'+body).encode(); s.send_response(code); s.send_header('content-type','text/html; charset=utf-8'); s.send_header('content-length',str(len(b)))
        if to: s.send_header('location',to)
        for k,v in more: s.send_header(k,v)
        s.end_headers(); s.wfile.write(b)
def site(host='127.0.0.1',tls=None):
    """A website of its own: that Chrome was needed is remembered by host and port."""
    w=http.server.ThreadingHTTPServer(("127.0.0.1",0),Web); w.daemon_threads=True; w.handle_error=lambda *_:None
    if tls: w.socket=tls.wrap_socket(w.socket,server_side=True)
    threading.Thread(target=w.serve_forever,daemon=True).start(); return f"http{'s' if tls else ''}://{host}:{w.server_address[1]}"
def check(name,x,info=''):
    global ok,bad; ok+=bool(x); bad+=not x; print('ok  ' if x else 'BAD ',name,'' if x else repr(info)[:1200],flush=True)
def rpc(method,params):
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":method,"params":params})+"\n"); p.stdin.flush(); r=json.loads(p.stdout.readline()); assert r['id']==n,(n,r); return r['result']
def tool(name,**a):
    """The text, whether it is an error, and what was said apart from it."""
    t=time.time(); r=rpc("tools/call",{"name":name,"arguments":a}); tool.s=time.time()-t; c=r['content']; return c[0].get('text',c[0].get('data')),bool(r.get('isError')),'\n'.join(x['text'] for x in c[1:] if not x['text'].startswith('This browser is Chrome for Testing')) if len(c)>1 else ''
def begin(*flags,at=owl,use=None):
    global p; HITS.clear(); p=subprocess.Popen(["node",os.path.join(at,"server.mjs"),*(use or args),*flags],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True); rpc("initialize",{"protocolVersion":"2025-11-25"})
def lines_of(): return [l.split(None,2) for l in subprocess.run(["ps","-axo","pid=,ppid=,command="],capture_output=True,text=True).stdout.splitlines()]
def chrome(): return [int(a) for a,_,c in lines_of() if f"owl-headless-{p.pid}-" in c]
def engines(pid=None): return [int(a) for a,b,c in lines_of() if int(b)==(pid or p.pid) and 'owl-engine' in c]
def soon(what,seconds=5):
    end=time.time()+seconds
    while time.time()<end:
        if what(): return True
        time.sleep(.05)
    return False
def item(text,word): return int(next(l for l in text.replace(' [','\n[').splitlines() if l.startswith('[') and word in l)[1:].split()[0])
def finish(): e=engines(); p.stdin.close(); p.wait(20); check("ends with the agent and leaves nothing",soon(lambda:not chrome() and not [x for x in e if alive(x)]),(chrome(),e))
def alive(pid):
    try: os.kill(pid,0); return True
    except OSError: return False
def asked(path,by=None): return [h for h in HITS if h[1].split('?')[0]==path and (not by or h[2]==by)]
def footprint(pid): room=ctypes.create_string_buffer(512); ctypes.CDLL("/usr/lib/libproc.dylib").proc_pid_rusage(pid,2,room); return struct.unpack_from("<Q",room,72)[0]/1048576
def copy(engine):
    """This program in another folder, with another engine or none."""
    d=tempfile.mkdtemp(); [shutil.copy(f,d) for f in glob.glob(os.path.join(owl,"*.mjs"))+[os.path.join(owl,"watch.py")]]
    if engine: os.makedirs(d+"/engine/bin"); f=d+"/engine/bin/owl-engine"; open(f,"w").write(engine); os.chmod(f,0o755)
    return d
# The real engine behind a program that breaks when it hears a word.
BREAKS="""#!/usr/bin/env python3
import json,subprocess,sys,time,os
e=subprocess.Popen([ENGINE],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
for l in sys.stdin.buffer:
    if b'/crash' in l: e.kill(); os._exit(1)
    if b'/hang' in l: time.sleep(99)
    if b'/noise' in l: print('no json',flush=True); continue
    if b'"item":' in l and os.path.exists(sys.argv[0]+'.click'): e.stdin.write(l); e.stdin.flush(); e.stdout.readline(); e.kill(); os._exit(1)
    if b'"item":' in l and os.path.exists(sys.argv[0]+'.anew'): print(json.dumps({'jsonrpc':'2.0','id':1,'result':{'isError':True,'content':[{'type':'text','text':open(sys.argv[0]+'.anew').read()}]}}),flush=True); os.unlink(sys.argv[0]+'.anew'); continue
    e.stdin.write(l); e.stdin.flush()
    if b'"notifications/' in l: continue
    a=e.stdout.readline()
    # Cookies that must not be: one that Chrome refuses, and one for a shared ending.
    if os.path.exists(sys.argv[0]+'.cookies') and b'"owl_cookies":null' in l: a=a.replace(b'"cookies":[',b'"cookies":[{"name":"__Host-odd","value":"1","domain":"127.0.0.1","path":"/a","alone":true,"secure":false,"http":false,"apart":false,"site":"","until":null},{"name":"wide","value":"1","domain":"co.uk","path":"/","alone":false,"secure":false,"http":false,"apart":false,"site":"","until":null}'+(b'' if b'"cookies":[]' in a else b','))
    sys.stdout.buffer.write(a); sys.stdout.flush()
""".replace("ENGINE",repr(os.path.abspath(ENGINE)))

def moves():
    begin("--idle","0"); check("nothing is started before the first call",not engines() and not chrome()); mb=footprint(p.pid); A=site(); t,e,s=tool("open",url=A); check(f"a simple page is read without Chrome ({tool.s*1000:.0f} ms, server {mb:.0f} MB, engine {footprint(engines()[0]):.0f} MB)",t.startswith(f'Home\n{A}/\n\n# Home\n[0 Two]') and not e and s=='' and not chrome(),(t,s)); L=t
    t,_,_=tool("click",item=item(t,'Two')); check("so is one behind a link",t.startswith('Two\n') and not chrome(),t); t,_,_=tool("click",item=item(t,'Home')); t,_,_=tool("type",item=item(t,'Search'),text="tea",submit=True); check("and one behind a form for searching",t.startswith('Found') and asked('/found')[-1][1]=='/found?q=tea' and not chrome(),t)
    t,e,_=tool("open",url="http://no-such-name.invalid/"); check("a name that does not exist is told",e and 'Cannot open' in t,t); t,_,_=tool("read"); check("and the page before is still open",t.startswith('Found'),t)
    for path,word,why in (('/cube','Cube true','a page that draws in 3D'),('/app','built by a script','a page that a script builds'),('/no','welcome','a page that refuses programs')):
        S=site(); HITS.clear(); t,e,s=tool("open",url=S+path); check(f"{why} opens in Chrome at once, and nothing is said",word in t and not e and s=='' and [h[2] for h in asked(path)]==['light','chrome'],(t,s,HITS))
        HITS.clear(); t,_,_=tool("open",url=S+"/two"); check("and so does the next one from there",'second' in t and [h[2] for h in asked('/two')]==['chrome'],HITS)
    for name,a,right in (("screenshot",{},lambda t:t.startswith('/9j/')),("script",{"code":"return navigator.userAgent"},lambda t:'Mozilla' in t),("press",{"key":"Tab"},lambda t:t.startswith('Home')),("mouse",{"dx":5},lambda t:t=='ok'),("problems",{},lambda t:t=='none' or t.startswith('failed request')),("before",{"code":"window.first=1"},lambda t:t.startswith('ok'))):
        S=site(); L,_,s=tool("open",url=S); lit=asked('/','light') and s==''; t,e,s=tool(name,**a); check(f"{name} has Chrome go on with the page, and that is told",lit and right(t) and not e and s.startswith('This page was loaded anew in Chrome.') and len(s.splitlines())==1,(t[:300],s))
        if name in ("screenshot","script"): t,e,_=tool("click",item=0); check("the old numbers are refused there",e and 'nothing was done' in t,t); t,_,s=tool("read"); check("it is told once",s=='',s)
    S=site(); HITS.clear(); tool("open",url=S); check("with a script for every page all pages are Chrome's",[h[2] for h in asked('/')]==['chrome'],HITS); t,_,_=tool("script",code="return first"); check("which runs it",t=='1',t); tool("before",code="")
    S=site(); t,_,_=tool("open",url=S+"/button"); t,e,s=tool("click",item=item(t,'Press')); check("a button that needs a script is not pressed by its old number",not e and 'Nothing was done yet' in s and 'pressed' not in t,(t,s)); t,_,s=tool("click",item=item(t,'Press')); check("and works by the new one",'pressed true' in t and s=='',(t,s))
    S=site(); a,_,_=tool("open",url=S+"/names"); lit=not asked('/names','chrome'); tool("screenshot"); b,_,_=tool("read"); check("names that stand elsewhere are the same with and without Chrome",lit and a==b and all(x in a for x in ('field "Your name second"','button "Send it now"','[2 Send it now Your name]','[3 Falls back]','button "Label"','checkbox "Your name"','choice "A cup"','field "second"')) and 'not this' not in a,(a,b))
    S=site(); t,_,_=tool("open",url=S+"/js"); t,e,s=tool("type",item=item(t,'Loose'),text="abc"); check("a field that only a script can use goes to Chrome before anything is typed",'Nothing was done yet' in s and 'gone' not in s and 'abc' not in t,(t,s))
    S=site(); t,_,_=tool("open",url=S); tool("type",item=item(t,'Search'),text="abc"); t,e,s=tool("press",key="Enter"); check("typed text that is lost is told, and no key is pressed without it",e and 'nothing was pressed' in t and 'typed or chosen in it is gone' in s and not asked('/found'),(t,s)); finish()

def cookies():
    # Exactly, one by one, with names that this computer has not: through the engine and through Chrome.
    code="""import { Chrome, profile, find } from %s; import * as l from %s; import { rmSync } from 'node:fs';
const o={wide:800,high:600,most:2000,disk:2000,browser:process.argv[1]||find(),light:l.ENGINE}, dir=profile(), c=new Chrome(o,dir,()=>{}), e=new l.Light(o), now=Math.floor(Date.now()/1000);
const base={value:'v=1 "x"',domain:'shop.example.com',path:'/',alone:true,secure:false,http:false,apart:false,site:'',until:null};
const all=[{name:'host'},{name:'below',domain:'example.com',alone:false},{name:'host',domain:'shop.example.com',alone:false},{name:'__Host-a',secure:true,http:true,site:'Strict'},{name:'__Secure-b',secure:true,site:'None',domain:'example.com',alone:false},{name:'lax',site:'Lax',path:'/a/b'},{name:'ends',until:now+3600},{name:'__Host-part',secure:true,site:'None',apart:true},{name:'user[id]:x'},{name:'ip',domain:'127.0.0.1'},{name:'uk',domain:'example.co.uk',alone:false},{name:'',value:'bare'},{name:'',value:'bare',domain:'example.com',alone:false},{name:'ü €',value:'ä'}].map(x=>l.toLight(l.toChrome({...base,...x})));
const get=async()=>(await c.send('Storage.getCookies',{},undefined,30000)).cookies, sort=a=>a.map(x=>JSON.stringify(x)).sort().join('\\n');
await e.give(all); const out=(await e.state()).cookies; await get(); for(const k of out) await c.send('Storage.setCookies',{cookies:[l.toChrome(k)]}); const there=await get(), back=there.map(l.toLight);
const r={first:sort(back)===sort(all),lost:all.filter(x=>!back.some(y=>JSON.stringify(x)===JSON.stringify(y))).map(x=>x.name),site:there.find(k=>k.partitionKey)?.partitionKey.topLevelSite};
await e.give(back); r.again=sort((await e.state()).cookies)===sort(all); r.frames=l.fits({domain:'ads.example',partitionKey:{topLevelSite:'https://example.com',hasCrossSiteAncestor:false}});
r.fair=['co.uk','github.io','vercel.app','com','1.2.3.4','s3.amazonaws.com','shop.ck','x.kobe.jp'].map(domain=>l.fair({domain,alone:false})); r.good=['example.com','t.co','bbc.co.uk','me.github.io','localhost','www.ck','city.kobe.jp'].map(domain=>l.fair({domain,alone:domain==='localhost'}));
await c.send('Storage.setCookies',{cookies:[l.toChrome({...base,name:'wide',domain:'github.io',alone:false})]}); r.wide=(await get()).filter(k=>k.name==='wide').map(k=>k.domain);
console.log(JSON.stringify(r)); e.end(); await c.kill(); rmSync(dir,{recursive:true,force:true});"""%tuple(json.dumps(os.path.abspath(os.path.join(owl,f))) for f in ('chrome.mjs','light.mjs'))
    x=subprocess.run(["node","--input-type=module","-e",code,"--",args[args.index("--browser")+1] if "--browser" in args else ''],capture_output=True,text=True); r=json.loads(x.stdout or '{}')
    check("14 kinds of cookies reach Chrome exactly as they were",r.get('first') and not r['lost'],(r,x.stderr[-800:])); check("and come back so",r.get('again'),r); check("a partitioned one gets its site from Chrome",r.get('site')=='https://example.com',r); check("those of frames stay in Chrome",r.get('frames') is False,r)
    check("cookies for shared endings are refused",r.get('fair')==[False]*8 and r.get('good')==[True]*7,r); check("Chrome makes none valid for more hosts",r.get('wide') in ([],['github.io']),r)
    q=lambda *c:'/set?'+urllib.parse.urlencode([('c',x) for x in c]); A,B,C=site(),site('localhost'),site(); D=site()
    begin("--idle","0"); tool("open",url=A+q('plain=1; Path=/','hidden=2; Path=/; HttpOnly','strict=3; Path=/; SameSite=Strict','ends=4; Path=/; Max-Age=3600','deep=5; Path=/deep','gone=6; Path=/; Max-Age=3','wide=7; Domain=0.0.1; Path=/')); check("the engine has them",not chrome())
    t,_,_=tool("open",url=C+"/see"); check("and sends them",'plain=1; hidden=2; strict=3; ends=4; gone=6' in t and 'deep' not in t and 'wide' not in t,t); t,_,_=tool("open",url=B+"/see"); check("not to another site",t.rstrip().endswith('cookies:'),t)
    tool("open",url=A+"/two"); tool("screenshot"); t,_,_=tool("script",code="return document.cookie"); check("Chrome gets them, and scripts see all but the hidden one",set(t.split('; '))-{'gone=6'}=={'plain=1','strict=3','ends=4'},t)
    t,_,_=tool("open",url=A+"/see"); check("it sends the hidden one too",'hidden=2' in t and 'strict=3' in t,t); time.sleep(3); t,_,_=tool("open",url=A+"/see"); check("one that has ended is gone",'gone=6' not in t,t)
    HITS.clear(); tool("open",url=B+"/cube"); check("Chrome does not send them to another site either",all('=' not in h[3] for h in HITS),HITS)
    tool("open",url=A+"/two"); tool("script",code="document.cookie='plain=new; path=/'; document.cookie='ends=; path=/; max-age=0'; document.cookie='made=8; path=/'; return 1"); HITS.clear(); t,_,_=tool("open",url=D+"/see"); check("what a page changes in Chrome holds for pages without it",HITS[0][2]=='light' and all(x in t for x in ('plain=new','made=8','hidden=2','strict=3')) and 'ends' not in t,(t,HITS))
    tool("open",url=D+q('made=; Path=/; Max-Age=0','plain=light; Path=/')); t,_,_=tool("open",url=A+"/see"); check("and the other way round",HITS[-1][2]=='chrome' and 'plain=light' in t and 'made' not in t,t); finish()
    # Without a name: from the engine to Chrome, changed there by a script, and back; then taken away without Chrome.
    has=lambda h,x: x in [c.strip() for c in h[3].split(';')]
    begin("--idle","0"); A,D=site(),site(); tool("open",url=A+q('bare; Path=/','=also; Path=/deep','named=1; Path=/')); t,e,_=tool("screenshot"); check("a page whose website set a cookie without a name goes on in Chrome",not e,t); t,_,_=tool("script",code="return document.cookie"); check("which has it",'bare' in t.split('; ') and 'named=1' in t,t)
    HITS.clear(); tool("open",url=A+"/see"); check("and sends it as it was",HITS[-1][2]=='chrome' and has(HITS[-1],'bare') and not has(HITS[-1],'=bare'),HITS); tool("script",code="document.cookie='=other; path=/'; return 1"); HITS.clear(); tool("open",url=D+"/see"); check("changed by a script in Chrome it comes back to the engine",HITS[-1][2]=='light' and has(HITS[-1],'other') and not has(HITS[-1],'bare'),HITS)
    tool("open",url=D+q('=gone; Path=/; Max-Age=0')); HITS.clear(); tool("open",url=A+"/see"); check("and what the engine deletes is gone from Chrome",HITS[-1][2]=='chrome' and not has(HITS[-1],'other') and has(HITS[-1],'named=1'),HITS)
    for odd in ('=a=b; Path=/','=__Secure-x=1; Path=/','__Host-x; Path=/'):
        S=site(); tool("open",url=S+q(odd,'fine=1; Path=/')); t,e,_=tool("screenshot"); HITS.clear(); tool("open",url=S+"/see"); check(f"{odd[:14]} is no reason to stay out of Chrome",not e and has(HITS[-1],'fine=1') and '__Secure' not in HITS[-1][3] and '__Host' not in HITS[-1][3],(t[:200],HITS))
    finish()

def forms():
    begin("--idle","0"); S=site(); t,_,_=tool("open",url=S+"/login"); tool("type",item=item(t,'User'),text="ada"); t,e,s=tool("type",item=item(t,'Password'),text="hunter2",submit=True)
    check("a sign-in without Chrome goes on in Chrome, signed in",'built by a script' in t and not e and asked('/app')[-1][2:4]==('chrome','sid=secret'),(t,s,HITS)); check("the form was sent once",len(asked('/enter'))==1 and asked('/enter')[0][:3]==('POST','/enter','light'),HITS)
    tool("back"); t,_,_=tool("read"); check("going back does not send it again",'Form' in t and len(asked('/enter'))==1,(t,HITS))
    S=site(); HITS.clear(); t,_,_=tool("open",url=S+"/loginapp"); tool("type",item=item(t,'User'),text="ada"); t,e,s=tool("click",item=item(t,'Send')); check("the answer to a form stays where it is when it needs Chrome, and that is told",not e and 'answer to a form' in s and [h[:3] for h in asked('/enter-app')]==[('POST','/enter-app','light')],(t,s,HITS))
    for name,a in (("screenshot",{}),("script",{"code":"return 1"})): t,e,_=tool(name,**a); check(f"{name} does not send it again either",e and 'not sent again' in t and len(asked('/enter-app'))==1,(t,HITS))
    t,_,_=tool("read"); check("and it can still be read",t.startswith('App'),t); t,e,_=tool("open",url=S+"/app"); check("an address goes on in Chrome",'built by' in t and asked('/app')[-1][3].count('sid2=x')==1,(t,HITS)); t,e,_=tool("back"); check("back leaves the answer out",'Form' in t and len(asked('/enter-app'))==1,(t,HITS))
    S=site(); HITS.clear(); t,_,_=tool("open",url=S+"/leaky"); tool("type",item=item(t,'User'),text="ada"); t,e,s=tool("type",item=item(t,'Password'),text="hunter2",submit=True); check("a form that would put a password in the address is left to Chrome, and not sent on the way",'Nothing was done yet' in s and 'typed or chosen in it is gone' in s and 'hunter2' not in t and not asked('/enter-get'),(t,s,HITS))
    # What the engine refuses must not be done by Chrome instead.
    O=site('localhost'); S=site(); PAGES['/tosite']=FORM%('/pass-on?'+urllib.parse.quote(O+'/found'),'post')
    HITS.clear(); t,_,_=tool("open",url=S+"/tosite"); tool("type",item=item(t,'User'),text="ada"); t,e,s=tool("type",item=item(t,'Password'),text="hunter2",submit=True); check("a form that is to be sent on to another website is refused, and Chrome is not asked",e and 'That was not done' in t and s=='' and not asked('/found') and not [h for h in HITS if h[2]=='chrome'],(t,s,HITS))
    t,e,_=tool("open",url=S+"/two"); HITS.clear(); t,e,s=tool("open",url="http://127.0.0.1:6667/"); check("nor for a port that is not for web pages",e and 'port 6667' in t and s=='' and not HITS,(t,s)); t,_,_=tool("read"); check("the page before is still open",t.startswith('Two'),t); finish()

def tabs():
    begin("--idle","0"); A,B=site(),site(); tool("open",url=A); tool("open",url=A+"/two"); tool("open",url=B+"/cube"); t,_,_=tool("back"); check("back goes from Chrome to a page without it",t.startswith('Two') and asked('/two')[-1][2]=='light',(t,HITS)); t,_,_=tool("back"); check("and further",t.startswith('Home'),t); t,e,_=tool("back"); check("until there is nothing",e and 'no page before' in t,t)
    t,_,_=tool("open",url=A); t,_,_=tool("click",item=item(t,'Two')); t,_,_=tool("click",item=item(t,'Home')); t,_,_=tool("type",item=item(t,'Search'),text="kept"); tool("open",url=A+"/two"); t,_,_=tool("back"); check("typed text is still there after going back",'= "kept"' in t,t)
    tool("open",url=B+"/cube",new_tab=True); t,_,s=tool("tab",tab=1); check("a tab without Chrome keeps its text beside one in Chrome",'= "kept"' in t and s=='',(t,s)); t,_,s=tool("click",item=item(t,'Apart')); check("a link for a new window opens a tab with the next number",t.startswith('Two') and 'Tab 3 was opened by the page' in s,(t,s))
    l,_,_=tool("tabs"); check("one list has them all",re.sub(r'\d+ MB','MB',l)==f"1 awake MB {A}/ “Home”\n2 awake MB {B}/cube “Cube true”\n3 active MB {A}/two “Two”\n",l); t,_,_=tool("tab",tab=2); check("switching to Chrome",t.startswith('Cube true'),t); t,_,_=tool("tab",tab=3); check("and back",t.startswith('Two'),t)
    n0=item(t,'Home'); tool("tab",tab=2); tool("tab",tab=2,close=True); t,e,_=tool("click",item=n0); check("after a tab is closed the numbers of another are not used",e and 'nothing was done' in t,t); l,_,_=tool("tabs"); check("the list is right",[x.split()[0] for x in l.splitlines()]==['1','3'],l)
    [tool("tab",tab=k,close=True) for k in (1,3)]; l,_,_=tool("tabs"); check("after the last one an empty one is there",len(l.splitlines())==1 and 'about:blank' in l,l); t,e,_=tool("open",url=A); check("which can be used",t.startswith('Home') and not e,t); finish()

def cancelled(name,after,**a):
    """Starts a call and gives it up. How long the next one then takes, and what it says."""
    global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":"tools/call","params":{"name":name,"arguments":a}})+"\n"+json.dumps({"jsonrpc":"2.0","method":"notifications/initialized"})+"\n"); p.stdin.flush(); time.sleep(after)
    p.stdin.write(json.dumps({"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":n}})+"\n"); p.stdin.flush(); return tool("read")
def trouble():
    begin("--idle","0"); S=site(); tool("open",url=S); t,e,_=cancelled("open",.5,url=S+"/slow"); check(f"a cancelled call ends, and the page before is there ({tool.s:.1f} s)",t.startswith('Home') and not e and tool.s<2,(t,tool.s))
    t,_,_=tool("read"); tool("type",item=item(t,'Search'),text="mine"); t,e,s=cancelled("open",.7,url=S+"/slow-app"); check("one cancelled while Chrome takes over leaves a page that can be used",not e and ('built by' in t or '= "mine"' in t),(t,s)); t,e,_=tool("back"); check("and the way back",'Home' in t and not e,t); finish()
    q='/set?'+urllib.parse.urlencode({'c':'sid=in; Path=/; HttpOnly'})
    for what,at,flags in (("without the engine",copy(None),[]),("with --no-light",owl,["--no-light"])):
        begin("--idle","0",*flags,at=at); t,e,_=tool("open",url=site()); check(f"{what} Chrome does everything",t.startswith('Home') and HITS[0][2]=='chrome' and not engines(),HITS); finish()
    d=copy(BREAKS); begin("--idle","0",at=d); A=site(); tool("open",url=A+q); tool("open",url=A+"/two",new_tab=True); t,_,_=tool("open",url=A); tool("type",item=item(t,'Search'),text="mine")
    t,e,s=tool("open",url=site()+"/crash",new_tab=True); check("when the engine crashes at a page, Chrome opens it",'fine' in t and not e and s=='',(t,s)); t,_,_=tool("open",url=site()+"/see"); check("the sign-in is still there",'sid=in' in t,t)
    t,e,s=tool("tab",tab=2); check("the other tabs come back, and what is lost is told",t.startswith('Home') and 'loaded anew' in s and 'typed or chosen in it is gone' in s,(t,s)); t,_,s=tool("back"); check("with where they have been",t.startswith("Two"),(t,s))
    t,e,_=tool("open",url=site()+"/hang"); check(f"when it hangs, too ({tool.s:.0f} s)",'fine' in t and not e and tool.s<32,t); t,_,_=tool("open",url=site()+"/see"); check("signed in",'sid=in' in t,t)
    t,e,_=tool("open",url=site()+"/noise"); check("when it answers nonsense, too",'nothing' in t,t); HITS.clear(); t,_,_=tool("open",url=site()+"/see"); check("after three times it is not used any more, and the sign-in is there",HITS[0][2]=='chrome' and 'sid=in' in t,(t,HITS)); finish()
    begin("--idle","0",at=d); S=site(); t,_,_=tool("open",url=S+"/login"); open(d+"/engine/bin/owl-engine.click","w").close(); t,e,_=tool("click",item=item(t,'Send')); check("when it crashes while a form is sent, that is told and not done again",e and 'not known whether it was done' in t and len(asked('/enter'))==1,(t,HITS)); t,e,_=tool("read"); check("and the page can be read again",'Form' in t and len(asked('/enter'))==1,(t,HITS)); finish(); os.unlink(d+"/engine/bin/owl-engine.click")
    begin("--idle","0",at=d); S=site(); t,_,_=tool("open",url=S); open(d+"/engine/bin/owl-engine.anew","w").write(t.replace('\n\n','\n(owl-engine: nothing was clicked or typed)\n\n',1)); t,e,s=tool("click",item=item(t,'Two')); check("a page that the engine loaded anew instead of clicking is shown as it is",e and 'nothing was clicked' in t and '[0 Two]' in t,(t,s)); t,e,_=tool("click",item=item(t,'Two')); check("and its numbers can be used",t.startswith('Two') and not e,t); finish()
    open(d+"/engine/bin/owl-engine.cookies","w").close(); begin("--idle","0",at=d); tool("open",url=site()); t,e,_=tool("screenshot"); check("a page whose sign-in Chrome does not take exactly stays where it is, and that is told",e and 'cannot be moved to Chrome exactly' in t,t); t,_,_=tool("read"); check("and can still be read",t.startswith('Home'),t); t,_,s=tool("open",url=site()+"/app",new_tab=True); check("opened by the agent, one that needs Chrome comes with a warning",'built by' in t and 'sign-in there may be missing' in s,(t,s)); finish(); shutil.rmtree(d)
    begin("--idle","0"); tool("open",url=site()+q); S=site(); t,_,_=tool("open",url=S); k=item(t,'Two'); os.kill(engines()[0],signal.SIGKILL); time.sleep(.3); t,e,_=tool("click",item=k); check("killed between two calls, old numbers are refused",e and 'nothing was done' in t,t); t,e,s=tool("read"); check("and the page comes back",t.startswith('Home') and 'loaded anew' in s,(t,s)); t,_,_=tool("open",url=S+"/see"); check("signed in as before",'sid=in' in t,t); finish()
    begin("--idle","0"); tool("open",url=site()); e=engines(); os.kill(p.pid,signal.SIGKILL); p.wait(); check("when the server is killed the engine ends",soon(lambda:not alive(e[0]),2),e)

def limits():
    begin("--idle","2"); S=site(); tool("open",url=S); check("the engine ends after a time without a call",soon(lambda:not engines(),6)); print(f"note  the server alone takes {footprint(p.pid):.0f} MB then"); t,_,s=tool("read"); check("the next call brings the page back and says so",t.startswith('Home') and 'without use' in s and not chrome(),(t,s)); tool("type",item=item(t,'Search'),text="mine"); time.sleep(4); t,_,s=tool("read"); check("not when typed text would be lost",'= "mine"' in t and s=='',(t,s))
    tool("open",url=site()+"/cube"); a=site(); tool("open",url=a); check("Chrome ends when only pages without it were used for that long",soon(lambda:tool("read") and not chrome(),12),chrome()); t,_,_=tool("back"); check("and starts again when it is needed",'Cube true' in t,t); finish()
    begin("--no-local"); 
    for u in (S,S.replace('127.0.0.1','localhost'),"http://10.0.0.1/"): HITS.clear(); t,e,_=tool("open",url=u); check(f"--no-local holds without Chrome: {u[7:16]}",e and '--no-local' in t and not HITS and not chrome(),(t,HITS))
    given=[c for _,b,c in lines_of() if 'owl-engine' in c and int(b)==p.pid]; finish()
    # Even the largest page takes only some 60 MB, less than the lowest limit of the server. So the engine alone, with a lower one.
    PAGES['/big']='<title>Big</title>'+'<p><b>x</b>'*190000; ask=json.dumps({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}})+'\n'+json.dumps({"jsonrpc":"2.0","method":"notifications/initialized"})+'\n'+json.dumps({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"open","arguments":{"url":site()+"/big"}}})+'\n'; codes=[]
    for room in (30,500):
        e=subprocess.Popen([ENGINE,"--max-memory",str(int(footprint(os.getpid()))+room)],stdin=subprocess.PIPE,stdout=subprocess.DEVNULL,text=True); e.stdin.write(ask); e.stdin.flush(); time.sleep(2); codes.append(e.poll()); e.kill(); e.wait()
    check("--max-memory ends the engine, and the server gives it the limit",codes==[90,None] and given and '--max-memory 3000' in given[0],(codes,given))

def origins():
    """Who began a request: a website must see it when another one did, also after a move."""
    q='/set?'+urllib.parse.urlencode({'c':'sid=S; Path=/; HttpOnly; SameSite=Strict'})
    def pair(page='/account',**k): A,B=site(),site('localhost'); tool("open",url=A+q); HITS.clear(); return A,B,urllib.parse.quote(A+page,safe='')
    def none(name,path,by,extra=''): h=asked(path); check(name,h and h[-1][2]=='chrome' and all('sid=' not in x[3] for x in h) and h[-1][5]=='cross-site' and h[-1][6]==by+'/' and len(asked('/lure')+asked('/refresh'))==1,(h,extra))
    begin("--idle","0"); A,B,u=pair(); t,e,_=tool("open",url=B+"/refresh?"+u); none("a page of another website leads on by itself, Chrome takes over: no Strict cookie, and the website sees who began it",'/account',B,t)
    for what in ('Prize','Window'): A,B,u=pair(); t,_,_=tool("open",url=B+"/lure?"+u); t,_,s=tool("click",item=item(t,what)); none(f"the same behind a link{' for a new window' if what=='Window' else ''}",'/account',B,(t,s))
    A,B,u=pair(); t,_,_=tool("open",url=B+"/lure?"+u); t,_,_=tool("click",item=item(t,'Send')); none("and behind a form that another website sends",'/account',B,t)
    A,B,u=pair('/see'); t,_,_=tool("open",url=B+"/lure?"+u); tool("click",item=item(t,'Prize')); tool("screenshot"); none("also when a screenshot moves the page later",'/see',B)
    A,B,u=pair('/see'); t,_,_=tool("open",url=B+"/lure?"+u); tool("click",item=item(t,'Prize')); tool("open",url=site()+"/two"); t,_,_=tool("back"); h=asked('/see'); check("and when it is opened again by going back",len(h)==2 and all('sid=' not in x[3] and x[6]==B+'/' for x in h),h)
    A,B,u=pair('/see'); t,_,_=tool("open",url=B+"/lure?"+u); tool("click",item=item(t,'Prize')); os.kill(engines()[0],signal.SIGKILL); time.sleep(.3); tool("read"); h=asked('/see'); check("and after the engine has ended",len(h)==2 and all('sid=' not in x[3] and x[6]==B+'/' for x in h),h)
    # What must go on working.
    A,B,u=pair(); t,_,_=tool("open",url=A+"/account"); check("an address of the agent itself has its Strict cookies in Chrome too",'signed in' in t and asked('/account')[-1][2]=='chrome',(t,HITS))
    A,B,u=pair(); t,_,_=tool("open",url=A+"/lure?"+u); t,_,_=tool("click",item=item(t,'Prize')); check("so has a link inside a website",'signed in' in t and asked('/account')[-1][2]=='chrome',(t,HITS))
    A,B,u=pair(); t,_,_=tool("open",url=A+"/lure?"+urllib.parse.quote(B+"/to?"+u,safe='')); t,_,_=tool("click",item=item(t,'Prize')); check("and a sign-in that goes through another website and comes back",'signed in' in t and asked('/account')[-1][2]=='chrome' and len(asked('/to'))==1,(t,HITS))
    A,B,u=pair('/turn'); tool("open",url=site()+"/cube"); t,e,_=tool("open",url=B+"/refresh?"+u); x,_,_=tool("read"); check("when only a file comes from there, the page before is still open",e and 'may be a file' in t and x.startswith('Cube'),(t,x))
    A,B,u=pair('/slow-turn'); tool("open",url=site()+"/cube"); t,e,_=cancelled("open",.6,url=B+"/refresh?"+u); t,_,_=tool("read"); l,_,_=tool("tabs"); check("given up on the way, the tab has a whole page",t.startswith('App') and '/slow-turn' in l,(t,l))
    A,B,u=pair(); t,_,_=tool("open",url=B+"/refresh?"+u); t,_,_=tool("open",url=A+"/account"); check("and the agent itself, after a stranger led there",'signed in' in t,(t,HITS))
    # What a page says about naming it holds on every way.
    finish()
    for how,policy in (('a header','no-referrer'),('a word at the link','no-referrer'),('a header','origin'),('meta','same-origin')):
        begin("--idle","0")
        for way in ('screenshot','back','engine gone','tab view'):
            A,B,u=pair('/see'); t,_,_=tool("open",url=f"{B}/quiet?{u}&{urllib.parse.quote(how)}&{policy}"); t,_,_=tool("click",item=item(t,'Prize')); first=asked('/see')[-1]
            if way=='back': tool("open",url=site()+"/two"); tool("back")
            elif way=='tab view': tool("tab",tab=int(next(l for l in tool("tabs")[0].splitlines() if ' active ' in l).split()[0]),view="phone")
            elif way=='engine gone': os.kill(engines()[0],signal.SIGKILL); time.sleep(.3); tool("read")
            else: tool("screenshot")
            h=asked('/see'); want=B+'/' if policy=='origin' else ''; check(f"{policy} by {how} holds, also when the page is loaded again: {way}",len(h)==2 and first[2]=='light' and all(x[6]==want and 'sid=' not in x[3] for x in h) and (h[-1][5] in ('cross-site',None)),h)
        finish()
    begin("--idle","2"); A,B,u=pair('/see'); tool("open",url=B+"/cube"); t,_,_=tool("open",url=B+"/lure?"+u); tool("click",item=item(t,'Prize')); HITS.clear(); check("Chrome ends",soon(lambda:not chrome(),12)); tool("read"); h=asked('/see'); check("a page that Chrome loads again after a pause is still begun by the other website",h and h[0][2]=='chrome' and 'sid=' not in h[0][3] and h[0][5]=='cross-site',h)
    HITS.clear(); tool("open",url=A+"/see"); soon(lambda:not chrome(),12); tool("read"); h=asked('/see'); check("one that the agent opened is not",len(h)==2 and all('sid=S' in x[3] for x in h),h); finish()

def stops():
    """Calls that are given up while something changes hands."""
    for page,field,out in (('in','User',True),('out','User',False)):
        begin("--idle","0"); S=site(); PAGES['/form-'+page]=FORM%('/slow-'+page,'post')
        if not out: tool("open",url=S+'/set?'+urllib.parse.urlencode({'c':'sid=in; Path=/; HttpOnly'}))
        tool("open",url=site()+"/cube"); t,_,_=tool("open",url=S+"/form-"+page,new_tab=True); tool("type",item=item(t,'User'),text="ada"); HITS.clear(); cancelled("click",.5,item=item(t,'Send')); t,_,_=tool("open",url=S+"/see")
        check("a sign-in whose call is given up is there afterwards" if out else "and after signing out so the cookie does not come back",('sid=in' in t)==out and len(asked('/slow-'+page))==1,(t,HITS)); finish()
    begin("--idle","0"); S=site(); PAGES['/plain-out']="<title>Out</title><form action=/slow-out method=post><button>Sign out</button></form>"; tool("open",url=S+'/set?'+urllib.parse.urlencode({'c':'sid=in; Path=/; HttpOnly'})); t,_,_=tool("open",url=S+"/plain-out"); cancelled("click",.5,item=item(t,'Sign out')); t,_,_=tool("open",url=S+"/see"); check("nor when nothing was typed before",'sid' not in t,t); finish()
    begin("--idle","0"); S=site(); tool("open",url=site()+"/cube"); tool("open",url=S,new_tab=True); tool("open",url=S+"/two"); t,_,_=tool("open",url=S); tool("type",item=item(t,'Search'),text="mine"); t,_,_=cancelled("open",.5,url=S+"/slow-lit"); t,e,_=tool("back"); check("a tab keeps where it has been when the call that moves it is given up",'Home' in t and not e,t); finish()
    begin("--idle","0"); S=site(); tool("open",url=S); tool("open",url=S+"/two"); global n; n+=1; p.stdin.write(json.dumps({"jsonrpc":"2.0","id":n,"method":"tools/call","params":{"name":"open","arguments":{"url":S+"/two-late"}}})+"\n"); p.stdin.flush(); soon(lambda:asked('/two-late','chrome'),15); [os.kill(k,signal.SIGKILL) for k,_,c in [(int(a),b,c) for a,b,c in lines_of()] if f"owl-headless-{p.pid}-" in c and 'watch.py' not in c and '--type=' not in c]
    r=json.loads(p.stdout.readline())['result']; check("when Chrome ends during a move, that is told",r.get('isError') and 'unexpectedly' in r['content'][0]['text'],r); t,e,_=tool("back"); check("and where the tab has been is still known",'Two' in t and not e,t); finish()

def room():
    """Cookies that one website sets must not push out those of others."""
    code="""import { Light, ENGINE } from %s; const k=(name,domain,more)=>({name,value:'1',domain,path:'/',alone:true,secure:false,http:true,apart:false,site:'',until:null,...more}), r={};
const l=new Light({light:ENGINE,most:3000}), jar=[k('sid','bank.example')]; for(let i=0;i<19;i++) for(let j=0;j<173;j++) jar.push(k('c'+j,'h'+i+'.evil.example')); await l.give(jar); await l.use('open',{url:process.argv[1]}); const s=await l.state(); r.bank=s.cookies.some(c=>c.domain==='bank.example'); r.all=s.cookies.length;
const big=[]; for(let i=0;i<3000;i++) big.push(k('b'+i,'x'+(i>>7)+'.example',{value:'"'.repeat(4000)})); const t=Date.now(); r.big=await l.give(big).then(()=>true,e=>e.message); r.ms=Date.now()-t; console.log(JSON.stringify(r)); l.end();"""%json.dumps(os.path.abspath(os.path.join(owl,'light.mjs')))
    x=subprocess.run(["node","--input-type=module","-e",code,"--",site()+'/set?'+urllib.parse.urlencode([('c',f'n{i}=1; Path=/') for i in range(30)])],capture_output=True,text=True); r=json.loads(x.stdout or '{}'); check("a full jar takes from the website that has the most",r.get('bank') and r.get('all')==3300,(r,x.stderr[-500:])); check(f"24 MB of cookies fit between the parts ({r.get('ms')} ms)",r.get('big') is True,r)
    begin("--idle","0"); A,C=site(),site('localhost'); tool("open",url=A+'/set?'+urllib.parse.urlencode({'c':'sid=in; Path=/; HttpOnly'})); tool("open",url=C+"/cube",new_tab=True)
    # A page with more headers than about a hundred is left to Chrome.
    for h in range(40): tool("open",url=C.replace('localhost',f'h{h//2}.localhost')+'/set?'+urllib.parse.urlencode([('c',f'c{h%2}-{i}=1; Path=/') for i in range(88)]))
    check("they came without Chrome",len(asked('/set','light'))==41 and not asked('/set','chrome')); t,_,_=tool("open",url=A+"/see",new_tab=True); check("twenty websites full of cookies do not end the sign-in elsewhere",'sid=in' in t,t); tool("open",url=A+"/cube"); t,_,_=tool("open",url=A+"/see"); check("nor in Chrome",'sid=in' in t and asked('/see','chrome'),t); finish()

def little():
    begin("--idle","0"); S=site(); t,e,_=tool("open",url=S.replace('//','//me:pw@')+"/two"); check("an address with a name and password opens in Chrome",t.startswith('Two') and not e and asked('/two')[0][2]=='chrome',(t,HITS)); finish()
    begin("--idle","0"); S=site(); PAGES['/other']="<title>Other</title><p>some text <a href='foo:Chrome'>Program</a>"; t,_,_=tool("open",url=S+"/other"); t,e,_=tool("click",item=item(t,'Program')); check("a link cannot call for Chrome by its name",e and 'another program' in t and not chrome(),t); finish()
    begin("--idle","2"); S=site(); t,_,_=tool("open",url=S); tool("type",item=item(t,'Search'),text="mine"); os.kill(engines()[0],signal.SIGKILL); time.sleep(.3); tool("open",url=site(),new_tab=True); check("text that is gone does not keep the engine running",soon(lambda:not engines(),6),engines()); t,_,s=tool("tab",tab=1); check("and that it is gone is still told",'typed or chosen in it is gone' in s,s); finish()
    # A program of somebody else that the server's process has started, and one of ours.
    code="""import { Chrome, profile, find } from %s; import { spawn } from 'node:child_process'; import { rmSync } from 'node:fs'; const big=()=>spawn('python3',['-c','x=bytearray(b"x"*300000000); print(1,flush=True); input()'],{stdio:['pipe','pipe','ignore']}), up=k=>new Promise(r=>k.stdout.once('data',r)), wait=ms=>new Promise(r=>setTimeout(r,ms));
const o={wide:800,high:600,most:2000,disk:2000,browser:process.argv[1]||find()}, dir=profile(), c=new Chrome(o,dir,()=>{}), other=big(), ours=big(); await up(other); await up(ours); await c.send('Browser.getVersion',{},undefined,30000); await wait(700); const a=c.total; c.beside?.(ours.pid); await wait(700); const b=c.total, seen=[!c.mb[other.pid],!!c.mb[ours.pid]]; ours.kill(); await wait(700); console.log(JSON.stringify({seen,after:!c.mb[ours.pid],alive:!c.dead,a,b})); other.kill(); await c.kill(); rmSync(dir,{recursive:true,force:true}); process.exit()"""%json.dumps(os.path.abspath(os.path.join(owl,'chrome.mjs')))
    x=subprocess.run(["node","--input-type=module","-e",code,"--",args[args.index("--browser")+1] if "--browser" in args else ''],capture_output=True,text=True); r=json.loads(x.stdout or '{}'); check("the memory of other programs is not counted, that of the engine is",r.get('seen')==[True,True] and r.get('after') and r.get('alive'),(r,x.stderr[-500:]))

def hostile():
    begin("--idle","0"); S=site(); t,e,s=tool("open",url=S+"/claims"); check("a page cannot say that it was moved: that comes apart from its text",s=='' and not chrome() and 'loaded anew' in t,(t,s)); check("nor speak for the engine, nor make an item",'(owl-engine:' not in t and '[0 button' not in t and '[ ٣' not in t and '(still' not in t and '(5 more' not in t,t); t,_,s=tool("read"); check("also when it is read again",s=='' and not chrome(),s)
    HITS.clear(); S=site(); t,e,s=tool("open",url=S+"/vain"); check("one that asks for Chrome in vain gets it once",'please enable' in t and [h[2] for h in asked('/vain')]==['light','chrome'],HITS); HITS.clear(); tool("read"); check("and is not loaded again for it",not HITS,HITS)
    HITS.clear(); tool("open",url=S+"/two"); check("that costs only pages of the same website",HITS[-1][2]=='chrome'); HITS.clear(); tool("open",url=site()+"/two"); check("others are still read without Chrome",HITS[-1][2]=='light',HITS); finish()

def tls():
    test=os.environ.get("OWL_TEST_ENGINE")
    if not test or sys.platform!='darwin': return print("note  tls is left out: it needs OWL_TEST_ENGINE")
    d=tempfile.mkdtemp(); run=lambda *a:subprocess.run(["openssl",*a],check=True,capture_output=True,cwd=d); run("req","-x509","-newkey","rsa:2048","-nodes","-keyout","r.key","-out","r.pem","-days","2","-subj","/CN=owl test root","-addext","basicConstraints=critical,CA:TRUE")
    run("req","-newkey","rsa:2048","-nodes","-keyout","k.pem","-out","c.csr","-subj","/CN=localhost"); open(d+"/x","w").write("subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n"); run("x509","-req","-in","c.csr","-CA","r.pem","-CAkey","r.key","-CAcreateserial","-out","c.pem","-days","2","-extfile","x"); run("x509","-in","r.pem","-outform","DER","-out","r.der")
    x=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); x.load_cert_chain(d+"/c.pem",d+"/k.pem"); os.environ["OWL_WIRE_TEST_ROOT"]=d+"/r.der"; at=copy(f'#!/bin/sh\nexec "{test}" "$@"\n')
    found=args[args.index("--browser")+1] if "--browser" in args else subprocess.run(["node","--input-type=module","-e",f"import {{find}} from {json.dumps(os.path.abspath(os.path.join(owl,'chrome.mjs')))}; console.log(find())"],capture_output=True,text=True).stdout.strip()
    # Only this Chrome, for this check, takes the certificate made above.
    w=d+"/chrome"; open(w,"w").write(f'#!/bin/sh\nexec "{found}" --ignore-certificate-errors "$@"\n'); os.chmod(w,0o755); begin("--idle","0",at=at,use=["--browser",w]); S,U=site('localhost',x),site('localhost',x)
    tool("open",url=S+'/set?'+urllib.parse.urlencode([('c',c) for c in ('__Host-sid=1; Secure; Path=/; HttpOnly; SameSite=Lax','__Secure-b=2; Secure; Path=/; SameSite=None','__Host-part=3; Secure; Path=/; SameSite=None; Partitioned','__Host-bad=4; Secure; Path=/a')])); t,_,_=tool("open",url=U+"/see"); check("the engine keeps __Host- cookies by their rules",'__Host-sid=1' in t and '__Secure-b=2' in t and '__Host-part=3' in t and 'bad' not in t and not chrome(),t)
    tool("screenshot"); t,_,_=tool("open",url=U+"/see"); check("Chrome sends them",HITS[-1][2]=='chrome' and all(c in t for c in ('__Host-sid=1','__Secure-b=2','__Host-part=3')),t); t,_,_=tool("open",url=site('localhost')+"/see"); check("not without TLS",'__' not in t,t); finish()
    # Websites with names, for which encryption counts: the test engine and this Chrome find them here.
    def named(name,secure=None,plain=None): return [f"{name}:{port}={u.split('//')[1].replace('localhost','127.0.0.1')}" for port,u in ((443,secure),(80,plain)) if u]
    run("req","-newkey","rsa:2048","-nodes","-keyout","n.pem","-out","n.csr","-subj","/CN=names"); open(d+"/y","w").write("subjectAltName=DNS:*.test.example,DNS:bank.example,DNS:shop.example,DNS:evil.example\nextendedKeyUsage=serverAuth\n"); run("x509","-req","-in","n.csr","-CA","r.pem","-CAkey","r.key","-CAcreateserial","-out","nc.pem","-days","2","-extfile","y"); y=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); y.load_cert_chain(d+"/nc.pem",d+"/n.pem"); hosts=[]
    for name in ('a.test.example','b.test.example','bank.example','shop.example','evil.example'): hosts+=named(name,site('localhost',y),site())
    os.environ["OWL_WIRE_TEST_HOSTS"]=' '.join(hosts); rules=','.join('MAP '+h.replace('=',' ') for h in hosts); open(w,"w").write(f'#!/bin/sh\nexec "{found}" --ignore-certificate-errors "--host-resolver-rules={rules}" "$@"\n'); begin("--idle","2",at=at,use=["--browser",w])
    def goes(url): HITS.clear(); t,e,_=tool("open",url=url); return t.split('\n')[1] if '\n' in t else t
    check("without a sign of encryption an address stays as it is",goes("http://a.test.example/two")=="http://a.test.example/two"); goes("http://a.test.example/safe?max-age=1000"); check("nor does one without encryption ask for it",goes("http://a.test.example/two")=="http://a.test.example/two")
    goes("https://test.example/"); goes("https://a.test.example/safe?max-age=1000"); check("a website that asks for encryption gets it",goes("http://a.test.example/two")=="https://a.test.example/two" and HITS[-1][2]=='light',HITS); check("others do not",goes("http://b.test.example/two")=="http://b.test.example/two")
    check("the engine ends",soon(lambda:not engines(),6)); check("and it is remembered",goes("http://a.test.example/two")=="https://a.test.example/two"); goes("https://a.test.example/safe?max-age=0"); check("until the website takes it back",goes("http://a.test.example/two")=="http://a.test.example/two")
    goes("https://bank.example/set?"+urllib.parse.urlencode([('c','sid=S; Path=/; Secure; HttpOnly'),('c','weak=1; Path=/')])); t,_,_=tool("open",url="https://evil.example/lure?"+urllib.parse.quote("http://bank.example/see",safe='')); HITS.clear(); t,_,_=tool("click",item=item(t,'Prize')); check("a website with a secure cookie is asked with encryption first",t.split('\n')[1]=="https://bank.example/see" and 'sid=S' in t and len(HITS)==1,(t,HITS))
    check("where it leads to an address without, that is followed",goes("https://bank.example/to?"+urllib.parse.quote("http://bank.example/two",safe=''))=="http://bank.example/two",HITS); finish(); del os.environ["OWL_WIRE_TEST_HOSTS"]; shutil.rmtree(d); shutil.rmtree(at)

if not os.path.exists(ENGINE): print("the engine is not there: engine/build.sh builds it"); sys.exit(2)
for f in (moves,cookies,forms,tabs,trouble,origins,stops,room,little,limits,hostile,tls):
    if not parts or f.__name__ in parts: print("--",f.__name__,flush=True); f()
print(f"light: {ok} passed, {bad} failed"); sys.exit(bad>0)
