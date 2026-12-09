"""Apply to an isolated copy of the 0.4.6 first-cluster baseline."""
from pathlib import Path
import sys
p=Path(sys.argv[1])/'page/board.js';s=p.read_text()
def change(a,b):
    global s
    assert s.count(a)==1,a
    s=s.replace(a,b)
change('function renderMetrics(rows) {','''const boardMarkup = new WeakMap()
function updateBoardMarkup(element, markup) {
  if (boardMarkup.get(element) === markup) return
  element.innerHTML = markup
  boardMarkup.set(element, markup)
}
function renderMetrics(rows) {''');change("$('archive-metrics').innerHTML = cards",'const metricsMarkup = cards');change("    .join('')\n}\nfunction prepareReadouts()", "    .join('')\n  updateBoardMarkup($('archive-metrics'), metricsMarkup)\n}\nfunction prepareReadouts()");change("$('mobile-map').innerHTML = pairs",'const pathMarkup = pairs');change("      .join('')\n  const status = $('live-state')", "      .join('')\n  updateBoardMarkup($('mobile-map'), pathMarkup)\n  const status = $('live-state')");change("button.innerHTML = icon(moving && !button.disabled ? 'pause' : 'play')", "updateBoardMarkup(button, icon(moving && !button.disabled ? 'pause' : 'play'))");p.write_text(s)
