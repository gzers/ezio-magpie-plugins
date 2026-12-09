from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/settings';f=p/'editor.js';s=f.read_text().replace('looks.snapshot().active','looks.activeId()');a=s.index('    const appearance = looks.snapshot()');b=s.index('    const options = pack(settings)',a);f.write_text(s[:a]+'''    const appearance = looks.pendingChanges(configuration.appearance.versions)
'''+s[b:]);f=p/'appearance-profiles.js';s=f.read_text();idx=s.index('    function draft()');s=s[:idx]+'''    function pendingChanges(savedVersions) {
      const saved = new Set(savedVersions.map(version => version.id))
      const versions = snapshots().filter(version => !presetIds.has(version.id) && !saved.has(version.id))
      return { active: data.active, versions }
    }
'''+s[idx:];s=s.replace('snapshot:()=>structuredClone(data)','activeId:()=>data.active,pendingChanges');f.write_text(s)
