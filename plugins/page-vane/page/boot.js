(async () => {
  const retry = document.querySelector('#vane-retry');
  const status = document.querySelector('#status');
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  const startup = window.pluginStartup;
  const readyImage = document.body.dataset.vaneSignal;
  const loopback = 'http://127.0.0.1:43691/';
  document.body.dataset.vaneBoot = 'started';

  function sample() {
    return new Promise(resolve => {
      const image = new Image();
      const timer = setTimeout(() => finish(0), 500);
      function finish(width) {
        clearTimeout(timer);
        image.onload = image.onerror = null;
        resolve(width);
      }
      image.onload = () => finish(image.naturalHeight === 1 ? image.naturalWidth : 0);
      image.onerror = () => finish(0);
      image.src = `${readyImage}?t=${Date.now()}`;
    });
  }
  try {
    const bridge = window.magpie;
    if (!bridge) throw Error('未连接到 Magpie。');
    await Promise.race([bridge.ready, delay(3500).then(() => { throw Error('等待 Magpie 超时。'); })]);
    if (!startup.waiting) return;
    const onHost = location.protocol === 'wails:' || location.origin === 'http://wails.localhost' ||
      ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    if (!bridge.service && !onHost) {
      startup.fail('在侧栏打开「Vane概览」，点击右上角的设置。');
      retry.hidden = true;
      return;
    }
    const service = new URL(bridge.service || loopback, location.href);
    if (bridge.service && service.origin !== location.origin) throw Error('Magpie 返回的页面服务地址无效。');
    status.textContent = '正在等待 Vane 服务就绪…';
    const deadline = Date.now() + 8000;
    let previous = 0, state = 0;
    const port = new URL(loopback).port;
    while (startup.waiting && Date.now() < deadline) {
      const width = await sample();
      if (!startup.waiting) return;
      if (width > 0 && width <= 128 && previous && width !== previous && (width - 1 >> 5) === (previous - 1 >> 5)) {
        state = (width - 1 >> 5) + 1;
        if (state === 1) {
          startup.ready();
          service.searchParams.set('presentation', 'embedded');
          service.searchParams.set('_startup', String(startup.started));
          if (document.body.hasAttribute('data-settings-panel')) service.searchParams.set('settings', '1');
          location.replace(service.href);
          return;
        }
        if (state === 2) status.textContent = '正在等待旧版 Vane 服务退出…';
        else status.textContent = '正在等待 Vane 服务就绪…';
      }
      previous = width;
      await delay(200);
    }
    if (state === 2) throw Error(`旧版 Vane 仍在使用端口 ${port}。请等待旧服务退出后重试。`);
    if (state === 3) throw Error(`Vane 服务端口 ${port} 仍被占用。请在端口释放后重试。`);
    throw Error('Vane 服务未就绪。请在插件列表查看加载状态后重试。');
  } catch (error) {
    startup.fail(error.message);
  }
})();
