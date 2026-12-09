'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');

// One reader serves the frequent page samples and the less frequent process-group snapshots.
// Repeatedly spawning ps can exhaust process slots even when all observed pages are healthy.
module.exports = function openMacRSS() {
  const reader = spawn('/usr/bin/python3', [path.join(__dirname, 'macos-rss.py')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const pending = [];
  let failure;
  function fail(error) {
    failure = error;
    for (const { reject } of pending.splice(0)) reject(error);
  }
  reader.on('error', fail);
  reader.stdin.on('error', fail);
  reader.on('close', (code, signal) => fail(new Error(`macOS RSS reader closed (${signal || code})`)));
  const lines = readline.createInterface({ input: reader.stdout });
  lines.on('line', line => {
    const request = pending.shift();
    if (!request) return;
    try { request.resolve(JSON.parse(line)); }
    catch (error) { request.reject(error); }
  });
  return {
    read(ids) {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        pending.push({ resolve, reject });
        reader.stdin.write(JSON.stringify(ids) + '\n');
      });
    },
    close() { reader.stdin.end(); },
  };
};
