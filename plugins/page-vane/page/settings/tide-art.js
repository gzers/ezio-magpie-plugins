// Each material point keeps its bearing as the crest moves through the resting radius.
const vaneTide = (() => {
  const tau = 2*Math.PI, count = 60
  const offset = Math.random()*tau
  function knot(i,phase) {
    const a = i*Math.PI/3, sign = i%2 ? -1 : 1
    // Keep angular drift slower than the overall rotation. Stagger the radial
    // phases so the other two crests keep folding when one changes direction.
    const drift = .30*Math.sin(phase) + .18*Math.sin(phase+a+offset) + .05*Math.sin(2*phase-a)
    const depth = .29 + .14*Math.sin(phase+a+offset) + .025*Math.cos(2*phase-a)
    return {a:a+drift, r:76*(1+sign*depth)}
  }
  // Smooth radii around the closed loop before drawing, including across its seam.
  const shoulder = Array.from({length:15}, (_,i) => Math.exp(-.5*((i-7)/2.8)**2))
  const weightSum = shoulder.reduce((sum,w)=>sum+w,0)
  const directions = Array.from({length:count}, (_,i) => {
    const a = i*tau/count
    return {a,x:Math.cos(a),y:Math.sin(a)}
  })
  function contour(phase,band=0) {
    // Six ordered extrema keep neighbouring folds monotone between crest and trough.
    const knots = Array.from({length:6}, (_,i) => {
      const point = knot(i,phase)
      const gapPhase = i*tau/6 + (band < 0 ? .8 : 2.5) + offset
      const gap = 17 + 6*Math.sin(gapPhase+phase) + 3*Math.cos(2*gapPhase-phase)
      // Taper inner spacing at a deep trough so the inner rim cannot fold to a point.
      const spacing = band < 0 ? gap*(.45+.55*point.r/76) : gap
      return {a:point.a,r:point.r+band*spacing}
    })
    const radii = directions.map(({a}) => {
      const unwrapped = (a-knots[0].a+tau)%tau+knots[0].a
      const end = knots.findIndex(k=>k.a>unwrapped)
      const left = knots[end<0 ? 5 : (end+5)%6], right = knots[end<0 ? 0 : end]
      const u = (unwrapped-left.a)/(right.a+(end<0?tau:0)-left.a)
      return left.r+(right.r-left.r)*(.5-.5*Math.cos(Math.PI*u))
    })
    const points = directions.map(({x,y},i) => {
      let radius = 0
      for (let j=0;j<shoulder.length;j++) radius += shoulder[j]*radii[(i+j-7+count)%count]
      return [x*radius/weightSum,y*radius/weightSum]
    })
    const pair = (x,y) => `${x.toFixed(2)} ${y.toFixed(2)}`
    const midpoint = (p,q) => pair((p[0]+q[0])/2,(p[1]+q[1])/2)
    let d = `M${midpoint(points[count-1],points[0])}`
    points.forEach((p,i) => { d += `Q${pair(...p)} ${midpoint(p,points[(i+1)%count])}` })
    return d+'Z'
  }
  // The historical material gathers light on short stretches of a translucent fold.
  // A broad tint sits beneath a near-white crest; its falloff varies along the ring.
  const glints = [[-47,-44,68],[60,18,64],[-26,71,51]]
  const pigments = ['#4ba99f','#9984bc','#c28699']
  const washExtent = 166, washWidth = 18, washBlur = 10
  const washStrength = light => light ? .42 : .53
  const daylightEdges = ['#5a9898','#897ea7','#aa8490']
  const softEdge = [[4.7,.055],[2.4,.10]]
  const crest = [[6,.045],[4,.07],[2.6,.10],[1.5,.17],[.85,.13]]
  function stops(color) {
    return [[0,color,1],[.34,color,.85],[.70,color,.28],[1,color,0]]
  }
  // Render the two gap centrelines at full strength and soften their combined mask.
  // Composite once at display opacity so low-alpha rounding cannot build a lattice.
  let washTile, paletteTile, lastWashPhase
  function gapWash(paths,phase) {
    if (!washTile) {
      washTile = document.createElement('canvas'); washTile.width = washTile.height = washExtent*2
      paletteTile = document.createElement('canvas'); paletteTile.width = paletteTile.height = washTile.width
      const palette = paletteTile.getContext('2d')
      palette.translate(washExtent,washExtent)
      glints.forEach(([x,y,reach],i) => {
        const ink = palette.createRadialGradient(x,y,0,x,y,reach*1.65)
        for (const [at,color,alpha] of stops(pigments[i])) ink.addColorStop(at,color+Math.round(alpha*255).toString(16).padStart(2,'0'))
        palette.fillStyle = ink; palette.fillRect(-washExtent,-washExtent,washTile.width,washTile.height)
      })
    }
    if (phase === lastWashPhase) return washTile
    const ctx = washTile.getContext('2d'), size = washTile.width
    ctx.clearRect(0,0,size,size)
    ctx.save()
    // Only the blurred shadow lands on the tile. The opaque source is offscreen.
    ctx.translate(washExtent-size,washExtent)
    ctx.shadowColor = 'white'; ctx.shadowOffsetX = size; ctx.shadowBlur = washBlur*2
    ctx.lineWidth = washWidth; ctx.strokeStyle = 'white'
    const mask = new Path2D(paths[1]); mask.addPath(paths[3]); ctx.stroke(mask)
    ctx.restore()
    ctx.save(); ctx.globalCompositeOperation = 'source-in'; ctx.drawImage(paletteTile,0,0); ctx.restore()
    lastWashPhase = phase
    return washTile
  }
  // Broad washes drift in board space, independently of the rotating folds.
  const pools = [
    {light:'#80aaa9',dark:'#72b8ae',x:158,y:132},
    {light:'#a099b8',dark:'#9a91bd',x:151,y:170},
    {light:'#b6a0ac',dark:'#b495a1',x:173,y:128},
  ].map((pool,i) => ({...pool, period:30+7*i+Math.random()*4,
    phases:Array.from({length:4},()=>Math.random()*tau)}))
  const falloff = [[0,1],[.18,.90],[.38,.65],[.60,.31],[.80,.075],[.93,.01],[1,0]]
  const poolTiles = new Map()
  function poolTile(color) {
    if (poolTiles.has(color)) return poolTiles.get(color)
    const tile = document.createElement('canvas'); tile.width = tile.height = 160
    const ctx = tile.getContext('2d'), ink = ctx.createRadialGradient(80,80,0,80,80,80)
    for (const [at,alpha] of falloff) ink.addColorStop(at,color+Math.round(alpha*255).toString(16).padStart(2,'0'))
    ctx.fillStyle = ink; ctx.fillRect(0,0,160,160); poolTiles.set(color,tile)
    return tile
  }
  function poolPose(i,t) {
    const [a,b,c,d] = pools[i].phases
    return {x:36*Math.cos(i*tau/3)+52*Math.sin(t+a)+18*Math.sin(2*t+b),
      y:31*Math.sin(i*tau/3)+39*Math.sin(t+c)+17*Math.cos(2*t+d),
      angle:i*tau/3+.34*Math.sin(t+d)+.17*Math.cos(2*t+b)}
  }
  function poolOpacity(light) { return light ? .125 : .205 }
  function paint(ctx,span,rotation,light) {
    const phase = rotation*1.5
    const gain = ctx.globalAlpha
    const paths = [-1,-.5,0,.5,1].map(band=>new Path2D(contour(phase,band)))
    ctx.scale(span*.25/76,span*.25/76)
    pools.forEach((pool,i) => {
      const pose = poolPose(i,rotation*12/pool.period)
      ctx.save(); ctx.translate(pose.x,pose.y); ctx.rotate(pose.angle)
      ctx.globalAlpha = gain*poolOpacity(light)
      ctx.drawImage(poolTile(light?pool.light:pool.dark),-pool.x,-pool.y,2*pool.x,2*pool.y)
      ctx.restore()
    })
    ctx.rotate(rotation)
    ctx.globalAlpha = gain*washStrength(light)
    ctx.drawImage(gapWash(paths,phase),-washExtent,-washExtent)
    function stroke(path,ink,layers,strength) {
      ctx.strokeStyle = ink
      for (const [width,alpha] of layers) {
        ctx.globalAlpha = gain*alpha*strength; ctx.lineWidth = width; ctx.stroke(path)
      }
    }
    glints.forEach(([x,y,reach],i) => {
      function glow(color,radius) {
        const g = ctx.createRadialGradient(x,y,0,x,y,radius)
        for (const [at,ink,alpha] of stops(color)) g.addColorStop(at,ink+Math.round(alpha*255).toString(16).padStart(2,'0'))
        return g
      }
      if (light) {
        const edge = glow(daylightEdges[i],reach*1.15)
        for (const j of [0,2,4]) stroke(paths[j],edge,softEdge,j===2 ? 1 : .72)
      }
      const gleam = glow(light?'#fbffff':'#c7d8e0',reach)
      stroke(paths[0],gleam,crest,.77)
      stroke(paths[2],gleam,crest,light ? 1.55 : 1.25)
      stroke(paths[4],gleam,crest,.66)
    })
  }
  const previews = new Map()
  function preview(light = false) {
    if (previews.has(light)) return previews.get(light)
    const phases = Array.from({length:25},(_,i)=>i*tau/24)
    const defs = [], mist = [], lines = []
    for (const [index,band] of [-1,-.5,0,.5,1].entries()) {
      const frames = phases.map(phase=>contour(phase,band))
      defs.push(`<path id="wave${index}" d="${frames[0]}"><animate attributeName="d" values="${frames.join(';')}" dur="8s" repeatCount="indefinite"/></path>`)
    }
    pools.forEach((pool,i) => {
      const color = light ? pool.light : pool.dark
      const ramp = falloff.map(([at,alpha])=>`<stop offset="${at}" stop-color="${color}" stop-opacity="${alpha}"/>`).join('')
      defs.push(`<radialGradient id="pool${i}">${ramp}</radialGradient>`)
      const poses = phases.map(t=>poolPose(i,t))
      const positions = poses.map(p=>`${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      const angles = poses.map(p=>(p.angle*360/tau).toFixed(2))
      mist.push(`<g transform="translate(${positions[0]})"><animateTransform attributeName="transform" type="translate" values="${positions.join(';')}" dur="${pool.period}s" repeatCount="indefinite"/><g transform="rotate(${angles[0]})"><animateTransform attributeName="transform" type="rotate" values="${angles.join(';')}" dur="${pool.period}s" repeatCount="indefinite"/><ellipse rx="${pool.x}" ry="${pool.y}" fill="url(#pool${i})" opacity="${poolOpacity(light)}"/></g></g>`)
    })
    defs.push(`<filter id="soft-gap" filterUnits="userSpaceOnUse" x="-${washExtent}" y="-${washExtent}" width="${2*washExtent}" height="${2*washExtent}"><feGaussianBlur stdDeviation="${washBlur}"/></filter>`,
      `<mask id="gap-mask" maskUnits="userSpaceOnUse" x="-${washExtent}" y="-${washExtent}" width="${2*washExtent}" height="${2*washExtent}"><g filter="url(#soft-gap)" fill="none" stroke="white" stroke-width="${washWidth}"><use href="#wave1"/><use href="#wave3"/></g></mask>`)
    const colorFields = glints.map(([x,y,reach],i)=>`<circle cx="${x}" cy="${y}" r="${reach*1.65}" fill="url(#wash${i})"/>`)
    lines.push(`<g mask="url(#gap-mask)" opacity="${washStrength(light)}">${colorFields.join('')}</g>`)
    glints.forEach(([x,y,reach],i) => {
      function glow(id,color,radius) {
        const ramp = stops(color).map(([at,ink,alpha])=>`<stop offset="${at}" stop-color="${ink}" stop-opacity="${alpha}"/>`).join('')
        defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${x}" cy="${y}" r="${radius}">${ramp}</radialGradient>`)
      }
      function stroke(index,id,layers,strength) {
        for (const [width,alpha] of layers) lines.push(`<use href="#wave${index}" stroke="url(#${id})" stroke-width="${width}" opacity="${alpha*strength}"/>`)
      }
      glow(`wash${i}`,pigments[i],reach*1.65); glow(`crest${i}`,light?'#fbffff':'#c7d8e0',reach)
      if (light) {
        glow(`edge${i}`,daylightEdges[i],reach*1.15)
        for (const j of [0,2,4]) stroke(j,`edge${i}`,softEdge,j===2 ? 1 : .72)
      }
      stroke(0,`crest${i}`,crest,.77)
      stroke(2,`crest${i}`,crest,light ? 1.55 : 1.25)
      stroke(4,`crest${i}`,crest,.66)
    })
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="-240 -120 480 240"><defs>${defs.join('')}</defs><g transform="scale(1 .82)" fill="none">${mist.join('')}<g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="12s" repeatCount="indefinite"/>${lines.join('')}</g></g></svg>`
    previews.set(light,source)
    return source
  }
  return {paint,preview}
})()
