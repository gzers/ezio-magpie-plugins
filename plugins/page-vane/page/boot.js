(async () => {
  try {
    const bridge = window.magpie;
    await Promise.race([
      bridge?.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error()), 3500)),
    ]);
    if (!bridge) throw new Error();
    location.replace(bridge.service || 'http://127.0.0.1:43691/');
  } catch {
    document.querySelector('#status').textContent = '概览服务未就绪。请检查 Magpie 中的 Vane 插件状态后重新打开。';
  }
})();
