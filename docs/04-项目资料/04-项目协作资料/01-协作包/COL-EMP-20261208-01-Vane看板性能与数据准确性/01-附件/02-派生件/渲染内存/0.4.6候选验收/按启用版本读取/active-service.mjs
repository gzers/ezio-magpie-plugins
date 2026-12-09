import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [source,kind]=process.argv.slice(2);
const load=name=>import(pathToFileURL(path.join(source,'configuration',name+'.mjs')));
const {createConfiguration}=await load('data');const {settingsEndpoint}=await load('browser');const {createToolController}=await load('tools');
const directory=mkdtempSync(path.join(tmpdir(),'vane-generation-read-'));const reports=[];
try {
 const store=createConfiguration(directory);const tools=createToolController({storage:store,directory,gateway:new URL('http://127.0.0.1:1')});
 async function get(scope,known,board=false){
  const url=new URL('http://127.0.0.1/api/config');url.searchParams.set('scope',scope);if(known!==undefined)url.searchParams.set('knownGeneration',known);
  if(board)url.searchParams.set('view','board');let blobs=0;const storage={...store,blob(digest){blobs++;return store.blob(digest)}};
  const response=await settingsEndpoint({key:'api/config',req:new Request(url),url,headers:{},storage});const b=await response.text();return {code:response.status,bytes:Buffer.byteLength(b),blobs,body:b?JSON.parse(b):null};
 }
 for(let i=0;i<24;i++){const art=`<svg xmlns="http://www.w3.org/2000/svg"><title>${i}</title><g>`+'<circle cx="3" cy="4" r="2" fill="#abc"/>'.repeat(1200)+'</g></svg>';await tools.appearance_save.execute({id:'library',base_revision:i,patch:{name:'Synthetic library',effect:{name:'image.svg',svg:art,lightSvg:art.replaceAll('#abc','#def')}}},{});}
 await tools.appearance_activate.execute({id:'library',revision:2,scope:'standalone'},{});
 for(const scope of ['embedded','standalone']){
  const full=await get(scope);assert.equal(full.body.appearance.versions.length,24);assert.equal(full.body.appearance.active,scope==='embedded'?'default':'library:2');const board=await get(scope,undefined,true);const expectedVersions=full.body.appearance.versions.filter(v=>v.id===full.body.appearance.active);
  assert.deepEqual(board.body,{...full.body,appearance:{...full.body.appearance,versions:expectedVersions}});assert.equal(board.blobs,scope==='embedded'?0:2);
  const unchanged=await get(scope,full.body.generation,true);
  if(kind==='candidate'){assert.deepEqual(unchanged,{code:204,bytes:0,blobs:0,body:null})}else assert.deepEqual(unchanged,full);
  for(const gen of [-1,full.body.generation+100,'','bad'])assert.deepEqual(await get(scope,gen),full);
  await tools.settings_update.execute({scope,patch:{window:'all'}},{});const changed=await get(scope,full.body.generation);assert.equal(changed.code,200);assert.deepEqual(changed,await get(scope));assert.equal(changed.body.options.window,'all');assert.equal(changed.body.appearance.versions.length,24);
  reports.push({kind,scope,revisions:24,fullBytes:full.bytes,fullReads:full.blobs,boardBytes:board.bytes,boardReads:board.blobs,boardRevisions:expectedVersions.length,unchangedBytes:unchanged.bytes,resourceReadsUnchanged:unchanged.blobs,completeAfterModification:true,malformedAndStaleRequestsVerified:true});
 }
 console.log(JSON.stringify(reports));
}finally{rmSync(directory,{recursive:true,force:true})}
