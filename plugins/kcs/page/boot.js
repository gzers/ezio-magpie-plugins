(() => {
  const status = document.getElementById('status');
  const retry = document.getElementById('retry');
  const bridge = window.magpie;
  const mark = document.getElementById('startupMark');
  let busy = false;
  let active = true;
  window.addEventListener('pagehide', () => {
    active = false;
  });
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });

  function bounded(promise, ms, message) {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }
  async function open() {
    if (busy) return;
    busy = retry.disabled = true;
    retry.hidden = true;
    mark.hidden = false;
    status.textContent = '正在连接 Magpie…';
    try {
      if (!bridge) throw Error('Magpie 页面桥接未加载。请重新打开插件页面。');
      await bounded(bridge.ready, 4000, 'Magpie 页面桥接未回应。');
      if (!active) return;
      status.textContent = '正在读取插件设置…';
      const options = await bounded(bridge.options.get(), 3500, '读取 KCS 端口设置超时。');
      if (!active) return;
      const port = options.controlPort ?? 43694;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('插件选项 controlPort 无效。');
      const desktop =
        location.origin === 'http://wails.localhost' ||
        (location.protocol === 'wails:' && location.hostname === 'localhost');
      if (!desktop && !bridge.service) throw Error('请从 Magpie 侧栏打开 KCS。');
      const target = new URL(bridge.service || `http://127.0.0.1:${port}/`, location.href);
      if (bridge.service && target.origin !== location.origin) throw Error('Magpie 返回的页面服务地址无效。');
      status.textContent = '正在等待 KCS 服务就绪…';
      watchLocalService({
        root: document.querySelector('main'),
        name: 'KCS',
        port,
        ready: () => {
          if (active) location.replace(target.href);
        },
      });
    } catch (error) {
      if (!active) return;
      mark.hidden = true;
      retry.hidden = false;
      retry.onclick = open;
      status.textContent = error.message;
    } finally {
      busy = retry.disabled = false;
    }
  }
  open();
})();
