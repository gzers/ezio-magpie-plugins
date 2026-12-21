'use strict'

// Only an exact match for the bundled art can select the local 3D renderer.
const vaneBattleworld = (() => {
  const {id,effect,matches} = vaneWorldPreset
  const trigger = document.getElementById('explore-battleworld')
  const dialog = document.getElementById('vane-doujie-orbit')
  const poster = new Image()
  let engine, instance, loading, failure, selected = false, scope = 'embedded', preview = null
  let enabled = false, pendingOpen = false, hostActive = true
  const cameras = new Map()
  const files = new Map()
  const source = file => 'battleworld/' + file + '?v=domains-1'
  const posterUrl=source('poster.webp')
  function load(file) {
    if (!files.has(file)) files.set(file, new Promise((resolve,reject) => {
      const script = document.createElement('script')
      script.src = source(file)
      script.onload = resolve
      script.onerror = () => { files.delete(file); script.remove(); reject(Error('无法加载斗界资源')) }
      document.head.append(script)
    }))
    return files.get(file)
  }
  function redraw() {
    if (preview) preview.invalidate()
    else if (enabled && !flowFrame && !document.hidden && pageVisible()) scheduleWires()
  }
  // Give hover-to-detail and undo a short grace period, then shed both the
  // software buffers and GPU resources. Retain only the two camera settings.
  let retire=0
  function retireIfIdle(){
    clearTimeout(retire)
    if(!instance || enabled || preview || pendingOpen || dialog.open)return
    retire=setTimeout(()=>{
      if(enabled || preview || pendingOpen || dialog.open)return
      instance.release();engine=loading=lastFrame=lastRows=null;samples=[]
      poster.removeAttribute('src')
    },3000)
  }
  function prepare(retry=false) {
    clearTimeout(retire)
    if (retry && failure) { instance?.release();failure=null;loading=null }
    if (!loading) {
      poster.src=posterUrl
      loading=Promise.all(['textures.js','domains.js','atlas.js','phenomena.js','districts.js','geometry.js','shaders.js','engine.js'].map(load)).then(async()=>{
        instance ??= createVaneWorld(dialog,redraw)
        await instance.start()
        failure=null
        engine=instance
        redraw()
        return engine
      }).catch(error=>{
        failure=error
        console.warn('斗界已改用静帧',error)
        redraw()
        return null
      }).finally(retireIfIdle)
    }
    return loading
  }
  // The orbit belongs to the current display, not to the shared SVG library.
  const defaults = () => engine?.initial() || {aura:'auto',zoom:1,spin:true,period:300,tilt:12,pitch:0,angle:0,split:false}
  function camera() {
    if (!cameras.has(scope)) cameras.set(scope,defaults())
    const current=cameras.get(scope)
    if (engine && !current.orb) cameras.set(scope,{...engine.initial(),...current})
    return cameras.get(scope)
  }
  const snapshot = () => structuredClone(camera())
  function save(value) {
    cameras.set(scope,structuredClone(value))
    redraw()
  }
  function setScope(value) {
    if(scope===value)return
    if(dialog.open)engine.cancel()
    scope=value;engine?.visible();redraw()
  }
  function setActive(active,visible) {
    const changed=selected!==active || enabled!==visible
    selected=active;enabled=visible
    if(!changed)return
    trigger.hidden=!visible
    document.body.toggleAttribute('data-battleworld',visible)
    if(visible){
      prepare()
    }
    else {lastRows=null;lastFrame=null;engine?.feed(null);if(engine)retireIfIdle()}
    engine?.visible()
    if(!document.hidden && pageVisible()) scheduleWires()
  }
  function visible(value) {
    hostActive=value
    engine?.visible()
    if(value)redraw()
  }
  async function explore(button, draft, done,site='') {
    if (pendingOpen || dialog.open)return
    pendingOpen=true
    const display=scope
    const loadingText=button?.textContent
    if (button) {
      button.setAttribute('aria-busy','true')
      if (draft)button.textContent='正在载入…'
    }
    try {
      const world = await prepare(true)
      if(!world){vaneFeedback.show('斗界载入失败，请重新打开探索。');return}
      if(scope!==display || !hostActive || (draft ? !button?.isConnected || !button.getClientRects().length : !enabled))return
      if(site && !world.hasSite(site))return
      const target=draft?{...world.initial(),...draft}:camera()
      follow(logicalFlows,document.getElementById('chart').dataset.mood,true)
      world.open(target, value=>{
        if(value && display===scope){
          if(draft)done(value)
          else save(value)
        }
        button?.focus({preventScroll:true})
        if(preview)preview.invalidate()
        else redraw()
        retireIfIdle()
      },{draft:!!draft,site,speed:preview?.readSpeed()??Math.min(1.5,state.motionScale*backgroundMotion.speed)})
    }finally{
      pendingOpen=false
      retireIfIdle()
      if(button){button.removeAttribute('aria-busy');if(draft)button.textContent=loadingText}
    }
  }
  trigger.addEventListener('click',()=>explore(trigger))

  function play(still,readSpeed,view,animate=true) {
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
    const shot=structuredClone(view||camera())
    canvas.className='combo-effect';canvas.setAttribute('aria-hidden','true')
    let next=0,wait=0,last=0,phase=0,stopped=false
    function invalidate() {
      if(!stopped&&!next&&hostActive&&!document.hidden&&!engine?.exploring)next=requestAnimationFrame(paint)
    }
    function paint(now) {
      next=0
      if(stopped || !hostActive || document.hidden || !engine || engine.exploring || !still.isConnected)return
      const w=still.clientWidth,h=still.clientHeight
      if(w<1||h<1)return
      if(!shot.orb)Object.assign(shot,{...engine.initial(),...shot})
      const rate=readSpeed()
      const moving=animate && routeClockRuns()
      if(last&&moving)phase+=Math.min(.18,(now-last)*.001)*rate
      last=now
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      if(engine.paint(ctx,w,h,{camera:shot,now,phase,speed:rate,playing:moving,tile:true})){
        if(!canvas.isConnected){canvas.classList.add('look-play');canvas.style.opacity=still.style.opacity;still.after(canvas)}
      }
      clearTimeout(wait);if(moving)wait=setTimeout(invalidate,65)
    }
    preview={invalidate,readSpeed}
    prepare().then(invalidate)
    return ()=>{
      stopped=true;clearTimeout(wait);cancelAnimationFrame(next);canvas.remove();canvas.width=canvas.height=0
      if(preview?.invalidate===invalidate){preview=null;engine?.visible();redraw();if(engine)retireIfIdle()}
    }
  }

  // Aggregate the board's actual, focused attempts. A 429 affects only its lane,
  // even when a second request is still responding on the same provider.
  function traffic(rows,mood) {
    const channels=[new Set(),new Set()], counts=[0,0,0,0]
    const stream=[0,0,0,0],rates=[0,0,0,0],wait=[0,0,0,0],error=[0,0,0,0],ports=new Map()
    let redirect=false
    for(const row of rows){
      if(!row.hot || (!row.providerEdge && !row.clientEdge))continue
      const retry=row.replay ? row.attempt>0 : row.attempt>1
      const lane=retry ? 1 : 0
      redirect ||= retry
      const agent=lane,provider=lane+2
      if(row.provider)channels[lane].add(nameOf(row.provider))
      if(row.providerEdge)ports.set(row.providerEdge,provider)
      if(row.clientEdge)ports.set(row.clientEdge,agent)
      if(row.phase==='attempt_done'){
        const attempts=traces[row.id]?.tries
        const last=attempts?.[row.replay?row.attempt:attempts.length-1]
        if(row.limited||last?.httpStatus===429){
          error[provider]=1
        }
      }else if(row.returning){
        for(const i of [agent,provider]){
          counts[i]++;rates[i]=Math.max(rates[i],row.rate||0)
          stream[i]=counts[i]>1?1:lane?.76:.82
        }
      }else{
        if(!row.fromHub&&!row.clock.arrived) wait[agent]=.77
        if(row.provider)wait[provider]=row.clock.arrived||row.atPort?1:.67
      }
    }
    const names=channels.map(list=>[...list].join('、')||'空闲')
    const phase=error.some(Boolean)?'429':redirect?'reroute':mood
    return {stream,rates,wait,error,names,phase,ports}
  }
  // The crossing point follows each real board curve, including merged ports.
  function paintPorts(ctx,ports,world,offsetX,offsetY,phase) {
    const {cx,cy,size}=world.projection()
    const point={x:0,y:0}
    for(const [edge,lane] of ports){
      if(edge.traffic<1)continue
      const failed=lastFrame.error[lane],queued=lastFrame.wait[lane],lit=lastFrame.stream[lane]
      if(!failed&&!queued&&!lit)continue
      const color=failed?'255,146,68':queued&&!lit?'207,165,255':lane%2?'121,199,255':'102,245,197'
      let best=Infinity,at=0
      for(let n=2;n<35;n++){
        curveSample(edge,n/36,point)
        const gap=Math.abs(Math.hypot(point.x+offsetX-cx,point.y+offsetY-cy)-size*1.07)
        if(gap<best){best=gap;at=n/36}
      }
      if(best>size*.19)continue
      curveSample(edge,at,point,true)
      ctx.save();ctx.translate(point.x+offsetX,point.y+offsetY);ctx.rotate(point.angle*Math.PI/180)
      const flare=ctx.createRadialGradient(0,0,0,0,0,27)
      flare.addColorStop(0,'rgba('+color+',.51)');flare.addColorStop(1,'rgba('+color+',0)')
      ctx.fillStyle=flare;ctx.fillRect(-27,-27,54,54)
      ctx.fillStyle='rgb('+color+')'
      for(let i=0;i<12;i++){
        const a=i*2.4+phase*(.6+i*.086),depth=.5+.5*Math.sin(a),r=(.7+(i%4)*.51)*(.45+depth)
        const x=(i-5.5)*(failed?4.2:2.8),y=Math.cos(a)*(6+i%4*2+(failed?9:0))
        ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.globalAlpha*=.35+.56*depth
        ctx.beginPath();ctx.moveTo(-r,0);ctx.lineTo(-r*.36,-r*.74);ctx.lineTo(r,.07);ctx.lineTo(.14,r*.51);ctx.fill();ctx.restore()
      }
      ctx.restore()
    }
  }
  // Geometry and focus change when the board replaces its list of attempts.
  // Between layouts, only the measured rates and port arrivals can change.
  let lastFrame, lastRows, lastMood, samples=[]
  function follow(rows,mood,opening=false) {
    if(!engine || !(enabled || engine.exploring || opening))return
    if(rows===lastRows && mood===lastMood && rows.every((row,i)=>
      row.rate===samples[i].rate && row.clock.arrived===samples[i].arrived))return
    lastRows=rows;lastMood=mood
    samples=rows.map(row=>({rate:row.rate,arrived:row.clock.arrived}))
    lastFrame=traffic(rows,mood)
    engine.feed(lastFrame)
  }
  function paint(ctx,w,h,params) {
    if(!enabled)return
    const {left,top,bottom,phase,strength,slots}=params
    const plotHeight=bottom-top
    const centerX=(hubMotion.centerX+left)/w,centerY=(hubMotion.centerY+top)/h
    const scale=Math.min(1, Math.max(.3,plotHeight*1.13/h))
    const live=routeClockRuns()
    ctx.save();ctx.globalAlpha=.62+.38*strength
    const rendered=engine&&!preview&&engine.paint(ctx,w,h,{camera:camera(),now:performance.now(),phase,
      speed:Math.min(1.5,backgroundMotion.speed*state.motionScale),playing:live,centerX,centerY,scale})
    if(rendered){
      if(lastFrame)paintPorts(ctx,lastFrame.ports,engine,left,top,phase)
    }
    else if(poster.naturalWidth){
      const s=Math.min(w/poster.width,plotHeight*1.13/poster.height)
      ctx.drawImage(poster,w*centerX-poster.width*s/2,h*centerY-poster.height*s/2,poster.width*s,poster.height*s)
    }
    // A moving snowfield can pass directly behind a label at high zoom.
    // Use existing layout rectangles, without a new layout read for each frame.
    if(rendered && camera().zoom>1.15){
      const wash=ctx.createRadialGradient(0,0,0,0,0,1)
      wash.addColorStop(0,'#020811ba');wash.addColorStop(.48,'#02081187');wash.addColorStop(1,'#02081100')
      ctx.save();ctx.fillStyle=wash;ctx.globalAlpha*=Math.min(1,(camera().zoom-1.15)*1.2)
      for(const rect of slots){
        const stacked=rect.width<rect.height*1.6
        ctx.save();ctx.translate(rect.x+rect.width*.5,rect.y+rect.height*(stacked?.74:.5))
        ctx.scale(rect.width*.66+26,rect.height*(stacked?.42:.72)+24)
        ctx.fillRect(-1,-1,2,2);ctx.restore()
      }
      ctx.restore()
    }
    // Fade into the header and ledger independently of the planet's zoom.
    const shade=ctx.createLinearGradient(0,0,0,h)
    const clamp=n=>Math.min(1,Math.max(0,n))
    shade.addColorStop(0,'#020910ee');shade.addColorStop(clamp(top/h),'#02091064')
    shade.addColorStop(clamp((top+.17*plotHeight)/h),'#02091018')
    shade.addColorStop(clamp((bottom-.17*plotHeight)/h),'#02091018')
    shade.addColorStop(clamp(bottom/h),'#0209109e');shade.addColorStop(1,'#020910f5')
    ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);ctx.restore()
  }
  return { id,effect,posterUrl,matches,setScope,setActive,visible,follow,paint,play,defaults,snapshot,save,explore,
    openSite:site=>explore(trigger,null,null,site),
    get exploring(){return !!engine?.exploring},
    get needsFrame(){return !engine || (!preview && engine.needsFrame())},
    get selected(){return selected}, get enabled(){return enabled} }
})()
