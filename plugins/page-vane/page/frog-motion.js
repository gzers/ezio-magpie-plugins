'use strict'

// Eight articulated transition poses precede each looping strip. Keep decoded images
// only for the active board / preview and their next targets, never for the gallery.
const vaneFrog = (() => {
  const clips = new Map([
    ['frog',       [0,48,3240,'惊鸿一瞥']],
    ['frog-rest',  [1,48,3680,'打坐']],
    ['frog-laugh', [2,64,3120,'捧腹大笑']],
    ['frog-guard', [3,32,2400,'上掌下拳',20,600]],
  ])
  function load(id) {
    const [index,count,ms,,intro=0,introMs=0]=clips.get(id), img=new Image()
    img.decoding='async'
    img.src=`figures/acting/act-${index}.webp?v=12`
    // Guard only: the loop is followed by the hop and its own narrow-stance
    // entrance bridge. The ordinary bridge returns from the planted stance.
    return {id,img,count,ms,index,intro,introMs,entering:intro>0}
  }
  function create(poster){
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=288
    canvas.className='frog-player';canvas.setAttribute('aria-hidden','true')
    canvas.dataset.articulated='';canvas.hidden=true
    poster.after(canvas)
    const ctx=canvas.getContext('2d')
    let current,next,frame=0,last,bridge=0
    const base=poster.getAttribute('src')
    function paint(id,key,dt,still,transitionDt=dt){
      if(canvas.dataset.poseState!==(key||'fixed'))canvas.dataset.poseState=key||'fixed'
      if(still){
        // Reduced motion / offline pages may not receive another frame after load.
        if(!canvas.hidden||canvas.dataset.action!==id){
          canvas.hidden=true;canvas.dataset.action=id
          poster.src=`figures/acting/frog-${id}.webp?v=12`
          current=next=last=null;frame=bridge=0
        }
        return
      }
      if(canvas.dataset.action!==id||(!current&&!next)){
        canvas.dataset.action=id
        next=current?.id===id?null:load(id)
      }
      if(next?.img.naturalWidth&&!current){
        current=next;next=null;frame=0;bridge=0
      }
      if(!current)return
      // Retreat to the closer end of the loop, then to the neutral key pose. A new
      // target can reverse the transition immediately. There is no FIFO of events.
      const leaving=Boolean(next?.img.naturalWidth)
      if(current.entering && bridge===0){
        // Finish an interrupted hop forwards. Dispatch and retry can share one
        // stance, so only a new action (never a change of key) starts a hop.
        frame+=(leaving?transitionDt:dt)*current.intro/(leaving?145:current.introMs)
        if(frame>=current.intro){current.entering=false;frame=0}
      }else if(leaving){
        if(frame>0){
          // Once the glance has opened, finish forwards so the glint cannot replay in reverse.
          const pivot=current.id==='frog'?18:current.count/2
          const rewind=frame<=pivot
          const delta=transitionDt*(rewind?pivot:current.count-pivot)/205
          frame=rewind?Math.max(0,frame-delta):frame+delta
          if(frame>=current.count)frame=0
        }else{
          bridge=Math.min(8,bridge+transitionDt/20)
          if(bridge===8){current=next;next=null}
        }
      }else{
        if(bridge>0)bridge=Math.max(0,bridge-transitionDt/22)
        else frame=(frame+dt*current.count/current.ms)%current.count
      }
      const {count,intro,entering}=current
      const start=8+(entering?count:0)
      const end=start+(entering?intro:count)
      const neutral=entering?end:0
      const n=bridge>0?neutral+8-Math.ceil(bridge):start+Math.floor(frame)
      const fraction=bridge>0?0:Math.floor((frame%1)*5)/5
      const tag=`${current.index}-${n}-${fraction}`
      if(last===tag)return
      last=tag
      ctx.clearRect(0,0,288,288)
      const draw=i=>ctx.drawImage(current.img,(i%8)*288,Math.floor(i/8)*288,288,288,0,0,288,288)
      if(fraction){
        ctx.globalAlpha=1-fraction
        draw(n)
        ctx.globalCompositeOperation='lighter'
        ctx.globalAlpha=fraction
        draw(n+1===end?8:n+1)
        ctx.globalAlpha=1
        ctx.globalCompositeOperation='source-over'
      }else draw(n)
      canvas.dataset.frame=tag
      canvas.hidden=false
    }
    return {paint,remove(){canvas.remove();canvas.width=canvas.height=0;current=next=null;if(poster.getAttribute('src')!==base)poster.src=base}}
  }
  return {create,actions:new Map([...clips].map(([id,row])=>[id,row[3]])),duration:id=>clips.get(id)[2]+(clips.get(id)[5]||0)}
})()
