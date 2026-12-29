'use strict'

// Prepared from the printed marks listed in figures/NOTICE.txt. Each still
// already includes its finish and fits the same 200-unit stage as the effects.
const vaneEmblems = (() => {
  const tau = 2 * Math.PI
  const marks = {
    assemble:  ['figures/acting/avengers-assemble.webp',  '#92faff'],
    fantastic: ['figures/acting/avengers-fantastic.webp', '#64eaff'],
    mutant:    ['figures/acting/avengers-mutant.webp',    '#ff3547'],
    doom:      ['figures/acting/avengers-doom.webp',      '#47ff98'],
  }
  const poster=id=>marks[id][0]
  const power=id=>marks[id][1]
  // Gallery thumbnails only use poster(). Share decoded artwork between the
  // board and the active preview once a player is actually requested.
  const faces=new Map()
  function load(id) {
    if(!faces.has(id)) {
      const img=new Image()
      const ready=new Promise(resolve=>{img.onload=img.onerror=()=>resolve()})
      img.src=poster(id)
      faces.set(id,{id,img,ready})
    }
    return faces.get(id)
  }
  const circle = (r, start=0, sweep=tau) => {
    const arc = new Path2D()
    arc.arc(0,0,r,start,start+sweep)
    return arc
  }
  function shade(gradient, stops) {
    stops.forEach((color,i) => gradient.addColorStop(i/(stops.length-1),color))
    return gradient
  }
  function stroke(c, path, color, width) {
    c.lineWidth=width
    c.strokeStyle=color
    c.stroke(path)
  }
  function fill(c, path, color) {
    c.fillStyle=color
    c.fill(path,'evenodd')
  }
  function surface(size) {
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=size
    const c=canvas.getContext('2d')
    c.setTransform(size/200,0,0,size/200,size/2,size/2)
    c.lineJoin='round'
    return c
  }
  return {surface, load, poster, circle, stroke, fill, shade, power}
})()
