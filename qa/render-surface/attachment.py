from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/settings/editor.js';s=p.read_text();assert s.count('  document.body.append(dialog)')==1;s=s.replace('  document.body.append(dialog)\n','');s=s.replace('    opening = true\n','    opening = true\n    document.body.append(dialog)\n',1);s=s.replace('    sampleMotion.pause()\n    trigger.focus','    sampleMotion.pause()\n    if (!dialog.open) dialog.remove()\n    trigger.focus',1);p.write_text(s)
p=p.parent/'appearance-profiles.js';s=p.read_text();assert "document.querySelector('[data-look-controls]')" in s;s=s.replace("document.querySelector('[data-look-controls]')","host.closest('dialog').querySelector('[data-look-controls]')");p.write_text(s)

p=Path(sys.argv[1])/'page/settings/editor.js';s=p.read_text();line="  for (const id of ['vane-general', 'vane-nodes', 'vane-backup']) mountVaneSelects(dialog.querySelector(`#${id}`))";assert s.count(line)==1;s=s.replace(line,'');s=s.replace('    document.body.append(dialog)\n', '    document.body.append(dialog)\n  '+line+'\n');p.write_text(s)
