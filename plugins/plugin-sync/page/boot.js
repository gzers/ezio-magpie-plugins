(async () => {
  try {
    const bridge = window.magpie
    await bridge.ready
    if (bridge.service) {
      const service = new URL(bridge.service, location.href)
      // The web host's page service is served through the same authenticated origin.
      if (service.origin !== location.origin) throw Error('Invalid Magpie service origin')
      location.replace(service)
      return
    }
    if (location.origin === 'http://wails.localhost' || (location.protocol === 'wails:' && location.hostname === 'localhost')) {
      const options = await bridge.options.get()
      location.replace(`http://127.0.0.1:${options.controlPort || 43697}/`)
      return
    }
    document.getElementById('status').textContent = '请从 Magpie 侧栏打开「Plugin Sync」。'
  } catch {
    document.getElementById('status').textContent = '无法打开 Plugin Sync。请重新打开插件页面。'
  }
})()
