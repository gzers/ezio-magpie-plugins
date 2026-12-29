// A single visible-page sampler. A stale signal cannot authorize navigation.
window.watchLocalService = function ({ root, name, port, ready }) {
  const title = root.querySelector('strong'), hint = root.querySelector('p'), button = root.querySelector('button');
  const started = Date.now();
  let first, previous, timer, running, closed, manual;
  function read() {
    return new Promise(resolve => {
      const image = new Image();
      const timeout = setTimeout(() => done(null), 800);
      function done(value) {
        clearTimeout(timeout);
        image.onload = image.onerror = null;
        resolve(value);
      }
      image.onload = () => done([image.naturalWidth, image.naturalHeight]);
      image.onerror = () => done(null);
      image.src = '.runtime/service-v1-' + port + '.gif?t=' + Date.now();
    });
  }
  function paint(code) {
    if (previous === code && !manual) return;
    previous = code;
    const [heading, help] = ({
      2: ['正在等待旧版 ' + name + ' 退出', '退出后将自动连接，无需重启 Magpie。'],
      3: ['本机端口 ' + port + ' 已被占用', '无法确认占用程序。释放后将自动连接。'],
      4: ['正在等待后台任务结束', '当前操作完成后，' + name + ' 将自动恢复。'],
      5: [name + ' 无法启动', '请检查本机端口与配置目录的访问权限。'],
      7: ['无法确认 Magpie 运行方式', '请检查系统是否允许查询宿主进程，随后重新打开插件。'],
      6: [name + ' 初始化失败', '请检查设备配置和安装目录是否可用。'],
    })[code] || ['尚未收到 ' + name + ' 的就绪信号', '请检查插件是否启用及安装目录权限。后台将继续检查。'];
    root.dataset.state = code >= 5 ? 'failed' : 'waiting';
    title.textContent = heading;
    hint.textContent = (manual ? '已重新检查。' : '') + help;
    button.hidden = false;
    button.textContent = code >= 5 ? '重试' : '重新检查';
  }
  function stop() {
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', visibility);
    button.onclick = null;
  }
  async function check() {
    if (closed || document.hidden || running) return;
    running = true;
    clearTimeout(timer);
    const sample = await read();
    running = false;
    if (closed || document.hidden) return;
    const [width, height] = sample || [];
    if (height === 1 && first && first !== width) { stop(); ready(); return; }
    first = height === 1 ? width : null;
    const slow = Date.now() - started >= 6000;
    if (height > 1 || (slow && !height)) paint(height || 0);
    manual = false;
    timer = setTimeout(check, slow ? 1000 : 250);
  }
  function visibility() { clearTimeout(timer); first = null; if (!document.hidden) check(); }
  button.onclick = () => { manual = true; check(); };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', stop, { once: true });
  check();
  return stop;
};
