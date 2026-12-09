"""Serial functional regression. Each command has its own exit code and output."""
from pathlib import Path
import json,subprocess,os,sys,time
lab=Path(sys.argv[1]).resolve();root=Path.cwd();source=Path(sys.argv[2]).resolve();tests=root/'plugins/page-vane/tests';out=lab/'regressions';out.mkdir(exist_ok=True);ref=lab/'released-045/vane'
def cmd(name,argv,env=None,timeout=360):
 start=time.time();log=out/f'{name}.log';code=None
 try:
  with log.open('w') as f:
   r=subprocess.run(list(map(str,argv)),env={**os.environ,**(env or {})},stdout=f,stderr=subprocess.STDOUT,timeout=timeout);code=r.returncode
 except subprocess.TimeoutExpired:code='timeout'
 row={'name':name,'exit':code,'seconds':round(time.time()-start,2)};print(json.dumps(row),flush=True)
# Source passed to tests using the standard fixture unless a test needs its own configured host.
for file in ['board','render-layers','model-readings','appearance-lifecycle','options','display-response','route-detail']:
 cmd(file,['node',source/'tests'/(file+'.cjs')]);
cmd('render-pixels',['node',source/'tests/render-pixels.cjs',ref]);
for engine in ['chromium','webkit']:
 (out/engine).mkdir(exist_ok=True)
 cmd('native-'+engine,['/usr/bin/python3',tests/'hosted.py'],{'VANE_HOST_CASE':'dual-page','VANE_COMPARE_OUT':str(out/engine),'VANE_HOST_ENGINE':engine,'VANE_PACKAGE':str(lab/'product/dist/vane-0.4.6.zip')});
for ext in ['zip','tgz']:
 name='vane' if ext=='zip' else 'magpie-vane'; artifact=lab/'product/dist'/f'{name}-0.4.6.{ext}'
 cmd('install-'+ext,['/usr/bin/python3',tests/'hosted.py'],{'VANE_PACKAGE':str(artifact)});
 for engine in ['chromium','webkit']:
  cmd(f'upgrade-{ext}-{engine}',['/usr/bin/python3',tests/'release-upgrade.py',root/'dist/vane-0.4.5'/f'{name}-0.4.5.{ext}',artifact,engine]);
