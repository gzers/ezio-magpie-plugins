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
    status.textContent = KcsCatalog.text('startup.connecting');
    try {
      if (!bridge) throw Error(KcsCatalog.text('startup.bridge'));
      await bounded(bridge.ready, 4000, KcsCatalog.text('startup.timeout'));
      if (!active) return;
      status.textContent = KcsCatalog.text('startup.loading');
      const options = await bounded(bridge.options.get(), 3500, KcsCatalog.text('startup.portTimeout'));
      if (!active) return;
      const port = options.controlPort ?? 43694;
      if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error(KcsCatalog.text('startup.port'));
      const desktop =
        location.origin === 'http://wails.localhost' ||
        (location.protocol === 'wails:' && location.hostname === 'localhost');
      if (!desktop && !bridge.service) throw Error(KcsCatalog.text('startup.sidebar'));
      const target = new URL(bridge.service || `http://127.0.0.1:${port}/`, location.href);
      if (bridge.service && target.origin !== location.origin) throw Error(KcsCatalog.text('startup.address'));
      status.textContent = KcsCatalog.text('startup.waiting');
      watchLocalService({
        root: document.querySelector('main'),
        name: 'Quill',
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
