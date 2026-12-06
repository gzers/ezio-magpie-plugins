'use strict'
const group = document.querySelector('select'), search = document.querySelector('input')
const grid = document.querySelector('.catalog-grid'), count = document.querySelector('.icon-topic-count')
function render() {
  const entries = findNodeIcons(group.value, search.value)
  if (group.value === 'all') entries.push(...findNodeIcons('configured', search.value))
  count.textContent = `${iconGroups[group.value] || '全部图标'} · ${entries.length} 项`
  grid.dataset.group = group.value
  grid.replaceChildren(...entries.map(entry => {
    const tile = nodeIconTile(entry)
    tile.title = `${entry.name} · ${entry.id}${entry.supplierName ? ` · ${entry.supplierName}` : ''}${entry.aliases.length ? ` · ${entry.aliases.join(' / ')}` : ''}${entry.file ? '' : ' · 字标'}`
    return tile
  }))
  if (!entries.length) grid.textContent = '没有匹配图标'
  grid.scrollTop = 0
}
if (new URLSearchParams(location.search).get('group') === 'configured') group.value = 'configured'
group.addEventListener('change', render)
search.addEventListener('input', render)
render()
