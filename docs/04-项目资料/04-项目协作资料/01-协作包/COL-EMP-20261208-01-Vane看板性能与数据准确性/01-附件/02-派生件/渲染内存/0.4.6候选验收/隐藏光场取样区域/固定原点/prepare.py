from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/lens.js';s=p.read_text();a='  let opticalElapsed = 0';s=s.replace(a,'''  let textureOnly = false, rasterWidth = 0, rasterHeight = 0, left = 0, top = 0
  // Keep the same device-grid origin and interpolation footprint even in a cropped field.
  function fitSurface(hub, edges) {
    let x0 = 0, y0 = 0, x1 = rasterWidth, y1 = rasterHeight
    if (textureOnly) {
      x0 = rasterWidth; y0 = rasterHeight; x1 = y1 = 0
      const include = (id, x, y) => {
        const port = surfaces.get(id)
        if (!port) return
        // Largest refraction diameter is 2.65d. Pressure shifts its centre by at most .08 of that.
        const reach = port.diameter * 2.65 * .58
        x0 = Math.min(x0, (x + plotLeft - reach) * scaleX - 2)
        y0 = Math.min(y0, (y + plotTop - reach) * scaleY - 2)
        x1 = Math.max(x1, (x + plotLeft + reach) * scaleX + 2)
        y1 = Math.max(y1, (y + plotTop + reach) * scaleY + 2)
      }
      include('gateway',hub.x,hub.y)
      for (const edge of edges) include(edge.id,edge.port.x + edge.centerOffset,edge.port.y)
      x0 = Math.max(0,Math.floor(x0/64)*64); y0 = Math.max(0,Math.floor(y0/64)*64)
      x1 = Math.min(rasterWidth,Math.ceil(x1/64)*64); y1 = Math.min(rasterHeight,Math.ceil(y1/64)*64)
    }
    x0=0;y0=0
    left=x0;top=y0
    const w=Math.max(1,x1-x0), h=Math.max(1,y1-y0)
    if (stage.width!==w) stage.width=w
    if (stage.height!==h) stage.height=h
  }
'''+a);a='    if (stage.width !== w) stage.width = w\n    if (stage.height !== h) stage.height = h';assert a in s;s=s.replace(a,'    rasterWidth = w\n    rasterHeight = h');s=s.replace('field.setTransform(scaleX, 0, 0, scaleY, 0, 0)','field.setTransform(scaleX, 0, 0, scaleY, -left, -top)');s=s.replace('sourceX * scaleX, sourceY * scaleY,','sourceX * scaleX - left, sourceY * scaleY - top,');s=s.replace('    paintField(angle, hub.point,','    fitSurface(hub.point, edges)\n    paintField(angle, hub.point,');s=s.replace('setEffect(kind,light) {','setEffect(kind,light, hiddenField) {\n      textureOnly = Boolean(hiddenField)');p.write_text(s)
p=Path(sys.argv[1])/'page/settings/appearance-profiles.js';s=p.read_text();s=s.replace('lensStudy?.setEffect(liveEffect,lightPreview)','lensStudy?.setEffect(liveEffect,lightPreview,!!effect && !liveEffect)');p.write_text(s)
