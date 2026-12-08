const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const gateway = require('./gateway-fixture.cjs');

async function serve(names = ['brook', 'lake', 'river'], fieldSide = 900, source = path.join(__dirname, '..')) {
  const fake = await gateway();
  fake.load(names);
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'vane-probe-'));
  const port = await new Promise(resolve => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const allocated = s.address().port;
      s.close(() => resolve(allocated));
    });
  });
  for (const name of ['index.mjs', 'projection.mjs', 'options', 'configuration', 'page']) fs.cpSync(path.join(source, name), path.join(sandbox, name), { recursive: true });
  if (fieldSide !== 900) {
    const lens = path.join(sandbox, 'page', 'lens.js');
    fs.writeFileSync(lens, fs.readFileSync(lens, 'utf8').replace('900 / Math.max(width, height)', `${fieldSide} / Math.max(width, height)`));
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
  manifest.magpie.page.service.port = port;
  fs.writeFileSync(path.join(sandbox, 'package.json'), JSON.stringify(manifest));
  const bun = spawn(process.env.VANE_BUN || 'bun', [path.join(sandbox, 'index.mjs')], {
    env: { ...process.env, XDG_CONFIG_HOME: sandbox, MAGPIE_ADDR: fake.address, VANE_CONFIG_FILE: path.join(sandbox, 'settings.json') }, stdio: ['ignore', 'ignore', 'inherit'],
  });
  const url = `http://127.0.0.1:${port}/`;
  const providerFile = path.join(sandbox, 'magpie', 'providers.json');
  fs.mkdirSync(path.dirname(providerFile));
  function stop() { bun.kill(); fake.stop(); fs.rmSync(sandbox, { recursive: true, force: true }); }
  try {
    for (let attempt = 0; attempt < 40; attempt++) {
      const ready = await fetch(url).then(r => r.ok).catch(() => false);
      if (ready) return { url, fake, bun, stop, providerFile, modulePath: path.join(sandbox, 'index.mjs') };
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error('Vane fixture startup timeout');
  } catch (error) { stop(); throw error; }
}
module.exports = serve;
