// Make the same registered JSON usable when opening the prototype via file://.
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const [directory, mode] = process.argv.slice(2);
if (!directory || (mode && mode !== '--check')) throw Error('Usage: node sync-prototype.mjs <prototype directory> [--check]');
const root = new URL('../presets/', import.meta.url);
const read = async file => JSON.parse(await readFile(new URL(file, root), 'utf8'));
const registry = await read('registry.json');
const safeFile = s => typeof s === 'string' && /^[a-z0-9][a-z0-9-]*\.json$/.test(s);
const files = (await readdir(root)).filter(file => file.endsWith('.json') && !['registry.json','schema.json'].includes(file)).sort();
if (registry.schemaVersion !== 1 || !registry.presets.every(safeFile) || JSON.stringify([...registry.presets].sort()) !== JSON.stringify(files)) throw Error('预设文件与登记清单不一致');
const packages = new Set(), resources = new Set();
const presets = [];
const safeRelative = s => typeof s === 'string' && s.split('/').every(p => p && p !== '.' && p !== '..' && !/[\\:\x00-\x1f]/.test(p));
for (const file of registry.presets) {
  const preset = await read(file);
  function check(ok, message) { if (!ok) throw Error(`${file}: ${message}`); }
  check(preset.schemaVersion === 1 && preset.package && !packages.has(preset.package), '无效的包或版本');
  if (preset.minimumVersion !== undefined) check(typeof preset.minimumVersion === 'string' && /^\d+\.\d+\.\d+$/.test(preset.minimumVersion), '最低版本无效');
  packages.add(preset.package);
  check(['vane-backup','service-connection','snapshot-manifest'].includes(preset.adapter), '未知的适配器');
  check(preset.root.type === (preset.adapter === 'snapshot-manifest' ? 'manifest' : 'profile'), '无效的来源');
  if (preset.root.type === 'profile') check(preset.root.relative === '' || safeRelative(preset.root.relative), '无效的相对根目录');
  check(preset.name && preset.scope && preset.restore && new URL(preset.projectUrl).protocol === 'https:', '缺少说明或项目链接');
  check(/^\d{4}-\d\d-\d\d$/.test(preset.supportedSince) && new Date(preset.supportedSince).toISOString().startsWith(preset.supportedSince), '首次支持日期无效');
  const ids = new Set();
  for (const src of preset.sources) {
    check(src.id && !ids.has(src.id) && src.scope, '路径标识无效或重复');
    ids.add(src.id);
    check(src.kind === 'manifest' ? preset.root.type === 'manifest' && src.location && !src.file : ['file','directory'].includes(src.kind) && preset.root.type === 'profile' && safeRelative(src.file), '来源路径无效');
    check(src.include.length && src.include.every(f => typeof f === 'string' && f.length) && (src.encryptedFields ?? []).every(f => src.include.includes(f)), '同步字段无效');
  }
  const referenced = new Set();
  check(preset.resources.length && ids.size, '缺少同步资源或路径');
  for (const resource of preset.resources) {
    check(resource.id && !resources.has(resource.id), '资源标识无效或重复');
    resources.add(resource.id);
    check(resource.sourceIds.length && new Set(resource.sourceIds).size === resource.sourceIds.length && resource.sourceIds.every(id => ids.has(id)), '路径引用无效');
    resource.sourceIds.forEach(id => referenced.add(id));
  }
  check(referenced.size === ids.size, '存在未引用路径');
  presets.push(preset);
}
const target = join(directory, 'preset-catalog.generated.js');
const content = '// Generated from plugins/plugin-sync/presets by tools/sync-prototype.mjs.\nconst registeredPlugins = '+JSON.stringify(presets,null,2)+';\n';
if (mode === '--check') {
  if (await readFile(target,'utf8') !== content) throw Error('原型预设副本需要更新');
} else await writeFile(target, content);
console.log(`已校验 ${packages.size} 份预设、${resources.size} 项资源。`);
