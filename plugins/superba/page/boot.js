(async () => {
  try {
    const bridge = window.magpie
    await bridge.ready
    const options = bridge.service ? null : await bridge.options.get()
    location.replace(bridge.service || `http://127.0.0.1:${options.controlPort || 43694}/`)
  } catch {
    document.getElementById('status').textContent = '无法打开 Superba 设置。请重新打开插件页面。'
  }
})()
