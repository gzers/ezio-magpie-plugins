import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const source=path.resolve(process.argv[2]);
const load=name=>import(pathToFileURL(path.join(source,'configuration',name+'.mjs')));
const {createConfiguration}=await load('data');const {createToolController}=await load('tools');const {browserConfig}=await load('browser');
const dir=mkdtempSync(path.join(os.tmpdir(),'vane-synthetic-catalog-'));
try {
 const storage=createConfiguration(dir),tool=createToolController({storage,directory:dir,gateway:new URL('http://127.0.0.1:1')});const call=(name,args)=>tool[name].execute(args,{});
 const profile='synthetic-sky';
 const artwork=(version,theme,n)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><title>${version}-${theme}</title><g fill="${theme==='dark'?'#dce6ff':'#657e99'}">`+Array.from({length:n},(_,i)=>`<circle cx="${(i*31+version)%800}" cy="${(i*17+version)%600}" r="${i%5+1}" opacity="0.${i%7+2}"/>`).join('')+'</g></svg>';
 const fixtureCases=[{versions:0,active:'default'},{versions:1,active:profile},{versions:8,active:profile},{versions:24,active:profile}];let actual=0;
 for(const fixture of fixtureCases){
  for(let revision=actual+1;revision<=fixture.versions;revision++) {const svg=artwork(revision,'dark',1100),lightSvg=artwork(revision,'light',1100);const entry=await call('appearance_save',{id:profile,base_revision:revision-1,patch:{name:'Synthetic sky',effect:{name:'sky.svg',svg,lightSvg}}});assert.equal(entry.result.revision,revision);actual=revision;}
  if(fixture.active===profile)await call('appearance_activate',{id:profile,revision:1,scope:'standalone'});
  for(const scope of ['standalone','embedded']){
   let reads=0,bytes=0;const counted={...storage,blob(digest){const b=storage.blob(digest);reads++;bytes+=b.length;return b;}};
   const config=browserConfig(counted,scope);const total=Buffer.byteLength(JSON.stringify(config));const active=config.appearance.versions.filter(v=>v.id===config.appearance.active);
   assert.equal(config.appearance.versions.length,actual);
   const visibleBytes=active.reduce((n,v)=>n+Buffer.byteLength(v.effect?.svg||'')+Buffer.byteLength(v.effect?.lightSvg||''),0);
   console.log(JSON.stringify({scope,revisions:actual,active:config.appearance.active,appearanceResourceReads:reads,allAppearanceBytes:bytes,activeAppearanceBytes:visibleBytes,totalJSONBytes:total}));
  }
 }
}finally{rmSync(dir,{recursive:true,force:true});}
