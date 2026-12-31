"""Exercise an unmodified release archive in Magpie on a temporary macOS profile with loopback fixtures."""
from contextlib import ExitStack
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
import sqlite3, json, os, re, secrets, shutil, signal, socket, subprocess, sys, tempfile, threading, time, uuid


def run(archive, engine):
    with ExitStack() as stack:
        home = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix='kcs-package-', dir='/private/tmp')))
        shutil.unpack_archive(archive,home)
        npm = archive.suffix == '.tgz'
        package = (home/'package').rename(home/'magpie-quill') if npm else home/'quill'
        info = json.loads((package/'package.json').read_text())
        assert info['name']=='magpie-quill'
        control = int(os.environ.get('KCS_TEST_CONTROL','0')) or info['magpie']['page']['service']['port']
        with ExitStack() as sockets:
            ports=[]
            for port in (control,0,0):
                s=sockets.enter_context(socket.socket());s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',port))
                if port==control: continue
                ports.append(s.getsockname()[1])
            web,gateway=ports
        seals={}
        counts=[]
        received=[]
        class Fixture(BaseHTTPRequestHandler):
            def log_message(self,*a): pass
            def reply(self,body,mime='application/json'):
                if not isinstance(body,bytes): body=json.dumps(body).encode()
                self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
            def do_GET(self):
                if self.path=='/release-control' and block:
                    released.set();return self.reply({'ok':True})
                if self.path=='/tiers':return self.reply(received)
                if self.path=='/observed':
                    dbfile=folder/'kcs/observations.sqlite'
                    n=0
                    if dbfile.exists():
                        with sqlite3.connect(dbfile.as_uri()+'?mode=ro',uri=True) as db:
                            n=db.execute('SELECT COUNT(*) FROM checkpoints').fetchone()[0]
                    return self.reply({'count':n,'migrated':(folder/'kcs/threads.sqlite').exists()})
                self.reply({'object':'list','data':[{'id':'gpt-6.3-astra','object':'model'}]})
            def do_POST(self):
                raw=self.rfile.read(int(self.headers.get('content-length',0))).decode()
                counts.append(self.path)
                received.append(json.loads(raw).get('service_tier'))
                tokens=re.findall(r'KCS-[a-f0-9]{16}',raw)
                marker=tokens[0] if tokens else next((v for k,v in seals.items() if k in raw),None)
                if not marker:return self.send_error(422)
                if 'KCS-DELAY' in raw: time.sleep(3)
                unary=self.path.endswith('/compact')
                if unary or json.loads(raw)['input'][-1].get('type')=='compaction_trigger':
                    seal='fixture-'+uuid.uuid4().hex;seals[seal]=marker
                    item={'type':'compaction','encrypted_content':seal}
                else: item={'type':'message','role':'assistant','content':[{'type':'output_text','text':marker}]}
                response={'id':'resp_'+uuid.uuid4().hex,'status':'completed','model':'gpt-6.3-astra','output':[item], 'usage':{'input_tokens':30,'output_tokens':2,'total_tokens':32}}
                if unary:return self.reply(dict(response,object='response.compaction'))
                events=[{'type':'response.created','response':dict(response,status='in_progress',output=[])},{'type':'response.output_item.done','output_index':0,'item':item},{'type':'response.completed','response':response}]
                self.reply(''.join('data: '+json.dumps(event)+'\n\n' for event in events).encode(),'text/event-stream')
        registry=ThreadingHTTPServer(('127.0.0.1',0),Fixture)
        threading.Thread(target=registry.serve_forever,daemon=True).start();stack.callback(registry.server_close);stack.callback(registry.shutdown)
        origin=f'http://127.0.0.1:{registry.server_port}'
        key=secrets.token_hex(24)
        env={name:str(home/name) for name in ('HOME','XDG_CONFIG_HOME','XDG_CACHE_HOME','XDG_STATE_HOME','XDG_DATA_HOME','TMPDIR')}
        for folder in env.values():Path(folder).mkdir()
        bun=shutil.copy2(os.environ['KCS_BUN'],home/'bun')
        env.update(PATH=f'{home}:/usr/bin:/bin',MAGPIE_NO_ACCOUNTS='1',MAGPIE_BUN=bun,MAGPIE_WEB_KEY=key,MAGPIE_ADDR=f'127.0.0.1:{gateway}')
        # macOS sandbox-exec prevents the shared resident check from starting /bin/ps.
        # Use a clean, credential-free home and only synthetic providers.
        env.update(HTTP_PROXY='http://127.0.0.1:1',HTTPS_PROXY='http://127.0.0.1:1',NO_PROXY='127.0.0.1,localhost')
        cmd=['/Applications/Magpie.app/Contents/MacOS/magpie']
        def cli(*args):subprocess.run(cmd+list(args),env=env,cwd=home,check=True,timeout=30,stdout=subprocess.DEVNULL)
        # Optional: keep an unrelated listener through plugin registration and the first page load.
        block=float(os.environ.get('KCS_DELAY_PORT','0'))>0
        released=threading.Event()
        if block:
            held=stack.enter_context(socket.socket());held.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
            held.bind(('127.0.0.1',control));held.listen()
            def release():
                released.wait(450)
                held.close()
                print('port released',int(time.time()*1000))
                for _ in range(400):
                    try:
                        with socket.create_connection(('127.0.0.1',control),timeout=.1):break
                    except OSError:time.sleep(.01)
                print('listener reached',int(time.time()*1000))
                try:
                    with urlopen(f'http://127.0.0.1:{control}/',timeout=2) as res:
                        if b'<title>Quill' in res.read(): print('service usable',int(time.time()*1000))
                except OSError: pass
            threading.Thread(target=release,daemon=True).start();stack.callback(released.set)
        cli('plugin','add',str(package))
        folder=Path(env['XDG_CONFIG_HOME'])/'magpie'
        if control!=info['magpie']['page']['service']['port']:
            reg=folder/'plugins.json'; payload=json.loads(reg.read_text()); payload['plugins'][0]['options']={'controlPort':control}; reg.write_text(json.dumps(payload))
        providers=[{'id':pid,'name':pid.title(),'key':'fixture-'+pid,'models':['gpt-6.3-astra'],'responses':url,'baseAPI':'responses','socket':'off','nativeCompaction':i==0} for i,(pid,url) in enumerate([('test-a',origin+'/v1'),('test-b',origin+'/v1'),('krill-demo','https://api-slb.kbsfdxc.net/backend-api/codex')])]
        (folder/'providers.json').write_text(json.dumps({'providers':providers}))
        log=stack.enter_context((home/'host.log').open('w'))
        proc=subprocess.Popen(cmd+['web','--gateway','--no-open','--addr',f'127.0.0.1:{web}'],env=env,cwd=home,stdout=log,stderr=log,start_new_session=True)
        def stop():
            if proc.poll() is None:
                os.killpg(proc.pid,signal.SIGTERM)
                try:proc.wait(timeout=6)
                except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait()
        stack.callback(stop)
        for i in range(100):
            try:
                with urlopen(f'http://127.0.0.1:{gateway}/v1/magpie/route-events/snapshot',timeout=.2):break
            except OSError:time.sleep(.1)
        # Use the host tool protocol, using the isolated resident gateway.
        def tool(name,*args):
            out=subprocess.check_output(cmd+['tool',package.name+'_'+name,*args],env=env,cwd=home,timeout=22)
            return json.loads(out)
        target=['--vendor','test-a','--id','gpt-6.3-astra']
        payload=['--changes',json.dumps({'vendor':'test-a','id':target[-1],'fields':{'requestTier':'Ultrafast'}})]
        v=tool('models_list',*target)
        assert len(v['models'])==1 and v['fields']['requestTier']['scope']=='hook'
        assert tool('templates_list')['templates']
        assert tool('visibility_list','--agent','codex')['agent']=='codex'
        pre=tool('models_preview',*payload)
        assert pre['changes'][0]['after']['requestTier']=='Ultrafast'
        changed=tool('models_apply','--revision',pre['revision'],*payload)
        assert tool('models_list',*target)['models'][0]['overrides']['requestTier']=='Ultrafast'
        assert tool('models_apply','--revision',pre['revision'],*payload)['error']=='configuration_changed'
        tool('models_undo','--revision',changed['revision'])
        assert not tool('models_list',*target)['models'][0]['overrides'].get('requestTier')
        print('CLI list, preview, apply, stale guard and undo PASS')
        fixture={'tiers':origin+'/tiers','folder':str(folder),'url':f'http://127.0.0.1:{web}/?k={key}','gateway':f'http://127.0.0.1:{gateway}','engine':engine,'package':str(package),'port':control,'kind':archive.suffix[1:],'release':origin+'/release-control' if block else None}
        try:
            subprocess.run(['node',str(Path(__file__).with_suffix('.cjs'))],env={**os.environ,'KCS_FIXTURE':json.dumps(fixture)},check=True,timeout=450)
            print('PASS',engine,archive.name,len(counts),'synthetic upstream requests')
        except Exception:
            for line in (home/'host.log').read_text().splitlines()[-22:]:
                if 'plugin' in line.lower() and key not in line: print(line[:200])
            raise

if __name__=='__main__':run(Path(sys.argv[1]).resolve(),sys.argv[2])
