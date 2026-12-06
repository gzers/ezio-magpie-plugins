'use strict'

const systemTheme = matchMedia('(prefers-color-scheme: dark)')
let theme = new URLSearchParams(location.search).get('theme') || 'system'
window.setComponentTheme = value => {
  theme = value
  document.documentElement.dataset.theme = theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : theme
}
systemTheme.addEventListener('change', () => window.setComponentTheme(theme))
window.setComponentTheme(theme)

