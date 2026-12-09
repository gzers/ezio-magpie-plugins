/* Adapter-owned reusable resources. No network, file access, or persistent settings. */
(function (global) {
  "use strict";
  const VERSION = "1.2.0";
  function el(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function accent(hex) {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("强调色须为六位十六进制颜色");
    const rgb = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    return { hex, text: rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 > .179 ? "#000000" : "#ffffff" };
  }
  function scopeKey(project, product, client, col, key) { return JSON.stringify([project, product, client, col, key]); }
  function applyTheme(root, state, mapping = {}) {
    const dark = state.theme === "dark" || (state.theme === "system" && global.matchMedia("(prefers-color-scheme: dark)").matches);
    const palette = dark ? { background: "#171b24", surface: "#222936", text: "#eef2f8", muted: "#b4bfd1", border: "#49566b" } : { background: "#f4f6f9", surface: "#ffffff", text: "#1c2738", muted: "#516077", border: "#ccd4df" };
    const c = accent(state.accent);
    const values = { ...palette, accent: c.hex, "on-accent": c.text, gap: state.density === "compact" ? "8px" : "14px", radius: state.style === "soft" ? "14px" : "6px" };
    for (const [name, value] of Object.entries(values)) {
      root.style.setProperty("--pr-" + name, value);
      const aliases = mapping[name] || [];
      for (const alias of typeof aliases === "string" ? [aliases] : aliases) root.style.setProperty(alias, value);
    }
    root.dataset.prTheme = dark ? "dark" : "light"; root.dataset.prDensity = state.density; root.dataset.prStyle = state.style;
  }
  function annotationData(items) {
    if (!Array.isArray(items)) throw new Error("批注须为数组");
    const ids = new Set();
    return items.map((item, index) => {
      const value = JSON.parse(JSON.stringify(item));
      value.id = value.id || "legacy:" + (value.target || "note") + ":" + index;
      if (typeof value.id !== "string" || ids.has(value.id)) throw new Error("批注ID须唯一");
      ids.add(value.id);
      for (const name of ["anchor", "card"]) if (value[name] && (!["canvas","product"].includes(value[name].space) || !Number.isFinite(value[name].x) || !Number.isFinite(value[name].y))) throw new Error("批注坐标须声明canvas/product与有限x/y");
      if (!value.anchor && (typeof value.target !== "string" || !value.target)) throw new Error("批注需要坐标或可选元素锚点");
      value.title = String(value.title || "批注"); value.description = String(value.description || "");
      return value;
    });
  }
  // Host-owned, unscaled overlay. Product documents never receive annotation DOM.
  function annotations({ doc, frame, canvas, area, changed, placement }) {
    const layer = el("div", { class: "pr-annotations", "aria-label": "原型批注画布" }); document.body.append(layer);
    let items = [], visible = false, editing = false, selected = null, scheduled = 0, disposed = false, drag = null;
    const drafts = new Map();
    function areaRect() {
      if (!area || area === document.body || area === document.documentElement) return { left:0, top:0, width:innerWidth, height:innerHeight };
      const r = area.getBoundingClientRect();
      return { left:r.left + area.clientLeft, top:r.top + area.clientTop, width:area.clientWidth, height:area.clientHeight };
    }
    function product() {
      const node = frame || canvas, rect = node.getBoundingClientRect();
      const sx = rect.width / (node.offsetWidth || 1), sy = rect.height / (node.offsetHeight || 1);
      return { rect, sx, sy, left:rect.left + node.clientLeft * sx, top:rect.top + node.clientTop * sy,
        scrollX:frame ? doc.defaultView.scrollX : canvas.scrollLeft, scrollY:frame ? doc.defaultView.scrollY : canvas.scrollTop };
    }
    function point(anchor) {
      const a = areaRect();
      if (anchor.space === "canvas") return { x:a.left + anchor.x - (area?.scrollLeft || 0), y:a.top + anchor.y - (area?.scrollTop || 0) };
      const p = product(); return { x:p.left + (anchor.x-p.scrollX)*p.sx, y:p.top + (anchor.y-p.scrollY)*p.sy };
    }
    function inverse(x,y,space) {
      const a = areaRect();
      if (space === "canvas") return { space,x:x-a.left+(area?.scrollLeft || 0),y:y-a.top+(area?.scrollTop || 0) };
      const p = product(); return { space,x:(x-p.left)/p.sx+p.scrollX,y:(y-p.top)/p.sy+p.scrollY };
    }
    function targetRect(item) {
      const node = doc.getElementById(item.target);
      if (!node || (canvas && !canvas.contains(node)) || !node.getClientRects().length) return null;
      const r = node.getBoundingClientRect(), p = product();
      if (!frame) return r;
      const rect = { left:p.left+r.left*p.sx,top:p.top+r.top*p.sy,right:p.left+r.right*p.sx,bottom:p.top+r.bottom*p.sy };
      return rect.right < p.left || rect.left > p.rect.right || rect.bottom < p.top || rect.top > p.rect.bottom ? null : rect;
    }
    function markerPoint(item) {
      if (item.anchor) {
        const pos = point(item.anchor);
        if (item.anchor.space === "product") {
          const p = product();
          if (pos.x < p.left || pos.x > p.rect.right || pos.y < p.top || pos.y > p.rect.bottom) return null;
        }
        return pos;
      }
      const r = targetRect(item); if (!r) return null;
      const a = areaRect(), nodes = [...doc.querySelectorAll("button,input,select,textarea,a[href],[role=button]")].filter(n => !n.closest(".pr-annotations,.pr-tools"));
      // Legacy element labels retain their previous click-area protection.
      const candidates = [[r.left-15,r.top+11],[r.right+15,r.top+11],[r.left+11,r.top-15],[r.left+11,r.bottom+15]];
      return candidates.map(([x,y]) => ({x,y})).find(({x,y}) => x-11>=a.left && y-11>=a.top && x+11<=a.left+a.width && y+11<=a.top+a.height && !nodes.some(n => {
        const q = targetRect({target:n.id});
        if (!n.id) { const b=n.getBoundingClientRect(), p=product(); const left=frame?p.left+b.left*p.sx:b.left, top=frame?p.top+b.top*p.sy:b.top; return x+11>left && x-11<left+b.width*(frame?p.sx:1) && y+11>top && y-11<top+b.height*(frame?p.sy:1); }
        return q && x+11>q.left && x-11<q.right && y+11>q.top && y-11<q.bottom;
      })) || null;
    }
    function locate(node,x,y) { const a=areaRect(); node.style.left=(x-a.left)+"px"; node.style.top=(y-a.top)+"px"; }
    function emit(reason) { changed(annotationData(items),reason); }
    function patch(id,change) { items=items.map(item=>item.id===id?{...item,...change}:item); }
    function close() { selected=null; draw(); }
    function begin(event,item,kind,pos) {
      if (!editing || event.button !== 0 || event.target.closest("input,textarea,button:not(.pr-marker)")) return;
      event.preventDefault(); event.stopPropagation(); selected=item.id;
      const anchor=kind==="card"?item.card:item.anchor;
      drag={id:item.id,kind,startX:event.clientX,startY:event.clientY,start:kind==="card" ? inverse(pos.x,pos.y,anchor?.space || "canvas") : anchor || inverse(pos.x,pos.y,"product"),moved:false};
      layer.setPointerCapture(event.pointerId); draw();
    }
    function draw() {
      if (disposed) return;
      const active=document.activeElement;
      const focus=layer.contains(active)?{id:active.dataset.prMarker,note:active.closest("[data-pr-note]")?.dataset.prNote,field:active.dataset.prField,start:active.selectionStart,end:active.selectionEnd}:null;
      layer.replaceChildren(); layer.hidden=!visible; if (!visible) return;
      const a=areaRect(); Object.assign(layer.style,{left:a.left+"px",top:a.top+"px",width:Math.max(0,a.width)+"px",height:Math.max(0,a.height)+"px"});
      layer.classList.toggle("pr-annotation-editing",editing);
      items.forEach((item,index)=>{
        const pos=markerPoint(item); if (!pos) return;
        const marker=el("button",{type:"button",class:"pr-marker","data-pr-marker":item.id,"aria-label":"原型说明："+item.title,"aria-expanded":String(selected===item.id)},String(index+1));
        locate(marker,pos.x-11,pos.y-11); marker.addEventListener("click",()=>{if(!editing){selected=selected===item.id?null:item.id;draw();}});
        marker.addEventListener("pointerdown",event=>begin(event,item,"anchor",pos));
        marker.addEventListener("keydown",event=>{if(event.key==="Escape")close();else if(editing && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)){event.preventDefault();const step=event.shiftKey?10:1;const next=inverse(pos.x+(event.key==="ArrowLeft"?-step:event.key==="ArrowRight"?step:0),pos.y+(event.key==="ArrowUp"?-step:event.key==="ArrowDown"?step:0),item.anchor?.space || "product");patch(item.id,{anchor:next});emit("move");draw();}else if(editing && (event.key==="Enter"||event.key===" ")){event.preventDefault();selected=item.id;draw();}});
        layer.append(marker);
        if(selected!==item.id)return;
        const panel=el("div",{class:"pr-note",role:"note","data-pr-note":item.id});
        const heading=el("div",{class:"pr-note-heading"}); heading.append(el("strong",{},item.title));
        const dismiss=el("button",{type:"button","aria-label":"关闭批注"},"×");dismiss.addEventListener("click",close);heading.append(dismiss);panel.append(heading);
        if(editing){
          const draft=drafts.get(item.id)||{title:item.title,description:item.description};drafts.set(item.id,draft);
          for(const [key,label] of [["title","批注标题"],["description","批注说明"]]){
            const wrap=el("label",{},label),field=el(key==="title"?"input":"textarea",{"aria-label":label,"data-pr-field":key});field.value=draft[key];field.addEventListener("input",()=>draft[key]=field.value);wrap.append(field);panel.append(wrap);
          }
          const save=el("button",{type:"button"},"保存批注");save.addEventListener("click",()=>{patch(item.id,draft);drafts.delete(item.id);emit("edit");draw();});
          const remove=el("button",{type:"button"},"删除批注");remove.addEventListener("click",()=>{items=items.filter(x=>x.id!==item.id);drafts.delete(item.id);selected=null;emit("delete");draw();});panel.append(save,remove);
        }else panel.append(el("p",{},item.description));
        layer.append(panel);
        const desired=item.card?point(item.card):{x:pos.x+24,y:pos.y+18};
        // Clamp the displayed card only; its saved canvas coordinate remains unchanged.
        const card={x:Math.max(a.left,Math.min(a.left+a.width-panel.offsetWidth,desired.x)),y:Math.max(a.top,Math.min(a.top+a.height-panel.offsetHeight,desired.y))};
        locate(panel,card.x,card.y);heading.addEventListener("pointerdown",event=>begin(event,item,"card",card));
        panel.addEventListener("keydown",event=>{if(event.key==="Escape"){close();layer.querySelectorAll(".pr-marker").forEach(n=>{if(n.dataset.prMarker===item.id)n.focus();});}});
        if(item.leader!==false){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),line=document.createElementNS(svg.namespaceURI,"line");svg.classList.add("pr-leader");for(const [key,value] of Object.entries({x1:pos.x-a.left,y1:pos.y-a.top,x2:card.x-a.left,y2:card.y-a.top}))line.setAttribute(key,value);svg.append(line);layer.prepend(svg);}
      });
      if(focus?.id)layer.querySelectorAll(".pr-marker").forEach(n=>{if(n.dataset.prMarker===focus.id)n.focus({preventScroll:true});});
      if(focus?.field)layer.querySelectorAll("[data-pr-field]").forEach(n=>{if(n.dataset.prField===focus.field && n.closest("[data-pr-note]").dataset.prNote===focus.note){n.focus({preventScroll:true});n.setSelectionRange(focus.start,focus.end);}});
    }
    layer.addEventListener("pointerdown",event=>{
      if(!editing || event.target!==layer || event.button!==0)return;
      const space=placement(),anchor=inverse(event.clientX,event.clientY,space);
      const id="note-"+Date.now().toString(36)+"-"+String(annotations.nextId=(annotations.nextId||0)+1);
      items.push({id,title:"新批注",description:"",anchor});selected=id;emit("add");draw();
    });
    layer.addEventListener("pointermove",event=>{
      if(!drag)return;
      const dx=event.clientX-drag.startX,dy=event.clientY-drag.startY;if(Math.abs(dx)+Math.abs(dy)<3&&!drag.moved)return;drag.moved=true;
      const start=point(drag.start);patch(drag.id,{[drag.kind]:inverse(start.x+dx,start.y+dy,drag.start.space)});draw();
    });
    function end(event){if(!drag)return;const moved=drag.moved,kind=drag.kind;drag=null;if(layer.hasPointerCapture(event.pointerId))layer.releasePointerCapture(event.pointerId);if(moved)emit(kind==="card"?"move-card":"move");draw();}
    layer.addEventListener("pointerup",end);layer.addEventListener("pointercancel",end);
    function schedule(){if(!scheduled&&!disposed)scheduled=global.requestAnimationFrame(()=>{scheduled=0;draw();});}
    document.addEventListener("scroll",schedule,true);global.addEventListener("resize",schedule);
    if(doc!==document)doc.addEventListener("scroll",schedule,true);
    // Direct canvases share the host document; ignore all sibling review overlays.
    const observer=new global.MutationObserver(records=>{if(records.some(r=>!r.target.closest?.(".pr-annotations,.pr-tools")))schedule();});
    observer.observe(frame?doc.body:canvas,{childList:true,subtree:true,attributes:true,attributeFilter:["class","style","hidden"]});
    return { resetDrafts(){drafts.clear();drag=null;}, update(next,show,edit,theme){items=next;visible=show;editing=edit;layer.dataset.prTheme=theme;draw();}, destroy(){disposed=true;if(scheduled)global.cancelAnimationFrame(scheduled);observer.disconnect();document.removeEventListener("scroll",schedule,true);global.removeEventListener("resize",schedule);if(doc!==document)doc.removeEventListener("scroll",schedule,true);layer.remove();} };
  }

  const ENV_DEFAULTS = Object.freeze({ theme: "system", accent: "#4169d1", style: "neutral", density: "comfortable", platform: "web", viewportMode: "fixed", width: 1100, height: 760, zoom: 1 });
  const CHOICES = { theme: ["light", "dark", "system"], style: ["neutral", "soft"], density: ["comfortable", "compact"], platform: ["macos", "windows", "web", "mobile", "tablet"], viewportMode: ["fill", "fixed"] };
  function normalizedEnvironment(value) {
    const next = { ...value };
    for (const name of Object.keys(next)) if (!(name in ENV_DEFAULTS)) throw new Error("未知环境字段：" + name);
    for (const [name, choices] of Object.entries(CHOICES)) if (!choices.includes(next[name])) throw new Error("无效环境字段：" + name);
    accent(next.accent);
    for (const [name, min, max] of [["width",280,3840],["height",240,2160],["zoom",.1,2]]) {
      if (typeof next[name] !== "number" && typeof next[name] !== "string") throw new Error("无效尺寸/比例");
      next[name] = Number(next[name]);
      if (!Number.isFinite(next[name]) || next[name] < min || next[name] > max) throw new Error("无效尺寸/比例");
    }
    return next;
  }
  function createEnvironment(initial = {}) {
    let state = normalizedEnvironment({ ...ENV_DEFAULTS, ...initial }), notifying = false;
    const listeners = new Set();
    return Object.freeze({
      getState: () => ({ ...state }),
      set(change) {
        const next = normalizedEnvironment({ ...state, ...change });
        if (Object.keys(next).every(key => next[key] === state[key])) return;
        if (notifying) throw new Error("环境订阅不能同步回写环境");
        state = next; notifying = true;
        try { for (const listener of [...listeners]) if (listeners.has(listener)) listener({ ...state }); }
        finally { notifying = false; }
      },
      subscribe(listener) {
        if (typeof listener !== "function") throw new Error("需要环境订阅函数");
        listeners.add(listener); return () => listeners.delete(listener);
      }
    });
  }
  function mount(config) {
    if (!(config.host instanceof HTMLElement)) throw new Error("需要评审工具挂载位置");
    const full = config.layout === "full", defaults = config.defaults || {};
    if (config.layout && !["full", "inline"].includes(config.layout)) throw new Error("未知评审布局");
    if (config.toolTheme && !["light","dark","system","environment"].includes(config.toolTheme)) throw new Error("未知工具主题");
    const initial = { ...ENV_DEFAULTS, platform: config.platform || "web", width: config.width || 1100, height: config.height || 760, ...Object.fromEntries(Object.entries(defaults).filter(([key]) => key in ENV_DEFAULTS)) };
    if (!("viewportMode" in defaults)) initial.viewportMode = full && initial.platform === "web" ? "fill" : "fixed";
    const environment = config.environment || createEnvironment(initial);
    if (!["set","subscribe","getState"].every(name => typeof environment[name] === "function")) throw new Error("无效共享环境");
    normalizedEnvironment(environment.getState());
    const platforms = config.platforms || CHOICES.platform;
    if (!platforms.length || !platforms.includes(environment.getState().platform)) throw new Error("形态不在产品范围");
    const pages = config.pages || [], ids = new Set();
    for (const page of pages) {
      if (!page.id || ids.has(page.id) || !["functional","nonfunctional"].includes(page.kind)) throw new Error("无效或重复页面登记");
      ids.add(page.id);
    }
    let binding = { ...config }, frame = null, canvas = null, viewport = null, workspace = config.workspace || null;
    let doc = null, notes = null, destroyed = false, cleanupPage = null, cleanupReady = null, bindingError = null, resize = null, queued = 0, mutating = false;
    const annotationPages = new Map();
    let pageId = null, scope = null, geometry = { mode: environment.getState().viewportMode, width: 0, height: 0, zoom: 1, status: "pending" };
    const local = { ...Object.fromEntries(Object.entries(defaults).filter(([key]) => !(key in ENV_DEFAULTS))), annotations: !!defaults.annotations, annotationMode: false, annotationSpace: "canvas", scope: defaults.scope || "" };
    const shell = el("section", { class: "pr-tools" + (full ? " pr-tools-full" : ""), "aria-label": "原型评审工具", "data-template-version": VERSION });
    const toggle = el("button", { type: "button", class: "pr-toggle", "aria-expanded": full ? "false" : "true" }, config.product + " · 评审工具");
    const controls = el("div", { class: "pr-controls" }), status = el("p", { class: "pr-status", "aria-live": "polite" });
    controls.id = "pr-controls-" + String(mount.nextId = (mount.nextId || 0) + 1); toggle.setAttribute("aria-controls", controls.id);
    shell.append(toggle, controls, status);
    const slots = {}, groups = new Map(), inputs = new Map(), componentSamples = [];
    function group(key, title, open = true) {
      if (!full) { const slot = el("div", { class: "pr-inline-slot", "data-pr-slot": key }); return slot; }
      const details = el("details", { class: "pr-group", "data-pr-group": key });
      details.open = config.expandedGroups ? config.expandedGroups.includes(key) : open;
      details.append(el("summary", {}, title));
      const slot = el("div", { class: "pr-group-content", "data-pr-slot": key }); details.append(slot); groups.set(key, details); return slot;
    }
    for (const [key,title,open] of [["object","当前对象",true],["navigation","页面与专题",true],["parameters","本页属性与演示",true],["appearance","全局外观",false],["canvas","画布",false],["annotations","原型说明",false],["sources","来源",false]]) slots[key] = group(key,title,open);
    if (full) {
      for (const key of [...new Set([...(config.groupOrder || []), ...groups.keys()])]) if (groups.has(key)) controls.append(groups.get(key));
    }
    const target = key => full ? slots[key] : controls;
    function select(label, name, choices, key, action) {
      const wrap = el("label", { class: "pr-field" }); wrap.append(el("span", {}, label));
      const input = el("select", { "data-pr-control": name, "aria-label": label });
      for (const [value,title] of choices) input.append(el("option", { value }, title));
      wrap.append(input); target(key).append(wrap); inputs.set(name, input);
      input.addEventListener("change", () => action ? action(input.value) : set({ [name]: input.value })); return input;
    }
    function button(label, action, key) { const node = el("button", { type: "button" }, label); target(key).append(node); node.addEventListener("click", action); return node; }
    if (full) {
      slots.object.append(el("strong", {}, config.product), el("p", {}, config.version || "版本未定"));
      if (config.previewUrl) {
        const url = new URL(config.previewUrl, location.href);
        if (url.origin !== location.origin || !["http:","https:"].includes(url.protocol)) throw new Error("需要同源纯产品入口");
        slots.object.append(el("a", { href: url.href, target: "_blank", rel: "noopener" }, "打开纯产品预览"));
      }
      for (const [kind,label] of [["functional","功能页面"],["nonfunctional","非功能专题"]]) {
        const entries = pages.filter(page => page.kind === kind);
        if (entries.length) select(label, kind, [["","选择页面"], ...entries.map(page => [page.id,page.title || page.id])], "navigation", id => {
          if (!id) return;
          const page = pages.find(item => item.id === id);
          if (config.onPageChange) config.onPageChange(page, api);
          else { setPage(id); binding.navigate?.(page.route, doc); }
        });
      }
    }
    select("风格", "style", [["neutral","中性简洁"],["soft","柔和层次"]], "appearance");
    select("主题", "theme", [["system","跟随系统"],["light","浅色"],["dark","深色"]], "appearance");
    select("密度", "density", [["comfortable","舒适"],["compact","紧凑"]], "appearance");
    const colorWrap = el("label", { class: "pr-field" }); colorWrap.append(el("span", {}, "强调色"));
    const colorInput = el("input", { type: "color", "aria-label": "强调色" }); colorWrap.append(colorInput); target("appearance").append(colorWrap);
    colorInput.addEventListener("input", () => set({ accent: colorInput.value }));
    select("产品形态", "platform", platforms.map(value => [value,{macos:"macOS",windows:"Windows",web:"Web",mobile:"移动端",tablet:"平板"}[value]]), "canvas");
    if (full) select("画布模式", "viewportMode", [["fill","填充工作区"],["fixed","固定视口检查"]], "canvas");
    for (const [name,label,min,max] of [["width","视口宽",280,3840],["height","视口高",240,2160]]) {
      const wrap = el("label", { class: "pr-field" }); wrap.append(el("span", {}, label));
      const input = el("input", { type: "number", min: String(min), max: String(max), "aria-label": label });
      input.addEventListener("change", () => { const value = Number(input.value); if (Number.isFinite(value)) set({ [name]: Math.min(max,Math.max(min,value)) }); });
      inputs.set(name,input); wrap.append(input); target("canvas").append(wrap);
    }
    select("画布比例", "zoom", [["0.5","50%"],["0.75","75%"],["1","100%"],["1.25","125%"]], "canvas");
    if (!full) for (const key of ["parameters","annotations","sources"]) controls.append(slots[key]);
    button("复位当前场景", () => { binding.reset?.(doc); config.onChange?.(getState(),"reset"); refresh(); }, "parameters");
    const parameters = el("div", { "data-pr-page-parameters": "" }); target("parameters").append(parameters); slots.parameters = parameters;
    const noteButton = button("显示原型说明", () => set({ annotations: !local.annotations }), "annotations");
    const editButton = button("进入批注模式", () => set({ annotationMode: !local.annotationMode, annotations: true }), "annotations");
    select("新增批注坐标", "annotationSpace", [["canvas","画布位置（含窗口外）"],["product","产品内容位置"]], "annotations");
    slots.annotations.append(el("p", {}, "批注模式：点击画布添加；拖动标记或说明标题移动；方向键微调标记。"));
    const noteIndex = el("dialog", { class: "pr-catalog", "aria-label": "原型说明索引" }); noteIndex.append(el("h2", {}, "原型说明索引"));
    const closeIndex = el("button", { type: "button" }, "关闭说明索引"); closeIndex.addEventListener("click", () => noteIndex.close()); noteIndex.append(closeIndex);
    const noteBody = el("div"); noteIndex.append(noteBody); shell.append(noteIndex);
    button("说明索引", () => { updateIndex(); noteIndex.showModal(); }, "annotations");
    const dialog = el("dialog", { class: "pr-catalog", "aria-label": "组件与样式规范" }); dialog.append(el("h2", {}, "组件与样式"));
    const close = el("button", { type: "button" }, "关闭规范"); close.addEventListener("click", () => dialog.close()); dialog.append(close);
    const componentBody = el("div"); dialog.append(componentBody); shell.append(dialog);
    let builtComponents = false;
    button("组件与样式", () => {
      if (!builtComponents) {
        builtComponents = true;
        for (const item of config.components || []) {
          const article = el("article"); article.append(el("h3", {}, item.name),el("p", {}, item.description));
          const sample = el("div", { class: "pr-component-sample" }); applyTheme(sample, getState(), config.tokens);
          item.render?.(sample,getState()); componentSamples.push(sample); article.append(sample); componentBody.append(article);
        }
      }
      dialog.showModal();
    }, "navigation");
    const governance = config.governance;
    if (governance?.binding === "successor-bound") select("协作范围","scope",[["","完整产品"],...(governance.scopes || []).map(item => [item.id,(item.target_version || "版本未定") + " · " + item.title])],"sources");
    for (const item of config.sources || []) slots.sources.append(el("p", {}, typeof item === "string" ? item : item.title));
    const workspaceWasInert = config.workspace?.inert || false;
    const drawerQuery = config.persistentSidebar ? "not all" : "(max-width: 760px)";
    const media = global.matchMedia(drawerQuery), system = global.matchMedia("(prefers-color-scheme: dark)");
    function drawer(open, restore = false) {
      if (!full) { controls.hidden = !open; toggle.setAttribute("aria-expanded", String(open)); return; }
      if (config.workspace) config.workspace.inert = media.matches && open ? true : workspaceWasInert;
      shell.classList.toggle("pr-drawer-open",open); toggle.setAttribute("aria-expanded",String(open));
      if (media.matches) { controls.inert = !open; controls.setAttribute("aria-hidden",String(!open)); }
      else { controls.inert = false; controls.removeAttribute("aria-hidden"); }
      if (restore) toggle.focus();
    }
    toggle.addEventListener("click", () => drawer(full ? !shell.classList.contains("pr-drawer-open") : controls.hidden));
    function keyboard(event) {
      if (!full || !media.matches || !shell.classList.contains("pr-drawer-open") || dialog.open || noteIndex.open) return;
      if (event.key === "Escape") { event.preventDefault(); drawer(false,true); }
      if (event.key === "Tab") {
        const nodes = [toggle,...controls.querySelectorAll("a[href],button,input,select,textarea,summary")].filter(node => !node.disabled && node.getClientRects().length);
        const first = nodes[0], last = nodes[nodes.length-1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    shell.addEventListener("keydown",keyboard);
    const onMedia = () => { drawer(false); refresh(); }; media.addEventListener("change",onMedia);
    function getAnnotations() { return annotationData(annotationPages.get(pageId || "") || []); }
    function setAnnotations(items) {
      if (destroyed) throw new Error("评审实例已销毁");
      const next = annotationData(items);
      notes?.resetDrafts(); annotationPages.set(pageId || "", next); draw();
    }
    function activeAnnotations() {
      const items = annotationPages.get(pageId || "") || [];
      if (!scope) return items;
      return items.filter(item => scope.annotation_ids?.length ? scope.annotation_ids.includes(item.id) : !scope.targets?.length || scope.targets.includes(item.target));
    }
    function updateIndex() {
      noteBody.replaceChildren();
      for (const item of activeAnnotations()) {
        const node = item.target && doc?.getElementById(item.target);
        const unavailable = item.anchor ? "" : !node || (canvas && !canvas.contains(node)) ? "（当前页无此目标）" : !node.getClientRects().length ? "（当前目标不可见）" : "";
        noteBody.append(el("p", {}, item.title + " · " + item.description + unavailable));
      }
    }
    function applyScope() {
      scope = governance?.binding === "successor-bound" ? (governance.scopes || []).find(item => item.id === local.scope) || null : null;
      if (scope && doc) binding.navigate?.(scope.route,doc);
    }
    function getState() {
      const state = environment.getState();
      return { ...state, ...local, ...(geometry.status === "ready" || state.viewportMode === "fill" ? { width: geometry.width, height: geometry.height, zoom: geometry.zoom } : {}), ...(pageId ? { page: pageId } : {}) };
    }
    function measure() {
      const state = environment.getState();
      if (state.viewportMode === "fixed") return { mode: "fixed", width: state.width, height: state.height, zoom: state.zoom, status: "ready" };
      if (!workspace || !workspace.getClientRects().length) return { mode: "fill", width: 0, height: 0, zoom: 1, status: "pending" };
      const css = getComputedStyle(workspace);
      const width = Math.floor(workspace.clientWidth - parseFloat(css.paddingLeft || 0) - parseFloat(css.paddingRight || 0));
      const height = Math.floor(workspace.clientHeight - parseFloat(css.paddingTop || 0) - parseFloat(css.paddingBottom || 0));
      return { mode: "fill", width: Math.max(0,width), height: Math.max(0,height), zoom: 1, status: width > 0 && height > 0 ? "ready" : "pending" };
    }
    function draw() {
      if (destroyed) return;
      const state = environment.getState(); geometry = measure();
      if (geometry.status === "ready") {
        if (frame) {
          frame.style.width = geometry.width + "px"; frame.style.height = geometry.height + "px";
          frame.style.transformOrigin = "top left"; frame.style.transform = "scale(" + geometry.zoom + ")";
          if (viewport) { viewport.style.width = geometry.width * geometry.zoom + "px"; viewport.style.height = geometry.height * geometry.zoom + "px"; }
        } else if (canvas) {
          canvas.style.width = geometry.width + "px"; canvas.style.minHeight = geometry.height + "px";
          canvas.style.transformOrigin = "top left"; canvas.style.transform = "scale(" + geometry.zoom + ")";
          if (viewport && viewport !== canvas) { viewport.style.width = geometry.width * geometry.zoom + "px"; viewport.style.height = geometry.height * geometry.zoom + "px"; }
        }
      }
      if (bindingError) { geometry.status = "error"; status.textContent = bindingError.message; return; }
      applyTheme(shell, { ...state, theme: config.toolTheme && config.toolTheme !== "environment" ? config.toolTheme : state.theme, accent: "#4169d1", style: "neutral" });
      for (const [name,input] of inputs) {
        if (name === "functional" || name === "nonfunctional") { input.value = pages.find(item => item.id === pageId)?.kind === name ? pageId : ""; continue; }
        const measured = ["width","height","zoom"].includes(name);
        input.disabled = state.viewportMode === "fill" && measured;
        if (name === "zoom" && ![...input.options].some(option => option.value === String(geometry.zoom))) input.append(el("option", { value: String(geometry.zoom) }, Math.round(geometry.zoom * 100) + "%"));
        input.value = String(measured ? geometry.status === "ready" ? geometry[name] : "" : name in local ? local[name] : state[name]);
        if (measured) input.setAttribute("placeholder",geometry.status === "pending" ? "待显示" : "");
      }
      colorInput.value = state.accent;
      for (const sample of componentSamples) applyTheme(sample,state,config.tokens);
      if (!doc) return;
      const root = binding.productRoot ? binding.productRoot(doc) : canvas || doc.documentElement;
      if (!root) return;
      applyTheme(root,state,binding.tokens); root.dataset.prPlatform = state.platform;
      root.classList.toggle("pr-platform-canvas",!binding.completeWindow && state.platform !== "web");
      notes?.update(activeAnnotations(),local.annotations,local.annotationMode,shell.dataset.prTheme);
      editButton.textContent = local.annotationMode ? "退出批注模式" : "进入批注模式"; editButton.setAttribute("aria-pressed",String(local.annotationMode));
      noteButton.textContent = local.annotations ? "隐藏原型说明" : "显示原型说明"; noteButton.setAttribute("aria-pressed",String(local.annotations));
      status.textContent = geometry.status === "pending" ? "等待可见工作区" : scope ? scope.title + " · " + scope.col_id + " · " + (scope.target_version || "版本未定") + " · " + (scope.baseline || "未固定比较基线") : "完整产品 · 模板 " + VERSION + " · " + (governance?.binding === "successor-bound" ? "已关联治理来源" : "独立评审");
    }
    function refresh() { if (!destroyed) draw(); }
    function schedule() { if (!queued && !destroyed) queued = global.requestAnimationFrame(() => { queued = 0; draw(); }); }
    function set(change) {
      if (destroyed) throw new Error("评审实例已销毁");
      if ("annotationSpace" in change && !["canvas","product"].includes(change.annotationSpace)) throw new Error("未知批注坐标");
      if (change.annotations === false) change = { ...change, annotationMode:false };
      if (change.annotationMode) change = { ...change, annotations:true };
      if (change.platform && !platforms.includes(change.platform)) throw new Error("形态不在产品范围");
      if (change.scope && !(governance?.scopes || []).some(item => item.id === change.scope)) throw new Error("协作范围不存在");
      const envChange = Object.fromEntries(Object.entries(change).filter(([name]) => name in ENV_DEFAULTS));
      const nextEnvironment = normalizedEnvironment({ ...environment.getState(), ...envChange });
      if (nextEnvironment.viewportMode === "fill" && (!workspace || workspace === viewport || workspace === frame || workspace === canvas)) throw new Error("fill需要独立的workspace和显示占位");
      mutating = true;
      try { environment.set(envChange); } finally { mutating = false; }
      Object.assign(local,Object.fromEntries(Object.entries(change).filter(([name]) => !(name in ENV_DEFAULTS))));
      if ("scope" in change) applyScope(); draw(); config.onChange?.(getState(),"preview");
    }
    function releaseBinding() {
      frame?.removeEventListener("load",loaded); frame?.classList.remove("pr-review-frame");
      notes?.destroy(); notes = null; doc = null;
      const disposePage = cleanupPage, disposeReady = cleanupReady; cleanupPage = null; cleanupReady = null;
      try { disposePage?.(); } finally { disposeReady?.(); }
    }
    function report(error) { bindingError = error; geometry = { ...geometry,status:"error" }; status.textContent = error.message; config.onError?.(error); }
    function loaded() {
      if (destroyed) return;
      try {
        const nextDoc = frame ? frame.contentDocument : canvas.ownerDocument;
        if (!nextDoc?.body) { if (frame?.contentWindow && !frame.contentDocument) throw new Error("需要同源纯产品入口"); return; }
        if (frame && nextDoc.querySelector(".pr-tools[data-template-version]")) throw new Error("产品入口包含递归评审壳");
        notes?.destroy(); notes = null; cleanupPage?.(); cleanupPage = null; cleanupReady?.(); cleanupReady = null; doc = nextDoc; bindingError = null;
        if (binding.stylesheet && !doc.querySelector("link[data-pr-css]")) {
          const link = doc.createElement("link"); link.rel = "stylesheet"; link.href = new URL(binding.stylesheet,location.href).href; link.dataset.prCss = ""; doc.head.append(link);
        }
        if (!annotationPages.has(pageId || "")) annotationPages.set(pageId || "",annotationData(binding.annotations || []));
        notes = annotations({ doc,frame,canvas,area:workspace || viewport || document.documentElement,placement:()=>local.annotationSpace,changed(items,reason) {
          const active = new Set(activeAnnotations().map(item=>item.id));
          annotationPages.set(pageId || "", [...getAnnotations().filter(item=>!active.has(item.id)),...items]);
          binding.onAnnotationsChange?.(getAnnotations(),{ page:pageId,reason });
        }});
        const readyResult = binding.ready?.(doc); if (typeof readyResult === "function") cleanupReady = readyResult; applyScope();
        slots.parameters.replaceChildren();
        if (binding.renderParameters) cleanupPage = binding.renderParameters(slots.parameters,{ doc,page:pageId,getState,set,refresh }) || null;
        if (cleanupPage && typeof cleanupPage !== "function") throw new Error("本页参数清理器必须为函数");
        draw();
      } catch (error) { notes?.destroy(); notes = null; doc = null; report(error); }
    }
    function bind(context) {
      const nextFrame = context.frame || null, nextCanvas = context.canvas || null;
      if ((!nextFrame && !nextCanvas) || (nextFrame && nextCanvas)) throw new Error("需要唯一的产品frame或canvas");
      if (nextFrame && new URL(nextFrame.src || location.href,location.href).origin !== location.origin) throw new Error("需要同源纯产品入口");
      const nextViewport = context.viewport || nextFrame?.parentElement;
      const nextWorkspace = context.workspace || config.workspace || null;
      if (environment.getState().viewportMode === "fill" && (!nextWorkspace || nextWorkspace === nextViewport || nextWorkspace === nextFrame || nextWorkspace === nextCanvas)) throw new Error("fill需要独立的workspace和显示占位");
      releaseBinding(); bindingError = null; binding = context; frame = nextFrame; canvas = nextCanvas; viewport = nextViewport;
      if (workspace !== nextWorkspace) { resize?.disconnect(); workspace = nextWorkspace; if (workspace) resize?.observe(workspace); }
      frame?.classList.add("pr-review-frame");
      if (frame) {
        frame.addEventListener("load",loaded);
        if (frame.contentDocument?.readyState === "complete" && frame.contentDocument.URL !== "about:blank") loaded();
        else draw();
      }
      else loaded();
    }
    function setPage(id,context = {}) {
      if (destroyed) throw new Error("评审实例已销毁");
      if (!ids.has(id)) throw new Error("页面未登记");
      const page = pages.find(item => item.id === id);
      const pageContext = typeof page.context === "function" ? page.context() : page.context || {};
      const overlay = { ...pageContext,...context };
      if (context.canvas) overlay.frame = null;
      if (context.frame) overlay.canvas = null;
      if (overlay.frame && overlay.canvas) throw new Error("页面必须声明唯一frame或canvas");
      const next = { ...config,...overlay };
      if (overlay.canvas) next.frame = null;
      if (overlay.frame) next.canvas = null;
      const previous = pageId; pageId = id;
      try { bind(next); } catch (error) { pageId = previous; throw error; }
    }
    const onSystem = () => draw();
    const unsubscribe = environment.subscribe(() => { if (!mutating) { draw(); config.onChange?.(getState(),"preview"); } });
    const layoutNodes = [];
    function addClass(node,name) { if (!node.classList.contains(name)) { node.classList.add(name); layoutNodes.push([node,name]); } }
    const api = { version:VERSION,set,getState,refresh,setPage,getAnnotations,setAnnotations,getSlots:() => ({ ...slots }),getViewport:() => ({ ...geometry }),destroy };
    function destroy() {
      if (destroyed) return; destroyed = true;
      unsubscribe(); system.removeEventListener("change",onSystem); media.removeEventListener("change",onMedia);
      resize?.disconnect(); if (queued) global.cancelAnimationFrame(queued);
      if (config.workspace) config.workspace.inert = workspaceWasInert;
      releaseBinding(); for (const [node,name] of layoutNodes) node.classList.remove(name);
      for (const item of [dialog,noteIndex]) if (item.open) item.close(); shell.remove();
    }
    try {
      if (full) {
        const container = config.container || config.host.parentElement;
        if (!workspace || !container?.contains(workspace) || workspace.contains(config.host)) throw new Error("完整壳需要同一布局内的独立工作区");
        addClass(container,"pr-review-layout"); addClass(workspace,"pr-review-workspace"); addClass(config.host,"pr-review-host");
      }
      config.host.append(shell); system.addEventListener("change",onSystem);
      if (global.ResizeObserver) { resize = new global.ResizeObserver(schedule); if (workspace) resize.observe(workspace); }
      drawer(false); if (!full) drawer(true);
      bind(config); draw();
      return api;
    } catch (error) { destroy(); throw error; }
  }
  global.PrototypeReview = Object.freeze({ VERSION,mount,createEnvironment,applyTheme,scopeKey,accent });
})(window);
