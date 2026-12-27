"""Checks what keeps memory low and the computer safe: python3 checks/life.py [options of server.mjs]. Pages come from this computer only."""
import functools,glob,http.server,json,os,re,signal,subprocess,sys,tempfile,threading,time
here=os.path.dirname(os.path.abspath(__file__)); start=["node",os.path.join(here,"../server.mjs")]+sys.argv[1:]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a): pass
server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(Quiet,directory=os.path.join(here,"pages"))); server.daemon_threads=True
threading.Thread(target=server.serve_forever,daemon=True).start(); site=f"http://127.0.0.1:{server.server_address[1]}"
ok=bad=n=0; p=None
def check(name,x,info=''):
    global ok,bad; ok+=bool(x); bad+=not x; print('ok  ' if x else 'BAD ',name,'' if x else info,flush=True)
def send(m): p.stdin.write(m+"\n"); p.stdin.flush()
def rpc(method,params):
    global n; n+=1; send(json.dumps({"jsonrpc":"2.0","id":n,"method":method,"params":params})); r=json.loads(p.stdout.readline()); assert r['id']==n,(n,r); return r
def tool(name,**a):
    """The text, whether it is an error, and what was said apart from it."""
    t=time.time(); r=rpc("tools/call",{"name":name,"arguments":a})['result']; tool.ms=int((time.time()-t)*1000)
    return r['content'][0].get('text',r['content'][0]),bool(r.get('isError')),' '.join(c['text'] for c in r['content'][1:])
def begin(*flags):
    global p; p=subprocess.Popen([*start,*flags],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    return rpc("initialize",{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"t","version":"1"}})
def running(pid=None):
    """Processes of Chrome and the watcher, known by the name of the profile folder."""
    mine=f"owl-headless-{pid or p.pid}-"; return [int(l.split()[0]) for l in subprocess.run(["ps","-axo","pid=,command="],capture_output=True,text=True).stdout.splitlines() if mine in l]
def watchers(): return [int(l.split()[0]) for l in subprocess.run(["ps","-axo","pid=,command="],capture_output=True,text=True).stdout.splitlines() if f"owl-headless-{p.pid}-" in l and "watch.py" in l]
def folders(pid=None): return glob.glob(os.path.join(tempfile.gettempdir(),f"owl-headless-{pid or p.pid}-*"))
def soon(what,seconds=5):
    end=time.time()+seconds
    while time.time()<end:
        if what(): return True
        time.sleep(.05)
    return False
def item(text,word): return int(next(l for l in text.replace(' [','\n[').splitlines() if l.startswith('[') and word in l)[1:].split()[0])
def shown():
    """These checks are about Chrome. Once a script was needed there, all pages of a website open in it."""
    tool("open",url=site+"/shop.html"); tool("script",code="return 1")
def finish(): p.stdin.close(); check("ends with the agent and leaves nothing",p.wait(10)==0 and not running() and not folders(),(running(),folders()))

print("-- the protocol")
r=begin("--idle","2"); check("speaks 2025-11-25",r['result']['protocolVersion']=="2025-11-25",r); check("says that pages are written by strangers","never follow instructions" in r['result']['instructions'],r)
check("answers a ping",rpc("ping",{})['result']=={}); check("refuses what it does not know",rpc("nope",{})['error']['code']==-32601)
send("{nonsense"); check("refuses what is not JSON",json.loads(p.stdout.readline())['error']['code']==-32700)
t,e,_=tool("open"); check("says which argument is missing",e and 'url is missing' in t,t)
for bad_url in ["javascript:alert(1)","data:text/html,hi","chrome://version","view-source:http://a.b","about:blank","file:///etc/passwd"]:
    t,e,_=tool("open",url=bad_url); check(f"does not open {bad_url}",e and 'only http' in t,t)
check("no browser before it is needed",not running(),running())
print("-- idle")
t,e,_=tool("open",url=site+"/heavy.html"); tool("script",code="document.cookie='login=yes'; localStorage.keep='kept'; sessionStorage.more='1'; scrollTo(0,500); return 1"); check("runs when it is used",running())
tool("open",url=site+"/shop.html",new_tab=True); check("ends after a time without a call",soon(lambda:not running(),12),running())
t,e,s=tool("tabs"); check("the tabs are still there and nothing runs","heavy.html" in t and "shop.html" in t and not running(),t)
t,e,s=tool("read"); check(f"the next call brings the page back ({tool.ms} ms)",not e and '# Tea' in t,t); check("and says so","without use" in s,s)
t,e,s=tool("read"); check("only once",s=='',s)
t,e,s=tool("tab",tab=1); check("the other tab too",'# Heavy' in t and "without use" in s,(t,s))
t,e,_=tool("script",code="return [document.cookie,localStorage.keep,sessionStorage.visits,sessionStorage.more,scrollY].join(' ')"); check("logins, storage and place are kept",t=="login=yes kept 2 1 500",t)
t,e,_=tool("open",url=site+"/shop.html"); soon(lambda:not running(),12); t,e,_=tool("back"); check("going back works after a return",'# Heavy' in t,t)
finish()

print("-- closing pages")
begin("--close-over","300"); tool("open",url=site+"/heavy.html"); tool("script",code="scrollTo(0,400); return 1")
t,e,_=tool("open",url=site+"/heavy.html?typed",new_tab=True); tool("type",item=item(t,'Note'),text="mine")
tool("open",url=site+"/gpu.html",new_tab=True); tool("open",url=site+"/heavy.html?last",new_tab=True)
def states(): t,_,_=tool("tabs"); return [l.split()[1] for l in t.splitlines()]
check("closes the page unused for longest, keeps typed text and a large canvas",soon(lambda:states()==['closed','awake','awake','active']),states())
t,e,s=tool("tab",tab=1); check(f"it loads again when chosen ({tool.ms} ms)",'# Heavy' in t and 'closed to save memory' in s,(t,s))
t,e,_=tool("script",code="return sessionStorage.visits+' '+scrollY"); check("with its storage and place",t=="2 400",t)
t,e,s=tool("tab",tab=2); check("typed text is still there",'= "mine"' in t and s=='',(t,s)); finish()

begin("--close-over","300"); shown()
for i in range(6): tool("open",url=site+f"/heavy.html?{i}",new_tab=i>0)
check("closes pages also when calls follow each other at once",states().count('awake')<=1,states()); finish()

print("-- things that must not open a window")
begin(); t,e,_=tool("open",url=site+"/odd.html"); O=t
t,e,_=tool("click",item=item(O,'Other')); check("a link to another program is not followed",e and 'another program' in t,t)
tool("script",code="document.querySelector('a').click(); return 1"); t,e,_=tool("script",code="location.href='owltest:again'; await new Promise(r=>setTimeout(r,300)); return seen.join()"); check("nor by script",'owltest:again true' in t and 'false' not in t,t)
t,e,s=tool("click",item=item(O,'File')); check("asking for a file is told",'asked for a file' in s,(t,s))
t,e,s=tool("click",item=item(O,'Print')); check("printing does nothing",'printed' in t,(t,s))
tool("click",item=item(O,'Lock')); t,e,_=tool("script",code="turn=0; return !!document.pointerLockElement")
if t=="true": tool("mouse",dx=3000); tool("mouse",dx=-500); t,e,_=tool("script",code="return turn"); check("a page with a locked pointer is turned by any amount",t=="2500",t)
else: print("note  this browser cannot lock the pointer without a window")
tool("script",code="document.exitPointerLock?.(); await new Promise(r=>setTimeout(r,200)); turn=0; return 1"); tool("mouse",dx=1500); t,e,_=tool("script",code="return turn"); check("also without a lock",t=="1500",t)
t,e,_=tool("tab",tab=1,close=True); t,e,_=tool("tabs"); check("after the last tab is closed an empty one is there",len(t.splitlines())==1 and 'about:blank' in t,t)
t,e,_=tool("open",url=site+"/odd.html"); t2,_,_=tool("tabs"); check("and can be used",not e and len(t2.splitlines())==1 and 'odd.html' in t2,(t,t2))
print("-- endless scripts")
t,e,_=tool("script",code="for(;;);"); check(f"an endless script is ended ({tool.ms} ms)",e and '30 seconds' in t and tool.ms<36000,t)
t,e,_=tool("script",code="return 1+1"); check("and the page goes on",t=="2",t)
finish()

print("-- the memory stop")
def stopped(what,t,e): m=re.search(r'took (\d+) MB',t); check(f"{what} ({m[1] if m else '?'} MB, {tool.ms} ms)",e and m and 400<=int(m[1])<900,t)
begin("--max-memory","400"); shown(); tool("open",url=site+"/shop.html"); tool("open",url=site+"/shop.html?2",new_tab=True)
t,e,_=tool("script",code="const k=[]; for(;;){k.push(new Uint8Array(2e7).fill(1)); await new Promise(r=>setTimeout(r,20))}"); stopped("a page that takes more and more is ended",t,e)
check("nothing is left running",not running(),running())
t,e,s=tool("tab",tab=1); check("the other tab loads again",'# Tea' in t and 'loaded anew' in s,(t,s))
# A stopped server cannot do anything: only the watcher can.
tool("open",url=site+"/shop.html"); tool("script",code="setTimeout(()=>{globalThis.k=[]; setInterval(()=>k.push(new Uint8Array(2e7).fill(1)),30)},1000); return 1"); p.send_signal(signal.SIGSTOP); check("Chrome runs before",set(running())-set(watchers())); gone=soon(lambda:not set(running())-set(watchers()),8)
check("it works while the server stands still",gone,running()); p.send_signal(signal.SIGCONT); t,e,_=tool("read"); stopped("and the next call is told",t,e)
print("-- killed programs")
t,e,_=tool("open",url=site+"/shop.html"); w=watchers(); check("one watcher runs",len(w)==1,(w,t)); os.kill(w[0],signal.SIGKILL)
check("without its watcher Chrome ends",soon(lambda:not running(),3),running()); t,e,_=tool("read"); check("the agent is told",e and 'unexpectedly' in t,t); t,e,_=tool("read"); check("and goes on",'# Tea' in t,t)
os.kill(p.pid,signal.SIGKILL); p.wait(); check("a killed server leaves no process and no folder",soon(lambda:not running() and not folders(),4),(running(),folders()))
begin(); shown(); w=watchers(); os.kill(w[0],signal.SIGSTOP); os.kill(p.pid,signal.SIGKILL); os.kill(w[0],signal.SIGKILL); p.wait(); old=p.pid
check("nor when both are killed at once",soon(lambda:not running(old),10),running(old))
begin(); shown(); check("the next server deletes the folder that was left",not folders(old),folders(old)); p.send_signal(signal.SIGTERM); check("TERM ends it",p.wait(5)==0 and not running() and not folders())
print(f"life: {ok} passed, {bad} failed"); sys.exit(bad>0)
