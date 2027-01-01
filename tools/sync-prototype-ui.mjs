import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [directory, mode] = process.argv.slice(2);
if (!directory || (mode && mode !== '--check')) {
  throw Error('Usage: node tools/sync-prototype-ui.mjs <prototype directory> [--check]');
}
const root = fileURLToPath(new URL('../', import.meta.url));
const prototype = resolve(directory);
const resources = {
  'packages/ui/controls/help-tip/help-tip.js': 'shared/help-tip-preview.js',
  'packages/ui/controls/help-tip/help-tip.css': 'shared/help-tip-preview.css',
  'packages/ui/patterns/startup/logo-motion.css': 'shared/logo-motion.css',
  'packages/ui/patterns/icon-color/icon-colors.js': 'shared/icon-colors.js',
  'packages/ui/patterns/icon-color/icon-palette.js': 'shared/icon-palette.js',
  'packages/ui/patterns/icon-color/icon-color-preview.css': 'shared/icon-color-preview.css',
  'packages/ui/controls/button/activity.css': 'shared/activity.css',
  'packages/ui/controls/button/activity.js': 'shared/activity.js',
  'packages/ui/patterns/notifications/notifications.js': 'shared/notifications.js',
  'packages/ui/patterns/notifications/notifications.css': 'shared/notifications.css',
  'packages/ui/controls/button/button.css': 'vane-buttons.css',
  'packages/ui/styles/theme.css': 'shared-theme.css',
  'packages/ui/styles/tokens.css': 'vane-tokens.css',
  'packages/ui/styles/control-material.css': 'shared/control-material.css',
  'packages/ui/styles/surfaces.css': 'vane-surfaces.css',
  'packages/ui/styles/materials.js': 'vane-materials.js',
  'packages/ui/controls/select/select.css': 'vane-select.css',
  'packages/ui/controls/select/select.js': 'vane-select.js',
  'packages/ui/patterns/settings/form-controls.css': 'shared/form-controls.css',
  'packages/ui/patterns/settings/settings.css': 'shared-settings.css',
  'packages/ui/patterns/node-picker/node-picker.css': 'shared-node-picker.css',
  'packages/ui/patterns/node-picker/node-picker.js': 'vane-node-picker.js',
  'packages/ui/patterns/settings/catalog.css': 'icon-catalog.css',
};
for (const [source, destination] of Object.entries(resources)) {
  const content = await readFile(join(root, source));
  const target = join(prototype, destination);
  if (mode === '--check') {
    if (!content.equals(await readFile(target))) throw Error(`Outdated prototype UI: ${destination}`);
  } else {
    await writeFile(target, content);
  }
}
console.log(`${Object.keys(resources).length} prototype UI resources ${mode ? 'verified' : 'synchronized'}`);
