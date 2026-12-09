'use strict'

{
  const systemTheme = matchMedia('(prefers-color-scheme: dark)')
  const modes = { system: ['跟随系统', 'system'], light: ['浅色', 'sun'], dark: ['深色', 'moon'] }
  let theme = new URLSearchParams(location.search).get('theme') || 'system'
  const picker = document.getElementById('theme-picker')
  const button = document.getElementById('theme')
  const choices = picker?.querySelectorAll('[data-theme-choice]')
  const settingsChoices = document.querySelectorAll('[data-preview-theme]')
  window.setComponentTheme = value => {
    theme = Object.hasOwn(modes, value) ? value : 'system'
    document.documentElement.dataset.theme = theme === 'system' ? (systemTheme.matches ? 'dark' : 'light') : theme
    for (const choice of settingsChoices) choice.checked = choice.value === theme
    if (picker && button) {
      const [name, icon] = modes[theme]
      button.querySelector('use').setAttribute('href', `#i-${icon}`)
      button.title = `本页主题（${name}）`
      button.setAttribute('aria-label', button.title)
      for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.themeChoice === theme))
    }
  }
  systemTheme.addEventListener('change', () => window.setComponentTheme(theme))
  window.setComponentTheme(theme)

  function chooseTheme(value) {
    window.setComponentTheme(value)
    window.dispatchEvent(new CustomEvent('component-themechange', { detail: theme }))
  }
  for (const choice of settingsChoices) {
    choice.addEventListener('change', () => chooseTheme(choice.value))
  }

  if (picker && button) {
    const align = () => {
      if (!picker.matches(':popover-open')) return
      const bounds = button.getBoundingClientRect()
      picker.style.left = `${Math.max(8, bounds.right - picker.offsetWidth)}px`
      picker.style.top = `${Math.max(8, Math.min(bounds.bottom + 8, innerHeight - picker.offsetHeight - 8))}px`
    }
    picker.addEventListener('toggle', align)
    window.addEventListener('resize', align)
    picker.addEventListener('click', event => {
      const choice = event.target.closest('[data-theme-choice]')
      if (!choice) return
      chooseTheme(choice.dataset.themeChoice)
      picker.hidePopover()
      button.focus({ preventScroll: true })
    })
  }
}
