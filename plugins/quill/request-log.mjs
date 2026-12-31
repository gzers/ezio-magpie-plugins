export function requestLog() {
  const rows = [];
  let next = 0;
  function event(operation, result, detail, failed = false) {
    if (rows.length === 100) rows.shift();
    rows.push({ id: ++next, time: Date.now(), operation, result, detail, failed });
  }
  function record({ id, operation, provider, target, status, outcome, duration, native }) {
    const detail = [
      provider,
      target === 'krill' ? '转发至 Krill' : target === 'magpie' ? '转发至 Magpie' : 'Quill 本地',
    ]
      .filter(Boolean)
      .join(' · ');
    const result =
      outcome === 'headers' && status < 400
        ? '响应中'
        : outcome === 'completed' && status < 400
          ? '响应完成'
          : outcome === 'failed' && status < 400
            ? '响应中断'
            : `${target === 'krill' ? '上游' : target === 'magpie' ? 'Magpie' : '本地'} HTTP ${status}`;
    const row = {
      provider,
      time: Date.now(),
      operation,
      detail,
      result,
      duration: Math.round(duration),
      native,
      failed: status >= 400 || outcome === 'failed',
    };
    const current = rows.find((entry) => entry.request === id);
    if (current) Object.assign(current, row);
    else if (outcome === 'headers') {
      if (rows.length === 100) rows.shift();
      rows.push({ ...row, id: ++next, request: id });
    }
  }
  return { event, record, list: () => rows.map(({ request, ...row }) => row) };
}
