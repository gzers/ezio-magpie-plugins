"""Replay both views for remaining effects using the same packaged bits after the exclusive captures."""
from pathlib import Path
import json,os,subprocess,sys,time
lab=Path(sys.argv[1]);dest=lab/'results';tested=lab/'active';summary=[]
# The CLI is a one-shot worker. Exit only after its browsers, fixture and sampler have completed cleanup.
driver=tested/'tests/soak.cjs';code=driver.read_text();old="main().finally(() => nativeRSS?.close()).catch(error => { console.error(error); process.exitCode = 1; });";assert old in code
code=code.replace("return { browser, board, render, processes, errors, scope };", "return { browser, page, board, render, processes, errors, scope };");code=code.replace("await Promise.all(clients.map(client => client.browser.close()))", "await Promise.all(clients.map(async client => { await client.page.close(); await client.browser.close(); }))");code=code.replace(old,"main().finally(() => nativeRSS?.close()).then(() => process.stdout.write('', () => process.exit(0)), error => { console.error(error); process.exitCode=1; });");code=code.replace('async function residentMemory(ids) {', 'async function residentMemory(ids) { return {}; /*').replace('\nfunction energy(ids) {','\n*/ }\nfunction energy(ids) {');code=code.replace('try { await stopSampler?.(); }', "console.error('entered cleanup'); try { await stopSampler?.(); }").replace('finally { fixture.stop(); }', "finally { fixture.stop(); console.error('fixture stopped'); }");driver.write_text(code)
for effect in ['default','builtin-reflection','builtin-wave','builtin-halo','builtin-stars','fixture-static','fixture-managed','fixture-independent','fixture-filter']:
 log=dest/(effect+'.jsonl');env={**os.environ,'VANE_SOAK_CHANNEL':'msedge','VANE_SOAK_DPR':'2','VANE_SOAK_INTERVAL':'2','VANE_SOAK_APPEARANCE':effect};
 with log.open('x') as out,(dest/(effect+'.err')).open('x') as err: proc=subprocess.run(['node',tested/'tests/soak.cjs',tested,'6'],stdout=out,stderr=err,env=env,timeout=150)
 rows=[json.loads(l) for l in log.read_text().splitlines()];record={'effect':effect,'exit':proc.returncode,'completed':bool(rows and rows[-1].get('completed'))};
 if record['completed']:
  record['archived']=rows[-1]['archived'];record['phases']={}
  for phase,n in [('idle',0),('busy',12),('recovery',0)]:
   stage=[r for r in rows if r.get('phase')==phase];assert stage and all(r['streams']==2 and all(s['active']==n and s['markers']==n and s['nodes']==6 and s['dpr']==2 for s in r['surfaces']) for r in stage)
   record['phases'][phase]=[{'name':s['scope'],'selected':s['selectedAppearance'],'mode':s['appearance'],'advanced':any(next(v for v in r['surfaces'] if v['scope']==s['scope'])['fieldAdvancing'] for r in stage)} for s in stage[-1]['surfaces']];assert all(x['advanced'] for x in record['phases'][phase])
 summary.append(record);(dest/'results.json').write_text(json.dumps(summary,indent=2)+'\n');print(effect,proc.returncode,flush=True)
assert all(r['exit']==0 and r['completed'] for r in summary)
