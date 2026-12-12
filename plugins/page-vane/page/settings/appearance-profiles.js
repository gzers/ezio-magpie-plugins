'use strict'

// Portable appearance data. Effects are decoded as SVG images, outside the page DOM.
const vaneLooks = (() => {
  // Sandboxed embeds can provide getRandomValues without randomUUID.
  const newId = () => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('')
  const choices = { theme: ['system','light','dark'], canvasMaterial: Object.keys(vaneMaterialModes), controlMaterial: Object.keys(vaneMaterialModes), ambient: ['standard','soft','off'] }
  const fields = [...Object.keys(choices), 'textColor', 'nodePadding', 'motion', 'motionScale', 'effectBrightness']
  function values(settings) { return Object.fromEntries(fields.map(k => [k, k === 'nodePadding' ? Number(settings[k]) : settings[k]])) }
  function validateSvg(source) {
    if (typeof source !== 'string' || !source.trim() || new Blob([source]).size > 262144) throw Error('SVG 需为 256 KiB 以内的文件。')
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    if (doc.documentElement.localName !== 'svg' || doc.documentElement.namespaceURI !== 'http://www.w3.org/2000/svg' || doc.querySelector('parsererror') || doc.doctype) throw Error('无法解析 SVG，请检查文件格式。')
    return doc
  }
  function imageUrl(svg, still, speed = 1) {
    const doc = validateSvg(svg)
    if (doc.documentElement.dataset.vaneEffect === 'starfield') speed = Math.min(speed, 1.5)
    if (still) {
      doc.querySelectorAll('animate,animateMotion,animateTransform,set').forEach(node => node.remove())
      const style = doc.createElementNS('http://www.w3.org/2000/svg','style')
      style.textContent = '*{animation:none!important;transition:none!important}'
      doc.documentElement.append(style)
    } else if (speed !== 1) {
      // Rescale numeric SMIL clocks in the rendered copy; keep the exported original intact.
      for (const animation of doc.querySelectorAll('animate,animateMotion,animateTransform,set')) {
        for (const key of ['dur','begin','end','repeatDur']) {
          const clock = animation.getAttribute(key)
          if (clock) animation.setAttribute(key,clock.replace(/(^|;)\s*(-?(?:\d+(?:\.\d*)?|\.\d+))(ms|s|min|h)?(?=\s*(?:;|$))/g,
            (_,sep,num,unit)=>`${sep}${Number(num)/speed}${unit || 's'}`))
        }
      }
    }
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(doc))}`
  }
  const tokenNames = new Set([
    ...['caption','control','body','title','metric','overview'].map(k => `type-${k}`),
    ...['xs','sm','md','lg','xl','2xl'].map(k => `gap-${k}`),
    ...['control','popup','panel'].map(k => `radius-${k}`), 'control-min','row-min','settings-max',
  ])
  function tokenLimit(k) { return k === 'settings-max' ? [320,1600] : k.startsWith('type-') ? [9,48] : [0,96] }
  function checkTokens(tokens = {}) {
    if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) throw Error('样式参数须为 JSON 对象。')
    for (const [key, value] of Object.entries(tokens)) {
      const [min,max] = tokenLimit(key)
      if (!tokenNames.has(key) || !Number.isFinite(value) || value < min || value > max) throw Error(`样式参数 ${key} 无效。`)
    }
    return tokens
  }
  function mount(host, defaults, controls) {
    const base = {profileId:'default',name:'回澜', settings:values(defaults), tokens:{}, effect:null}
    const presets = vaneAppearancePresets(base)
    const lightTheme = () => document.documentElement.dataset.theme === 'light'
    let daylightArtwork
    function artwork(effect) {
      if (!effect) return vaneTide.preview(lightTheme())
      if (!lightTheme()) return effect.svg
      if (effect.lightSvg) return effect.lightSvg
      if (!daylightArtwork) {
        const daylight = vaneAppearancePresets(base,true)
        daylightArtwork = new Map(presets.slice(1).map((v,i) => [v.effect.svg,daylight[i+1].effect.svg]))
      }
      return daylightArtwork.get(effect.svg) || effect.svg
    }
    const liveEffects = new Map(['reflection','halo'].map(kind => [presets.find(v=>v.id===`builtin-${kind}`).effect.svg,kind]))
    const timedArt = new Map(presets.filter(v => ['builtin-stars','builtin-wave'].includes(v.id)).map(v => [v.effect.svg,v]))
    const presetIds = new Set(presets.map(v=>v.id))
    let data, effect, tokens = {}, importedId, fileTicket = 0, lastRender = null
    const snapshots = () => data.versions
    const active = () => snapshots().find(v => v.id === data.active)
    const input = selector => host.querySelector(selector)
    const showError = (field, text = '') => { input(`[data-look-error="${field}"]`).textContent = text }
    const clearErrors = () => { for (const node of host.querySelectorAll('[data-look-error]')) node.textContent = '' }
    host.innerHTML = `<nav class="look-nav" aria-label="方案分类" data-look-nav><h3>外观方案</h3>${[['all','全部'],['default','默认'],['custom','自定义']].map(([k,n])=>`<button type="button" data-look-filter="${k}"><span>${n}</span><small></small></button>`).join('')}</nav>
      <div class="look-body"><section data-look-browser><header class="look-header"><h3>效果列表</h3><div><button type="button" data-look="new">新增</button></div><p class="look-library-note">两端各自选用方案，共用方案库和版本历史。</p></header><div data-look-grid></div><p data-look-empty hidden>还没有自定义方案。</p></section><p role="status" data-look-status></p></div>
      <button type="button" class="look-scrim" aria-label="关闭方案侧栏" tabindex="-1" hidden></button>
      <aside class="look-drawer" aria-label="方案详情" inert>
      <section data-look-new hidden><header class="look-header"><h3 tabindex="-1">新增自定义方案</h3><button type="button" data-look="back-new" aria-label="关闭新增方案">×</button></header>
        <section class="vane-settings-section"><h4>从当前外观创建</h4><form data-create-form><label>方案名称<input data-create-name maxlength="60" required></label><button type="submit" data-look="create">创建并编辑</button><p class="ui-notification-inline" data-look-error="name" role="status"></p></form></section>
        <section class="vane-settings-section"><h4>导入文件</h4><p>SVG 用于背景效果，方案 JSON 可一并导入参数。</p><button type="button" data-look="import">选择文件</button><p class="ui-notification-inline" data-look-error="new-import" role="status"></p></section>
        <section class="vane-settings-section"><h4>交给 Agent 配置</h4><p>复制给 Agent，再描述想要的外观。</p><button type="button" data-look="copy-prompt">复制提示词</button> <a href="settings/appearance.schema.json" download>下载格式定义</a> · <a href="settings/background-template.vane.json" download>下载背景模板</a> · <a href="settings/background-authoring.md" target="_blank" rel="noopener">制作规范</a><details class="vil-sync-info"><summary>查看提示词</summary><p data-look-prompt>${vaneCli.appearancePrompt}</p></details><p class="ui-notification-inline" data-look-error="copy" role="status"></p></section>
      </section>
      <section data-look-editor hidden><header class="look-header"><h3 tabindex="-1" data-look-detail-title>方案详情</h3><button type="button" data-look="browse" aria-label="关闭方案详情">×</button></header><label class="vane-setting-row"><strong>方案版本</strong><select aria-label="方案版本" data-look-list></select></label>
      <label class="vane-setting-row"><strong>方案名称</strong><input data-look-name maxlength="60" value="回澜"></label>
      <div class="vane-look-sample" aria-label="背景光预览"><img alt="" hidden></div>
      <div class="vane-setting-row vane-look-files"><span><strong>背景光效果</strong><small data-look-filename>回澜光环</small></span><div><button type="button" data-look="import">导入文件</button><button type="button" data-look="clear">使用内置</button></div></div>
      <p class="ui-notification-inline" data-look-error="edit-import" role="status"></p><input type="file" accept=".svg,.json" hidden data-look-file><p class="vane-look-hint">SVG 用于自定义背景光，方案 JSON 包含参数和效果原件。<a href="settings/appearance.schema.json" download>下载格式定义</a></p>
      <details class="vil-sync-info vane-look-tokens"><summary>自定义字号、间距与圆角</summary><label>样式参数（像素）<textarea data-look-tokens aria-label="样式参数 JSON" spellcheck="false" rows="3" placeholder='{"radius-panel":18,"type-title":20}'></textarea></label><button type="button" data-look="tokens">应用参数</button><p class="ui-notification-inline" data-look-error="tokens" role="status"></p></details>
      <div class="vane-look-actions"><button type="button" data-look="save">保存新版本</button><button type="button" data-look="export">导出当前方案</button></div>
      <p class="ui-notification-inline" data-look-error="export" role="status"></p>
      <details class="vane-notification-result" data-look-export hidden><summary></summary><ul></ul></details></section></aside>`
    const list = input('[data-look-list]'), title = input('[data-look-name]'), file = input('[data-look-file]'), sampleBox = input('.vane-look-sample'), sampleImg = sampleBox.querySelector('img'), status = input('[role=status]')
    input('.vane-look-tokens').before(document.querySelector('[data-look-controls]'))
    const optics = document.querySelector('.stage-optics')
    const backdrop = document.getElementById('vane-effect-backdrop')
    const image = document.createElement('img')
    image.className = 'vane-look-image'; image.alt = ''; image.hidden = true
    const timelineLayer = document.createElement('div')
    timelineLayer.className = 'vane-look-image look-timeline'
    timelineLayer.hidden = true
    backdrop.append(timelineLayer, image)
    const timeline = timelineLayer.attachShadow({mode:'open'})
    let timedSvg, timedSource
    function bindClock(preset, response) {
      const managedImage = !!response && !preset
      const hasClock = !!preset || managedImage
      backgroundMotion.speedWeight = response?.speedWeight ?? (preset?.id === 'builtin-stars' ? .5 : 1)
      backgroundMotion.maxSpeed = response?.maxSpeed ?? (preset?.id === 'builtin-stars' ? 1.5 : 2)
      // Only exact, locally generated presets are eligible for a live SVG tree.
      const trustedSource = preset ? artwork(preset.effect) : null
      if (trustedSource !== timedSource) {
        timedSource = trustedSource
        timeline.replaceChildren()
        timedSvg = null
        if (preset) {
          timedSvg = document.importNode(validateSvg(trustedSource).documentElement,true)
          timedSvg.style.cssText = 'display:block;width:100%;height:100%'
          timedSvg.setAttribute('preserveAspectRatio',preset.id === 'builtin-wave' ? 'xMidYMid meet' : 'xMidYMid slice')
          timeline.append(timedSvg)
          timedSvg.pauseAnimations()
        }
      }
      timelineLayer.hidden = !preset
      timelineLayer.dataset.silk = String(preset?.id === 'builtin-wave')
      image.style.transform = ''
      let lastPaint = -Infinity, lastTime
      backgroundMotion.paint = !hasClock ? null : seconds => {
        // Seeking SMIL evaluates every strand or star. Sample the continuous clock at 30 fps.
        const now = performance.now()
        if (lastTime === seconds || now - lastPaint < 1000/30) return
        lastTime = seconds
        lastPaint = now
        if (timedSvg) timedSvg.setCurrentTime(seconds)
        else {
          const phase = seconds * Math.PI / 6
          image.style.transform = response.movement === 'orbit' ? `rotate(${phase}rad)`
            : `translate(${2 * Math.sin(phase)}%,${1.5 * Math.sin(.5 * phase)}%)`
        }
      }
      backgroundMotion.paint?.(orbitClock.angle * 6 / Math.PI)
    }
    const gallery = mountAppearanceGallery(host, {
      versions:snapshots, active, imageUrl, artwork, activate, save, editorChanged() { controls.editorChanged(); draw() }, group:v=>presetIds.has(v.id)?'default':'custom',
      canAnimate:()=>!motionPreference.matches && controls.motion(),
    })
    let browsing = false
    function draw() {
      const paused = !controls.motion() || motionPreference.matches
      const still = browsing || paused
      const editorOpen = browsing && host.dataset.drawer === 'editor'
      const sampleStill = paused || !editorOpen
      const ambient = controls.ambient()
      const speed = controls.speed()
      const lightPreview = lightTheme()
      const current = effect?.svg || ''
      const timed = !effect?.lightSvg && !effect?.response && timedArt.get(current)
      const response = effect?.response
      const liveEffect = !effect?.lightSvg && !response ? liveEffects.get(current) || '' : ''
      const usesImage = Boolean(current && !timed && !liveEffect)
      const renderKey = effect ? artwork(effect) : null
      if (lastRender?.source === current && lastRender.response === response && lastRender.art === renderKey && lastRender.lightPreview === lightPreview && lastRender.still === still && lastRender.editorOpen === editorOpen && lastRender.sampleStill === sampleStill && lastRender.speed === speed && lastRender.ambient === ambient && lastRender.filename === effect?.name) return
      const sourceChanged = lastRender?.art !== renderKey || lastRender.response !== response || lastRender.speed !== speed || lastRender.lightPreview !== lightPreview
      if (sourceChanged || lastRender.still !== still) {
        if (usesImage) image.src = imageUrl(renderKey, !!response || still, speed)
        else image.removeAttribute('src')
      }
      if (sourceChanged || lastRender.lightPreview !== lightPreview || lastRender.editorOpen !== editorOpen || lastRender.sampleStill !== sampleStill || lastRender.still !== still) {
        if (current && editorOpen) sampleImg.src = usesImage && (response || sampleStill === still) ? image.src : imageUrl(renderKey, sampleStill || !!response, speed)
        else if (editorOpen) sampleImg.src = imageUrl(vaneTide.preview(lightPreview),sampleStill,speed)
        else sampleImg.removeAttribute('src')
      }
      lastRender = {source:current,response,art:renderKey,lightPreview,still,editorOpen,sampleStill,speed,ambient,filename:effect?.name}
      image.dataset.silk = String(current === presets.find(v=>v.id==='builtin-wave').effect.svg)
      optics.dataset.liveEffect = liveEffect
      bindClock(timed,response)
      lensStudy?.setEffect(liveEffect,lightPreview)
      if (!flowFrame) requestAnimationFrame(drawWires)
      const showBoard = !!effect && !liveEffect
      optics.toggleAttribute('data-custom-effect', showBoard)
      image.hidden = !showBoard || !!timed; sampleImg.hidden = !effect && !editorOpen
      sampleBox.dataset.mode = controls.ambient(); sampleBox.dataset.custom = String(!!effect)
      input('[data-look-filename]').textContent = effect?.name || '回澜光环'
      input('[data-look="clear"]').disabled = !effect
    }
    function setTokens(next = {}) {
      for (const key of Object.keys(tokens)) document.documentElement.style.removeProperty(`--vane-${key}`)
      tokens = {...next}
      for (const [key,value] of Object.entries(tokens)) document.documentElement.style.setProperty(`--vane-${key}`, `${value}px`)
      input('[data-look-tokens]').value = JSON.stringify(tokens,null,2)
    }
    function listVersions() {
      input('[data-look-detail-title]').textContent=active().name
      list.replaceChildren(...snapshots().filter(v=>v.profileId===active().profileId).slice().reverse().map(v=>new Option(`${v.name} · v${v.revision}`, v.id)))
      list.value = data.active; syncVaneSelects(host)
      if (browsing) gallery.render()
    }
    function load(state) {
      ++fileTicket
      data = structuredClone(state || {active:'default',versions:[]})
      for (const v of data.versions) if(v.profileId==='default' && v.id!=='default') v.profileId='custom-default'
      for (const version of data.versions) {
        version.settings.effectBrightness ??= 100
        delete version.surface
      }
      data.versions = [...presets, ...data.versions.filter(v=>!presetIds.has(v.id))]
      importedId = null; title.value = active().name; effect = active().effect; setTokens(active().tokens); status.textContent = ''; listVersions(); draw()
    }
    function pendingChanges(savedVersions) {
      const saved = new Set(savedVersions.map(version => version.id))
      const versions = snapshots().filter(version => !presetIds.has(version.id) && !saved.has(version.id))
      return { active: data.active, versions }
    }
    function draft() { return {name:title.value.trim() || active().name,settings:values(controls.read()),tokens:{...tokens},effect} }
    function save() {
      const next = draft(), previous = active()
      if ((!importedId || importedId === previous.profileId) && previous.name === next.name && fields.every(key => previous.settings[key] === next.settings[key]) && JSON.stringify(previous.effect) === JSON.stringify(effect) && JSON.stringify(previous.tokens || {}) === JSON.stringify(tokens)) return previous
      const requested = importedId || (previous.name === next.name ? previous.profileId : null)
      const profileId = requested && !presetIds.has(requested) ? requested : newId()
      if (!importedId && presetIds.has(previous.id) && next.name === previous.name) next.name += ' 副本'
      importedId = null
      const revision = Math.max(0,...snapshots().filter(v=>v.profileId===profileId).map(v=>v.revision)) + 1
      const v = {...next,profileId,id:newId(),revision}; snapshots().push(v); data.active=v.id; title.value=v.name; listVersions();return v
    }
    function validate(value) {
      if (value?.format !== 'vane-appearance' || value.schemaVersion !== 1 || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(value.id) || typeof value.name !== 'string' || !value.name.trim() || value.name.length>60) throw Error('请选择 vane-appearance v1 方案。')
      const keys = ['format','schemaVersion','id','name','settings','revision','tokens','surface','effect']
      if (Object.keys(value).some(k => !keys.includes(k))) throw Error('方案包含未知字段。')
      const settings=value.settings
      if (settings && typeof settings==='object' && !Object.hasOwn(settings,'effectBrightness')) settings.effectBrightness=100
      if (!settings || !Number.isFinite(settings.motionScale) || settings.motionScale <= 0 || !Number.isInteger(settings.effectBrightness) || settings.effectBrightness<0 || settings.effectBrightness>100 || fields.some(k=>!(k in settings)) || Object.keys(settings).some(k=>!fields.includes(k)) || Object.entries(choices).some(([k,allowed])=>!allowed.includes(settings[k])) || typeof settings.motion!=='boolean' || typeof settings.textColor!=='string' || !/^(|#[0-9a-f]{6})$/i.test(settings.textColor) || !Number.isInteger(settings.nodePadding) || settings.nodePadding<0 || settings.nodePadding>12) throw Error('方案参数无效，请按导出样例检查字段和值。')
      if (value.effect !== null) { if (typeof value.effect?.name !== 'string' || Object.keys(value.effect).some(k => !['svg','name','lightSvg','response'].includes(k))) throw Error('效果缺少文件名。');validateSvg(value.effect.svg) }
      if (value.effect?.lightSvg !== undefined) validateSvg(value.effect.lightSvg)
      const response = value.effect?.response
      if (response !== undefined && (!response || typeof response !== 'object' || Array.isArray(response) ||
          Object.keys(response).some(k=>!['movement','speedWeight','maxSpeed'].includes(k)) ||
          !['drift','orbit'].includes(response.movement) || !Number.isFinite(response.speedWeight) || response.speedWeight < 0 || response.speedWeight > 1 ||
          !Number.isFinite(response.maxSpeed) || response.maxSpeed <= 0 || response.maxSpeed > 4)) throw Error('状态响应需要 drift 或 orbit、0–1 的速度权重和大于 0 且不超过 4 的速度上限。')
      if (value.surface !== undefined && !['board','commands','both'].includes(value.surface)) throw Error('无法识别效果位置。')
      if (value.revision !== undefined && (!Number.isInteger(value.revision) || value.revision < 1)) throw Error('版本号须为正整数。')
      checkTokens(value.tokens)
      return value
    }
    function setDraft(v) { title.value=v.name; effect=v.effect; setTokens(v.tokens); controls.apply(v.settings);draw() }
    function activate(id) { clearErrors();++fileTicket;save();data.active=id;setDraft(active());listVersions();vaneFeedback.show(`已启用 ${active().name}。`) }
    list.onchange = () => activate(list.value)
    file.onchange = async () => {
      const selected=file.files[0];if (!selected) return
      const ticket=++fileTicket;file.value=''
      const errorTarget = host.dataset.drawer === 'editor' ? 'edit-import' : 'new-import'
      showError(errorTarget)
      try {
        if (selected.size>524288) throw Error('方案文件须小于 512 KiB。')
        const text=await selected.text();if(ticket!==fileTicket) return
        if (/\.svg$/i.test(selected.name)) {
          validateSvg(text);save();
          if (host.dataset.drawer !== 'editor') { title.value=selected.name.replace(/\.svg$/i,'').slice(0,60);importedId=newId() }
          effect={name:selected.name,svg:text};draw()
        }
        else { const v=validate(JSON.parse(text));save();importedId=presetIds.has(v.id)?newId():v.id;setDraft(v) }
        const v=save();gallery.show('custom');gallery.edit();vaneFeedback.show(`已导入 ${v.name}。`)
      } catch(error) { if(ticket===fileTicket) showError(errorTarget, `导入失败。${error.message}`) }
    }
    function openNew() {
      clearErrors();input('[data-create-name]').value='';gallery.newForm();input('[data-create-name]').focus({preventScroll:true})
    }
    function createProfile(event) {
      event.preventDefault()
      const name = input('[data-create-name]').value.trim()
      if (!name) { showError('name', '请输入方案名称。');return }
      save();importedId=newId();title.value=name
      const v=save();gallery.edit();vaneFeedback.show(`已创建 ${v.name}。`)
    }
    input('[data-create-form]').onsubmit = createProfile
    input('[data-look=create]').onclick = createProfile
    async function copyPrompt() {
      const prompt=input('[data-look-prompt]')
      const ticket = fileTicket
      const visible = () => ticket === fileTicket && browsing && host.dataset.drawer === 'new' && host.getClientRects().length > 0
      showError('copy')
      try { await navigator.clipboard.writeText(prompt.textContent); if (visible()) vaneFeedback.show('提示词已复制。') }
      catch {
        if (!visible()) return
        prompt.closest('details').open=true
        const range=document.createRange();range.selectNodeContents(prompt)
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range)
        if (vaneFeedback.copySelection()) vaneFeedback.show('提示词已复制。')
        else showError('copy', '复制失败。已选中提示词，可手动复制。')
      }
    }
    host.onclick = async e => {
      const action=e.target.closest('[data-look]')?.dataset.look;if(!action)return
      ++fileTicket
      if(action==='tokens') {
        showError('tokens')
        try { setTokens(checkTokens(JSON.parse(input('[data-look-tokens]').value || '{}')));vaneFeedback.show('样式参数已应用。') }
        catch(error) { showError('tokens', error.message) }
      }
      if(action==='new') openNew()
      if(action==='back-new') gallery.dismiss()
      if(action==='copy-prompt') copyPrompt()
      if(action==='edit') gallery.edit()
      if(action==='browse') gallery.dismiss()
      if(action==='import') { showError('new-import'); showError('edit-import'); file.click() }
      if(action==='clear') { effect=null;draw();showError('edit-import');vaneFeedback.show('已恢复内置效果。') }
      if (action === 'save') {
        if (await controls.persist() && browsing) vaneFeedback.show(`已保存 ${active().name} · v${active().revision}。`)
      }
      if(action==='export') {
        const v=save(), payload={format:'vane-appearance',schemaVersion:1,id:v.profileId,name:v.name,revision:v.revision,settings:v.settings,tokens:v.tokens,effect:v.effect}
        const ticket = fileTicket
        showError('export')
        try {
          let summary
          if (controls.exportFile) summary = await controls.exportFile(payload)
          else {
            const link = document.createElement('a')
            const url = URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)], {type:'application/json'}))
            link.href = url
            link.download = `${v.name}-v${v.revision}.vane.json`
            link.click()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
            summary = `已请求浏览器下载 ${link.download}`
          }
          vaneFeedback.result(input('[data-look-export]'), '最近方案导出', [summary])
          if (ticket === fileTicket && host.dataset.drawer === 'editor') vaneFeedback.show('已生成外观方案文件。')
        } catch (error) { if (ticket === fileTicket) showError('export', error.message) }
      }
    }
    let galleryLight = lightTheme()
    const themeObserver = new MutationObserver(() => {
      if (lastRender?.lightPreview === lightTheme() && galleryLight === lightTheme()) return
      galleryLight = lightTheme()
      if (browsing) gallery.refreshPalette()
      draw()
    })
    themeObserver.observe(document.documentElement,{ attributes:true, attributeFilter:['data-theme'] })
    window.addEventListener('vane-viewchange',draw);motionPreference.addEventListener('change',draw)
    setTokens(); list.replaceChildren(); mountVaneSelects(host)
    load()
    return {load,save,draw,openNew,openDetail:gallery.edit,dismiss:gallery.dismiss,activateDefault:()=>activate('default'),setVisible(value){if (!value) ++fileTicket;browsing=value;gallery.setVisible(value);if(value)gallery.show();draw()},activeId:()=>data.active,pendingChanges,draft}
  }
  return {mount}
})()
