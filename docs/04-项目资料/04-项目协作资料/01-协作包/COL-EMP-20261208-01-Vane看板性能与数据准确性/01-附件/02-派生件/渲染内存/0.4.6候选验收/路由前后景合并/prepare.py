"""Build an isolated lens variant. Keep the classic design and all geometry and painters intact."""
from pathlib import Path
import shutil,sys
base,dest=map(Path,sys.argv[1:]);shutil.copytree(base,dest)
p=dest/'page/board.js';s=p.read_text();needle='function frontCurrents(plot, size) {';assert s.count(needle)==1
s=s.replace(needle,'''function lensWireLayers(svg) {
  let back = svg.querySelector(':scope > .wire-base');
  if (!back) {
    back = document.createElementNS(svg.namespaceURI, 'g');
    back.setAttribute('class', 'wire-base');
    const front = document.createElementNS(svg.namespaceURI, 'g');
    front.id = 'current-overlay';
    svg.append(back, front);
  }
  return { back, front: back.nextElementSibling };
}
function frontCurrents(plot, size) {''');s=s.replace('  const front = frontCurrents(plot, size)','  const { back, front } = lensStudy ? lensWireLayers(svg) : { back: svg, front: frontCurrents(plot, size) }');assert s.count('updateWireLayer(svg,')==1;s=s.replace('updateWireLayer(svg,','updateWireLayer(back,');p.write_text(s)
