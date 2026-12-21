'use strict'

// A single surface serves the board, the current gallery preview and the modal.
// Only the modal owns an animation loop. The board supplies its own clock.
function createVaneWorld(root, redraw) {
  const $=s=>root.querySelector(s), $$=s=>Array.from(root.querySelectorAll(s))
  const scene=$('.scene'),hit=$('.hit'),sky=$('.sky')
  let surface=$('.planet')
  const texture=new Image(),elevation=new Image(),grain=new Image()
  const {vs,fs,fsLite}=vaneWorldShaders
  let buildCrust,makeCore,makeRubble,plates,plateDirections,districts,effects
  let onDone=null,displayCamera=null,boardSample=null,frameDirty=true,viewScale=1,originX=.5,originY=.507
  let nextRender=0,hostRunning=false,preview=false,sceneRate=1
  const reduced=matchMedia('(prefers-reduced-motion: reduce)'),coarse=matchMedia('(pointer:coarse)')
  const {tau,degree,clamp,norm,interpolate,quat,mul,qx,qy,qz,rotation,transformed}=vaneWorldMath
  const initial=()=>({site:'',layer:'',aura:'auto',orb:mul(qx(-9*degree),qy(-21*degree)),zoom:1,pitch:0,datum:1,tilt:12,spin:true,period:300,angle:0,cx:0,cy:0,split:false})
  const duplicate=v=>({...v,orb:v.orb.slice()})
  const camera=()=>rotation(mul(qz(-view.tilt*degree),mul(view.orb,qy(view.angle))))
  const design={strength:100,light:106}
  let view=initial(),space=false,pan=false,paused=false,ready=false
  let mode='live',step=-1,routeTime=0,sceneTime=0,spinWait=0,activeMark=-1,flashTime=0,unfold=0,pick=null
  let frame=0,throttle=0,previous=0,W=1,H=1,rx=1,ry=1,dpr=1,cx=0,cy=0,size=1
  const axis=$('.axis'),poles=$$('.axis circle'),line=$('.axis line')
  const flare=document.createElement('div');flare.className='flare';flare.setAttribute('aria-hidden','true');surface.before(flare)
  let axisTimer=0
  function showAxis(){
    axis.hidden=false;axis.removeAttribute('hidden');clearTimeout(axisTimer)
    axisTimer=setTimeout(()=>{if(document.activeElement!==$('.obliquity input'))axis.setAttribute('hidden','')},1700);plotAxis()
  }
  function plotAxis(){
    if(!space||axis.hasAttribute('hidden'))return
    const m=camera(),v=[m[3],-m[4]*Math.cos(slant())-m[5]*Math.sin(slant())],r=Math.min(size*1.32,H*.454/Math.max(.05,Math.abs(v[1])),W*.465/Math.max(.05,Math.abs(v[0])))
    for(let i=0;i<2;i++){
      const sign=i===0?1:-1,a=cx+sign*v[0]*r,b=cy+sign*v[1]*r
      line.setAttribute('x'+(i+1),a);line.setAttribute('y'+(i+1),b);poles[i].setAttribute('cx',a);poles[i].setAttribute('cy',b)
    }
  }
  const pointerMap=new Map(),flowClock=[.46,.12,.22,.75],meter=[0,0,0,0]
  let gl,draw,mesh,core,debris,device='gl',painted=false,gpuSync=null
  let terrainData=null,detailLevel=0,detailTarget=0,baseOnly=false,currentGroup=0
  let geometryChanged=null,waitBuild=0,waitingFor=-1,pendingMesh=null,materialLevel=0
  const levelNames=['远景','中景','近景','地貌','微地形'],meshLevels=new Map(),lodBadge=$('.lod-label')
  const atlas=$('#vane-world-atlas'),choices=$$('[data-distance]'),spots=$$('.places [data-site]')
  const guide=vaneDomainAtlas(root,visit)
  let focusAxis=null,meshKey='',candidate=null,buildSerial=0,inspecting=false
  let atlasMode='',travel=null,lastPlan=0
  const adaptive=()=>detailTarget>=2&&!baseOnly
  function displayLevel(){
    const sameLevel=detailLevel===detailTarget&&currentGroup===Number(view.split),loaded=sameLevel&&waitingFor<0
    const name=(baseOnly&&detailLevel===0?'对照':levelNames[detailLevel])+' · LOD '+detailLevel+(sameLevel?'':' …')
    if(lodBadge.textContent!==name)lodBadge.textContent=name
    root.dataset.lod=String(detailLevel);root.dataset.mesh=String(mesh?.index.length/3||0)
    root.dataset.rims=String(mesh?.rims||0);root.dataset.processing=String(!loaded)
    root.dataset.subfaces=String(mesh?.subfaces||0);root.dataset.focus=focusAxis?focusAxis.map(x=>x.toFixed(3)).join(','):''
    for(const el of choices){const value=String(Math.abs(Number(el.dataset.distance)-view.zoom)<.015);if(el.getAttribute('aria-pressed')!==value)el.setAttribute('aria-pressed',value)}
    const action=baseOnly?'恢复自动':'锁定远景'
    if($('.compare').textContent!==action)$('.compare').textContent=action
    $('.compare').setAttribute('aria-pressed',String(baseOnly))
    $('.compare').setAttribute('aria-label',baseOnly?'恢复自动 LOD':'固定远景细节作对照')
    $('.detail-test').hidden=!space;refreshFlight()
    if($('.places')){
      $('.places').hidden=!space
      for(const el of spots)el.setAttribute('aria-pressed',String(atlasMode===el.dataset.site))
      root.dataset.site=atlasMode
      guide.show(space?atlasMode:'',travel?.to.layer??view.layer,inspecting)
      const q=$('.inspect');q.setAttribute('aria-pressed',String(inspecting));q.textContent=inspecting?'关闭细分图':'细分图'
      $('.read-mesh').hidden=!space||!inspecting
      $('.mesh-count').textContent='网格 '+((mesh?.index.length||0)/30000).toFixed(1)+' 万面'
      $('.mesh-extra').hidden=!mesh?.subfaces;$('.mesh-extra').textContent='局部新增 '+((mesh?.subfaces||0)/10000).toFixed(1)+' 万面'
    }
  }
  function chooseLevel(){
    if(baseOnly&&space)return 0
    const scale=view.zoom
    if(scale>=(detailTarget>=4?10.3:11.25))return 4
    if(scale>=(detailTarget>=3?5.1:5.65))return 3
    if(scale>=(detailTarget>=2?2.6:2.82))return 2
    if(scale>=(detailTarget>=1?1.35:1.5))return 1
    return 0
  }
  const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
  function focalPoint(){
    const mat=camera(),radius=Math.min(W*.318,H*.325)*viewScale*view.zoom*(1-.073*Number(view.split))
    const x=-view.cx*W*.86/radius,y=(view.cy+.007)*H*.86/(radius*Math.max(.55,Math.cos(slant())))
    const z=Math.sqrt(Math.max(.08,1-x*x-y*y))
    return norm([x*mat[0]+y*mat[1]+z*mat[2],x*mat[3]+y*mat[4]+z*mat[5],x*mat[6]+y*mat[7]+z*mat[8]])
  }
  const reuseRadius=[2,2,.23,.136,.072]
  function nearEnough(a,b,level){return level<2||a&&b&&dot3(a,b)>Math.cos(reuseRadius[level])}
  function changeTerrain(force=false){
    const target=chooseLevel(),group=Number(view.split),aim=target>=2?focalPoint():null
    detailTarget=target
    if(!terrainData){displayLevel();return}
    const kind=group*5+target
    if(!force&&waitingFor===kind&&nearEnough(candidate,aim,target)){displayLevel();return}
    if(!force&&waitingFor<0&&mesh&&currentGroup===group&&detailLevel===target&&nearEnough(focusAxis,aim,target)){displayLevel();return}
    if(waitBuild){clearTimeout(waitBuild);waitBuild=0}
    const serial=++buildSerial
    const key=String(kind)+(aim?'/'+aim.map(x=>Math.round(x*1000)).join('_'):'')
    waitingFor=kind;candidate=aim;pendingMesh=null
    const activate=(entry,id)=>{
      if(serial!==buildSerial)return
      waitingFor=-1;pendingMesh=null;candidate=null;focusAxis=entry.aim;meshKey=id
      if(entry.geo!==mesh){mesh=entry.geo;geometryChanged?.(mesh)}
      currentGroup=group;detailLevel=target
      if(force||!running()||baseOnly||!painted)materialLevel=target
      displayLevel();request()
    }
    const finish=(entry,id)=>{
      if(serial!==buildSerial)return
      waitBuild=0
      meshLevels.delete(id);meshLevels.set(id,entry)
      let bytes=0
      for(const g of meshLevels.values())bytes+=g.geo.bytes
      const limit=device==='gl'?56e6:18e6
      for(const [k,item] of meshLevels){
        if(meshLevels.size<=5&&bytes<=limit)break
        if(k===id||k===meshKey||k==='0')continue
        bytes-=item.geo.bytes;meshLevels.delete(k)
      }
      if(!force&&painted&&running()&&!baseOnly&&((target<detailLevel&&materialLevel>target+.001)||(!group&&unfold>.001))){
        pendingMesh=()=>activate(entry,id);displayLevel();request()
      }else activate(entry,id)
    }
    for(const [k,entry] of meshLevels){if(entry.kind===kind&&nearEnough(entry.aim,aim,target)){finish(entry,k);return}}
    const work=buildCrust(terrainData,target,group===1,aim)
    const build=()=>{
      if(serial!==buildSerial)return
      const until=performance.now()+4.2
      let part
      do{part=work.next()}while(!part.done&&(!mesh||performance.now()<until))
      if(part.done)finish({geo:part.value,aim,kind},key)
      else waitBuild=setTimeout(build,0)
    }
    if(mesh){waitBuild=setTimeout(build,force||group!==currentGroup?0:37);displayLevel()}
    else build()
  }
  function trackSurface(now){
    if(!adaptive()||travel||now-lastPlan<70)return
    lastPlan=now
    const a=waitingFor>=0?candidate:focusAxis
    if(!nearEnough(a,focalPoint(),detailTarget)&&(!pointerMap.size||waitingFor<0))changeTerrain()
  }
  function pixels(img){const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const g=c.getContext('2d',{willReadFrequently:true});g.drawImage(img,0,0);const d=g.getImageData(0,0,c.width,c.height);c.width=c.height=1;return d}
  function compileDevice(){
    const g=gl
    function shader(type,src){
      const sh=g.createShader(type);g.shaderSource(sh,src);g.compileShader(sh)
      if(!g.getShaderParameter(sh,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(sh))
      return sh
    }
    const program=g.createProgram()
    const simple=device==='lite'
    const source=simple?vs.replace('precision highp float;', '#define LIGHT_RENDER'+String.fromCharCode(10)+'    precision highp float;'):vs
    const fragment=(simple?fsLite:fs).replace('DISTRICT_COUNT',String(districts.length))
    for(const [type,code] of [[g.VERTEX_SHADER,source],[g.FRAGMENT_SHADER,fragment]]){
      const sh=shader(type,code);g.attachShader(program,sh);g.deleteShader(sh)
    }
    g.linkProgram(program);if(!g.getProgramParameter(program,g.LINK_STATUS))throw Error(g.getProgramInfoLog(program))
    g.useProgram(program)
    const ul={focusLevel:g.getUniformLocation(program,'focusLevel')}
    for(const id of ['pitch','rotation','scale','pan','centers','time','apart','viewport','gates','pending','phase','refused','glow','highlight','marked','land','noiseTex','maskUI','exposure','selectMode','rerouted'])ul[id]=g.getUniformLocation(program,id)
    const makeTexture=(img,channel,at,repeat)=>{
      const tex=g.createTexture();g.activeTexture(g.TEXTURE0+channel);g.bindTexture(g.TEXTURE_2D,tex)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,g.LINEAR)
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.REPEAT);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,repeat?g.REPEAT:g.CLAMP_TO_EDGE)
      g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL,g.NONE)
      g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);g.generateMipmap(g.TEXTURE_2D);g.uniform1i(at,channel)
      const af=device==='gl'&&g.getExtension('EXT_texture_filter_anisotropic');if(af)g.texParameterf(g.TEXTURE_2D,af.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,g.getParameter(af.MAX_TEXTURE_MAX_ANISOTROPY_EXT)))
    }
    makeTexture(texture,0,ul.land,false);makeTexture(grain,1,ul.noiseTex,true)
    if(!simple)makeTexture(elevation,2,g.getUniformLocation(program,'terrain'),false)
    g.uniform3fv(g.getUniformLocation(program,'districtInk[0]'),new Float32Array(districts.flatMap(city=>city.rgb)))
    g.uniform3fv(ul.centers,plateDirections);g.enable(g.DEPTH_TEST);g.depthFunc(g.LEQUAL);g.clearColor(0,0,0,0)
    function bind(obj){
      const vao=g.createVertexArray();g.bindVertexArray(vao);const buffer=g.createBuffer()
      g.bindBuffer(g.ARRAY_BUFFER,buffer);g.bufferData(g.ARRAY_BUFFER,obj.verts,g.STATIC_DRAW)
      ;[[3,0],[2,12],[4,20],[1,36]].forEach(([count,offset],idx)=>{g.enableVertexAttribArray(idx);g.vertexAttribPointer(idx,count,g.FLOAT,false,40,offset)})
      const upgrade=obj.delta?g.createBuffer():null
      if(upgrade){g.bindBuffer(g.ARRAY_BUFFER,upgrade);g.bufferData(g.ARRAY_BUFFER,obj.delta,g.STATIC_DRAW);g.enableVertexAttribArray(4);g.vertexAttribPointer(4,2,g.FLOAT,false,8,0)}
      const ib=g.createBuffer();g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,ib);g.bufferData(g.ELEMENT_ARRAY_BUFFER,obj.index,g.STATIC_DRAW)
      const count=obj.index.length,format=obj.index.BYTES_PER_ELEMENT===2?g.UNSIGNED_SHORT:g.UNSIGNED_INT
      const issue=()=>{g.bindVertexArray(vao);g.drawElements(g.TRIANGLES,count,format,0)}
      let edgeBuffer=null,edgeCount=0
      issue.wire=()=>{
        g.bindVertexArray(vao)
        if(!edgeBuffer){
          edgeBuffer=g.createBuffer()
          const e=obj.index,edges=new e.constructor(e.length*2)
          for(let j=0;j<e.length;j+=3){const a=e[j],b=e[j+1],c=e[j+2],r=j*2;edges[r]=a;edges[r+1]=b;edges[r+2]=b;edges[r+3]=c;edges[r+4]=c;edges[r+5]=a}
          g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,edgeBuffer);g.bufferData(g.ELEMENT_ARRAY_BUFFER,edges,g.STATIC_DRAW);edgeCount=edges.length
        }else g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,edgeBuffer)
        g.drawElements(g.LINES,edgeCount,format,0);g.bindBuffer(g.ELEMENT_ARRAY_BUFFER,ib)
      }
      issue.free=()=>{if(edgeBuffer)g.deleteBuffer(edgeBuffer);g.deleteVertexArray(vao);g.deleteBuffer(ib);g.deleteBuffer(buffer);if(upgrade)g.deleteBuffer(upgrade)}
      return issue
    }
    const shapes=[bind(mesh),bind(core),bind(debris)]
    effects.init(g,shader)
    geometryChanged=obj=>{const previous=shapes[0];shapes[0]=bind(obj);previous.free()}
    function render(){g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);for(const fn of shapes)fn()}
    draw=()=>{
      g.viewport(0,0,surface.width,surface.height)
      g.uniform2f(ul.viewport,surface.width,surface.height)
      g.uniformMatrix3fv(ul.rotation,false,camera());g.uniform2f(ul.scale,rx,ry);g.uniform2f(ul.pan,2*cx/W-1,1-2*cy/H)
      g.uniform3f(ul.pitch,Math.cos(slant()),Math.sin(slant()),view.datum)
      g.uniform1f(ul.time,sceneTime);g.uniform1f(ul.apart,unfold);g.uniform1f(ul.maskUI,space||preview?0:1)
      g.uniform1f(ul.exposure,design.light/100);g.uniform1f(ul.glow,design.strength/100)
      g.uniform1f(ul.rerouted,rerouted?1:0)
      g.uniform1f(ul.focusLevel,materialLevel)
      g.uniform4fv(ul.gates,meter);g.uniform4fv(ul.phase,flowClock);g.uniform4fv(ul.pending,waitMask);g.uniform4fv(ul.refused,errorMask)
      if(pick){
        g.uniform1f(ul.selectMode,1);render();const p=new Uint8Array(4)
        g.readPixels(clamp(Math.floor(pick[0]*surface.width/W),0,surface.width-1),clamp(Math.floor((H-pick[1])*surface.height/H),0,surface.height-1),1,1,g.RGBA,g.UNSIGNED_BYTE,p)
        handlePick(p[0]-1)
      }
      g.uniform1f(ul.marked,activeMark);g.uniform1f(ul.highlight,flashTime);g.uniform1f(ul.selectMode,0)
      if(inspecting&&space){
        g.enable(g.POLYGON_OFFSET_FILL);g.polygonOffset(1.,1.);render();g.disable(g.POLYGON_OFFSET_FILL)
        g.enable(g.BLEND);g.blendFuncSeparate(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA,g.ZERO,g.ONE);g.depthMask(false)
        g.uniform1f(ul.selectMode,-1);shapes[0].wire();g.depthMask(true);g.disable(g.BLEND)
      }else render()
      effects.submit(program)
      if(simple){gpuSync=g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE,0);g.flush()}
    }
  }
  // The two physical conduits aggregate active attempts. Multiple replies and
  // an additional failed/queued attempt can light the same lane independently.
  const stream=[0,0,0,0],waitMask=[0,0,0,0],errorMask=[0,0,0,0]
  const rates=[0,0,0,0],signalNames=['主通道','备用通道']
  const flightSteps=[0,1.5,3.1,4.45,5.65,7.15,10.9,13.5]
  const phaseLabel=['主线等待','主线 429','改投备用线','备用线等待','备用线双路回传','单路回传','传输结束']
  const phaseKey=['wait','429','send','wait-new','merged','last','done']
  let finale=false,rerouted=false,waiting=-1
  const idle={stream:[0,0,0,0],rates:[0,0,0,0],wait:[0,0,0,0],error:[0,0,0,0],names:['空闲','空闲'],phase:'idle'}
  function liveSignal(sample){
    sample ||= idle
    for(let i=0;i<4;i++){
      stream[i]=sample.stream[i];waitMask[i]=sample.wait[i];errorMask[i]=sample.error[i]
      rates[i]=sample.rates[i]
    }
    signalNames[0]=sample.names[0];signalNames[1]=sample.names[1]
    // Live retries already occupy the blue lane. The scripted example alone
    // needs to recolor a crossing from the first client to the second provider.
    rerouted=false;waiting=waitMask.findIndex(Boolean)
    if(root.dataset.phase!==sample.phase)root.dataset.phase=sample.phase
  }
  function updateRequest(){
    step=0
    while(step<6&&routeTime>=flightSteps[step+1])step++
    finale=step===6
    const redirected=step===4||step===5,other=step<=4
    stream.splice(0,4,redirected?.92:0,other?.64:0,0,redirected?.94:other?.64:0)
    waitMask.splice(0,4,0,0,+(step===0),+(step===2||step===3))
    errorMask.splice(0,4,0,0,+(step===1),0)
    rates.splice(0,4,74,31,0,redirected?74:31)
    waiting=waitMask.findIndex(Boolean);rerouted=redirected
    if(!running())meter.splice(0,4,...stream)
    root.dataset.phase=phaseKey[step];refreshFlight()
  }
  function refreshFlight(){
    const replay=mode==='change',btn=$('.play-on-world'),read=$('.mini-stage')
    const manual=reduced.matches||!hostRunning
    $('.flight').hidden=!space||baseOnly||!!travel
    const label=replay?finale?'再播一次':manual?'下一步':paused?'继续':'暂停':'改道演示'
    if(btn.textContent!==label)btn.textContent=label
    btn.parentNode.setAttribute('aria-label',replay?label+'改道演示':'模拟 429 改道')
    const text=replay?phaseLabel[step]:''
    if(read.textContent!==text)read.textContent=text
    read.hidden=!replay;$('.leave-demo').hidden=!replay
    $('.play-symbol').setAttribute('d',replay&&!paused&&!finale&&!manual?'M5 3v10m6-10v10':'M4 3l8 5-8 5Z')
  }
  $('.preview-429').addEventListener('click',()=>{
    if(mode!=='change'||finale){
      mode='change';paused=false;routeTime=0;flowClock.splice(0,4,.53,.13,.12,.68)
      if(atlasMode==='relay')visit('relay')
    }else if(reduced.matches||!hostRunning){routeTime=flightSteps[step+1]}
    else paused=!paused
    previous=0;updateRequest();request()
  })
  function followBoard(){
    paused=false;mode='live';step=-1;finale=false;liveSignal(boardSample)
    meter.splice(0,4,...stream);refreshFlight()
  }
  $('.leave-demo').addEventListener('click',()=>{followBoard();request()})
  function handlePick(id){
    const target=vaneWorldDistricts[id-53]
    pick=null
    if(target&&!inspecting&&!baseOnly&&!view.split&&target.id!==atlasMode){visit(target.id);return}
    reveal(id)
    if(target)effects.focus(target.no)
  }
  function reveal(id){
    activeMark=id>=0&&id<53+vaneWorldDistricts.length?id:-1;flashTime=activeMark<0?0:1
    $('.selected').hidden=activeMark<0||!space
    if(activeMark>=0){
      const site=vaneWorldDistricts[activeMark-53]
      const label=site?site.name+' · '+site.landmark:activeMark===51?'主线路 · '+(mode==='change'?'演示主线':signalNames[0]):activeMark===52?'备用线路 · '+(mode==='change'?'演示备用线':signalNames[1]):activeMark===50?'地表中继站':activeMark===49?'悬浮碎岩':activeMark===48?'外壳下方 · 发光内层':(activeMark>=24?'断崖岩壁':view.split?'分离地表':'地表')+' · 区域 '+String(activeMark%24+1).padStart(2,'0')
      $('.selected').textContent=label;$('.quiet').textContent=label
    }
  }
  function running(){return hostRunning&&!reduced.matches&&!paused}
  function updateMode(){
    root.dataset.pan=pan?'yes':'no'
    $('.split').textContent=view.split?'恢复地表':'分离演示'
    $('.split').setAttribute('aria-pressed',String(view.split));$('.pan').setAttribute('aria-pressed',String(pan))
    $('.spin').checked=view.spin;showSpin(performance.now())
    for(const el of $$('[data-aura]')){
      el.setAttribute('aria-pressed',String(view.aura===el.dataset.aura))
      el.disabled=view.split||baseOnly||inspecting
    }
    root.dataset.aura=view.aura
    $('.obliquity input').value=view.tilt;$('.obliquity output').textContent=view.tilt+'°';$('.tilt-info').textContent='轴倾角 '+view.tilt+'°'
    $('.pitch input').value=Math.round(view.pitch);$('.pitch input').disabled=view.zoom<=1.75
    $('.pitch output').textContent=Math.round(slant()/degree)+'°';$('.pitch').hidden=!space||view.zoom<1.8
    $('.period select').value=String(view.period);syncVaneSelects(root)
    const zoom=Math.round(view.zoom*100)+'%'
    $('.zoom-value').textContent=zoom
    $('[data-zoom="-1"]').disabled=view.zoom<=.501;$('[data-zoom="1"]').disabled=view.zoom>=15.999
    $('.hint').textContent=coarse.matches?(pan?'单指平移 · 双指缩放':'单指旋转 · 双指缩放平移 · 点选地貌'):(pan?'拖动平移 · 滚轮缩放':W<520?'拖动旋转 · 滚轮缩放 · 点选地貌':'拖动旋转 · 滚轮缩放 · Shift 拖动平移 · 点选地貌')
    root.dataset.zoom=String(Math.round(view.zoom*100));root.dataset.tilt=String(view.tilt)
    changeTerrain()
  }
  function keepInFrame(){
    const r=Math.min(W*.318,H*.325)*viewScale*view.zoom*(1.-.073*unfold)
    const h=Math.max(.42,.88*r/W-.09),v=Math.max(.41,.84*r/H-.10)
    view.cx=clamp(view.cx,-h,h);view.cy=clamp(view.cy,-v,v)
    cx=W*(originX+view.cx);cy=H*(originY+view.cy);size=r;rx=2*r/W;ry=2*r/H
    if(!space)return
    const x=Math.round(cx-.74*r),y=Math.round(cy-.799*r)
    if(flare.offsetX!==x||flare.offsetY!==y||flare.radius!==Math.round(r)){
      flare.offsetX=x;flare.offsetY=y;flare.radius=Math.round(r);flare.style.left=x+'px';flare.style.top=y+'px';flare.style.setProperty('--r',Math.round(r*1.22)+'px')
    }
    plotAxis()
  }
  function resetCamera(){
    cancelTravel();inspecting=false
    const {period,spin,aura}=view
    view={...initial(),period,spin,aura};pan=false;baseOnly=false;spinWait=performance.now()+1100;reveal(-1);keepInFrame();updateMode();request()
    $('.quiet').textContent='已恢复默认视角和缩放'
  }
  const sites={glacier:[526,194,10,42,1.04],rift:[592,301,8,32,.946],relay:[619,275,14,53,1.01]}
  const resolveSite=name=>vaneWorldDistricts.find(d=>d.id===name||String(d.no)===name||String(d.no).padStart(2,'0')===name)
  function slant(){return degree*view.pitch*clamp((view.zoom-1.75)/3.25)}
  const crossQ=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]
  function cancelTravel(){
    if(atlasMode){atlasMode='';view.layer='';displayLevel()}
    if(travel){travel=null;updateMode()}
  }
  function visit(name,layer=''){
    const city=resolveSite(name)
    if(city)name=city.id
    const point=city?districts[city.no-1]:null
    const s=city?[city.u,city.v,city.zoom,city.pitch,point.r+city.lift*.001]:sites[name]
    if(!s)return
    let [u,v,z,p,r]=s
    const to=duplicate(view),from=duplicate(view)
    if(name==='manhattan'&&layer){
      const [x,y,h,pitch,zoom]=guide.layers[layer].pose
      const q=norm(point.point(x,y,h))
      u=512+Math.atan2(q[0],q[2])*512/Math.PI;v=256-Math.asin(q[1])*512/Math.PI
      z=zoom;p=pitch;r=point.r+h*.001
    }
    to.layer=layer
    from.orb=mul(from.orb,qy(from.angle));from.angle=0
    Object.assign(to,{orb:mul(qx((.5-v/512)*Math.PI),qy((.5-u/1024)*tau)),angle:0,zoom:z,cx:0,cy:0,pitch:p,datum:r,split:false})
    if(crossQ(from.orb,to.orb)<0)to.orb=to.orb.map(x=>-x)
    atlasMode=name;pan=false;baseOnly=false;pick=null;reveal(-1);unfold=0;pointerMap.clear()
    view=duplicate(from);view.split=false;spinWait=0
    travel={from,to,start:performance.now(),duration:running()?740:0}
    updateMode();advance(travel.start);request()
  }
  function advance(now){
    if(!travel)return
    const {from,to,start,duration}=travel
    const t=duration?clamp((now-start)/duration):1,s=t*t*(3-2*t)
    view.orb=norm(from.orb.map((x,j)=>interpolate(x,to.orb[j],s)))
    for(const k of ['pitch','datum','cx','cy'])view[k]=interpolate(from[k],to[k],s)
    const valley=1-.34*4*s*(1-s)*clamp(11*(1-crossQ(from.orb,to.orb)))
    view.zoom=clamp(Math.exp(interpolate(Math.log(from.zoom),Math.log(to.zoom),s))*valley,.5,16)
    if(t===1){
      view=to;travel=null;spinWait=now+1100;keepInFrame();updateMode()
      $('.quiet').textContent='已定位到'+(resolveSite(atlasMode)?.name||spots.find(el=>el.dataset.site===atlasMode)?.textContent)
    }else{
      keepInFrame();$('.zoom-value').textContent=Math.round(view.zoom*100)+'%'
      $('.pitch input').value=Math.round(view.pitch);$('.pitch output').textContent=Math.round(slant()/degree)+'°'
      if(chooseLevel()!==detailTarget)changeTerrain()
    }
  }
  spots.forEach(el=>el.addEventListener('click',()=>visit(el.dataset.site)))
  $('.pitch input').addEventListener('input',e=>{cancelTravel();view.pitch=Number(e.target.value);spinWait=performance.now()+1100;updateMode();request()})
  $('.inspect').addEventListener('click',()=>{inspecting=!inspecting;updateMode();request()})
  for(const el of $$('[data-aura]'))el.addEventListener('click',()=>{
    view.aura=el.dataset.aura
    if(travel)travel.to.aura=view.aura
    $('.quiet').textContent={auto:'地标光效随请求变化',ambient:'保持地标自身的节奏',off:'地标光效已关闭'}[view.aura]
    updateMode();request()
  })
  hit.addEventListener('dblclick',e=>{e.preventDefault();cancelTravel();pick=null;reveal(-1);const q=local(e);zoomAt(view.zoom>15.98?.5:2,q.x,q.y)})
  function rotationDelta(dx,dy){
    cancelTravel()
    const length=Math.hypot(dx,dy);if(length<1e-6)return
    const d=quat([-dy/length,dx/length,0],length)
    const t=view.tilt*degree
    view.orb=mul(qz(t),mul(d,mul(qz(-t),view.orb)))
    spinWait=performance.now()+1100;request()
  }
  function zoomAt(mult,x=W*.5,y=H*.507){
    cancelTravel()
    const target=clamp(view.zoom*mult,.5,16),ratio=target/view.zoom
    view.cx+=(x-cx)*(1-ratio)/W;view.cy+=(y-cy)*(1-ratio)/H;view.zoom=target
    spinWait=performance.now()+1100;keepInFrame();updateMode();request()
  }
  function turn(direction){
    const [x,y]=({left:[-1,0],right:[1,0],up:[0,1],down:[0,-1]})[direction]
    const n=.235/Math.max(1,view.zoom*.33);rotationDelta(x*n,y*n);changeTerrain()
  }
  $('.switch').addEventListener('click',()=>finish(true))
  $('.cancel').addEventListener('click',()=>finish(false))
  root.addEventListener('cancel',e=>{e.preventDefault();finish(false)})
  $('.home').addEventListener('click',resetCamera)
  choices.forEach(el=>el.addEventListener('click',()=>{zoomAt(Number(el.dataset.distance)/view.zoom);spinWait=performance.now()+1100}))
  $('.compare').addEventListener('click',()=>{if(travel)cancelTravel();baseOnly=!baseOnly;spinWait=performance.now()+1100;changeTerrain(true);updateMode();request()})
  $('.pan').addEventListener('click',()=>{pan=!pan;updateMode()})
  $('.spin').addEventListener('change',e=>{if(travel)cancelTravel();view.spin=e.target.checked;spinWait=0;updateMode();request()})
  $('.split').addEventListener('click',()=>{cancelTravel();view.split=!view.split;reveal(-1);updateMode();request()})
  $('.obliquity input').addEventListener('input',e=>{if(travel)cancelTravel();view.tilt=Number(e.target.value);updateMode();showAxis();request()})
  $('.obliquity input').addEventListener('pointerdown',showAxis)
  $('.obliquity input').addEventListener('focus',showAxis)
  $('.obliquity input').addEventListener('blur',()=>{clearTimeout(axisTimer);axis.setAttribute('hidden','')})
  $('.period select').addEventListener('change',e=>{if(travel)cancelTravel();view.period=Number(e.target.value);spinWait=0;updateMode();request()})
  $$('[data-rot]').forEach(el=>el.addEventListener('click',()=>turn(el.dataset.rot)))
  $$('[data-zoom]').forEach(el=>el.addEventListener('click',()=>{zoomAt(1.25**Number(el.dataset.zoom))}))
  root.addEventListener('keydown',e=>{
    if(root.querySelector(':popover-open')){e.stopPropagation();return}
    if(!space||e.defaultPrevented||e.altKey||e.metaKey||e.ctrlKey)return
    if(e.target!==document.body&&!root.contains(e.target))return
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(false);return}
    if(e.target.matches?.('input,select'))return
    const dir={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down'}[e.key]
    if(dir)turn(dir)
    else if(e.key==='+'||e.key==='=')zoomAt(1.25)
    else if(e.key==='-'||e.key==='_')zoomAt(.8)
    else if(e.key==='0'||e.key==='Home')resetCamera()
    else return
    e.preventDefault()
  })
  hit.addEventListener('wheel',e=>{
    if(!space)return;e.preventDefault()
    const b=scene.getBoundingClientRect()
    const delta=e.deltaY*(e.deltaMode===1?15:e.deltaMode===2?H:1)
    zoomAt(Math.exp(-clamp(delta*(e.ctrlKey?.008:.00165),-.64,.64)),e.clientX-b.left,e.clientY-b.top)
  },{passive:false})
  hit.addEventListener('contextmenu',e=>e.preventDefault())
  function local(e){const r=scene.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
  function pair(){const [a,b]=pointerMap.values();return {x:(a.x+b.x)*.5,y:(a.y+b.y)*.5,r:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}}
  hit.addEventListener('pointerdown',e=>{
    if(!space||pointerMap.size>=2)return
    if(travel)cancelTravel()
    const pt=local(e);pointerMap.set(e.pointerId,{...pt,ox:pt.x,oy:pt.y,moved:false,pan:pan||e.shiftKey||e.button===1||e.button===2})
    if(pointerMap.size===2)for(const k of pointerMap.values())k.moved=true
    hit.setPointerCapture(e.pointerId);request()
  })
  hit.addEventListener('pointermove',e=>{
    const p=pointerMap.get(e.pointerId);if(!p)return
    const q=local(e),double=pointerMap.size===2,before=double?pair():null
    const dx=q.x-p.x,dy=q.y-p.y
    if(Math.hypot(q.x-p.ox,q.y-p.oy)>3)p.moved=true
    p.x=q.x;p.y=q.y
    if(p.moved)cancelTravel()
    if(double){const after=pair();zoomAt(after.r/before.r,before.x,before.y);view.cx+=(after.x-before.x)/W;view.cy+=(after.y-before.y)/H}
    else if(p.pan){view.cx+=dx/W;view.cy+=dy/H}
    else if(p.moved){const r=Math.max(size*.91,62);rotationDelta(dx/r,-dy/r)}
    keepInFrame();request()
  })
  function endPointer(e){
    const p=pointerMap.get(e.pointerId);if(!p)return
    pointerMap.delete(e.pointerId)
    if(e.type==='pointerup'&&!p.moved&&!p.pan)pick=[p.x,p.y]
    if(!pointerMap.size){spinWait=performance.now()+1100;changeTerrain()}
    request()
  }
  for(const key of ['pointerup','pointercancel','lostpointercapture'])hit.addEventListener(key,endPointer)
  hit.addEventListener('click',e=>{if(e.detail===0){pick=[cx,cy-.18*size];request()}})
  function stop(){clearTimeout(throttle);throttle=0;if(frame)cancelAnimationFrame(frame);frame=0;previous=0}
  function boot(){
    const input=pixels(elevation),ground=pixels(texture),noise=pixels(grain)
    const test=document.createElement('canvas');test.width=test.height=1
    const accelerated=test.getContext('webgl2',{failIfMajorPerformanceCaveat:true})
    const testGL=accelerated||test.getContext('webgl2'),rd=testGL?.getExtension('WEBGL_debug_renderer_info')
    const renderer=rd?testGL.getParameter(rd.UNMASKED_RENDERER_WEBGL):''
    const software=/swiftshader|software rasterizer|llvmpipe/i.test(renderer)
    const lite=!accelerated||software
    if(testGL)testGL.getExtension('WEBGL_lose_context')?.loseContext()
    if(lite)device='lite'
    gl=software?null:surface.getContext('webgl2',{alpha:true,preserveDrawingBuffer:true,antialias:!lite,depth:true,stencil:false,powerPreference:'low-power',premultipliedAlpha:false})
    if(!gl)device='cpu'
    terrainData=input
    const terrain=createVaneWorldGeometry(device,ground,noise)
    ;({buildCrust,makeCore,makeRubble,plates,plateDirections}=terrain)
    root.dataset.device=device
    changeTerrain(true);materialLevel=detailLevel
    districts=terrain.districts
    effects=createVanePhenomena(districts)
    core=makeCore();debris=makeRubble()
    if(gl)compileDevice();else fallback(ground,noise)
    ready=true;request()
  }
  function release(){
    stop();clearTimeout(waitBuild);clearTimeout(axisTimer);++buildSerial
    ready=painted=false;frameDirty=true;waitBuild=0;waitingFor=-1
    meshLevels.clear();meshKey='';lastPaint=0;previousPhase=null
    buildCrust=makeCore=makeRubble=plates=plateDirections=districts=effects=null
    draw=mesh=core=debris=terrainData=geometryChanged=pendingMesh=gpuSync=null
    boardSample=displayCamera=null
    for(const image of [texture,elevation,grain,sky])image.removeAttribute('src')
    // Drop the old context without accumulating listeners on the shared dialog.
    const old=surface
    surface=old.cloneNode(false);old.replaceWith(surface)
    old.width=old.height=surface.width=surface.height=0
    gl?.getExtension('WEBGL_lose_context')?.loseContext();gl=null
    delete root.dataset.device
  }
  function fallback(albedo,noiseMap){
    device='cpu'
    const g=surface.getContext('2d',{alpha:true})
    effects.init(null)
    const nw=noiseMap.width,noiseData=noiseMap.data,tw=albedo.width,th=albedo.height,rgb=albedo.data
    const alloys=districts.map(({rgb})=>{
      const steel=[39,55,69]
      return [steel,[199,214,215],[218,141,68],rgb.map(c=>c*138),steel,steel,steel,[255,133,28],
        [17,18,24],[45,56,59],[32,119,57]]
    })
    const parts=[mesh,core,debris].map(obj=>({...obj,view:new Float32Array(obj.verts.length)}))
    geometryChanged=obj=>{parts[0]={...obj,view:new Float32Array(obj.verts.length)}}
    let image,depth,which,pix,width,height
    const displace=new Float32Array(72)
    function mineral(s,t,c){
      const x=Math.floor(s),y=Math.floor(t),a=s-x,b=t-y
      const ix=(x%nw+nw)%nw,iy=(y%nw+nw)%nw
      const j=(ix+iy*nw)*4+c,dx=ix===nw-1?4-nw*4:4,dy=iy===nw-1?(1-nw)*nw*4:nw*4
      return interpolate(interpolate(noiseData[j],noiseData[j+dx],a),interpolate(noiseData[j+dy],noiseData[j+dx+dy],a),b)/255
    }
    function drawSoft(){
      const moving=!!travel||pointerMap.size>0||Math.abs(Number(view.split)-unfold)>.01
      const live=!baseOnly&&!paused&&(view.spin||running()&&(effects.animating||mode==='change'&&!finale||(!space||view.zoom>2.8)&&(stream.some(v=>v>0)||waiting>=0)))
      const cap=moving?376:live&&!inspecting?540:680
      const ratio=Math.min(1.25,cap/W,Math.sqrt((moving?94000:live&&!inspecting?182000:315000)/(W*H)))
      const sw=Math.max(1,Math.round(W*ratio)),sh=Math.max(1,Math.round(H*ratio))
      if(surface.width!==sw||surface.height!==sh){surface.width=sw;surface.height=sh}
      if(!image||width!==surface.width||height!==surface.height){
        width=surface.width;height=surface.height;image=g.createImageData(width,height);pix=image.data
        depth=new Float32Array(width*height);which=new Uint8Array(width*height)
      }
      pix.fill(0);depth.fill(-4);which.fill(0)
      const ca=Math.cos(slant()),sa=Math.sin(slant())
      const mat=camera(),zoom=size*width/W,ox=cx*width/W,oy=cy*height/H
      const visible=space?1:.79,k=design.light*.01*visible,close=clamp((materialLevel-1.1)*.59),deepDetail=clamp(materialLevel-3)
      for(let i=0;i<24;i++){
        const p=plates[i],q=transformed(mat,...p)
        const frac=unfold*(.258+.069*Math.sin(i*3.81+1.3))
        for(let c=0;c<3;c++)displace[i*3+c]=q[c]*frac
      }
      for(const part of parts){
        const {verts:v,index:list,view:p}=part
        const vertexLength=v.length,indexLength=list.length
        if(!indexLength)continue
        const reduce3=clamp(3-materialLevel),reduce4=clamp(4-materialLevel),reduce1=clamp(1-materialLevel),reduce2=clamp(2-materialLevel)
        for(let i=0;i<vertexLength;i+=10){
          const id=v[i+5],j=id*3,kind=v[i+8]
          const fade=part.delta&&kind<=1?part.delta[i/5]*reduce3+part.delta[i/5+1]*reduce4:0
          const offset=kind===4?1-(v[i+9]+.006)*reduce2:kind===0?1-fade+v[i+7]*reduce1+v[i+9]*reduce2:1-fade
          const x=v[i]*offset,y=v[i+1]*offset,z=v[i+2]*offset
          const X=x*mat[0]+y*mat[3]+z*mat[6]+(kind<2||kind===4||kind>=7?displace[j]:0)
          const Y=x*mat[1]+y*mat[4]+z*mat[7]+(kind<2||kind===4||kind>=7?displace[j+1]:0)
          const Z=x*mat[2]+y*mat[5]+z*mat[8]+(kind<2||kind===4||kind>=7?displace[j+2]:0)
          const top=Y*ca+(Z-view.datum)*sa,deep=(Z-view.datum)*ca-Y*sa+view.datum
          const lens=zoom/(1-deep*.155),sx=ox+lens*X,sy=oy-lens*top
          p[i]=sx;p[i+1]=sy;p[i+2]=deep;p[i+3]=v[i+3]*tw;p[i+4]=v[i+4]*th
          p[i+5]=X;p[i+6]=Y;p[i+7]=Z
          p[i+9]=16|(sx<0?1:sx>=width?2:0)|(sy<0?4:sy>=height?8:0)
        }
        // Transform everything once, then light vertices only for visible triangles.
        function shade(i){
          const X=p[i+5],Y=p[i+6],Z=p[i+7],id=v[i+5],kind=v[i+8]
          p[i+9]=0
          if(kind>=7){
            const rgb=districts[kind-7].rgb,finish=v[i+6],h=v[i+7]
            const lamp=finish===4?1.28:finish===5?.53*h:finish===6?.31:0
            const color=alloys[kind-7][finish],mark=activeMark===46+kind?61*flashTime:0
            p[i+5]=finish===7?1:.31
            for(let j=0;j<3;j++)p[i+6+j]=(color[j]+255*lamp*rgb[j]+mark)*k
            return
          }
          const r=Math.sqrt(X*X+Y*Y),len=Math.sqrt(r*r+Z*Z)||1
          const d=clamp((-.618*X+.778*Y+.17*Z)/len+.18)
          const edge=Math.exp(-Math.abs(v[i+6])*60),facing=clamp(1-(Z*ca-Y*sa)/len)
          const port=(X>0?2:0)+(Y<0?1:0),phase=port<2?r*.92:1-r*.92
          const h=phase-flowClock[port],strength=clamp((.75*Math.abs(X)+.56*Math.abs(Y))/(r+.0001))
          const pulse=meter[port]?1.32*Math.exp(-((h-Math.round(h))**2)*111):0
          const signal=meter[port]*strength*strength*(.35+pulse)*design.strength*.01
          let face=(.085+.98*d),white=.4*edge,scatter=facing*facing*facing*facing*(.12+d*.81),fire=0
          if(kind===0&&(Z*ca-Y*sa)/len<.05){face=.045;white=.015;scatter=0;fire=.024}
          else if(kind===1){face=.036+.086*d;white=.17+.58*Math.exp(-v[i+7]*19);scatter=0;fire=v[i+7]*.19}
          else if(kind===2){face=.055;white=.26;scatter=0;fire=.66}
          else if(kind===3){face=.139+.34*d;white=.03;scatter=0}
          else if(kind===4){face=.1;white=.24+v[i+7]*.67;scatter=0;fire=.39*v[i+7]}
          const pulseTint=signal*white,gas=fire?fire*(.54+.43*Math.sin(v[i+3]*23.4+v[i+4]*14.3+sceneTime*.19)):0
          const standby=waitMask[port]*strength*strength*strength*strength*white*clamp((r-.5)*2),miss=errorMask[port]*white
          const mark=activeMark===(kind>=2?46+kind:24*kind+id)?flashTime*(kind===2?.37:1):0
          p[i+5]=face*k;p[i+6]=(scatter*.40+gas*.22+.21*pulseTint+standby*.73+miss+.14*mark)*k*255
          p[i+7]=(scatter*.83+gas*.54+(port%2?.57:1)*pulseTint+standby*.5+miss*.32+(kind===0?.15:.014)*edge+.34*mark)*k*255
          if(kind===4){p[i+6]+=190*v[i+6]*v[i+7];p[i+7]+=83*v[i+6]*v[i+7]}
          p[i+8]=(scatter+gas*.26+(port%2?1:.69)*pulseTint+standby+.08*miss+(kind===0?.13:.018)*edge+.19*mark)*k*255
          if(kind>4){
            const channel=kind-3,f=1-v[i+3]-flowClock[channel],flow=Math.exp(-((f-Math.round(f))**2)*473)
            const echo=f+.47,second=meter[channel]>.9?.78*Math.exp(-((echo-Math.round(echo))**2)*525):0
            const lit=(.12+.88*clamp(v[i+6])),gain=meter[channel]*lit*(.61+(flow+second)*1.72)
            const fail=errorMask[channel]*(.33+.72*Number((v[i+3]*13)%1>.41))
            p[i+5]=0;p[i+6]=k*(29+31*gain+lit*(245*fail+167*waitMask[channel])+88*mark)
            p[i+7]=k*(32+(channel===2?232:147)*gain+lit*(63*fail+85*waitMask[channel])+146*mark)
            p[i+8]=k*(34+(channel===2?181:243)*gain+lit*233*waitMask[channel]+118*mark)
          }
        }
        for(let h=0;h<indexLength;h+=3){
          const a=list[h]*10,b=list[h+1]*10,c=list[h+2]*10
          if(p[a+9]&p[b+9]&p[c+9]&15)continue
          const ax=p[a],ay=p[a+1],bx=p[b],by=p[b+1],cx=p[c],cy=p[c+1]
          const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),right=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)))
          const top=Math.max(0,Math.ceil(Math.min(ay,by,cy))),bottom=Math.min(height-1,Math.floor(Math.max(ay,by,cy)))
          if(bottom<top||right<left)continue
          const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay)
          if(Math.abs(det)<.001)continue
          if(p[a+9])shade(a);if(p[b+9])shade(b);if(p[c+9])shade(c)
          const inv=1/det,kind=v[a+8],id=kind<2?v[a+5]+1+kind*24:47+kind
          const Ux=(cy-ay)*inv,Uy=(ax-cx)*inv,Vx=(ay-by)*inv,Vy=(bx-ax)*inv
          let faceLight=0
          if(kind===1||kind===3||kind===4||kind>=7){
            const dz1=p[b+2]-p[a+2],dz2=p[c+2]-p[a+2]
            const nx=-zoom*(dz1*Ux+dz2*Vx),ny=zoom*(dz1*Uy+dz2*Vy)
            faceLight=clamp(.08+(-.69*nx+.71*(ny*ca-sa)+.13*(ca+ny*sa))/Math.sqrt(1+nx*nx+ny*ny))
          }
          for(let y=top;y<=bottom;y++){
            let u=(left-ax)*Ux+(y-ay)*Uy,w=(left-ax)*Vx+(y-ay)*Vy
            for(let x=left;x<=right;x++,u+=Ux,w+=Vx){
              const t=1-u-w;if(t<-.0001||u<-.0001||w<-.0001)continue
              const pos=x+y*width,z=p[a+2]*t+p[b+2]*u+p[c+2]*w
              if(depth[pos]>=z)continue
              depth[pos]=z;which[pos]=id
              const tu=p[a+3]*t+p[b+3]*u+p[c+3]*w,tv=p[a+4]*t+p[b+4]*u+p[c+4]*w
              const s=tu|0,r=tv|0,o=pos*4
              const lit=p[a+5]*t+p[b+5]*u+p[c+5]*w
              let red=p[a+6]*t+p[b+6]*u+p[c+6]*w,green=p[a+7]*t+p[b+7]*u+p[c+7]*w,blue=p[a+8]*t+p[b+8]*u+p[c+8]*w
              if(kind===0){
                const j=4*((s%tw)+Math.min(th-1,r)*tw),dx=s===tw-1?4-4*tw:4,dy=r>=th-1?0:tw*4
                let light=lit
                if(close){
                  const q=tu-s,f=tv-r,A=light*(1-q)*(1-f),B=light*q*(1-f),C=light*(1-q)*f,D=light*q*f
                  const grain=1+close*(.58*(mineral(tu*3.1,tv*2.7,1)-.47)+.39*(mineral(tu*9.5,tv*9,2)-.47))
                  red+=grain*(A*rgb[j]+B*rgb[j+dx]+C*rgb[j+dy]+D*rgb[j+dx+dy])
                  green+=grain*(A*rgb[j+1]+B*rgb[j+dx+1]+C*rgb[j+dy+1]+D*rgb[j+dx+dy+1])
                  blue+=grain*(A*rgb[j+2]+B*rgb[j+dx+2]+C*rgb[j+dy+2]+D*rgb[j+dx+dy+2])
                }else{red+=light*rgb[j];green+=light*rgb[j+1];blue+=light*rgb[j+2]}
              }else if(kind===1){
                const h=v[a+7]*t+v[b+7]*u+v[c+7]*w,rock=mineral(tu*2.7-tv*4.2,h*436,1)
                const band=(h*23+rock*.53+mineral(tu*.51,tv*.42,2)*1.24)%1
                const grey=k*(.34+rock)*(.65+.62*band)*(1-.70*h)*(26+90*lit+56*faceLight)
                red+=grey;green+=grey*.93+10*h;blue+=grey*.84+5*h
              }else if(kind===2){
                const cloud=mineral(tu*.91+sceneTime*.47,tv*.98-sceneTime*.41,2),base=mineral(tu*2.6+9*cloud,tv*2.8,0)
                const grain=close?mineral(tu*8.3,tv*7.8,1):.44
                const ridge=deepDetail*clamp(1-44*Math.abs(.71*base+.32*grain-.49))
                const shade=.068+.81*cloud+.45*base+close*(.74*(grain-.5)+.31*(base-.5))
                const fire=k*(clamp((base+.52*cloud-.71)*3.3)*(31+59*grain)+ridge*33)
                red=red*shade+fire+7;green=green*shade*.89+.39*fire+9;blue=blue*shade+.32*fire+8
              }else if(kind===3){
                const stone=mineral(tu*1.68,tv*.12,1),grey=(.61+.87*stone)*(23*k+41*lit+82*faceLight*k)
                red+=grey;green+=grey*.88;blue+=grey*.77
              }else if(kind>=7){
                const finish=v[a+6],shade=finish===4||finish===7?1:lit+.92*faceLight
                const glass=finish===5&&((tv/th*11)%1<.49||tu/tw*3%1<.22)?.49:1
                red*=shade*glass;green*=shade*glass;blue*=shade*glass
              }else if(kind===4){
                const y=v[a+7]*t+v[b+7]*u+v[c+7]*w,windows=.19+.81*Number((y*11)%1>.57)
                const metal=(16+32*faceLight)*k
                red=metal+windows*red;green=metal+6+windows*green;blue=metal+10+windows*blue
              }
              pix[o]=red;pix[o+1]=green;pix[o+2]=blue
              if(space&&inspecting&&kind!==2&&kind!==3){
                const size=Math.sqrt(Math.abs(det)),line=clamp(.55-.84*Math.min(u,t,w)*size)
                pix[o]=interpolate(pix[o],kind===1?244:60,line);pix[o+1]=interpolate(pix[o+1],kind===1?168:250,line);pix[o+2]=interpolate(pix[o+2],kind===1?81:215,line)
              }
              pix[o+3]=255
            }
          }
        }
      }
      if(pick){
        const k=clamp(Math.floor(pick[0]*width/W),0,width-1)+clamp(Math.floor(pick[1]*height/H),0,height-1)*width
        handlePick(which[k]-1)
      }
      effects.software(image,depth)
      g.putImageData(image,0,0)
    }
    draw=drawSoft
  }
  function showSpin(now){
    const held=travel||pointerMap.size||now<spinWait
    const label=!view.spin?'自转关闭':reduced.matches?'减少动态':!hostRunning?'动效暂停':held?'自转暂缓':'自转中'
    if($('.spin-status').textContent!==label)$('.spin-status').textContent=label
  }
  function request(){
    frameDirty=true
    if(!ready||document.hidden)return
    if(!space){redraw();return}
    if(throttle){clearTimeout(throttle);throttle=0}
    if(!frame&&pageVisible())frame=requestAnimationFrame(tick)
  }
  function canDraw(){
    if(!gpuSync||!gl)return true
    if(gl.clientWaitSync(gpuSync,0,0)===gl.TIMEOUT_EXPIRED)return false
    gl.deleteSync(gpuSync);gpuSync=null
    return true
  }
  function rotate(dt,now){
    if(!view.spin||travel||pointerMap.size||now<spinWait||!hostRunning||reduced.matches)return
    view.angle=(view.angle+dt*tau/view.period)%tau
    // Partly track a selected city while the planet continues turning. A free
    // drag or wheel gesture releases the tracking turn immediately.
    if(space&&view.zoom>=5&&vaneWorldDistricts.some(c=>c.id===atlasMode)){
      const follow=mode==='change'&&!finale?.9:.76
      view.orb=mul(view.orb,qy(-dt*tau/view.period*follow))
    }
  }
  function renderSurface(now,dt,speed=sceneRate){
    const spread=Number(view.split&&!!currentGroup)
    unfold+=(spread-unfold)*(running()&&!baseOnly?1-Math.exp(-dt/.115):1)
    if(Math.abs(spread-unfold)<.002)unfold=spread
    if(flashTime>0){flashTime=Math.max(0,flashTime-dt*.42);if(!flashTime)reveal(-1)}
    for(let i=0;i<4;i++){
      const ratio=rates[i]?clamp(rates[i]/52,.45,2):2/3
      const response=mode==='live'&&!preview?backgroundMotion.speedWeight:.5
      const rate=Math.min(1.5,speed*(1+response*(ratio-1)))
      meter[i]+=(stream[i]-meter[i])*(running()&&!baseOnly?1-Math.exp(-dt/.225):1)
      if(!stream[i]&&meter[i]<.005)meter[i]=0
      if(stream[i])flowClock[i]=(flowClock[i]+dt*.57*rate)%1
    }
    const goal=Math.min(detailLevel,detailTarget)
    materialLevel=running()&&!baseOnly&&painted?materialLevel+clamp(goal-materialLevel,-dt*5.7,dt*5.7):goal
    if(Math.abs(goal-materialLevel)<.001)materialLevel=goal
    if(pendingMesh&&(!running()||baseOnly||materialLevel<=detailTarget+.001&&(view.split||unfold===0)))pendingMesh()
    keepInFrame();trackSurface(now)
    const sample=mode==='live'&&!preview?boardSample:null
    const phase=preview?'preview':mode==='live'?sample?.phase||'idle':phaseKey[step]
    effects.update({W,H,cx,cy,size,datum:view.datum,zoom:view.zoom,camera:camera(),pitch:slant(),
      board:!space,site:space?atlasMode:view.site,aura:view.aura,layer:view.layer,phase,
      hidden:view.split||unfold>.01||inspecting||baseOnly,active:running(),fast:device!=='gl',
      waiting:waitMask.some(Boolean),reply:stream.some(Boolean),retry:['reroute','send','wait-new','merged'].includes(phase),
      cadence:clamp(1+((Math.max(...rates)||52)/52-1)*backgroundMotion.speedWeight,.68,1.45),
    },dt*speed)
    draw();painted=true;frameDirty=false
  }
  function tick(now){
    frame=0
    if(!space||!ready||!pageVisible()||document.hidden)return
    if(!canDraw()){throttle=setTimeout(request,24);return}
    const delta=previous?clamp((now-previous)*.001,0,.24):0,dt=running()?delta:0
    previous=now;sceneTime+=dt*sceneRate
    if(travel)advance(now)
    if(mode==='change'&&!finale){
      routeTime+=dt
      if(routeTime>=flightSteps[step+1])updateRequest()
    }else if(mode==='live')liveSignal(boardSample)
    rotate(delta*sceneRate,now);showSpin(now);renderSurface(now,dt)
    const spinning=view.spin&&hostRunning&&!reduced.matches
    const animate=running()&&(effects.animating||mode==='change'&&!finale||stream.some(Boolean)||waiting>=0||flashTime||unfold!==Number(view.split)||meter.some((v,i)=>Math.abs(v-stream[i])>.006))
    const transition=travel||materialLevel!==Math.min(detailLevel,detailTarget)||pendingMesh||unfold!==Number(view.split)
    if(transition||spinning||animate){
      const fps=device==='gl'?(transition?48:animate?24:18):device==='lite'?12:10
      const gap=pointerMap.size?0:Math.max(1,1000/fps-(performance.now()-now)-4)
      throttle=setTimeout(()=>{throttle=0;request()},gap)
    }else previous=0
  }
  function resize(w,h,density){
    W=w;H=h;dpr=density
    if(device==='cpu')return
    const width=Math.max(1,Math.round(W*dpr)),height=Math.max(1,Math.round(H*dpr))
    if(surface.width!==width||surface.height!==height){surface.width=width;surface.height=height;frameDirty=true}
  }
  function layout(){
    if(!space)return
    const b=scene.getBoundingClientRect();if(b.width<1||b.height<1)return
    const ratio=device==='gl'?Math.min(2,devicePixelRatio||1,1840/Math.max(b.width,b.height)):Math.min(1.25,728/b.width)
    resize(b.width,b.height,ratio);keepInFrame();updateMode();request()
  }
  function open(source,commit,{draft=false,speed=1,site=''}={}){
    if(space)return
    onDone=commit;space=true;preview=false;previous=0;displayCamera=null
    view=duplicate(source);atlasMode=view.site||'';unfold=Number(view.split)
    originX=.5;originY=.507;viewScale=1;spinWait=0;sceneRate=speed;hostRunning=routeClockRuns()
    root.dataset.screen='space';$('.switch').textContent=draft?'应用视角':'用作背景'
    for(const el of [$('.orientation'),$('.world-inspector'),$('.cancel'),$('.turn'),hit])el.hidden=false
    followBoard();root.showModal();layout();hit.focus({preventScroll:true})
    if(site==='atlas')atlas.showPopover()
    else if(site)visit(site)
  }
  function finish(apply){
    if(!space)return
    const next=duplicate(travel?.to||view);next.site=atlasMode
    const done=onDone
    space=false;travel=null;onDone=null;atlasMode='';pointerMap.clear();pick=null
    baseOnly=false;pan=false;inspecting=false;spinWait=0;stop();reveal(-1)
    clearTimeout(axisTimer);axis.setAttribute('hidden','');followBoard()
    if(atlas.matches(':popover-open'))atlas.hidePopover()
    root.close();root.dataset.screen='board';frameDirty=true
    done?.(apply?next:null);redraw()
  }
  new ResizeObserver(layout).observe(scene)
  document.addEventListener('visibilitychange',()=>{visible();if(!document.hidden&&!space)request()})
  reduced.addEventListener('change',()=>{hostRunning=routeClockRuns();stop();if(space)updateMode();request()})
  function visible(){
    stop();nextRender=0;lastPaint=0;previousPhase=null
    if(space&&pageVisible()&&!document.hidden){hostRunning=routeClockRuns();updateMode();request()}
  }
  let lastPaint=0,previousPhase=null
  function feed(signal){
    if(signal!==boardSample)frameDirty=true
    boardSample=signal
    if(space&&mode==='live'&&frameDirty&&!frame&&!throttle)request()
  }
  function paint(ctx,w,h,options){
    if(!ready||space||!w||!h)return false
    const {camera:target,now,playing,speed,phase,centerX=.5,centerY=.507,scale=1,tile=false}=options
    const changed=displayCamera!==target||preview!==tile||W!==w||H!==h||viewScale!==scale||originX!==centerX||originY!==centerY||playing!==hostRunning
    hostRunning=playing;preview=tile;originX=centerX;originY=centerY;viewScale=scale
    if(changed){
      displayCamera=target;view=target;lastPaint=0;previousPhase=null;unfold=Number(view.split)
      resize(w,h,device==='gl'?Math.min(tile?1.6:1.25,(tile?680:1350)/Math.max(w,h)):Math.min(1.25,728/w))
      keepInFrame();changeTerrain();frameDirty=true
    }
    if((frameDirty||playing && now>=nextRender)&&canDraw()){
      const dt=lastPaint&&playing?clamp((now-lastPaint)*.001,0,.35):0
      const delta=previousPhase!=null&&playing?clamp(phase-previousPhase,0,.64):0
      previousPhase=phase;lastPaint=now;sceneTime+=delta
      if(tile){
        stream.splice(0,4,.8,0,.8,0);waitMask.fill(0);errorMask.fill(0);rates.fill(52);rerouted=false;waiting=-1
      }else liveSignal(boardSample)
      if(changed)meter.splice(0,4,...stream)
      rotate(dt*speed,now)
      renderSurface(now,dt,speed)
      nextRender=now+1000/(device==='gl'?(tile?15:22):device==='lite'?10:8)
    }
    ctx.save()
    ctx.fillStyle='#030d13';ctx.fillRect(0,0,w,h)
    const cover=Math.max(w/sky.naturalWidth,h/sky.naturalHeight)
    const sw=sky.naturalWidth*cover,sh=sky.naturalHeight*cover
    ctx.globalAlpha*=.46;ctx.drawImage(sky,(w-sw)*.5,(h-sh)*.5,sw,sh);ctx.globalAlpha/=.46
    const x=cx-.74*size,y=cy-.799*size
    if(x>-size&&x<w+size&&y>-size&&y<h+size){
      const flare=ctx.createRadialGradient(x,y,0,x,y,size*.53)
      flare.addColorStop(0,'#ffeed89c');flare.addColorStop(.09,'#acdedc45');flare.addColorStop(1,'#4bb88b00')
      ctx.fillStyle=flare;ctx.fillRect(0,0,w,h)
    }
    ctx.drawImage(surface,0,0,w,h);ctx.restore()
    return true
  }
  mountVaneSelects(root)
  function start(){
    device='gl'
    surface.addEventListener('webglcontextlost',e=>{
      if(e.target!==surface)return
      e.preventDefault();ready=false;gpuSync=null;stop()
    })
    surface.addEventListener('webglcontextrestored',e=>{
      if(e.target!==surface)return
      compileDevice();ready=true;request()
    })
    sky.crossOrigin='anonymous'
    sky.src='battleworld/sky.webp';texture.src=vaneWorldTextures.ground
    elevation.src=vaneWorldTextures.displace;grain.src=vaneWorldTextures.grain
    return Promise.all([texture,elevation,grain,sky].map(img=>img.decode())).then(boot)
  }
  function needsFrame(){return frameDirty || performance.now()>=nextRender}
  return {start,release,paint,open,hasSite:name=>name==='atlas'||Object.hasOwn(sites,name)||!!resolveSite(name),cancel:()=>finish(false),feed,visible,initial,needsFrame,projection:()=>({cx,cy,size}),get exploring(){return space}}
}
