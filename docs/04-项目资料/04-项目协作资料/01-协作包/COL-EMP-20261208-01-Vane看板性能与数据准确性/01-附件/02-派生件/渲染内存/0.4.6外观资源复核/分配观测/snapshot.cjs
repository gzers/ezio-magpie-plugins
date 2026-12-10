'use strict';
const assert=require('node:assert/strict');
const {once}=require('node:events');
const keys=['blink_gc','blink_gc/main/allocated_objects','v8','v8/main/heap','malloc','malloc/allocated_objects','canvas','cc','cc/tile_memory','discardable','skia','skia/gpu_resources','gpu/transfer_cache','gpu/shared_images','shared_memory','iosurface','web_cache','web_cache/Image_resources'];
module.exports=async function snapshot(cdp,ids,stage,page){
  const alloc={renderer:{},gpu:{}};const totals={};const infos={};
  function collect({value}){for(const event of value){const role=event.pid===ids.renderer?'renderer':event.pid===ids.gpu?'gpu':null,d=event.args?.dumps;if(event.ph!=='v'||!d||!role)continue;
    if(d.process_totals)totals[role]=d.process_totals;
    for(const [key,item] of Object.entries(d.allocators||{})){if(keys.includes(key)||key.startsWith('web_cache/')&&key.split('/').length===2){alloc[role][key]=item.attrs;}}
  }}
  cdp.on('Tracing.dataCollected',collect);try{
    await cdp.send('Tracing.start',{transferMode:'ReportEvents',traceConfig:{excludedCategories:['*'],includedCategories:['disabled-by-default-memory-infra'],memoryDumpConfig:{triggers:[]}}});
    try{infos.dump=await cdp.send('Tracing.requestMemoryDump',{levelOfDetail:'detailed',deterministic:false});assert(infos.dump.success);}finally{const end=once(cdp,'Tracing.tracingComplete',{signal:AbortSignal.timeout(20000)});await Promise.all([end,cdp.send('Tracing.end')]);}
  }finally{cdp.off('Tracing.dataCollected',collect);}
  assert(alloc.renderer.blink_gc && Object.keys(alloc.gpu).length>0);infos.dom=await page.evaluate(()=>({elements:document.querySelectorAll('*').length,canvases:document.querySelectorAll('canvas').length,imageSrcs:document.querySelectorAll('img[src]').length,previews:document.querySelectorAll('[data-look-grid] canvas,.look-play,.vane-look-sample img[src]').length,look:document.querySelector('[data-look-list]').value,theme:state.theme}));return {stage,alloc,totals,...infos};
};
