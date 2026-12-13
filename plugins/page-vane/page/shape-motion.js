'use strict'

// A form owns its loop. Its fold progress can reverse, or be redirected to any
// other form. Reuse the board's motion clock; no timers or hidden gallery loops.
const vaneForms = (() => {
  const catalog = {
    spirit:{name:'灵鸟',base:'glide',actions:new Map([['flame','灵光'],['plume','灵羽'],['glide','灵鸟'],['lotus','灵莲']]),
      periods:{flame:3160,plume:3540,glide:4230,lotus:3820}},
    paper:{name:'纸鹤',base:'glide',actions:new Map([['sheet','素纸'],['plane','纸飞机'],['glide','纸鹤'],['boat','纸船']]),
      periods:{sheet:3950,plane:3200,glide:3740,boat:4280}},
  }
  const ns='http://www.w3.org/2000/svg', tau=Math.PI*2
  const {sin,cos,min,max,abs}=Math
  const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
  const mix=(a,b,t)=>a+(b-a)*t
  function element(parent,name,attrs={}){
    const el=document.createElementNS(ns,name)
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v)
    parent.append(el);return el
  }
  const transform=(node,value)=>node.setAttribute('transform',value)
  let serial=0
  function spirit(svg,wing){
    const uid=`essence-${++serial}-`, fill=k=>`url(#${uid}${k})`
    const defs=element(svg,'defs')
    defs.innerHTML=`<radialGradient id="${uid}glow"><stop stop-color="#caffff"/><stop offset=".34" stop-color="var(--jade)" stop-opacity=".72"/><stop offset="1" stop-color="#009cff" stop-opacity="0"/></radialGradient>
      <linearGradient id="${uid}a" x1="0" x2=".42" y2="1"><stop stop-color="#469eff" stop-opacity=".26"/><stop offset=".38" stop-color="var(--deep-jade)" stop-opacity=".76"/><stop offset=".8" stop-color="var(--tip)" stop-opacity=".94"/><stop offset="1" stop-color="#048bcd" stop-opacity=".44"/></linearGradient>
      <linearGradient id="${uid}b" x1="0" y1=".8" x2="1" y2="0"><stop stop-color="#d2ffff" stop-opacity=".92"/><stop offset=".25" stop-color="var(--jade)" stop-opacity=".82"/><stop offset=".6" stop-color="#119ad8" stop-opacity=".69"/><stop offset="1" stop-color="#28d9f7" stop-opacity=".05"/></linearGradient>
      <filter id="${uid}soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.4"/></filter>`
    const forms={glide:wing}, motes=svg.querySelector('.spirit-motes')
    for(const id of ['flame','plume','lotus'])forms[id]=element(svg,'g',{'data-form':id})
    const path=(g,d,k='a')=>element(g,'path',{d,fill:fill(k)})
    const glow=(g,r)=>element(g,'circle',{r,fill:fill('glow')})
    const spark=(g,r)=>{
      const dot=element(g,'g');glow(dot,4*r);element(dot,'circle',{r,fill:'#eaffff'});return dot
    }
    // Keep the old binding key for saved combinations. The light has no outline:
    // a soft bloom follows the centre, with glints travelling in both directions.
    const aura=forms.flame
    const bloom=element(defs,'radialGradient',{id:uid+'bloom'})
    for(const [offset,color,opacity] of [[0,'#fff',1],[.1,'#eeffff',1],[.23,'#77fff9',.97],
      [.37,'var(--jade)',.78],[.57,'var(--deep-jade)',.32],[.8,'#167be3',.09],[1,'#1667fb',0]]){
      element(bloom,'stop',{offset,'stop-color':color,'stop-opacity':opacity})
    }
    // Interpolate neighbouring noise samples so a motion never jumps between frames.
    // The same clock gives matching shapes on the board, in preview and at rest.
    function wander(t,seed){
      const n=Math.floor(t), f=ease(t-n)
      const point=k=>{const v=sin(k*12.9898+seed*78.233)*43758.5453;return 2*(v-Math.floor(v))-1}
      return mix(point(n),point(n+1),f)
    }
    const mist=element(aura,'ellipse',{rx:76,ry:61,fill:fill('bloom')})
    const veils=Array.from({length:6},(_,i)=>element(aura,'ellipse',{rx:43,ry:26,fill:fill(i%2?'glow':'bloom')}))
    const heart=element(defs,'radialGradient',{id:uid+'heart'})
    element(heart,'stop',{offset:.2,'stop-color':'white'})
    element(heart,'stop',{offset:1,'stop-color':'#efffff','stop-opacity':0})
    const core=Array.from({length:3},()=>element(aura,'circle',{r:18,fill:fill('heart')}))
    const dust=Array.from({length:22},(_,i)=>{
      const g=element(aura,'g')
      if(i%4===0)glow(g,9)
      element(g,'circle',{r:.55+.45*(i%4),fill:i%4===0?'#fff':i%2?'var(--crest)':'var(--tip)'})
      return g
    })
    function illuminate(t,clock){
      const breath=.5+.5*cos(t), flash=(.5+.5*cos(t-.8))**10
      const noise=i=>wander(clock*.91,i)
      transform(mist,`rotate(${clock*19+26*noise(30)}) scale(${.76+.22*breath+.15*noise(20)} ${.84+.24*noise(23)})`)
      for(let i=0;i<veils.length;i++){
        const q=i*2.4+clock*.58+.8*noise(i), r=24+16*noise(i+8)-9*flash
        transform(veils[i],`translate(${r*cos(q)} ${r*sin(q)}) rotate(${q*180/Math.PI+47*noise(i+15)}) scale(${1+.36*noise(i+24)} ${.73+.35*noise(i+32)})`)
        veils[i].style.opacity=.46+.32*noise(i+40)
      }
      for(let i=0;i<core.length;i++){
        const q=clock*.94+2.2*i, r=i?6+6*noise(i+54):0
        transform(core[i],`translate(${r*cos(q)} ${r*sin(q)}) rotate(${q*180/Math.PI}) scale(${1+.43*noise(i+47)+.3*flash} ${.64+.22*noise(i+51)})`)
        core[i].style.opacity=i?.47+.28*noise(i+60):.85+.15*breath
      }
      for(let i=0;i<dust.length;i++){
        const q=i*2.4+clock*(i%2?.32:-.43)+.4*noise(i+69), shimmer=.5+.5*sin(clock*(2+i%5)+i*7)
        const r=48+16*noise(i+101)+12*sin(t+i*.75)-14*flash
        transform(dust[i],`translate(${cos(q)*r} ${sin(q)*r}) scale(${.5+.74*shimmer})`)
        dust[i].style.opacity=.08+.91*shimmer**2
      }
    }
    const plume=forms.plume
    const blade='M34 160Q60 145 60 98L67 117Q62 72 89 57L85 81Q97 38 163 24Q140 46 146 69L131 73L147 72Q144 92 105 108L135 100Q118 127 74 129L86 133Q58 150 34 160Z'
    path(plume,blade).setAttribute('filter',fill('soft'));path(plume,blade)
    path(plume,'M37 161Q77 129 95 92Q115 52 159 26Q100 74 143 57Q134 82 103 93L126 89Q88 122 37 161','b')
    for(let n=0;n<7;n++)element(plume,'path',{d:`M${67+n*8} ${138-n*13}q20 -3 29 -12m-29 12q-2 -10 6 -25`,fill:'none',stroke:'var(--crest)','stroke-opacity':.5})
    element(plume,'path',{d:'M16 177Q66 144 89 98Q116 49 149 35Q118 52 93 101Q63 157 16 177',fill:'#ddffff'})
    const vein=spark(plume,3.2), lotus=forms.lotus
    const petals=[-78,78,-53,53,-27,27,0].map(a=>{
      const g=element(lotus,'g');path(g,'M0 0Q-46 -43 0 -110Q46 -43 0 0Z')
      path(g,'M0 0Q-28 -60 0 -110Q-12 -66 0 0','b');return [g,a]
    })
    const leaves=[-1,1].map(dir=>[path(lotus,'M0 0Q9 -39 70 -36Q58 6 0 0M0 3Q39 -11 62 15Q26 27 0 3','b'),dir])
    // The existing aura carries the transition. Its clock and position are
    // continuous even as the two silhouettes swap at zero opacity.
    const centre=element(svg,'g'), halo=glow(centre,44), star=spark(centre,3.9)
    const lights=Array.from({length:6},(_,i)=>spark(svg,1.1+i%3*.55))
    let visible
    return function draw(id,p,t,clock){
      const luminous=id==='flame', veil=luminous?1:ease((1-p)/.82)
      if(id!==visible){
        for(const [key,node] of Object.entries(forms))if(node!==aura)node.style.display=key===id?'':'none'
        motes.style.display=id==='glide'?'':'none';visible=id
      }
      const a=sin(t), b=cos(t), wind=sin(2*t+.4), open=ease(p), fold=1-open
      let x=100,y=100,angle=0,sx=1,sy=1
      const pulse=clock*tau*1000/catalog.spirit.periods.flame
      const driftX=7*sin(pulse)+6*wander(clock*.67,41), driftY=-8*cos(pulse)+6*wander(clock*.81,9)
      if(luminous){
        x+=driftX;y+=driftY
      }else if(id==='plume'){
        angle=14*a+6*wind;sy=1+.04*b;sx=.83+.115*cos(2*t);sy*=.94;x=96;y=97+8*a
        const r=(t/Math.PI)%1
        transform(vein,`translate(${22+128*r+6*sin(tau*r)} ${173-142*r+6*sin(tau*r)})`)
        vein.style.opacity=sin(Math.PI*r)
      }else if(id==='lotus'){
        for(const [g,deg] of petals){
          const bloom=ease((p-.2*abs(deg)/78)/.8), turn=deg*(.19+.81*bloom)+sin(t+abs(deg)*.036)*deg*.14
          transform(g,`translate(100 140) rotate(${turn}) scale(${.6+.4*bloom} ${(1-abs(deg)/385)*(.79+.21*bloom)})`)
        }
        for(const [g,dir] of leaves)transform(g,`translate(100 138) scale(${dir*(.35+.65*open)} 1) rotate(${6*a+24*fold})`)
        y=113+5*b;sx=.87;sy=.94
      }else{x=112;y=100}
      const cx=mix(100+driftX,x,open),cy=mix(100+driftY,y,open)
      if(veil){
        if(aura.style.display)aura.style.display=''
        illuminate(pulse,clock)
        const width=.72+.28*open, height=.66+.34*open
        transform(aura,`translate(${cx} ${cy}) scale(${width} ${height})`)
        aura.style.opacity=veil
      }else if(!aura.style.display)aura.style.display='none'
      if(!luminous){
        transform(forms[id],`translate(${mix(cx,100+3*b,open)} ${mix(cy,100+5*a,open)}) rotate(${angle+fold*10}) scale(${sx*(.38+.62*open)} ${sy*(.42+.58*open)}) translate(-100 -100)`)
        forms[id].style.opacity=ease((p-.12)/.88)
      }
      motes.style.opacity=open
      transform(centre,`translate(${cx} ${cy}) scale(${1+.13*sin(clock*3)})`)
      halo.style.opacity=(id==='glide'?.19:luminous?0:.55)*open
      star.style.opacity=id==='glide'||luminous?0:.9*open
      for(let i=0;i<lights.length;i++){
        const v=(clock*.43+i*.381)%1,q=i*2.4+clock*.95,d=18+v*55
        if(id==='flame'){
          const r=open*(41+21*sin(pulse+i*4)), theta=q+.28*sin(pulse+i)
          transform(lights[i],`translate(${cx+r*cos(theta)} ${cy+r*sin(theta)})`)
        }else transform(lights[i],`translate(${cx+open*cos(q)*d} ${cy+open*(-72*v+sin(q)*20)})`)
        lights[i].style.opacity=sin(v*Math.PI)*open*(id==='glide'?fold:.92)
      }
    }
  }
  // Paper axes: u is the spine, v the cross-sheet direction, z the distance
  // towards the viewer. Rotate both halves about the diagonal before refolding.
  function paper(svg,crane){
    const stack=element(svg,'g',{'data-form':'folds'})
    const facets=[]
    let used=0
    const tone=k=>`rgb(${max(0,255-k*1.16)},${max(0,255-k)},${max(0,255-k*.78)})`
    function face(points,k){
      const f=facets[used] ||= element(stack,'polygon',{'stroke-linejoin':'round','stroke-width':.45})
      used++;if(f.style.display)f.style.display=''
      const c=tone(Math.max(0,Math.round(k)))
      if(f.getAttribute('fill')!==c){f.setAttribute('fill',c);f.setAttribute('stroke',c)}
      f.setAttribute('points',points.map(([x,y])=>`${x.toFixed(2)},${y.toFixed(2)}`).join(' '))
    }
    // Open a pocket along the keel, raise the middle fold, then pull the ends apart.
    // Neighbouring facets share their vertices throughout the reversible fold.
    function boat(t,p,[tip,near,tail,far]){
      const spread=ease(p/.78), lift=ease((p-.16)/.74), pocket=ease((p-.4)/.6)
      const turn=sin(t+.6), depth=14+4*turn, peakX=99+5*turn
      const at=(a,x,y,u)=>[mix(a[0],x,u),mix(a[1],y,u)]
      const along=(a,b,u)=>[mix(a[0],b[0],u),mix(a[1],b[1],u)]
      const spine=along(tail,tip,.5)
      const left=at(tail,9,78+3*turn,spread), right=at(tip,191,73-3*turn,spread)
      const peak=at(far,peakX,40+2*turn,lift), ridge=at(spine,peakX-9,112,spread)
      const bow=at(near,101+2*turn,145,spread)
      const back=at(spine,106,105-depth,spread)
      const front=at(spine,94,119+depth*.32,spread)
      const a=along(left,bow,.52), b=along(right,bow,.52)
      const baseL=at(a,54,143-2*turn,pocket), baseR=at(b,149,140+2*turn,pocket)
      const l=at(left,64,101+depth*.16,spread)
      const r=at(right,136,98+depth*.16,spread)
      face([left,back,right,ridge],58)
      face([left,front,right,ridge],72)
      face([left,back,l],29);face([back,right,r],39)
      face([left,l,ridge],78);face([right,r,ridge],94)
      face([l,peak,ridge],mix(35,8+6*turn,spread));face([ridge,peak,r],mix(20,40-7*turn,spread))
      face([l,ridge,r,front],66)
      face([left,front,bow,baseL],mix(33,9+6*turn,spread))
      face([front,right,baseR,bow],mix(25,23-5*turn,spread))
      face([left,baseL,bow],33+7*turn)
      face([bow,baseR,right],13-4*turn)
      // Thin folded edges keep the white paper visible on pale surfaces.
      face([bow,baseR,along(baseR,front,.055*pocket)],47)
      face([right,baseR,along(baseR,front,.055*pocket)],42)
      const lip=along(front,bow,.1)
      face([left,front,lip],2);face([front,right,lip],5)
    }
    // A common valley fold lets a new destination take over mid-fold. The
    // crane's articulated wing and neck groups open around their own hinges.
    return function draw(id,p,t){
      used=0
      const w=sin(t), pulse=cos(t*2+.5), u=ease(p)
      const flying=id==='plane', flat=id==='sheet', sailing=id==='boat'
      const lift=flat?6*w:flying?8*w:sailing?5*sin(2*t+.3):0
      const angle=flat?7*w:flying?8*sin(t+.4):sailing?6*w+2*pulse:0
      transform(stack,`translate(100 ${100+u*lift}) rotate(${angle*u}) translate(-100 -100)`)
      const unfold=flat?u:flying?ease((p-.3)/.7):0
      const bank=flying?u*(.25*sin(t)+.07*pulse):flat?.14*w*u:0
      const pos=(x,v=0,z=0)=>{
        const y=v*cos(bank)-z*sin(bank), h=v*sin(bank)+z*cos(bank)
        return [100+.837*x+.547*y+.06*h,100-.547*x+.837*y-.42*h]
      }
      const tip=pos(83+u*(flying?15:0)),tail=pos(-83+u*(flying?26:0))
      const apex=(dir,r)=>{
        const rot=dir*(1-unfold)*1.13
        const x=flying?-65*ease(p/.74)+3*u*w:0
        return pos(x,dir*r*cos(rot),dir*r*sin(rot)+(flat?u*(4+8*dir*pulse):0))
      }
      const far=apex(-1,84-u*(flying?15:0)),near=apex(1,84-u*(flying?15:0))
      const base=[tip,near,tail,far]
      const openCrane=id==='glide'?ease((p-.16)/.84):0
      crane.style.display=openCrane?'':'none'
      if(openCrane){
        const r=1-openCrane
        transform(crane,`translate(100 100) rotate(${-29*r}) scale(${1-.45*r} ${1-.78*r}) translate(-100 -100)`)
      }
      if(sailing&&p>0){
        boat(t,p,base)
      }else if(openCrane<1){
        const crease=pos(0,0,flat?4+u*(2*w-1):4)
        const keel=flying?ease(p/.52):0
        const root=pos(-83+32*keel,5*keel,1)
        const low=pos(-83+4*keel,39*keel,-27*keel)
        const shade=1-unfold
        face([tail,far,tip],8+shade*31+u*(5+4*w))
        face([far,crease,tip],3+shade*17)
        face([tail,far,crease],11+shade*24)
        face([tail,tip,low],99)
        face([low,root,tip],65+10*w*u)
        face([root,tip,near],5+shade*20)
        face([root,near,crease],10+shade*23+u*(6+5*pulse))
        if(flying){
          face([root,pos(-83+33*keel,17*keel,4*keel),tip],23+7*pulse)
          face([tail,tip,pos(-43,-7*keel)],3)
        }else if(flat){
          const curl=(11+6*sin(2*t))*u
          const left=near.map((a,i)=>mix(a,tail[i],curl/84))
          const right=near.map((a,i)=>mix(a,tip[i],curl/84))
          face([near,left,right],48)
        }else if(id==='glide'){
          // Pull the opposing points apart while the crane opens from its base.
          const r=1-openCrane
          const upper=far.map((a,i)=>mix(a,pos(-19,-65,43)[i],ease(openCrane*3)))
          if(openCrane){face([tail,upper,crease],44);face([tip,upper,crease],12)}
          transform(stack,`translate(100 ${100+11*openCrane}) rotate(${28*openCrane}) scale(${.28+.72*r} ${.36+.64*r}) translate(-100 -100)`)
          stack.style.opacity=1-ease((openCrane-.48)/.48)
        }
      }
      if(id!=='glide')stack.style.opacity=1
      for(let i=used;i<facets.length;i++)if(facets[i].style.display!=='none')facets[i].style.display='none'
      return openCrane
    }
  }
  function create(svg,kind){
    const isPaper=kind==='paper', group=element(svg,'g',{'data-form':'glide'})
    group.append(svg.querySelector(isPaper?'.crane-lift':'.spirit-lift'))
    const draw=isPaper?paper(svg,group):spirit(svg,group)
    let current, amount=1, elapsed=0, clock=0
    return (id,dt,transitionDt,still)=>{
      if(still||!current){current=id;amount=1;elapsed=clock=0}
      else{
        clock+=dt/1000;elapsed+=dt
        let step=transitionDt/(isPaper?430:340)
        if(id!==current){
          if(step>=amount){step-=amount;current=id;amount=0;elapsed=0}
          else {amount-=step;step=0}
        }
        amount=min(1,amount+step)
      }
      const t=tau*(elapsed%catalog[kind].periods[current])/catalog[kind].periods[current]
      const open=draw(current,amount,t,clock)
      const phase=amount<1?'changing':current
      if(svg.dataset.form!==phase)svg.dataset.form=phase
      return current==='glide'?(isPaper?open:amount):0
    }
  }
  return {catalog,create}
})()
