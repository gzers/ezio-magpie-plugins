// Magpie discovers one plugin per tagged GitHub repository and reads only
// /package.json on its default branch. npm still publishes plugins/page-vane.
import { readFile, writeFile, access } from 'node:fs/promises';
import { posix } from 'node:path';

const root = new URL('../', import.meta.url);
const directory = 'plugins/page-vane';
const source = JSON.parse(await readFile(new URL(directory + '/package.json', root), 'utf8'));
if (source.name !== 'magpie-vane' || source.repository.directory !== directory) {
  throw Error('Expected the Vane package in ' + directory);
}
const { name, version, keywords, description, magpie } = source;
const entry = file => posix.join(directory, file);
const manifest = {
  name, private: true, version, description, keywords,
  main: './' + entry(source.main),
  files: ['package.json', 'README.md', ...source.files].map(entry),
  magpie: {
    ...magpie,
    panels: magpie.panels.map(panel => ({ ...panel, file: entry(panel.file) })),
    page: { ...magpie.page, file: entry(magpie.page.file), icon: entry(magpie.page.icon) },
  },
};
for (const file of [manifest.main, manifest.magpie.page.file, manifest.magpie.page.icon,
  ...manifest.magpie.panels.map(panel => panel.file), ...manifest.files]) {
  await access(new URL(file, root));
}
const target = new URL('package.json', root);
const current = await readFile(target, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const market = JSON.stringify(manifest, null, 2) + '\n';
if (current !== market) {
  if (process.argv.includes('--check')) throw Error('Run node tools/sync-vane-market.mjs to refresh the market entry');
  if (current && (JSON.parse(current).name !== name || !JSON.parse(current).private)) {
    throw Error('The existing root package is not the private Vane market entry');
  }
  await writeFile(target, market);
}
console.log('Vane market entry verified at ' + version);
