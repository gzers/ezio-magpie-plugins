(async () => {
  try {
    const bridge = window.magpie;
    await Promise.race([
      bridge?.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error()), 3500)),
    ]);
    if (!bridge) throw new Error();
    const panel = document.body.hasAttribute('data-settings-panel');
    const onHost = location.protocol === 'wails:' || ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    if (!bridge.service && !onHost) {
      document.querySelector('#status').textContent = '在侧栏打开「Vane概览」，点击右上角的设置。';
      return;
    }
    const service = new URL(bridge.service || 'http://127.0.0.1:43691/', location.href);
    service.searchParams.set('presentation', 'embedded');
    if (panel) service.searchParams.set('settings', '1');
    location.replace(service.href);
  } catch {
    document.querySelector('#status').textContent = '概览服务未就绪。请检查 Magpie 中的 Vane 插件状态后重新打开。';
  }
})();
