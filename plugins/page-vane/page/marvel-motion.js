'use strict'

// Square, transparent renders of the four film cues. Each row-major sheet
// contains 120 loop frames, 11 exit frames and 13 entry frames at 24 fps.
const vaneMarvel = (() => {
  const actions=new Map([['assemble','复仇者联盟'],['fantastic','神奇四侠'],['mutant','X 战警'],['doom','毁灭博士']])
  const periods=Object.fromEntries([...actions.keys()].map(id=>[id,5000]))
  // Phase zero is the resting end of the entry turn (frame 13 in the film).
  const exits={assemble:[0,.34,.69],fantastic:[0,.25,.5,.75],mutant:[0,.32,.78],doom:[0,.33,.68]}
  const still=id=>'figures/acting/avengers-'+id+'.webp?v=15'
  const side=216, columns=12, frames=120, exitMs=435, entryMs=530
  function load(id){
    const img=new Image()
    img.decoding='async'
    img.src='figures/acting/marvel/'+id+'.webp?v=1'
    return {id,img}
  }

  // Keep phase changes within a binding visible, without restarting its film.
  function accent(c,key,ms){
    const incoming=key==='arrival'||key==='retry'
    const flow=incoming||key==='dispatch'||key==='output'
    if(!flow&&(!['failure','cancel','dropped'].includes(key)||ms>=1300))return
    c.save()
    c.translate(side/2,side/2)
    c.lineCap='round'
    const arc=(r,angle,half)=>{
      c.beginPath();c.arc(0,0,r,angle-half,angle+half);c.stroke()
    }
    if(flow){
      const u=(ms%1650)/1650
      c.globalAlpha=Math.sin(Math.PI*u)**2*.85
      c.strokeStyle=key==='retry'?'#ffc16a':'#bdeaff'
      c.lineWidth=2.5
      arc(85+18*(incoming?1-u:u),key==='arrival'||key==='output'?Math.PI:0,.29)
    }else{
      const u=ms/1300
      c.globalAlpha=Math.sin(Math.PI*u)*.85
      c.strokeStyle=key==='failure'?'#a2ffca':'#cee9ff'
      c.lineWidth=2
      const count=key==='cancel'?2:8
      for(let i=0;i<count;i++){
        if(key==='dropped'&&i%3===0)continue
        arc(102-25*u,i*2*Math.PI/count,key==='cancel'?1.4*(1-u):.21)
      }
    }
    c.restore()
  }

  function create(poster){
    const canvas=document.createElement('canvas')
    canvas.className='marvel-player';canvas.setAttribute('aria-hidden','true')
    canvas.width=canvas.height=side;canvas.hidden=true
    poster.after(canvas)
    const c=canvas.getContext('2d'), original=poster.getAttribute('src')
    let current,next,action,signal,elapsed=0,eventTime=0,turn=0,entering=false,last
    function showPoster(id){
      const url=still(id)
      if(poster.getAttribute('src')!==url)poster.src=url
      canvas.hidden=true
      last=undefined
    }
    function cell(n){
      c.drawImage(current.img,n%columns*side,Math.floor(n/columns)*side,side,side,0,0,side,side)
    }
    function draw(){
      if(!current.img.naturalWidth){showPoster(current.id);return}
      const loop=(13+Math.floor(elapsed*frames/periods[current.id]))%frames
      const frame=!turn?loop:entering?131+Math.min(12,Math.floor((1-turn)*13)):120+Math.min(10,Math.floor(turn*11))
      const tag=current.id+'-'+frame+'-'+signal
      if(last===tag)return
      last=tag
      canvas.dataset.frame=String(frame)
      c.clearRect(0,0,side,side)
      // Ease an immediate cut from any loop position into the filmed turn.
      if(turn&&!entering&&turn<.30){
        c.globalAlpha=1-turn/.30
        cell(loop)
        c.globalAlpha=turn/.30
        c.globalCompositeOperation='lighter'
        cell(frame)
        c.globalCompositeOperation='source-over'
        c.globalAlpha=1
      }else cell(frame)
      if(!turn)accent(c,signal,eventTime)
      canvas.hidden=false
    }
    function paint(id,key,dt,rest,transitionDt=dt){
      if(action!==id){action=id;canvas.dataset.action=id}
      if(signal!==key){signal=key;eventTime=0;canvas.dataset.poseState=key||'fixed'}
      if(rest||!c){
        current=next=null;turn=elapsed=eventTime=0;entering=false
        canvas.dataset.form=id
        showPoster(id)
        return
      }
      // At most one active sheet and one incoming sheet, only while playing.
      // A cold or missing sheet stays on its own poster, with no async writes.
      if(!current || (!current.img.complete && current.id!==id)){
        current=load(id);showPoster(id)
      }
      if(current.id===id)next=null
      else if(next?.id!==id)next=load(id)
      if(!current.img.complete){canvas.dataset.form='changing';return}
      if(next||turn){
        // Reverse on the same side of the flare. Only the latest requested
        // face can cross the midpoint, even when the signal changes mid-turn.
        const ms=entering?entryMs:exitMs
        turn=Math.max(0,Math.min(1,turn+(next?1:-1)*transitionDt/ms))
        if(turn===1 && next?.img.complete){
          current=next;next=null;entering=true;elapsed=eventTime=0
        }else if(!turn)entering=false
      }else{
        elapsed=(elapsed+dt)%periods[id]
        eventTime+=dt
      }
      const form=turn||next?'changing':id
      if(canvas.dataset.form!==form)canvas.dataset.form=form
      draw()
    }
    return {paint,
      get phase(){return current?elapsed/periods[current.id]:0},
      get action(){return action},
      get crossing(){return canvas.dataset.form==='changing'?action:null},
      remove(){
        canvas.remove();canvas.width=canvas.height=0;current=next=null
        if(poster.getAttribute('src')!==original)poster.src=original
      },
    }
  }
  return {create,actions,periods,exits,still}
})()
