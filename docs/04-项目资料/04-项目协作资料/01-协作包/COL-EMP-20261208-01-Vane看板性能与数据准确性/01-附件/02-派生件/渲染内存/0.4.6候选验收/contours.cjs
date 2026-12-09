'use strict';
const path=require('node:path'),fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const lab=process.argv[2];
function read(dir){
 const ctx={Math:Object.create(Math),Path2D:class {constructor(){this.data=[];}moveTo(...a){this.data.push(...a);}quadraticCurveTo(...a){this.data.push(...a);}closePath(){}}};
 ctx.Math.random=()=>.419;
 const file=fs.readFileSync(path.join(lab,dir,'page/settings/tide-art.js'),'utf8');
 return vm.runInNewContext(file.slice(0,file.indexOf('  // The historical'))+'return contour;})(); vaneTide',ctx);
}
const a=read('base'),b=read('optical');let points=0;
for(let t=0;t<128;t++)for(const band of [-1,-.5,0,.5,1]) {
 const p=t*.2964;const text=a(p,band);assert.equal(b(p,band),text);
 const coords=text.match(/[-+]?[\d.]+/g).map(Number),vals=b(p,band,true).data;
 assert.equal(vals.length,coords.length);for(let j=0;j<vals.length;j++){assert(vals[j]===coords[j]);points++;}
}
console.log(JSON.stringify({identicalCoordinateValues:points}));
