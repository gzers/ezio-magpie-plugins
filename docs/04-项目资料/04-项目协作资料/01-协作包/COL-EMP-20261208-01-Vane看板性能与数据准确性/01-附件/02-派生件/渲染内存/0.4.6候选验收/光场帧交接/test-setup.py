from pathlib import Path
import sys
p=Path(sys.argv[1])/'tests/render-pixels.cjs';s=p.read_text().replace('const browser = await engine.launch();',"const browser = await engine.launch(engine===chromium ? {channel:'msedge'} : {});")
s=s.replace("        const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data;", """        // Read both presentation backends through the same consumer.
        const copy = document.createElement('canvas');copy.width=width;copy.height=height;
        const ctx=copy.getContext('2d');ctx.drawImage(canvas,0,0);
        const rgba=ctx.getImageData(0,0,width,height).data;""")
s=s.replace('  for (const engine of [chromium, webkit]) {','  const mismatches = [];\n  for (const engine of [chromium, webkit]) {',1)
a=s.index('        for (const [i, canvas]');b=s.index('        const rgbaBytes',a);s=s[:a]+'''        const differences = actual.canvases.filter((canvas,i) => JSON.stringify(canvas)!==JSON.stringify(expected.canvases[i])).map(canvas=>canvas.id);
        if (differences.length) mismatches.push({label,differences});
'''+s[b:];s=s.replace('matchingRgba: true,','matchingRgba: !differences.length, differences,');s=s.replace('\n}\n\nasync function main()',"\n  assert.equal(mismatches.length,0,JSON.stringify(mismatches));\n}\n\nasync function main()");s=s.replace('return { shapes, canvases: await Promise.all(canvases) };',"return { shapes, canvases: await Promise.all(canvases), bitmapDisplay: Boolean(document.querySelector('.glass-field').getContext('bitmaprenderer')) };")
s=s.replace('matchingRgba: !differences.length,','bitmapDisplay: actual.bitmapDisplay, matchingRgba: !differences.length,');p.write_text(s)

s=p.read_text().replace('      const sceneHashes = new Set();', '''      // Warm both fresh fixture entry paths before comparing independent same-pose captures.
      await capture(browser, reference, 'dark', false);
      await capture(browser, candidate, 'dark', false);
      const sceneHashes = new Set();''');p.write_text(s)
