"""Exercise an unmodified release archive in Magpie on a loopback-only macOS profile."""
from contextlib import ExitStack
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import urlopen
import base64, hashlib, json, os, re, secrets, shutil, signal, socket, subprocess, sys, tempfile, threading, time, uuid


def run(archive, engine):
    with ExitStack() as stack:
        home = Path(stack.enter_context(tempfile.TemporaryDirectory(prefix='kcs-package-', dir='/private/tmp')))
        shutil.unpack_archive(archive,home)
        npm = archive.suffix == '.tgz'
        package = home/('package' if npm else 'kcs')
        info = json.loads((package/'package.json').read_text())
        assert info['name']=='magpie-kcs'
        control = info['magpie']['page']['service']['port']
        with ExitStack() as sockets:
            ports=[]
            for port in (control,0,0):
                s=sockets.enter_context(socket.socket());s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',port))
                if port==control: continue
                ports.append(s.getsockname()[1])
            web,gateway=ports
        seals={}
        counts=[]
        class Fixture(BaseHTTPRequestHandler):
            def log_message(self,*a): pass
            def reply(self,body,mime='application/json'):
                if not isinstance(body,bytes): body=json.dumps(body).encode()
                self.send_response(200);self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(body)));self.end_headers();self.wfile.write(body)
            def do_GET(self):
                if self.path.endswith('.tgz'):return self.reply(archive.read_bytes(),'application/octet-stream')
                if self.path.startswith('/magpie-kcs'):
                    version=info['version']
                    dist={'tarball':origin+'/magpie-kcs/-/magpie-kcs-'+version+'.tgz','integrity':'sha512-'+base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()}
                    return self.reply({'name':info['name'],'dist-tags':{'latest':version},'versions':{version:{**info,'dist':dist}}})
                self.reply({'object':'list','data':[{'id':'gpt-6.3-astra','object':'model'}]})
            def do_POST(self):
                raw=self.rfile.read(int(self.headers.get('content-length',0))).decode()
                counts.append(self.path)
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
        policy=(f'(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "{home}")(literal "/dev/null"))'
                '(deny file-read* (subpath "/Users"))(deny network*)(allow network* (local tcp "localhost:*") (remote tcp "localhost:*"))')
        cmd=['/usr/bin/sandbox-exec','-p',policy,'/Applications/Magpie.app/Contents/MacOS/magpie']
        def cli(*args):subprocess.run(cmd+list(args),env=env,cwd=home,check=True,timeout=30,stdout=subprocess.DEVNULL)
        if npm:cli('plugin','registry',origin)
        cli('plugin','add','npm:magpie-kcs' if npm else str(package))
        folder=Path(env['XDG_CONFIG_HOME'])/'magpie'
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
        fixture={'url':f'http://127.0.0.1:{web}/?k={key}','gateway':f'http://127.0.0.1:{gateway}','engine':engine,'package':str(package),'port':control,'kind':archive.suffix[1:]}
        try:
            subprocess.run(['node',str(Path(__file__).with_suffix('.cjs'))],env={**os.environ,'KCS_FIXTURE':json.dumps(fixture)},check=True,timeout=125)
            print('PASS',engine,archive.name,len(counts),'synthetic upstream requests')
        except Exception:
            for line in (home/'host.log').read_text().splitlines()[-22:]:
                if 'plugin' in line.lower() and key not in line: print(line[:200])
            raise

if __name__=='__main__':run(Path(sys.argv[1]).resolve(),sys.argv[2])
