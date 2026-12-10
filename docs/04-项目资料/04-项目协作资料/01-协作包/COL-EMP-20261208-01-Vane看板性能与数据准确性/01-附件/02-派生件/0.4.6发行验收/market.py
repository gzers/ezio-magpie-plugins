from pathlib import Path
from contextlib import ExitStack
import hashlib, json, os, secrets, shutil, signal, socket, subprocess, sys, tempfile, time
from urllib.request import urlopen
root,lab=map(Path,sys.argv[1:3]); out=lab/'release';manifest=json.loads((lab/'payload.json').read_bytes());assert json.loads((out/'npm.json').read_bytes())['version']=='0.4.6'
with tempfile.TemporaryDirectory(prefix='vane-market-',dir='/private/tmp') as workspace:
    tmp=Path(workspace);env={k:str(tmp/k) for k in ('HOME','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME','XDG_STATE_HOME','TMPDIR')}
    for val in env.values():Path(val).mkdir()
    with ExitStack() as stack:
        sockets=[stack.enter_context(socket.socket()) for _ in range(2)]
        for sock in sockets:sock.bind(('127.0.0.1',0))
        web,gw=[s.getsockname()[1] for s in sockets]
    origin=f'http://127.0.0.1:{web}';key=secrets.token_hex(20);bun=shutil.copy2(os.environ['VANE_BUN'],tmp/'bun');env.update(PATH=f'{tmp}:/usr/bin:/bin',MAGPIE_NO_ACCOUNTS='1',MAGPIE_BUN=bun,MAGPIE_WEB_KEY=key,MAGPIE_ADDR=f'127.0.0.1:{gw}')
    # Fetch the public catalog and registry. Reserve access to the user's Vane listener.
    policy='(version 1)(allow default)(deny file-write*)(allow file-write* (subpath "'+workspace+'") (literal "/dev/null"))(deny file-read* (subpath "/Users"))(deny network-bind (local tcp "*:43691"))(deny network-outbound (remote tcp "localhost:43691"))'
    magpie='/Applications/magpie.app/Contents/MacOS/magpie';cmd=['/usr/bin/sandbox-exec','-p',policy,magpie];check=subprocess.run([*cmd,'version'],env=env,cwd=tmp,check=True,capture_output=True,text=True);print(check.stdout.strip(),flush=True)
    subprocess.run([*cmd,'plugin','registry','https://registry.npmjs.org'],env=env,cwd=tmp,check=True,stdout=subprocess.DEVNULL)
    proc=subprocess.Popen([*cmd,'web','--gateway','--no-open','--addr',f'127.0.0.1:{web}'],env=env,cwd=tmp,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True)
    try:
        for i in range(120):
            if proc.poll() is not None:raise RuntimeError('isolated Magpie stopped during startup')
            try:
                with urlopen(f'http://127.0.0.1:{gw}/v1/magpie/route-events/snapshot',timeout=1) as response:
                    assert json.load(response)['active']==0
                    break
            except OSError:time.sleep(.25)
        else:raise RuntimeError('isolated Magpie did not become ready')
        subprocess.run(['node',out/'market.cjs'],env={**os.environ,'TEST_HOST_ORIGIN':origin,'TEST_HOST_KEY':key},check=True,timeout=230)
        candidates=[]
        for pack in tmp.rglob('package.json'):
            try:meta=json.loads(pack.read_bytes())
            except ValueError:continue
            if meta.get('name')=='magpie-vane' and meta.get('version')=='0.4.6':candidates.append(pack.parent)
        for folder in candidates:
            actual={str(file.relative_to(folder)):hashlib.sha256(file.read_bytes()).hexdigest() for file in folder.rglob('*') if file.is_file()}
            if actual==manifest['payload']:break
        else:raise RuntimeError('could not match the installed files against the 133 public package files')
        print('市场安装的 133 个文件全部匹配正式包。',flush=True)
        # hosted.py copies the verified installation and offsets its local service and gateway ports.
        subprocess.run([sys.executable,lab/'product/plugins/page-vane/tests/hosted.py'],env={**os.environ,'VANE_PACKAGE':str(folder),'VANE_VERIFY_INSTALL_ICONS':'1'},check=True,timeout=180)
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid,signal.SIGTERM)
            try:proc.wait(8)
            except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait()
