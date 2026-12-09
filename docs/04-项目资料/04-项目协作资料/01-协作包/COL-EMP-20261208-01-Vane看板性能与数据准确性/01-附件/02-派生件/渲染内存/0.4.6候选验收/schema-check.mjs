import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const source=path.resolve(process.argv[2]);
const {createConfiguration}=await import(pathToFileURL(path.join(source,'configuration/data.mjs')));
const {createToolController}=await import(pathToFileURL(path.join(source,'configuration/tools.mjs')));
const dir=mkdtempSync(path.join(tmpdir(),'vane-schema-'));
try {
 const store=createConfiguration(dir), tools=createToolController({storage:store,directory:dir,gateway:new URL('http://127.0.0.1:1')});
 const help=await tools.appearance_schema.execute({},{});
 const read=name=>readFileSync(path.join(source,'page/settings',name),'utf8');
 assert.deepEqual(help.schema,JSON.parse(read('appearance.schema.json')));assert.deepEqual(help.template,JSON.parse(read('background-template.vane.json')));assert.equal(help.guide,read('background-authoring.md'));
 const t=help.template;const args={id:t.id,file:path.join(source,'page/settings/background-template.vane.json')};
 await tools.appearance_save.execute({...args,dry_run:true},{});assert.equal(store.read().generation,0);
 await tools.appearance_save.execute(args,{});assert.equal(store.read().generation,1);
 const version=await tools.appearance_get.execute({id:t.id},{});assert.equal(version.effect.svg,t.effect.svg);assert.equal(version.effect.lightSvg,t.effect.lightSvg);assert.deepEqual(version.effect.response,t.effect.response);
 console.log(JSON.stringify({schemaMatches:true,guideMatches:true,templateMatches:true,previewAndSave:true,imagesAndResponseRoundTrip:true}));
} finally {rmSync(dir,{recursive:true,force:true});}
