from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/settings/appearance-profiles.js';s=p.read_text();s=s.replace('  function imageUrl(svg, still, speed = 1) {', '''  // Keep only recent, exact source strings and rendered variants. User SVGs use the same path.
  const imageVariants = []
  let retainedChars = 0
  const charBudget = 1024 * 1024
  function imageUrl(svg, still, speed = 1) {
    const keySpeed = still ? 1 : speed
    const index = imageVariants.findIndex(entry => entry.svg === svg && entry.still === still && entry.speed === keySpeed)
    if (index >= 0) {
      const [entry] = imageVariants.splice(index, 1)
      imageVariants.push(entry)
      return entry.url
    }
    const url = buildImageUrl(svg, still, speed)
    const chars = svg.length + url.length
    if (chars <= charBudget) {
      while (imageVariants.length >= 16 || retainedChars + chars > charBudget) retainedChars -= imageVariants.shift().chars
      imageVariants.push({ svg, still, speed: keySpeed, url, chars })
      retainedChars += chars
    }
    return url
  }
  function buildImageUrl(svg, still, speed) {''');p.write_text(s)
