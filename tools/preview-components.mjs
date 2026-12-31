import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [prototype] = Bun.argv.slice(2);
if (!prototype) throw Error('Usage: bun tools/preview-components.mjs /path/to/Vane/prototype');
const root = fileURLToPath(new URL('../', import.meta.url));
const product = join(root, 'plugins/page-vane/page');
const preview = join(root, 'dist/vane-components');
await mkdir(preview, { recursive: true });
await cp(join(product, 'shared'), join(preview, 'shared'), { recursive: true });
await cp(join(resolve(prototype), 'shared/form-controls.css'), join(preview, 'shared/form-controls.css'));
await cp(join(resolve(prototype), 'vane-buttons.css'), join(preview, 'vane-buttons.css'));
await cp(join(product, 'magpie.svg'), join(preview, 'magpie.svg'));
await mkdir(join(preview, 'icons'), { recursive: true });
await cp(join(product, 'icons/vane.svg'), join(preview, 'icons/vane.svg'));
await cp(join(product, 'icons/vane-color.svg'), join(preview, 'icons/vane-color.svg'));
for (const icon of ['quill-color.svg', 'quill-menu.svg', 'superba-menu.svg']) {
  await cp(join(resolve(prototype), 'icons', icon), join(preview, 'icons', icon));
}
for (const path of ['board.css', 'components.css', 'components.html', 'components.js', 'library.html', 'library.css', 'library.js', 'preview-theme.js']) {
  const source = await readFile(join(path === 'board.css' ? product : resolve(prototype), path), 'utf8');
  const content = source
    .replace(/<link rel="stylesheet" href="(?:vane-tokens|vane-select|icon-catalog|vane-surfaces)\.css(?:\?[^"\s]+)?"\s*\/?>/g, '')
    .replace(/<link rel="stylesheet" href="settings-preview\.css(?:\?[^"\s]+)?"\s*\/?>/g, '')
    .replace('</head>', '<link rel="stylesheet" href="shared/form-controls.css">\n</head>')
    .replace(/<script src="(?:vane-materials|vane-select|icon-catalog|vane-node-picker)\.js(?:\?[^"\s]+)?" defer><\/script>/g, '')
    .replace('<link rel="stylesheet" href="board.css', `${['theme', 'tokens', 'surfaces', 'select', 'settings', 'node-picker', 'catalog'].map(name => `<link rel="stylesheet" href="shared/${name}.css">`).join('\n  ')}\n  <link rel="stylesheet" href="board.css`)
    .replace('</head>', `${['materials', 'select', 'catalog', 'node-picker'].map(name => `<script src="shared/${name}.js" defer></script>`).join('\n  ')}\n</head>`)
    .replace(/<script src="(components|library)\.js([^"\s]*)" defer><\/script>/g, '')
    .replace('</head>', path.endsWith('.html') ? `<script src="${path.replace('.html', '.js')}" defer></script>\n</head>` : '</head>')
    .replaceAll('src="icons/channels/', 'src="shared/icons/channels/')
    .replaceAll('src="icons/codex-cloud.svg"', 'src="shared/icons/codex-cloud.svg"')
    .replace("...channelsById.get(id), key: id", "...defaultNodeIcon('provider', id), id, name: id === 'krill-1' ? 'Krill-1' : defaultNodeIcon('provider', id).name, key: id")
    .replace("file: 'vane.svg'", "file: '../../icons/vane.svg'")
    .replace("  if (group.value === 'all') entries.push(...findNodeIcons('configured', search.value))\n", '')
    .replace('<option value="configured">当前配置渠道</option>', '');
  await writeFile(join(preview, path), content);
}
console.log(join(preview, 'components.html'));
