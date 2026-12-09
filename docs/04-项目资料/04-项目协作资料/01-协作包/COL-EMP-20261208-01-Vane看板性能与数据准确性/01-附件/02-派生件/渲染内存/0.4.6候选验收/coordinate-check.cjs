'use strict';
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const [reference,candidate]=process.argv.slice(2);
function load(dir){return vm.runInNewContext(readFileSync(path.join(dir,'page/topology/ports.js'),'utf8')+'\n({ paintPort,paintBranch,turningCurve,nodePresence })');}
const base=load(reference), changed=load(candidate);
function makeEdge(index){
 const style=()=>({setProperty(k,v){this[k]=v;}});
 const shapes={}; const wire={setAttribute(k,v){shapes[k]=v;}};
 return {id:String(index),card:{style:style()},light:{style:style()},driftingParts:[{style:style()},{style:style()}],frequency:1.08+index%4*.13,amplitude:5+index*.1,phase:2.4*index,depth:14,order:index,port:{x:0,y:0},hub:{x:417.3,y:533.5},x:151.25+index*63.5,y:245.75+index*102,centerOffset:index<3?-24.25:23.75,entry:index<3,offset:{x:0,y:0},arrival:{x:260,y:-300},relayoutAt:300,relayoutX:11,relayoutY:-9,controls:new Float64Array(14),wire,shapes,connected:true,gatewayOnly:true,partners:[]};
}
const number=/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
let samples=0,maxDelta=0;
for(let i=0;i<6;i++){
 const a=makeEdge(i),b=makeEdge(i); b.light.style.translate=`${b.x+b.centerOffset}px ${b.y}px`;
 for(const [e,m] of [[a,base],[b,changed]])m.nodePresence.set(e.card,{from:0,to:1,start:Math.floor(i*87),duration:1050});
 for(let f=0;f<3600;f++){
   const ms=f*1000/120,t=ms/1000;
   base.paintPort(a,t,ms,true);changed.paintPort(b,t,ms,true);base.paintBranch(a,t);changed.paintBranch(b,t);
   assert.deepEqual([a.port.x,a.port.y,a.offset.x,a.offset.y,a.traffic,a.shapes.d],[b.port.x,b.port.y,b.offset.x,b.offset.y,b.traffic,b.shapes.d]);
   const pos=e=>{const origin=(e.light.style.translate||'0 0').match(number).map(Number),delta=e.light.style.transform.match(number).map(Number);return origin.map((v,k)=>v+delta[k]);};
   const from=pos(a),to=pos(b);maxDelta=Math.max(maxDelta,...to.map((v,k)=>Math.abs(v-from[k])));
   assert.equal(a.driftingParts[0].style.transform,b.driftingParts[0].style.transform);samples++;
 }
}
assert(maxDelta<1e-10);console.log(JSON.stringify({samples,maxLightCoordinateDelta:maxDelta,matchingEndpoints:true,matchingDisplacement:true,matchingCurves:true}));
