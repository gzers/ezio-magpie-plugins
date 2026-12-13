'use strict'

// The board and its one active preview use the existing visual clock.
const vaneBirdMotion = (() => {
  // Keep the detailed routing signal and the binding groups separate. A live
  // request can change phase without restarting its animation.
  const groups=[
    {id:'idle',label:'空闲',keys:['idle']},
    {id:'active',label:'请求中',keys:['arrival','dispatch','retry','output'],hint:'接收、发送、重试、回传'},
    {id:'success',label:'成功',keys:['success']},
    {id:'other',label:'其他结果',keys:['failure','cancel','dropped'],hint:'失败、取消、结果未知'},
  ]
  function defaults(choices){
    return Object.fromEntries(groups.flatMap(group=>group.keys.map(key=>[key,choices[group.id]])))
  }
  const library={
    classic:{name:'喜鹊',base:'glide',actions:new Map([['glide','轻展'],['fold','栖立小憩'],['descend','俯身啄食'],['blossom','衔梅报喜']]),
      recommended:defaults({idle:'glide',active:'glide',success:'blossom',other:'descend'})},
    spirit:{...vaneForms.catalog.spirit,
      recommended:defaults({idle:'flame',active:'glide',success:'lotus',other:'flame'})},
    paper:{...vaneForms.catalog.paper,
      recommended:defaults({idle:'sheet',active:'glide',success:'glide',other:'boat'})},
    frog:{name:'奶蛙',base:'frog',actions:vaneFrog.actions,
      recommended:defaults({idle:'frog-rest',active:'frog-laugh',success:'frog-laugh',other:'frog-rest'})},
  }
  const rigs=new WeakMap()
  let board, sample, signal='idle', resultMs=0
  const ended=['success','failure','cancel','dropped']
  const liveKey=kind=>vaneForms.catalog[kind]&&ended.includes(signal)&&resultMs>=3000?'idle':signal
  function rig(svg,kind){
    if(kind==='frog')return {svg,player:vaneFrog.create(svg)}
    const prefix=kind==='paper'?'crane':'spirit'
    const part=id=>svg.querySelector(`.${prefix}-${id}`)
    svg.dataset.articulated=''
    return {svg,kind,form:vaneForms.catalog[kind]&&vaneForms.create(svg,kind),perch:vanePerch(svg,kind),crest:part('crest'),beak:part('beak'),bank:svg.querySelector('.bird-bank'),body:part('lift'),near:part('near'),far:part('far'),tail:part('tail'),
      neck:part('neck'),shade:svg.querySelectorAll('.crane-shade'),shadow:part('shadow'),glow:svg.querySelectorAll('.spirit-rays,.spirit-shine,.spirit-flare')}
  }
  function bind(svg,kind,bindings,rate=1){
    const fixed=kind
    if(kind?.startsWith('frog'))kind='frog'
    if(!svg||!Object.hasOwn(library,kind))return null
    if(!rigs.has(svg))rigs.set(svg,rig(svg,kind))
    return {joint:rigs.get(svg),kind,fixed,rules:bindings?.[kind]||{},rate}
  }
  function action(kind,rules,key,fixed){
    const id=rules?.[key]||library[kind].recommended[key]
    return !id||id==='fixed'?rules?.base||(kind==='frog'&&fixed)||library[kind].base:id
  }
  // Periodic Hermite curves with zero tangent at reversals, preserving joint limits.
  function slope(a,b){return a*b<=0?0:2*a*b/(a+b)}
  function sampleClip(clip,time,out){
    const duration=clip[0], last=clip.length-1
    let i=1
    while(i<last && clip[i+1][0]<=time)i++
    const a=clip[i], b=clip[i===last?1:i+1], before=clip[i===1?last:i-1], after=clip[i>=last-1?i-last+2:i+2]
    const gap=(x,y)=>y[0]-x[0]+(y[0]<=x[0]?duration:0)
    const length=gap(a,b), left=gap(before,a), right=gap(b,after)
    const t=(time-a[0])/length, s=1-t
    for(let k=1;k<a.length;k++){
      const step=(b[k]-a[k])/length, start=slope((a[k]-before[k])/left,step), end=slope(step,(after[k]-b[k])/right)
      out[k-1]=a[k]+(b[k]-a[k])*t*t*(3-2*t)+length*t*s*(s*start-t*end)
    }
  }
  // A new clip can interrupt another at any instant. Keep both position and velocity.
  // The damped joints chase the moving target, without queuing a transition per event.
  const response=[.022,.024,.026,.036,.035,.019,.026,.022,.058]
  function advance(j,clip,dt,still,id,transition){
    j.time=still?0:(j.time+dt)%clip[0]
    sampleClip(clip,j.time,j.target)
    const blinkAt=id==='seek'?810:id==='descend'?1280:clip[0]-.13*clip[0]
    j.target[8]=!still&&['glide','seek','descend','fold','blossom'].includes(id)?Math.exp(-(((j.time-blinkAt)/63)**2)):0
    if(!j.values||still){j.values=j.target.slice();j.velocity.fill(0);return}
    for(let i=0;i<response.length;i++){
      const w=response[i]*(transition||1), decay=Math.exp(-w*dt), offset=j.values[i]-j.target[i], c=j.velocity[i]+w*offset
      j.values[i]=j.target[i]+(offset+c*dt)*decay
      j.velocity[i]=(j.velocity[i]-w*c*dt)*decay
    }
  }
  function pose(slot,dt,rest,energy,classic){
    if(!slot)return
    const {joint:j,kind,rules}=slot
    const key=slot.key===undefined?liveKey(kind):slot.key
    const id=slot.audition||action(kind,rules,key,slot.fixed)
    // A paused board receives zero-length paints for data changes. Show its
    // current target without leaving an unfinished fold on screen.
    if(j.form&&!dt&&!state.motion)rest=true
    const transitionDt=dt*(rules.transition||1)
    dt*=rules.speed||1
    if(j.player){j.player.paint(id,key,dt,rest,transitionDt);return}
    const clipId=j.form?'glide':id, clip=vaneBirdClips[kind][clipId]
    if(j.id!==id){
      j.id=id;j.svg.dataset.action=id
      if(!j.form||j.time===undefined)j.time=0
      j.blendMs=0
      j.target ||= new Float64Array(9)
      j.velocity ||= new Float64Array(9)
    }
    if(j.svg.dataset.poseState!==(key||'fixed'))j.svg.dataset.poseState=key||'fixed'
    const drive=key==='output'?Math.max(-.16,Math.min(.19,(energy-.68)*.65)):0
    j.drive=rest?0:(j.drive||0)+(drive-(j.drive||0))*(-Math.expm1(-dt/210))
    j.blendMs+=transitionDt
    const open=j.form?j.form(id,dt*(1+j.drive),transitionDt,rest):1
    if(!open)return
    // Substeps keep fast playback and long frames on the same joint trajectories.
    let remaining=Math.min(dt*(1+j.drive),clip[0]*2)
    do {
      const step=Math.min(remaining,16)
      advance(j,clip,step,rest,clipId,!j.form&&j.blendMs<300?transitionDt/(dt||1):1)
      remaining-=step
    }while(remaining>0&&!rest)
    const {land,dip,breath,branch,spread,angle}=j.perch(clipId,j.time/clip[0],transitionDt,rest)
    const [x,y,pitch,near,far,tail,detail,accent,blink]=j.values
    const n=near/100, f=far/100, tuck=1-open
    const blend=(flight,ground)=>flight+(ground-flight)*land
    const trim=blend(tail,0)+spread
    const px=blend(x,kind==='classic'?-11*branch:-3*dip)
    const py=blend(y,kind==='classic'?-4+2*breath+branch*(6-3.5*breath):4*breath)
    const turn=blend(pitch,0)+angle
    const root=kind==='classic'?j.bank:j.body
    root.style.transform=`translate(${px}px,${py}px) rotate(${turn}deg) scale(${1-.12*branch})`
    if(kind==='classic'){
      classic?.(blend(n,1.08+.09*breath),blend(f,1),trim,blend(detail,85+12*breath),blend(accent,4),blink,land,branch)
    }else if(kind==='paper'){
      j.tail.style.transform=`rotate(${trim+land*12+38*tuck}deg)`
      j.neck.style.transform=`rotate(${blend(detail,-28+72*dip+6*breath)+68*tuck}deg)`
      j.beak.style.transform=`rotate(${blend(accent,7+15*breath)+55*tuck}deg)`
      j.near.style.transform=`skewX(${blend(-14+35*n,-19+9*breath)}deg) scaleY(${(.24+1.13*n)*open+.07*tuck})`
      j.far.style.transform=`skewX(${blend(23*f,-5+10*breath)}deg) scaleY(${(1-.64*f)*open+.12*tuck})`
      j.shade[0].style.opacity=.02+.18*f
      j.shade[1].style.opacity=.02+.13*n
      j.shadow.style.opacity=.38+.52*n
    }else{
      j.crest.style.transform=`rotate(${blend(detail,10+18*breath)}deg)`
      j.tail.style.transform=`rotate(${trim}deg) scaleX(${1-.04*n})`
      j.near.style.transform=`rotate(${4-40*n-56*tuck}deg) scaleY(${blend(1-.31*n,.74)})`
      j.far.style.transform=`rotate(${-12+26*f-42*tuck}deg) scaleY(${blend(1-.44*f,.51)})`
      for(const light of j.glow)light.style.opacity=Math.min(1,accent)
    }
  }
  function route(){
    if(!window.vanePoseReview)return
    const next=window.vanePoseReview.resolve(document.getElementById('chart').dataset,liveFlows())
    if (next === 'idle' && vaneForms.catalog[board?.kind] && ended.includes(signal) && resultMs < 3000) return
    if(next!==signal)resultMs=0
    signal=next
  }
  window.addEventListener('vane-viewchange',route)
  function release(slot,next){
    const j=slot?.joint
    if(j?.player&&j.svg!==next){j.player.remove();rigs.delete(j.svg)}
  }
  return {library,groups,action,
    liveKey,liveState(){return board&&{kind:board.kind,key:liveKey(board.kind),rules:board.rules,fixed:board.fixed}},
    live(svg,kind,bindings){release(board,svg);board=bind(svg,kind,bindings);route()},
    sample(svg,kind,bindings,rate){release(sample,svg);sample=bind(svg,kind,bindings,rate)},
    test(key,bindings,step,fixed,audition){if(sample){sample.audition=audition;if(fixed)sample.fixed=fixed;sample.step=step;sample.key=key;sample.rules=bindings?.[sample.kind]||{}}},
    paint(dt,rest,energy,draw,preview,settle){
      if(ended.includes(signal)&&resultMs<3000&&!rest){
        resultMs+=dt/(state.motionScale||1)
        if(resultMs>=3000){route();window.dispatchEvent(new Event('vane-form-idle'))}
      }
      pose(board,dt,board?.joint.form?rest:settle,energy,draw)
      if(sample){
        const elapsed=dt*sample.rate/state.motionScale
        pose(sample,elapsed,rest,energy,preview)
        if(!rest)sample.step?.(elapsed)
      }
    },
  }
})()
