'use strict'

// Re-drawn from the supplied 2015 chart. A repeated number across the rim
// or on an island always travels to the same landmark.
function vaneDomainAtlas(root,visit){
  const $=sel=>root.querySelector(sel),atlas=$('#vane-world-atlas'),list=$('.district-list')
  const map=$('.atlas-map'),caption=$('.map-caption'),input=$('.atlas-search input')
  const all=vaneWorldDistricts,byId=id=>all.find(c=>c.id===id),pad=n=>String(n).padStart(2,'0')
  const layers={
    sky:{label:'空中',name:'新阿提兰',text:'异人族的浮城悬在双城交界处，两侧的升降光带汇入环形基座。',pose:[0,7,111,45,11]},
    left:{label:'616',name:'616 曼哈顿',text:'西侧楼顶是倾向蓝色的街灯，光幕从双城交界向外展开。',pose:[-36,0,54,42,12]},
    right:{label:'1610',name:'1610 曼哈顿',text:'东侧楼群略微偏转，金色光幕沿着另一套街道回流。',pose:[36,0,54,41,12]},
    below:{label:'地下',name:'怪物之城',text:'南侧的拱洞露出地下城的剖面，暗金色灯火在石柱之间呼吸。',pose:[0,-45,16,63,14]}
  }
  const filterSets=[['全部',null],['王庭与秘境',[4,9,10,11,14,15,18,19,29,37]],['城市群',[2,5,6,7,8,12,16,17,20,21,22,23,26,27,30,32,33,34,36]],['边境',[1,3,13,24,25,28,31,35,38,39,40,41]]]
  let group=0,selected='',showing=0,filtered=all,lastKey,buttons=[],paths=[],pins=[]
  const borders=[
    'M110 85H535L491 116L468 131L436 128L431 141L418 136L402 124L390 138L376 150L360 153L346 142L328 144L312 123L297 139L279 152L259 159L248 147L225 149L215 157L182 148L171 155L150 150L146 136L121 126Z',
    'M416 138L426 139L429 154L419 164L407 149Z M409 179L417 175L422 180L416 185Z',
    'M12 183L77 187L98 178L114 195L110 229L91 257L111 278L99 300L82 312L80 342L52 351L7 301Z M649 147L729 186L719 365L622 376L625 339L646 297L657 255L641 226Z',
    'M112 175L133 183L147 202L137 223L121 232L111 229L114 195Z',
    'M91 257L111 229L124 235L139 273L134 298L108 302L99 300L111 278Z',
    'M121 232L137 223L147 202L172 218L166 251L151 266L139 273L124 235Z',
    'M149 189L165 191L181 205L178 214L163 215Z',
    'M139 273L151 266L166 251L172 239L193 242L198 265L189 286L171 293L157 286L134 298Z',
    'M147 202L161 209L181 222L212 224L226 215L225 237L201 259L193 242L172 239L172 218Z',
    'M207 294L231 280L275 270L294 286L296 311L273 335L248 353L230 335L207 332Z',
    'M193 242L201 259L211 265L211 290L201 295L189 286L198 265Z',
    'M211 290L211 265L201 259L225 237L226 215L238 200L263 196L288 209L305 253L290 264L294 286L275 270L231 280Z',
    'M296 311L316 301L338 315L320 348L315 370L287 354L284 329Z',
    'M288 209L303 192L321 218L328 246L338 258L305 253Z',
    'M294 286L290 264L305 253L338 258L331 276L322 286L316 301L296 311Z',
    'M270 335L284 329L287 354L273 361L258 355Z',
    'M253 359L267 353L276 365L267 373L255 369Z',
    'M325 224L334 221L336 233L330 241L323 234Z',
    'M338 258L347 229L366 220L388 229L391 248L417 272L408 298L406 318L389 311L377 293L348 275Z',
    'M332 252L345 250L355 264L347 275L331 276L327 264Z',
    'M316 301L322 286L331 276L348 275L377 293L389 311L375 325L354 319L338 315Z',
    'M338 315L354 319L375 325L389 311L406 318L422 332L444 333L450 350L432 363L401 382L377 360L353 360L315 375L320 348Z',
    'M276 365L287 354L305 363L296 377L281 378Z',
    'M296 377L305 363L320 366L335 382L322 402L288 396Z',
    'M320 366L353 360L377 360L401 382L416 398L389 410L322 410L322 402L335 382Z',
    'M401 382L415 360L431 347L445 365L443 375L409 396Z',
    'M464 262L477 242L519 242L546 265L554 295L543 324L519 329L490 345L477 317L460 283Z',
    'M433 358L444 347L457 351L465 371L452 381L442 375Z',
    'M408 275L424 269L431 234L448 229L477 242L464 262L460 283L441 291L411 288Z',
    'M481 199L504 199L515 188L552 197L565 229L546 265L519 242L477 242L482 229Z',
    'M546 265L570 251L590 251L613 226L641 226L657 255L646 297L625 339L622 361L600 355L584 367L544 352L543 324L554 295Z',
    'M559 207L570 190L598 183L615 206L613 226L590 251L570 251L546 265L565 229Z',
    'M615 206L640 207L645 230L628 246L624 228Z',
    'M431 234L451 207L470 215L481 199L482 229L477 242L448 229Z',
    'M505 372L524 370L543 385L533 411L510 406L497 397Z',
    'M490 345L519 329L543 324L544 352L530 367L508 360Z',
    'M49 350L101 331L121 344L142 369L164 372L174 394L206 395L225 379L246 395L272 386L287 398L306 414L101 435Z M532 363L544 352L584 367L600 355L622 361L681 348L640 415L535 415L542 391Z',
    'M105 422L203 417L189 454L219 479L110 463Z M482 417L621 417L560 482L442 492L452 466Z',
    'M203 417L261 413L278 426L299 428L316 472L303 500L219 479L189 454Z',
    'M299 414L470 414L451 448L419 453L381 485L347 469L330 448Z',
    'M91 425Q324 394 653 419L647 426Q333 401 94 432Z'
  ]
  const duplicate=[[3,672,267],[37,590,393],[38,540,441]]
  const svg=(tag,attrs)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el}
  const chart=svg('svg',{viewBox:'5 57 720 458','aria-hidden':'true'})
  chart.innerHTML=`<defs><clipPath id="atlas-world-edge"><ellipse cx="363" cy="286" rx="339" ry="205"/></clipPath><radialGradient id="atlas-sea"><stop stop-color="#225569"/><stop offset="1" stop-color="#102f42"/></radialGradient></defs>
    <ellipse cx="363" cy="286" rx="345" ry="211" fill="none" stroke="#789690" stroke-dasharray="1 4"/>
    <ellipse cx="363" cy="286" rx="340" ry="206" fill="url(#atlas-sea)" stroke="#a6c6bd"/>`
  const land=svg('g',{'clip-path':'url(#atlas-world-edge)'})
  chart.append(land);map.append(chart)
  for(const c of all){
    const path=svg('path',{d:borders[c.no-1],fill:c.ink,'data-no':c.no})
    land.append(path);paths.push(path)
    const row=document.createElement('button')
    row.type='button';row.className='vane-button';row.dataset.city=c.id;row.style.setProperty('--ink',c.ink)
    row.innerHTML=`<span>${pad(c.no)}</span><div><strong>${c.name}</strong><small>${c.faction}</small></div><em>${c.landmark}</em>`
    row.onpointerenter=row.onfocus=()=>preview(c)
    row.onclick=()=>fly(c)
    list.append(row);buttons.push(row)
  }
  for(const [no,x,y] of [...all.map(c=>[c.no,c.pin[0]*.609,c.pin[1]*.609]),...duplicate]){
    const g=svg('g',{transform:`translate(${x},${y})`,'data-no':no}),label=svg('text',{y:4})
    label.textContent=no;g.append(svg('circle',{r:no===41?10.8:10}),label);chart.append(g);pins.push(g)
  }
  const target=e=>all[Number(e.target.closest('[data-no]')?.dataset.no)-1]
  chart.onpointermove=e=>{const c=target(e);if(c)preview(c)}
  chart.onclick=e=>{const c=target(e);if(c)fly(c)}
  function fly(c,layer=''){
    if(atlas.matches(':popover-open'))atlas.hidePopover()
    $('.hit').focus({preventScroll:true});visit(c.id,layer)
  }
  function preview(c){
    if(!c||showing===c.no)return
    showing=c.no;caption.style.setProperty('--ink',c.ink)
    caption.innerHTML=`<div><span>${pad(c.no)}</span><strong>${c.name}</strong><small>${c.english}</small></div><b>${c.landmark}　·　${c.effect}</b><p>${c.note}</p>`
    for(const el of [...paths,...pins])el.classList.toggle('lit',Number(el.dataset.no)===c.no)
    for(const row of buttons)row.classList.toggle('lit',row.dataset.city===c.id)
  }
  const filters=filterSets.map(([label],i)=>{
    const b=document.createElement('button');b.type='button';b.className='vane-button';b.textContent=label
    b.onclick=()=>{group=i;filter()};$('.atlas-filters').append(b);return b
  })
  function filter(){
    const q=input.value.trim().toLowerCase().replace(/^#/,''),set=filterSets[group][1]
    filtered=all.filter((d,i)=>{
      const match=(!set||set.includes(d.no))&&(/^0?[1-9]$|^[1-3]\d$|^4[01]$/.test(q)?d.no===Number(q):!q||[d.name,d.id,d.english,d.landmark,d.faction,d.effect,d.note,pad(d.no)].join(' ').toLowerCase().includes(q))
      buttons[i].hidden=!match;paths[i].classList.toggle('dim',!match);return match
    })
    for(const el of pins)el.classList.toggle('dim',!filtered.includes(all[Number(el.dataset.no)-1]))
    filters.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===group)))
    $('.atlas-search output').textContent=filtered.length+' / '+all.length
    $('.no-sites').hidden=!!filtered.length;list.hidden=!filtered.length;list.scrollTop=0
    const c=filtered.find(d=>d.id===selected)||filtered.find(d=>d.no===19)||filtered[0]
    if(c)preview(c)
  }
  input.oninput=filter
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&filtered.length){e.preventDefault();fly(filtered[0])}}
  function reset(){group=0;input.value='';filter()}
  $('.no-sites button').onclick=()=>{reset();input.focus()}
  atlas.addEventListener('toggle',()=>{
    const open=atlas.matches(':popover-open');$('.city-toggle').setAttribute('aria-expanded',String(open))
    if(!open)return
    reset();const row=buttons.find(b=>b.dataset.city===selected)
    if(row)list.scrollTop=row.offsetTop-list.clientHeight*.4
  })
  for(const [dir,id] of [[-1,'.site-prev'],[1,'.site-next']])$(id).onclick=()=>fly(all[(byId(selected).no-1+dir+all.length)%all.length])
  for(const [id,layer] of Object.entries({'':{label:'全城'},...layers})){
    const b=document.createElement('button');b.type='button';b.className='vane-button';b.textContent=layer.label;b.dataset.layer=id
    b.onclick=()=>fly(all[19],id);$('.site-levels').append(b)
  }
  function show(id,layer,inspecting){
    const key=[id,layer,inspecting].join('/')
    if(key===lastKey)return
    lastKey=key;selected=id
    const c=byId(id),info=$('.site-info')
    for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.city===id))
    for(const e of [$('.site-prev'),$('.site-next')])e.hidden=!c
    $('.world-name').textContent=c?.name||'斗界'
    $('.city-toggle').title=c?c.name+' · '+c.landmark:'领地图鉴'
    info.hidden=!c||inspecting
    if(!c)return
    info.style.setProperty('--ink',c.ink);$('.site-number').textContent=pad(c.no)
    $('.site-name').textContent=layers[layer]?.name||c.landmark
    $('.site-faction').textContent=c.faction;$('.site-effect span').textContent=c.effect
    $('.site-story').textContent=layers[layer]?.text||c.note
    $('.site-levels').hidden=c.no!==20
    for(const b of $('.site-levels').children)b.setAttribute('aria-pressed',String(b.dataset.layer===layer))
  }
  return {show,layers}
}
