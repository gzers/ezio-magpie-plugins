"""Run released macOS Magpie hosts with two plugin registrations and one synthetic data directory."""
import json, os, secrets, shutil, signal, socket, sqlite3, subprocess, sys, tempfile, time, threading
from contextlib import ExitStack, closing
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen, Request


def until(fn, timeout=20):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            if fn():return
        except OSError:pass
        time.sleep(.05)
    raise RuntimeError('timed out: '+fn.__name__)


def run(old_binary,new_binary,old_pkg,new_pkg):
    with ExitStack() as stack:
        root=Path(stack.enter_context(tempfile.TemporaryDirectory(prefix='kcs-upgrade-'))).resolve()
        data=root/'shared';data.mkdir()
        with ExitStack() as tmp:
            ports=[]
            for _ in range(10):
                s=tmp.enter_context(socket.socket());s.bind(('127.0.0.1',0));ports.append(s.getsockname()[1])
        control,gateway=ports.pop(),ports.pop()
        front=f'http://127.0.0.1:{gateway}'
        auth=secrets.token_hex(24)
        entered,finish,done=threading.Event(),threading.Event(),threading.Event()
        class Fixture(BaseHTTPRequestHandler):
            def log_message(self,*a):pass
            def do_POST(self):
                self.rfile.read(int(self.headers.get('Content-Length','0')))
                self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
                entered.set();finish.wait(30)
                self.wfile.write(b'data: {"type":"response.completed","response":{"id":"resp_fixture","status":"completed","model":"demo","output":[],"usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n')
        fixture=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
        threading.Thread(target=fixture.serve_forever,daemon=True).start()
        stack.callback(fixture.server_close);stack.callback(fixture.shutdown);stack.callback(finish.set)
        def host(binary,source,tag):
            home=root/tag;profile=home/'config/magpie';profile.mkdir(parents=True);(profile/'kcs').symlink_to(data,target_is_directory=True)
            pkg=home/'package';shutil.copytree(source,pkg,ignore=shutil.ignore_patterns('.runtime'))
            opts={'port':gateway,'controlPort':control,'autoStart':True,'profiles':[{'providers':['p'],'enabled':True,'endpoint':'inherit'}]}
            (profile/'plugins.json').write_text(json.dumps({'plugins':[{'spec':str(pkg),'options':opts}]}))
            (profile/'providers.json').write_text(json.dumps({'providers':[
                {'id':'p','responses':'https://api-slb.kbsfdxc.net/backend-api/codex','key':auth,'baseAPI':'responses','models':['demo']},
                {'id':'fixture','responses':f'http://127.0.0.1:{fixture.server_port}/v1','baseAPI':'responses','socket':'off','models':['demo'],'key':'fixture'}]}))
            env=dict(HOME=str(home),XDG_CONFIG_HOME=str(profile.parent),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),XDG_STATE_HOME=str(home/'state'),PATH='/bin:/usr/bin',MAGPIE_NO_ACCOUNTS='1',MAGPIE_BUN=os.environ['KCS_BUN'],MAGPIE_ADDR=f'127.0.0.1:{ports.pop()}',MAGPIE_WEB_KEY=secrets.token_hex(24),HTTPS_PROXY='http://127.0.0.1:1',NO_PROXY='127.0.0.1,localhost')
            child=subprocess.Popen([binary,'web','--gateway','--no-open','--addr',f'127.0.0.1:{ports.pop()}'],env=env,cwd=home,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
            def stop():
                if child.poll() is None:
                    os.killpg(child.pid,signal.SIGTERM);child.wait(timeout=10)
            stack.callback(stop)
            return stop,pkg/'page/.runtime'/f'service-v1-{control}.gif'
        def version():return json.load(urlopen(front+'/healthz',timeout=.5))['version']
        def inference():
            req=Request(front+'/kcs/backend-api/codex/responses',json.dumps({'model':'fixture/demo','input':'fixture','stream':True}).encode(),headers={'Content-Type':'application/json','Authorization':'Bearer '+auth,'session-id':'fixture-thread'})
            with urlopen(req,timeout=35) as res:
                if b'response.completed' in res.read():done.set()
        old,_=host(old_binary,old_pkg,'old');until(lambda:version()==json.loads((Path(old_pkg)/'package.json').read_text())['version']);print('old active')
        with closing(sqlite3.connect(data/'threads.sqlite',isolation_level=None)) as db:
            db.execute("INSERT INTO bindings VALUES ('pending','p','test','fixture',0),('saved','p','test','fixture',1)")
            cfg=db.execute('SELECT revision,value FROM settings').fetchone()
            threading.Thread(target=inference,daemon=True).start();assert entered.wait(8),'no in-flight request'
            new,marker=host(new_binary,new_pkg,'new');until(lambda:marker.read_bytes()[8]==3);time.sleep(5)
            assert version()==json.loads((Path(old_pkg)/'package.json').read_text())['version'] and db.execute("SELECT count(*) FROM bindings WHERE provider='p'").fetchone()[0]==2
            print('two hosts, live request and pending reservation intact')
            finish.set();assert done.wait(10);old();until(lambda:version()==json.loads((Path(new_pkg)/'package.json').read_text())['version']);until(lambda:marker.read_bytes()[8]==1)
            assert db.execute("SELECT thread FROM bindings WHERE provider='p'").fetchall()==[('saved',)]
            assert db.execute('SELECT revision,value FROM settings').fetchone()==cfg
            assert b'Quill' in urlopen(f'http://127.0.0.1:{control}/',timeout=2).read()
            done.clear();inference();assert done.is_set();new()
            restart,_=host(new_binary,new_pkg,'restart');until(lambda:version()==json.loads((Path(new_pkg)/'package.json').read_text())['version']);assert db.execute('SELECT revision,value FROM settings').fetchone()==cfg
            restart();rollback,_=host(old_binary,old_pkg,'rollback');until(lambda:version()==json.loads((Path(old_pkg)/'package.json').read_text())['version']);assert db.execute('SELECT revision,value FROM settings').fetchone()==cfg
            assert db.execute("SELECT thread FROM bindings WHERE provider='p'").fetchall()==[('saved',)]
            rollback();print('KCS rollback PASS')
            print('PASS live HTTP before and after, page, autostart, stored configuration, confirmed binding and restart')

if __name__=='__main__':run(*sys.argv[1:])
