(() => {
  const url = new URL(location.href);
  const manual = new URL(url);
  manual.searchParams.delete('_vane_boot');
  window.addEventListener('DOMContentLoaded', () => {
    document.getElementById('vane-retry').href = manual.href;
  }, { once: true });
  window.addEventListener('error', event => {
    if (!(event.target instanceof HTMLScriptElement) || !event.target.src.endsWith('/boot.js')) return;
    if (url.searchParams.has('_vane_boot')) {
      document.getElementById('status').textContent = 'Vane 启动脚本加载失败。';
      return;
    }
    url.searchParams.set('_vane_boot', '1');
    setTimeout(() => location.replace(url.href), 600);
  }, true);
  setTimeout(() => {
    if (!document.body.dataset.vaneBoot) document.getElementById('status').textContent = 'Vane 启动脚本未就绪，请重试。';
  }, 6000);
})();
