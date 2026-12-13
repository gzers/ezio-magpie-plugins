'use strict'

// The existing frog portrait ID doubles as its base action in legacy combinations.
window.vanePoseReview = (() => {
  const poses = new Map([['frog','惊鸿一瞥'],['frog-rest','打坐'],['frog-laugh','捧腹大笑'],['frog-guard','上掌下拳']])
  const states = [
    ['idle','空闲'], ['arrival','收到请求'], ['dispatch','首次发送'],
    ['retry','重试 / 改道'], ['output','内容回传'],
    ['success','最终成功'], ['failure','最终失败'],
    ['cancel','已取消'], ['dropped','结果未知'],
  ]
  const keys=states.map(row=>row[0])
  const thumbnail=(figure,id)=>`figures/acting/${figure}-${id}.webp?v=15`
  const birds=vaneBirdMotion.library
  // Older combinations referenced a different action for every routing event.
  const previous={bird:{rise:'soar',beat:'soar',bank:'descend',sail:'glide',seek:'fold'},
    frog:{'frog-parry':'frog-guard','frog-wave':'frog','frog-sigh':'frog-rest','frog-pray':'frog-rest','frog-peek':'frog'}}
  const renamed={
    spirit:{fold:'flame',descend:'plume',soar:'lotus'},
    paper:{fold:'sheet',descend:'boat',ball:'boat',soar:'plane'},
    classic:{soar:'blossom'},
  }
  function actionId(id,value){
    const aliases=id==='frog'?previous.frog:previous.bird
    const old=Object.hasOwn(aliases,value)?aliases[value]:value
    const map=Object.hasOwn(renamed,id)&&renamed[id]
    return map&&Object.hasOwn(map,old)?map[old]:old
  }
  function migrate(bindings){
    if(!record(bindings))return bindings
    for(const [id,rules] of Object.entries(bindings)){
      if(!record(rules))continue
      for(const [key,value] of Object.entries(rules)){
        if(typeof value==='string')rules[key]=actionId(id,value)
      }
    }
    return bindings
  }
  const record = value => value && typeof value==='object' && !Array.isArray(value)
  function valid(bindings) {
    return record(bindings) && Object.entries(bindings).every(([id,rules])=>{
      if(!record(rules)||!Object.hasOwn(birds,id))return false
      const actions=birds[id].actions
      return Object.entries(rules).every(([key,pose])=>['speed','transition'].includes(key)?Number.isFinite(pose)&&pose>=.25&&pose<=3:key==='base' ? id!=='frog'&&actions.has(pose) :
        keys.includes(key)&&(pose==='fixed'||actions.has(pose)))
    })
  }
  function resolve({mood,signal,result,attempt},active=[]) {
    if(['history','offline','replay'].includes(mood))return null
    const step = flow => flow.phase==='responding'?'output':flow.phase==='attempt_done'||flow.attempt>1?'retry':
      flow.phase==='attempt'?'dispatch':flow.phase==='started'?'arrival':null
    const busy = new Set(active.map(step))
    for(const key of ['output','retry','dispatch','arrival'])if(busy.has(key))return key
    if(signal==='done')return ['success','failure','cancel'].includes(result)?result:'dropped'
    if(signal==='dropped'||signal==='unknown')return 'dropped'
    return step({phase:signal,attempt})||'idle'
  }
  let preview
  function caption(id,bindings,key,fixed){
    const bird=birds[id], action=vaneBirdMotion.action(id,bindings?.[id],key,fixed)
    return `${key?states.find(row=>row[0]===key)[1]:'基础形态'} → ${bird.actions.get(action)}`
  }
  // Mount shared select popovers once per drawer. Reopening a card only resets its draft.
  function mount(stage) {
    const tabs=document.createElement('div'), sheet=document.createElement('section')
    tabs.className='node-loads pose-tabs';tabs.setAttribute('role','group');tabs.setAttribute('aria-label','形象设置')
    tabs.innerHTML='<button type="button" data-pose-view="fixed">基础形态</button><button type="button" data-pose-view="rules">状态绑定</button>'
    sheet.className='pose-rules'
    sheet.innerHTML=`<div class="pose-tools"><button type="button" data-pose-all>全部用基础</button><button type="button" data-pose-reset>恢复推荐</button></div>
      <div class="pose-list"></div><details><summary>并发与回退规则</summary><p>有请求时持续播放「请求中」的动作。已导入的分阶段绑定会保留，重新选择后整组生效。</p><p>有多路请求时，回传优先，其次是重试、首次发送、收到请求。单路结束不打断其他请求。</p><p>历史、回放和离线时使用基础形态。灵鸟和纸鹤跟随请求时，结果显示约 3 秒后回到空闲。</p></details>`
    tabs.hidden=sheet.hidden=true
    const follow=document.createElement('button')
    follow.type='button';follow.dataset.livePose='';follow.textContent='跟随请求';follow.hidden=true
    sheet.querySelector('.pose-tools').prepend(follow)
    const sequence=document.createElement('button')
    sequence.type='button';sequence.dataset.poseSequence='';sequence.textContent='连播四态'
    const nowPlaying=document.createElement('span')
    nowPlaying.className='pose-now'
    let cycling=false, elapsed=0, audition, order
    function step(dt){
      if(!cycling)return
      elapsed+=dt
      const period=birds[figure].periods?.[audition]??(isBird?vaneBirdClips[figure][audition][0]:vaneFrog.duration(audition))
      const bridge=figure==='paper'?860:figure==='spirit'?680:figure==='frog'?580:0
      if(elapsed<period/(draft.speed||1)+bridge/(draft.transition||1))return
      elapsed=0
      audition=order[order.indexOf(audition)+1]
      cycling=!!audition
      update()
    }
    function setPreview(key){
      cycling=false;elapsed=0;audition=undefined;picked=key;update()
    }
    sequence.onclick=()=>{
      if(cycling){setPreview(undefined);return}
      cycling=true;elapsed=0;picked=undefined;audition=order[0];update()
    }
    function syncMotion(){
      sequence.disabled=reducedMotion||!state.motion||stage.querySelector('.look-art')?.dataset.still!==undefined
      if(sequence.disabled){cycling=false;audition=undefined}
      sequence.textContent=sequence.disabled?'动效已停':cycling?'停止连播':'连播四态'
      sequence.setAttribute('aria-pressed',String(cycling))
    }
    motionPreference.addEventListener('change',syncMotion)
    stage.before(tabs);stage.after(sheet)
    let figure, saved, isBird, picked, recommended
    const prior=()=>saved?.[figure]||{}
    let fixed, draft, change, controls, facts
    const timing=document.createElement('div')
    timing.className='node-tuning form-timing';timing.hidden=true
    const rates=[['speed','动画速度'],['transition','过渡速度']].map(([key,label])=>{
      const box=document.createElement('div');box.className='node-factor'
      const attrs='min="0.25" max="3" value="1"'
      box.innerHTML=`<span>${label}</span><div class="vane-padding-controls"><input type="range" aria-label="${label}滑块" ${attrs} step="0.05"><label class="vane-padding-number"><input type="number" aria-label="${label}倍率" ${attrs} step="any" inputmode="decimal"><span aria-hidden="true">×</span></label></div>`
      timing.append(box)
      const [range,num]=box.querySelectorAll('input')
      range.oninput=()=>{num.value=range.value;draft[key]=range.valueAsNumber;update()}
      num.oninput=()=>{if(num.validity.valid&&Number.isFinite(num.valueAsNumber)){range.value=num.value;draft[key]=num.valueAsNumber;update()}}
      num.onblur=()=>{num.value=draft[key]??1}
      return {key,range,num}
    })
    const rows=vaneBirdMotion.groups.map(({id,label,keys:members,hint})=>{
      const row=document.createElement('div'), select=document.createElement('select')
      row.className='pose-row';row.dataset.poseGroup=id
      const img=new Image(30,30);img.alt=''
      const test=document.createElement('button')
      test.type='button';test.dataset.try=id;test.hidden=true
      const title=document.createElement('span');title.textContent=label
      if(hint){
        const detail=document.createElement('small');detail.textContent=hint;title.append(detail)
      }
      test.setAttribute('aria-label',`试播${label}`)
      const previewGroup=()=>{
        const live=vaneBirdMotion.liveKey(figure)
        setPreview(members.includes(live)?live:members[0])
      }
      test.onclick=previewGroup
      test.append(title,img)
      row.append(test)
      select.setAttribute('aria-label',`${label}的绑定`)
      select.onchange=()=>{
        for(const key of members)draft[key]=select.value
        previewGroup()
      }
      row.append(select);sheet.querySelector('.pose-list').append(row)
      return {members,select,test,img}
    })
    mountVaneSelects(sheet)
    let exported
    function refresh(){
      if(!tabs.hidden){
        syncMotion()
        sequence.hidden=nowPlaying.hidden=sheet.hidden
        vaneBirdMotion.test(sheet.hidden?null:picked,exported,cycling?step:null,fixed,audition)
        const stateKey=picked??vaneBirdMotion.liveKey(figure)
        nowPlaying.textContent=cycling?`${order.indexOf(audition)+1} / 4 · ${birds[figure].actions.get(audition)}`:caption(figure,exported,stateKey,fixed)
        const poster=stage.querySelector('.look-art[data-still] .mini-hub')
        if(poster){
          const id=vaneBirdMotion.action(figure,exported?.[figure],sheet.hidden?null:stateKey,fixed)
          let icon=poster.querySelector('.action-poster')
          if(!icon){icon=new Image();icon.alt='';icon.className='action-poster';poster.append(icon)}
          icon.src=thumbnail(figure,id)
        }
        for(const {test,members} of rows)test.setAttribute('aria-pressed',String(!cycling&&members.includes(stateKey)))
        follow.setAttribute('aria-pressed',String(!cycling&&picked===undefined))
        follow.textContent=!cycling&&picked===undefined?'跟随请求':'恢复跟随'
      }
    }
    function update(){
      const edits={}
      for(const {key} of rates)if(draft[key]&&draft[key]!==1)edits[key]=draft[key]
      if(isBird&&fixed!==birds[figure].base)edits.base=fixed
      // Keep existing per-phase overrides intact until the user changes a group.
      for(const key of keys){
        if(draft[key]&&draft[key]!==recommended[key])edits[key]=draft[key]
      }
      for(const {members,select,img} of rows){
        const choices=new Set(members.map(key=>edits[key]??recommended[key]))
        const mixed=choices.size>1, choice=choices.values().next().value
        const legacy=select.querySelector('[data-legacy]')
        if(mixed&&!legacy){
          const option=new Option('保留旧绑定','')
          option.dataset.legacy='';option.disabled=true;select.prepend(option)
        }else if(!mixed)legacy?.remove()
        select.value=mixed?'':choice
        img.hidden=mixed
        const url=thumbnail(figure,choice==='fixed'?fixed:choice)
        if(img.getAttribute('src')!==url)img.src=url
      }
      syncVaneSelects(sheet)
      if(isBird)for(const button of controls.children)button.setAttribute('aria-pressed',String(button.dataset.shortcut===fixed))
      sheet.querySelector('[data-pose-all]').disabled=rows.every(({select})=>select.value==='fixed')
      sheet.querySelector('[data-pose-reset]').disabled=!keys.some(k=>Object.hasOwn(edits,k))
      exported={...saved}
      if(Object.keys(edits).length)exported[figure]=edits
      else delete exported[figure]
      preview={id:fixed,bindings:edits,figure,exported,picked,audition:cycling?birds[figure].actions.get(audition):null}
      change(exported)
      refresh()
      window.dispatchEvent(new Event('vane-pose-draft'))
    }
    function show(rulesView) {
      if(!rulesView){cycling=false;audition=undefined;picked=undefined}
      sheet.hidden=!rulesView
      stage.hidden=false
      if(controls)controls.hidden=rulesView
      timing.hidden=facts.hidden=rulesView
      for(const btn of tabs.children)btn.setAttribute('aria-pressed',String((btn.dataset.poseView==='rules')===rulesView))
      refresh()
    }
    follow.onclick=()=>setPreview(undefined)
    tabs.onclick=e=>{if(e.target.dataset.poseView)show(e.target.dataset.poseView==='rules')}
    sheet.querySelector('[data-pose-reset]').onclick=()=>{for(const k of keys)delete draft[k];setPreview(undefined)}
    sheet.querySelector('[data-pose-all]').onclick=()=>{for(const k of keys)draft[k]='fixed';setPreview(undefined)}
    for(const event of ['vane-viewchange','vane-form-idle'])window.addEventListener(event,()=>{if(stage.closest('[data-drawer=preview]')&&!sheet.hidden)refresh()})
    return {
      refresh,
      clear(){cycling=false;audition=undefined;stage.hidden=false;timing.hidden=tabs.hidden=sheet.hidden=true;sheet.querySelector('details').open=false},
      open(id,buttons,summary,bindings,onChange){
        controls=buttons;facts=summary;change=onChange;figure=id;saved=bindings||{};draft={...prior()};picked=undefined
        isBird=id!=='frog';const spec=birds[id]
        buttons.after(timing)
        for(const {key,range,num} of rates)range.value=num.value=draft[key]??1
        order=[...spec.actions.keys()]
        recommended=spec.recommended
        follow.hidden=false
        const options=()=>[...spec.actions].map(([key,name])=>new Option(name,key))
        for(const {select,test} of rows){
          test.hidden=false
          select.replaceChildren(new Option('沿用基础','fixed'),...options())
        }
        stage.append(sequence,nowPlaying)
        tabs.hidden=false;show(false)
        if(isBird){
          fixed=draft.base||spec.base
          for(const action of order){
            const button=document.createElement('button')
            button.type='button';button.dataset.shortcut=action
            button.innerHTML=`<img alt="" src="${thumbnail(id,action)}"><span>${spec.actions.get(action)}</span>`
            button.onclick=()=>{fixed=action;update()}
            controls.append(button)
          }
          update()
        }
      },
      select(id){fixed=id;update()},
    }
  }
  function liveCaption(){
    const data=vaneBirdMotion.liveState()
    return data?caption(data.kind,{[data.kind]:data.rules},data.key,data.fixed):''
  }
  return {liveCaption,liveKey:vaneBirdMotion.liveKey,poses,valid,migrate,actionId,mount,keys,resolve,caption,get draft(){return preview}}
})()
