from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/settings';f=p/'appearance-profiles.js';s=f.read_text();a=s.index('    const presets = vaneAppearancePresets(base)');b=s.index('    const presetIds',a);s=s[:a]+'''    const makeArtwork = light => vaneAppearancePresets(base, light)
    let darkPresets, lightPresets
    const originals = new WeakMap()
    const bySource = new Map()
    const labels = [['reflection','流岚'],['wave','霞纹'],['halo','月晕'],['stars','星空']]
    const presets = [{ ...base, id: 'default', revision: 1 }, ...labels.map(([kind, name], i) => {
      const id = `builtin-${kind}`
      return { ...base, id, profileId: id, name, revision: 1, get effect() {
        darkPresets ??= makeArtwork(false)
        const effect = darkPresets[i + 1].effect
        originals.set(effect, i + 1)
        return effect
      } }
    })]
    const lightTheme = () => document.documentElement.dataset.theme === 'light'
    function originalIndex(effect) {
      if (!effect) return 0
      const direct = originals.get(effect)
      if (direct) return direct
      // Copies of portable preset artwork retain its original dimensions and header.
      // Only an exact match against the locally generated source can enable the live SVG path.
      const source = effect.svg
      if (!source.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">') &&
          !source.startsWith('<svg data-vane-effect="starfield" xmlns="http://www.w3.org/2000/svg" width="480" height="240" viewBox="0 0 480 240">')) return 0
      if (!bySource.size) for (let i = 1; i < presets.length; i++) bySource.set(presets[i].effect.svg, i)
      return bySource.get(source) || 0
    }
    function artwork(effect) {
      if (!effect) return vaneTide.preview(lightTheme())
      if (!lightTheme()) return effect.svg
      if (effect.lightSvg) return effect.lightSvg
      const index = originalIndex(effect)
      if (!index) return effect.svg
      lightPresets ??= makeArtwork(true)
      return lightPresets[index].effect.svg
    }
'''+s[b:];a=s.index('      const timed = !effect?.lightSvg');b=s.index('      const usesImage',a);s=s[:a]+'''      const original = presets[originalIndex(effect)]
      const response = effect?.response
      const standard = !effect?.lightSvg && !response
      const timed = standard && ['builtin-stars','builtin-wave'].includes(original.id) ? original : null
      const liveEffect = standard && ['builtin-reflection','builtin-halo'].includes(original.id) ? original.id.slice(8) : ''
'''+s[b:];s=s.replace("current === presets.find(v=>v.id==='builtin-wave').effect.svg", "original.id === 'builtin-wave'");f.write_text(s)
