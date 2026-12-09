"""Create diagnostic copies only. Input is the validated 0.4.6 first-cluster snapshot."""
from pathlib import Path
import shutil, sys
root = Path(sys.argv[1]).resolve()

def edit(file, before, after):
    text = file.read_text()
    assert text.count(before) == 1, (file, before)
    file.write_text(text.replace(before, after))

for mode in ['baseline', 'icons', 'stationary', 'group']:
    out = Path(mode)
    shutil.copytree(root, out)
    board = out / 'page/board.js'
    ports = out / 'page/topology/ports.js'
    parts = "card.querySelectorAll('.node-symbol, .node-title, .node-value, .node-sub, .model-speed, .model-caption')"
    if mode == 'icons':
        edit(board, parts, "card.querySelectorAll('.node-symbol')")
    if mode == 'stationary':
        edit(board, parts, '[]')
    if mode == 'group':
        edit(board, 'button.innerHTML = `${nodeSymbol(id)}', 'button.innerHTML = `<span class="node-motion">${nodeSymbol(id)}')
        edit(board, '<small class="node-sub"></small></span>`', '<small class="node-sub"></small></span></span>`')
        edit(board, 'button.append(models)', 'button.firstElementChild.append(models)')
        edit(board, parts, "card.querySelectorAll(':scope > .node-motion')")
        with (out / 'page/nodes.css').open('a') as f:
            f.write('\n.node-motion {display:grid; grid-area:1 / 1 / -1 / -1; grid-template-columns:subgrid; grid-template-rows:subgrid; align-items:inherit; justify-items:inherit; min-width:0;}\n')
