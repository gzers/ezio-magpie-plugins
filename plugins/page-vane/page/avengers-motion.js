'use strict'

// The board owns the only clock. A pose loop and its turn have independent
// speeds. Routing signals can change the effects without restarting a loop.
const vaneAvengers = (() => {
  const {surface, load, circle, shade, fill, stroke, power}=vaneEmblems
  const {PI, sin, cos, abs, min, max}=Math, tau=PI*2
  const periods={assemble:3400, fantastic:2800, mutant:2200, doom:2700}
  const exits={assemble:[0,.5], fantastic:[0,.25,.5,.75], mutant:[0,.46], doom:[0,.5]}
  const actions=new Map([['assemble','复仇者联盟'],['fantastic','神奇四侠'],['mutant','X 战警'],['doom','毁灭博士']])
  const ease=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
  const pulse=(t,start,peak,end)=>ease((t-start)/(peak-start))*ease((end-t)/(end-peak))

  function glow(c,x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,'#ffffff')
    g.addColorStop(.17,color)
    g.addColorStop(1,color+'00')
    c.fillStyle=g
    c.fillRect(x-r,y-r,r*2,r*2)
  }
  function star(c,x,y,size,color) {
    glow(c,x,y,size,color)
    c.save()
    c.translate(x,y)
    c.scale(size,size)
    fill(c,new Path2D('M-1 0L-.14 -.1L0 -.7L.14 -.1L1 0L.14 .1L0 .7L-.14 .1Z'),'#ffffff')
    c.restore()
  }
  function discharge(c,path,color) {
    stroke(c,path,color+'38',9)
    stroke(c,path,color,4)
    stroke(c,path,'#fcffff',1.55)
  }
  // In the A-Symbol print the arrowhead is below the horizontal axis,
  // and the ring is centred lower than the top and foot of the A.
  function assemble(c,t) {
    const charge=pulse(t,.02,.26,.49), a=tau*t, angle=a-1.9
    star(c,69*cos(angle),9.5+69*sin(angle),7+6*sin(a)**2,'#b9ffb8')
    if(!charge)return
    const alpha=c.globalAlpha
    c.globalAlpha=alpha*charge
    star(c,34,25,10+11*charge,'#88faff')
    const bolt=pulse(t,.18,.25,.38)+.7*pulse(t,.3,.34,.44)
    if(!bolt)return
    c.globalAlpha=alpha*bolt
    c.translate(34,25)
    c.rotate(.055*sin(27*a))
    const path=new Path2D('M0 0L20 -9L14 -15L37 -32L31 -36L42 -58L32 -56L25 -75L-3 -88 M31 -36L13 -46L18 -54L8 -60 M0 0L19 11L15 17L28 22L14 27L4 45L-14 50')
    discharge(c,path,'#3cbdff')
    star(c,25,-75,16,'#75eaff')
  }

  function fantastic(c,t) {
    const a=t*tau, beat=sin(4*a), alpha=c.globalAlpha
    // Briefly light the star at the printed intersection of the two strokes.
    star(c,20,27,4+6*Math.max(0,beat),'#78efff')
    c.lineCap='round'
    c.rotate(a-.7)
    // A particle trail bends into a hot white tip. Each of the other three
    // sectors has a different silhouette, mass and response to the orbit.
    for(let i=13;i>=0;i--) {
      const u=i/13, angle=-u*.99, r=79+(4+2*u)*sin(5*a+i*1.7)
      c.globalAlpha=alpha*(1-.87*u)
      glow(c,r*cos(angle),r*sin(angle),13-7*u,i<4?'#ffcc37':'#ff5414')
    }
    c.globalAlpha=alpha
    fill(c,new Path2D('M80 7Q64 -4 72 -31L77 -19L81 -36Q90 -10 80 7Z'),'#ff9016')
    fill(c,new Path2D('M80 7Q73 1 79 -19L81 -10L84 -18Q85 -3 80 7Z'),'#fff5a1')
    c.rotate(PI/2)
    const field=circle(81,-.76,1.16)
    const ice=shade(c.createLinearGradient(0,-56,0,30),['#6edfff00','#48dcff73','#cbffffc7'])
    stroke(c,field,ice,11)
    stroke(c,field,'#dbfbff',2)
    star(c,81*cos(.4),81*sin(.4),9+2*beat,'#50deff')
    c.rotate(PI/2)
    for(let i=0;i<4;i++) {
      c.save()
      c.rotate(.17-i*.225)
      c.translate(81+3*sin(a*3+i),0)
      c.rotate(a*(i%2?2:-1))
      c.scale(1-i*.16,1-i*.16)
      const rock=new Path2D('M-9 -3L-2 -9L8 -6L10 3L3 9L-7 6Z')
      fill(c,rock,'#b74d1d')
      fill(c,new Path2D('M-9 -3L-2 -9L8 -6L3 2L-7 6Z'),'#ffb74f')
      stroke(c,rock,'#74341c',1.4)
      c.restore()
    }
    c.rotate(PI/2)
    const stretch=new Path2D()
    stretch.moveTo(60,-51)
    stretch.bezierCurveTo(90,-31-18*beat,67,-6,84,18+9*beat)
    stroke(c,stretch,'#0761da',8)
    stroke(c,stretch,'#83e8ff',3)
  }

  function mutant(c,t) {
    const beam=pulse(t,.01,.16,.41), alpha=c.globalAlpha
    if(beam) {
      c.save()
      c.scale(beam,1)
      const lens=shade(c.createLinearGradient(0,-12,0,12),['#ff152a00','#ff072b94','#fff6e9','#ff102da8','#ff152a00'])
      fill(c,new Path2D('M-99 0Q0 -26 99 0Q0 26 -99 0Z'),lens)
      fill(c,new Path2D('M-99 0L0 -4L99 0L0 4Z'),'#ff1837')
      fill(c,new Path2D('M-99 0L0 -1.8L99 0L0 1.8Z'),'#fff9de')
      star(c,0,0,25,'#ff3045')
      c.restore()
    }
    // Draw the claws from the tips. Their hot edges decay after the cut.
    c.rotate(.61)
    for(let i=-1;i<=1;i++) {
      const u=t-.52-(i+1)*.048
      if(u<=0||u>.33)continue
      const x=18*i, tip=-83+166*ease(u/.13)
      c.globalAlpha=alpha*pulse(u,0,.08,.33)
      const cut=new Path2D()
      cut.moveTo(x,-83)
      cut.quadraticCurveTo(x-9,(tip-83)/2,x,tip)
      stroke(c,cut,'#521528aa',7)
      stroke(c,cut,'#ff8933',4)
      stroke(c,cut,'#ffffef',2)
      star(c,x,tip,14,'#ff6233')
    }
  }

  function doom(c,t) {
    const a=t*tau, green='#4cff9e', alpha=c.globalAlpha
    // The seals pass behind the lettering, including during the entrance.
    c.save()
    c.globalCompositeOperation='destination-over'
    for(const dir of [1,-1]) {
      c.save()
      c.rotate(dir*a/3)
      const hex=new Path2D(), r=85+4*dir*cos(a*2)
      for(let i=0;i<6;i++) {
        const angle=i*PI/3
        hex.lineTo(r*cos(angle),r*sin(angle))
        if(i%2===0)star(c,r*cos(angle),r*sin(angle),8,green)
        stroke(c,circle(r-5,angle+.12,.8),'#84ffb5',1)
        stroke(c,circle(r-9,angle+.35,.34),'#2ef18f',2.5)
      }
      hex.closePath()
      stroke(c,hex,'#98ffbb',1.45)
      stroke(c,hex,'#00995999',5)
      c.restore()
    }
    const aura=shade(c.createRadialGradient(0,0,20,0,0,94),['#063627','#009e5a97','#00ac6700'])
    fill(c,circle(94),aura)
    c.restore()
    // Pull the last sparks into the two counters in the cover title.
    for(const x of [-23,14]) {
      c.globalAlpha=alpha
      glow(c,x,0,6+5*sin(a)**2,green)
      for(let i=0;i<5;i++) {
        const u=(i/5+2*t)%1, r=82*(1-u), angle=i*tau/5+Math.sign(x)*u*1.25
        c.globalAlpha=alpha*.88*sin(PI*u)
        glow(c,r*cos(angle)+x*u,r*sin(angle),3+4*u,green)
      }
    }
  }
  const powers={assemble,fantastic,mutant,doom}

  function signal(c,key,t) {
    // Group bindings select the face. Preserve the direction and the outcome
    // of the actual signal even when several groups share a single face.
    if(key==='arrival'||key==='dispatch'||key==='output'||key==='retry') {
      const side=key==='arrival'||key==='output'?-1:1
      const inward=key==='arrival'||key==='retry'
      c.scale(side,1)
      for(let i=0;i<2;i++) {
        const u=(t*2+i*.5)%1
        c.globalAlpha=sin(PI*u)**2
        const r=61+33*(inward?1-u:u)
        stroke(c,circle(r,-.31,.62),key==='retry'?'#ffaf41':'#a4fdff',4)
      }
    } else if(key==='success'||key==='failure'||key==='cancel'||key==='dropped') {
      const u=ease(t/.48)
      if(u===1)return
      c.globalAlpha=sin(PI*u)
      if(key==='cancel') {
        // Two retreating arcs leave the poles open as the field shuts down.
        for(const angle of [0,PI])stroke(c,circle(91-19*u,angle-1.48*(1-u),2.96*(1-u)),'#c1def0',4)
        return
      }
      const out=key==='success', r=out?41+54*u:96-40*u
      for(let i=0;i<8;i++) {
        c.rotate(PI/4)
        if(out) {
          stroke(c,circle(r,-.34,.68),'#ffffbf',2.6)
          star(c,r,0,8,'#ffb032')
        } else if(key==='failure') {
          const seal=new Path2D()
          seal.moveTo(r,-15);seal.lineTo(r-12,0);seal.lineTo(r,15)
          stroke(c,seal,'#a2ffcb',3)
        } else if(i%3)stroke(c,circle(r,-.34,.34),'#c1def0',2.6)
      }
    }
  }

  // Four radial plates turn on their long axes. Swap each face only when its
  // projected width is zero. Staggering keeps the silhouette readable mid-turn.
  const turns={
    assemble: {ms:640, twist:.36, delay:[0,2,3,1]},
    fantastic:{ms:730, twist:1.45, delay:[0,1,2,3]},
    mutant:   {ms:520, twist:.14, delay:[0,2,0,2]},
    doom:     {ms:760, twist:-1.08, delay:[3,2,1,0]},
  }
  function turn(c,from,to,t,phase) {
    const {twist,delay}=turns[to.id], ink=power(to.id)
    const open=sin(PI*t)**2
    c.save()
    c.rotate(twist*open)
    if(open)glow(c,0,0,60*open,ink)
    for(let i=0;i<4;i++) {
      const u=ease((t-delay[i]*.085)/.745), lift=sin(PI*u)
      const angle=i*PI/2+(to.id==='mutant'?PI/4:0)
      const width=abs(cos(PI*u))
      c.save()
      c.rotate(angle)
      c.translate(12*lift,0)
      c.scale(1-.11*lift,max(.001,width))
      const wedge=new Path2D('M-.4 0L104 -104.4V104.4Z')
      c.clip(wedge)
      c.rotate(-angle)
      c.drawImage((u<.5?from:to).img,-100,-100,200,200)
      c.rotate(angle)
      c.globalAlpha=lift
      c.clip(circle(73))
      stroke(c,wedge,ink,5)
      c.restore()
    }
    c.globalAlpha=open
    if(to.id==='assemble') {
      for(let i=0;i<3;i++) {
        c.rotate(tau/3)
        discharge(c,new Path2D('M0 0L31 -15L29 -6L63 -27L58 -17L86 -36'),ink)
      }
    } else if(to.id==='mutant') {
      for(const angle of [-PI/4,PI/4]) {
        c.save()
        c.rotate(angle)
        discharge(c,new Path2D('M-88 0H88'),ink)
        c.restore()
      }
    } else {
      const count=to.id==='doom'?6:4
      for(let i=0;i<count;i++) {
        c.rotate(tau/count)
        const arc=count===6?new Path2D('M73 -42L73 42'):circle(84,-.6,1.13)
        const color=count===6?ink:['#ff8a24',ink,'#ffbb51','#336aff'][i]
        discharge(c,arc,color)
        star(c,73,42,12,color)
      }
    }
    star(c,0,0,37,ink)
    c.restore()
    // The power contracts with the departing rim and unfolds at the far end.
    if(t<.2||t>.8) {
      c.save()
      const strength=ease(1-min(t,1-t)*5)
      c.scale(.84+.16*strength,.84+.16*strength)
      c.globalAlpha=strength
      if(t<.2)powers[from.id](c,phase)
      else powers[to.id](c,0)
      c.restore()
    }
  }

  function show(c,face,t,key,eventTime) {
    c.drawImage(face.img,-100,-100,200,200)
    // A narrow moving reflection stays clipped to the prepared artwork.
    const x=240*t-120
    c.save()
    c.globalCompositeOperation='source-atop'
    c.fillStyle=shade(c.createLinearGradient(x-25,0,x+23,18),['#fff0','#fff1','#fff6','#fff0'])
    c.fillRect(-80,-82,160,166)
    c.restore()
    c.save()
    powers[face.id](c,t)
    c.restore()
    c.save()
    signal(c,key,eventTime)
    c.restore()
  }

  function create(poster) {
    const c=surface(320), canvas=c.canvas
    canvas.className='avengers-player'
    canvas.setAttribute('aria-hidden','true')
    canvas.hidden=true
    poster.after(canvas)
    for(const id of actions.keys())load(id)
    let pending
    let current, next, progress=0, time=0, eventTime=0, previousKey
    function paint(id,key,dt,still,transitionDt=dt) {
      const target=load(id)
      // The first paint may be the only paint on a reduced-motion board.
      // Resume only the latest request and never resurrect a disposed player.
      if(!target.img.complete) {
        if(pending?.target!==target)target.ready.then(()=>{
          if(pending?.target===target)paint(id,pending.key,0,pending.still)
        })
        pending={target,key,still}
        return
      }
      pending=null
      if(!target.img.naturalWidth)return
      if(still||!current) {
        if(current?.id!==id)current=target
        next=null
        progress=time=eventTime=0
      } else if(!next && current.id!==id) {
        next=target
        progress=0
      }
      if(key!==previousKey) {
        previousKey=key
        eventTime=0
      }
      if(next) {
        // Reverse an interrupted turn in place. A third request leaves by
        // the nearer end and uses only the latest target on the next paint.
        const reverse=current.id===id || (next.id!==id && progress<.5)
        progress+=(reverse?-1:1)*transitionDt/turns[next.id].ms
        if(progress>=1 || (reverse && progress<=0)) {
          // Reversing back to the original face must keep its orbital phase.
          if(progress>=1){current=next;time=0}
          next=null
          progress=eventTime=0
        }
      } else if(!still) {
        time=(time+dt)%periods[id]
        eventTime+=dt
      }
      const changing=next||current.id!==id
      const frame=still?'still':next?'turn-'+Math.round(progress*1000):String(Math.round(time))
      if(canvas.dataset.frame===frame && canvas.dataset.action===id && canvas.dataset.poseState===(key||'fixed'))return
      canvas.dataset.frame=frame
      const form=changing?'changing':id
      if(canvas.dataset.action!==id)canvas.dataset.action=id
      if(canvas.dataset.form!==form)canvas.dataset.form=form
      if(canvas.dataset.poseState!==(key||'fixed'))canvas.dataset.poseState=key||'fixed'
      c.clearRect(-100,-100,200,200)
      if(next)turn(c,current,next,progress,time/periods[current.id])
      else if(still)c.drawImage(current.img,-100,-100,200,200)
      else show(c,current,time/periods[current.id],key,eventTime/periods[current.id])
      if(canvas.hidden)canvas.hidden=false
    }
    return {paint,
      get phase(){return current && time/periods[current.id]},
      get action(){return canvas.dataset.action},
      get crossing(){return canvas.dataset.form==='changing'?canvas.dataset.action:null},
      remove(){canvas.remove();canvas.width=canvas.height=0;pending=current=next=null},
    }
  }
  return {create,actions,periods,exits}
})()
