(async () => {
  try {
    const bridge = window.magpie;
    await bridge.ready;
    if (bridge.service) {
      const service = new URL(bridge.service, location.href);
      // The web host's page service is served through the same authenticated origin.
      if (service.origin !== location.origin) throw Error('Invalid Magpie service origin');
      location.replace(service);
      return;
    }
    if (
      location.origin === 'http://wails.localhost' ||
      (location.protocol === 'wails:' && location.hostname === 'localhost')
    ) {
      const options = await bridge.options.get();
      const port = options.controlPort ?? 43694;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid page service port');
      location.replace(`http://127.0.0.1:${port}/`);
      return;
    }
    pluginStartup.fail('请从 Magpie 侧栏打开「KCS 设置」。');
  } catch {
    pluginStartup.fail('无法打开 KCS 设置。请重新打开插件页面。');
  }
})();
