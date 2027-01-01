import { cp, mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const [name = 'page-vane', mode] = Bun.argv.slice(2);
const targets = {
  'page-vane': { directory: 'vane', files: ['projection.mjs', 'options', 'configuration'], browserOptions: true },
  'plugin-sync': { directory: 'plugin-sync', files: ['paths.mjs','state.mjs','service.mjs','discovery.mjs','http.mjs','runtime','adapters','sync','presets'] },
  quill: { directory: 'quill', files: ['models','host.mjs','runtime','gateway.mjs','rules.mjs','runtime.mjs','state.mjs','page-service.mjs','request-log.mjs','history.mjs','hooks.mjs','diagnostics.mjs','services.mjs','migration.mjs'] },
  superba: { directory: 'superba', files: ['gateway.mjs', 'rules.mjs', 'runtime.mjs', 'state.mjs', 'page-service.mjs', 'request-log.mjs'] },
};
if (!Object.hasOwn(targets, name) || (mode && !['--check', '--package'].includes(mode))) {
  throw Error('Usage: bun tools/build-plugin.mjs <page-vane|quill|superba|plugin-sync> [--check|--package]');
}
const target = targets[name];
const root = fileURLToPath(new URL('../', import.meta.url));
const plugin = join(root, 'plugins', name);
const installed = join(plugin, 'page', 'shared');
const temporary = await mkdtemp(join(tmpdir(), 'magpie-plugin-build-'));
const shared = join(temporary, 'shared');
const resources = name === 'plugin-sync' ? {
  'ui/patterns/startup/service-recovery.css': 'service-recovery.css',
  'ui/patterns/startup/service-recovery.js': 'service-recovery.js',
  'ui/patterns/startup/logo-motion.css': 'logo-motion.css',
  'ui/patterns/startup/startup.css': 'startup.css',
  'ui/controls/button/activity.js': 'activity.js', 'ui/controls/button/activity.css': 'activity.css',
  'ui/patterns/notifications/notifications.js': 'notifications.js',
  'ui/patterns/notifications/notifications.css': 'notifications.css',
  'ui/styles/tokens.css': 'tokens.css', 'ui/patterns/settings/settings.css': 'settings.css',
  'ui/controls/select/select.js': 'select.js', 'ui/controls/select/select.css': 'select.css',
  'ui/controls/button/button.css': 'buttons.css', 'ui/patterns/dialog/dialog.css': 'dialog.css',
  'ui/patterns/theme-picker/theme.css': 'theme-picker.css', 'ui/patterns/theme-picker/theme.js': 'theme.js',
} : {
  'ui/styles/theme.css': 'theme.css',
  'ui/styles/tokens.css': 'tokens.css',
  'ui/controls/select/select.js': 'select.js',
  'ui/controls/select/select.css': 'select.css',
  'ui/patterns/node-picker/node-picker.js': 'node-picker.js',
  'ui/patterns/node-picker/node-picker.css': 'node-picker.css',
  'ui/patterns/settings/settings.css': 'settings.css',
  ...(name === 'quill' ? {
    'ui/controls/help-tip/help-tip.js': 'help-tip.js', 'ui/controls/help-tip/help-tip.css': 'help-tip.css',
    'icons/catalog/catalog.js': 'catalog.js', 'icons/assets': 'icons',
    'ui/patterns/startup/service-recovery.css': 'service-recovery.css',
    'ui/patterns/startup/service-recovery.js': 'service-recovery.js',
    'ui/patterns/settings/form-controls.css': 'form-controls.css',
    'ui/patterns/startup/startup.css': 'startup.css', 'ui/patterns/startup/startup.js': 'startup.js',
    'ui/patterns/startup/logo-motion.css': 'logo-motion.css',
    'ui/styles/surfaces.css': 'surfaces.css', 'ui/styles/glass.css': 'glass.css',
    'ui/patterns/theme-picker/theme.css': 'theme-picker.css', 'ui/patterns/theme-picker/theme.js': 'theme.js',
    'ui/controls/button/button.css': 'buttons.css', 'ui/controls/button/activity.css': 'activity.css',
    'ui/controls/button/activity.js': 'activity.js', 'ui/patterns/notifications/notifications.js': 'notifications.js',
    'ui/patterns/notifications/notifications.css': 'notifications.css',
  } : {'icons/catalog/catalog.js': 'catalog.js', 'icons/assets': 'icons'}),
  ...(target.browserOptions && {
    'ui/controls/button/button.css': 'buttons.css',
    'ui/patterns/notifications/notifications.js': 'notifications.js',
    'ui/patterns/notifications/notifications.css': 'notifications.css',
    'ui/patterns/startup/logo-motion.css': 'logo-motion.css',
    'ui/patterns/startup/startup.css': 'startup.css',
    'ui/patterns/startup/startup.js': 'startup.js',
    'ui/patterns/icon-color/icon-colors.js': 'icon-colors.js',
    'ui/patterns/icon-color/icon-palette.js': 'icon-palette.js',
    'ui/patterns/icon-color/icon-color-preview.css': 'icon-color-preview.css',
    'ui/styles/surfaces.css': 'surfaces.css',
    'ui/styles/glass.css': 'glass.css',
    'ui/styles/round-glass.css': 'round-glass.css',
    'ui/styles/optics.js': 'optics.js',
    'ui/styles/materials.js': 'materials.js',
    'ui/patterns/settings/catalog.css': 'catalog.css',
  }),
};
if (name !== 'superba') resources['ui/styles/control-material.css'] = 'control-material.css';
async function checkFiles(source, destination) {
  const list = async directory => (await readdir(directory, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile()).map(entry => join(entry.parentPath || entry.path, entry.name).slice(directory.length + 1)).sort();
  const expected = await list(source);
  const actual = await list(destination);
  if (JSON.stringify(expected) !== JSON.stringify(actual)) throw Error('Shared file list differs. Rebuild the plugin.');
  for (const file of expected) {
    if (!(await readFile(join(source, file))).equals(await readFile(join(destination, file)))) throw Error(`Rebuild shared file ${file}`);
  }
}
try {
  if (name === 'quill') await (await import('./build-messages.mjs')).buildMessages(root, plugin, mode);
  if (name === 'quill' || name === 'plugin-sync') {
    const source = join(root, 'packages/runtime/local-service');
    const runtime = join(plugin, 'runtime/local-service');
    if (!mode) {
      await rm(runtime, { recursive: true, force: true });
      await cp(source, runtime, { recursive: true });
    } else await checkFiles(source, runtime);
  }
  if (name === 'plugin-sync') {
    const transport = await readFile(join(root, 'plugins/page-vane/configuration/dav-transport.mjs'));
    const output = join(plugin, 'sync/dav-transport.mjs');
    if (!mode) await writeFile(output, transport);
    else if (!(await readFile(output)).equals(transport)) throw Error('Rebuild the shared WebDAV transport');
  }
  await mkdir(shared);
  await Promise.all(Object.entries(resources).map(([input, output]) => cp(join(root, 'packages', input), join(shared, output), { recursive: true })));
  if (target.browserOptions || name === 'quill') {
    const catalogPath = join(shared, 'catalog.js');
    // Transform LF text, then emit the checkout's line endings for exact byte checks.
    const normalized = text => text.replaceAll('\r\n', '\n');
    const lineEndings = (raw, output) => raw.includes('\r\n') ? output.replaceAll('\n', '\r\n') : output;
    const catalogInput = await readFile(catalogPath, 'utf8');
    const source = normalized(catalogInput);
    const { agent, provider } = JSON.parse(runInNewContext(source + '\nJSON.stringify(nodeIconRows)'));
    const products = new Set(['openai','anthropic','deepseek','qwen','moonshot','mistral','minimax','xai','zai','zhipu','stepfun','baidu-qianfan','longcat','nvidia','azure','bedrock','google-vertex','huaweicloud','tencent-cloud','volcengine','lmstudio','ollama','omlx','remote-magpie']);
    const choices = [
      ['codex', 'Codex', 'codex-cloud.svg'],
      ['agy-cli', 'Antigravity', 'library/antigravity-color.svg'],
      ['google', 'Google Gemini', 'library/gemini-color.svg'],
      ...provider.filter(([id]) => products.has(id)),
    ];
    const publicCatalog = source.slice(source.indexOf('const genericNodeIcons ='))
      .replace(/provider: \[\.\.\.supplierBrands[^\n]+?\], generic:/, 'generic:')
      .replace(/  \['channels\/[^\n]+\n/g, '')
      .replace(/\/\/ A sequence of whole words[\s\S]*?(?=function iconFile)/, '')
      .replace(/function defaultNodeIcon[\s\S]*?(?=function findNodeIcons)/, `function defaultNodeIcon(group, id, name = id) {
  if (group === 'provider') return iconsByKey.get('generic:gateway')
  return iconsByKey.get(\`agent:\${id}\`) || iconIdentities.get(\`agent:\${normalizeIconName(id)}\`) ||
    iconIdentities.get(\`agent:\${normalizeIconName(name)}\`) || iconsByKey.get('generic:terminal')
}

`);
    if (/supplierBrands|supplierIconMatch|channels\//.test(publicCatalog)) throw Error('Review the public Vane catalog');
    const rows = list => `\n${list.map(entry => `    ${JSON.stringify(entry)},`).join('\n')}\n  `;
    await writeFile(catalogPath, lineEndings(catalogInput, `'use strict'\n\nconst nodeIconRows = {\n  agent: [${rows(agent)}],\n  provider: [${rows(choices)}],\n}\n\n${publicCatalog}`));
    const notice = join(shared, 'icons', 'NOTICE.txt');
    const noticeInput = await readFile(notice, 'utf8');
    const licenses = normalized(noticeInput).split('\nchannels/*-brand.svg')[0]
      .replace('、newapi-color.svg', '').replace('以上四个文件', '以上三个文件').trimEnd();
    await writeFile(notice, lineEndings(noticeInput, `${licenses}\n`));
    const icons = join(shared, 'icons');
    const generic = JSON.parse(runInNewContext(source + '\nJSON.stringify(genericNodeIcons)'));
    const used = new Set(['NOTICE.txt', 'codex-color.svg', ...[...agent, ...choices, ...generic].map(row => row[2]).filter(Boolean)]);
    const shipped = await readdir(icons, { recursive: true, withFileTypes: true });
    await Promise.all(shipped.filter(entry => entry.isFile()).map(entry => join(entry.parentPath || entry.path, entry.name))
      .filter(path => !used.has(path.slice(icons.length + 1).replaceAll('\\', '/'))).map(path => rm(path)));
    await rm(join(icons, 'channels'), { recursive: true, force: true });
  }
  if (target.browserOptions) {
    // Bun's section comments use paths relative to the process directory.
    process.chdir(root);
    const bundle = await Bun.build({ entrypoints: [join(plugin, 'options', 'browser.js')], target: 'browser', format: 'iife' });
    await writeFile(join(shared, 'options.js'), await bundle.outputs[0].text());
  }
  if (mode === '--check' || mode === '--package') await checkFiles(shared, installed);
  else {
    await rm(installed, { recursive: true, force: true });
    await cp(shared, installed, { recursive: true });
  }
  if (mode === '--package') {
    const { version } = await Bun.file(join(plugin, 'package.json')).json();
    const { directory } = target;
    const stage = join(temporary, directory);
    const dist = join(root, 'dist');
    await mkdir(stage);
    await mkdir(dist, { recursive: true });
    for (const item of ['package.json', 'README.md', 'index.mjs', ...target.files, 'page']) {
      await cp(join(plugin, item), join(stage, item), { recursive: true,
        filter: source => ![join(plugin, 'page', '.runtime'), join(plugin, 'page', '.npmignore')].includes(source),
      });
    }
    const filename = `${directory}-${version}.zip`;
    const artifact = join(dist, filename);
    await rm(artifact, { force: true });
    const zip = Bun.spawn(['zip', '-q', '-r', artifact, directory], { cwd: temporary, stderr: 'inherit' });
    if (await zip.exited !== 0) throw Error('Failed to create ZIP');
    const checksum = new Bun.CryptoHasher('sha256').update(await readFile(artifact)).digest('hex');
    await writeFile(join(dist, name === 'page-vane' ? 'SHA256SUMS.txt' : `${name}-SHA256SUMS.txt`), `${checksum}  ${filename}\n`);
    console.log(artifact);
  }
} finally {
  await rm(temporary, { recursive: true, force: true });
}
