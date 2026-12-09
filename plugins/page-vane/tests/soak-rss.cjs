'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

// Identify the renderer that actually executes the standalone page. Edge may keep a spare renderer.
async function pagePid({ board, processes }) {
  const mark = `vane-soak-${randomUUID()}`;
  let pid;
  const record = ({ value }) => {
    const event = value.find(entry => entry.name === mark);
    if (event) pid = event.pid;
  };
  processes.on('Tracing.dataCollected', record);
  try {
    await processes.send('Tracing.start', { transferMode: 'ReportEvents',
      traceConfig: { excludedCategories: ['*'], includedCategories: ['blink.user_timing'] } });
    try {
      await board.evaluate(name => { performance.mark(name); performance.clearMarks(name); }, mark);
    } finally {
      // A Playwright CDPSession is an EventEmitter, including on the browser target.
      const completed = once(processes, 'Tracing.tracingComplete', { signal: AbortSignal.timeout(15000) });
      await Promise.all([completed, processes.send('Tracing.end')]);
    }
    assert(Number.isInteger(pid), 'Missing standalone page PID');
    const { processInfo } = await processes.send('SystemInfo.getProcessInfo');
    assert(processInfo.some(item => item.type === 'renderer' && item.id === pid));
    return pid;
  } finally { processes.off('Tracing.dataCollected', record); }
}

async function sampleStandalone(file, surface, servicePid, residentMemory) {
  const renderer = await pagePid(surface);
  const { processInfo } = await surface.processes.send('SystemInfo.getProcessInfo');
  const gpu = processInfo.find(item => item.type === 'GPU')?.id;
  assert(Number.isInteger(gpu), 'Missing GPU process');
  const ids = [renderer, gpu, servicePid];
  const fd = fs.openSync(file, 'wx');
  let timer, pending, failure, stopping = false;
  function tick() {
    const time = Date.now();
    pending = residentMemory(ids).then(memory => {
      for (const pid of ids) assert(Number.isFinite(memory[pid]), `Lost process ${pid}`);
      fs.writeSync(fd, JSON.stringify({ time, renderer, gpu, servicePid, memory }) + '\n');
      if (!stopping) timer = setTimeout(tick, Math.max(0, time + 1000 - Date.now()));
    }).catch(error => { failure = error; });
  }
  tick();
  return async () => {
    stopping = true;
    clearTimeout(timer);
    await pending;
    fs.closeSync(fd);
    if (failure) throw failure;
    assert.equal(await pagePid(surface), renderer, 'Standalone renderer changed during the run');
  };
}
module.exports = sampleStandalone;
