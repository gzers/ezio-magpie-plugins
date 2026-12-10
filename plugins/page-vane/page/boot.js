(async () => {
  const retry = document.querySelector('#vane-retry');
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  document.body.dataset.vaneBoot = 'started';
  try {
    const bridge = window.magpie;
    if (!bridge) throw Error('未连接到 Magpie。');
    await Promise.race([bridge.ready, delay(3500).then(() => { throw Error('等待 Magpie 超时。'); })]);
    if (!window.pluginStartup.waiting) return;
    const onHost = location.protocol === 'wails:' || location.origin === 'http://wails.localhost' ||
      ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    if (!bridge.service && !onHost) {
      window.pluginStartup.fail('在侧栏打开「Vane概览」，点击右上角的设置。');
      retry.hidden = true;
      return;
    }
    const service = new URL(bridge.service || 'http://127.0.0.1:43691/', location.href);
    service.searchParams.set('presentation', 'embedded');
    service.searchParams.set('_startup', String(window.pluginStartup.started));
    if (document.body.hasAttribute('data-settings-panel')) service.searchParams.set('settings', '1');
    // Magpie's bootstrap is sandboxed with connect-src 'none'. The host
    // starts the service before delivering the plugin entry document.
    location.replace(service.href);
  } catch (error) {
    window.pluginStartup.fail(`${error.message}请重试，或在插件列表查看 Vane 的加载状态。`);
  }
})();
