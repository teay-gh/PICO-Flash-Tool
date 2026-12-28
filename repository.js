'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const EXTENSIONS = { main: '.py', firmware: '.uf2' };
const KINDS = new Set(['main', 'firmware', 'other']);
const IGNORED = new Set(['.git', '.wedrive', '__pycache__', 'thumbs.db', 'desktop.ini']);
const fold = (name) => name.toLowerCase();
const stamp = (stat) => stat?.mtime.toISOString() ?? new Date().toISOString();

function entry(name, kind, parent, stat) {
  return { id: randomUUID(), name, kind, parent, enabled: true, locked: false, size: stat?.size ?? 0, modified: stamp(stat) };
}

function checkName(name, kind) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value || value.length > 255 || /[<>:"/\\|?*\x00-\x1f]/.test(value) || /[. ]$/.test(value) ||
      /^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(value)) {
    throw new Error('请输入有效的文件或文件夹名称。');
  }
  if (EXTENSIONS[kind] && fold(path.extname(value)) !== EXTENSIONS[kind]) {
    throw new Error(`名称须以 ${EXTENSIONS[kind]} 结尾。`);
  }
  return value;
}

function inSlot(assets, kind, parent, name, except) {
  return assets.find((item) => item.id !== except && item.parent === parent && fold(item.name) === fold(name) &&
    (EXTENSIONS[kind] ? item.kind === kind : !EXTENSIONS[item.kind]));
}

function uniqueName(assets, kind, parent, name) {
  const ext = kind === 'folder' ? '' : path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  let candidate = name;
  let index = 0;
  while (inSlot(assets, kind, parent, candidate)) {
    const suffix = `(${++index})`;
    candidate = `${stem.slice(0, 255 - suffix.length - ext.length)}${suffix}${ext}`;
  }
  return candidate;
}

function itemById(assets, id) {
  const item = assets.find((asset) => asset.id === id);
  if (!item) throw new Error('该文件或文件夹已不存在。');
  return item;
}

function trail(assets, item) {
  const parents = [];
  while (item.parent) {
    item = itemById(assets, item.parent);
    parents.unshift(item);
  }
  return parents;
}

function branch(assets, item) {
  const members = [item];
  for (let index = 0; index < members.length; index++) {
    const current = members[index];
    if (current.kind === 'folder') members.push(...assets.filter((asset) => asset.parent === current.id));
  }
  return members;
}

function assertEditable(assets, item, includeDescendants = false) {
  const members = includeDescendants ? branch(assets, item) : [item];
  if ([...trail(assets, item), ...members].some((asset) => asset.locked)) {
    throw new Error('文件或文件夹已锁定，请先解锁。');
  }
}

function targetFolder(assets, parent) {
  if (!parent) return null;
  const folder = itemById(assets, parent);
  if (folder.kind !== 'folder') throw new Error('请选择一个目标文件夹。');
  assertEditable(assets, folder);
  return folder.id;
}

function sendToTrash(project, item, reason) {
  const entries = branch(project.assets, item);
  const ids = new Set(entries.map((asset) => asset.id));
  project.trash.unshift({
    id: randomUUID(), entries, path: [...trail(project.assets, item).map((part) => part.name), item.name].join('/'),
    reason, at: stamp(),
  });
  project.assets = project.assets.filter((asset) => !ids.has(asset.id));
}

function conflict(assets, existing, replace, name, kind, parent) {
  if (!existing) return null;
  const locked = branch(assets, existing).some((asset) => asset.locked);
  if (replace !== existing.id || locked) {
    return { id: existing.id, name: existing.name, suggested: uniqueName(assets, kind, parent, name), locked };
  }
  return null;
}

async function migrate(root, project) {
  if (project.trash) return;
  const old = project.assets;
  project.assets = [];
  project.trash = [];
  function folderChain(parts) {
    let parent = null;
    for (const name of parts) {
      let folder = inSlot(project.assets, 'folder', parent, name);
      if (!folder) {
        folder = entry(name, 'folder', parent);
        project.assets.push(folder);
      }
      parent = folder.id;
    }
    return parent;
  }
  const hasMain = old.some((asset) => asset.kind === 'main');
  for (const asset of old) {
    for (const relative of asset.files) {
      const file = `${asset.id}/${relative}`;
      const local = path.join(root, project.id, file);
      const stat = await fs.stat(local).catch(() => undefined);
      const parts = `${asset.prefix ?? ''}${relative}`.split('/');
      const oldName = parts.pop();
      const kind = asset.kind === 'folder' ? 'file' : asset.kind;
      const parent = folderChain(parts);
      const migrated = { ...entry(oldName, kind, parent, stat), file };
      if (kind === 'file' && !parent && fold(oldName) === 'main.py' && hasMain) migrated.enabled = false;
      project.assets.push(migrated);
    }
  }
}

async function importItem(root, project, request) {
  const { category, source, replace } = request;
  if (!KINDS.has(category) || typeof source !== 'string' || !path.isAbsolute(source)) throw new Error('请选择要导入的文件。');
  const sourceStat = await fs.lstat(source);
  const kind = category === 'other' ? (sourceStat.isDirectory() ? 'folder' : 'file') : category;
  if (kind !== 'folder' && !sourceStat.isFile()) throw new Error('当前分类只能导入单个文件。');
  if (kind === 'folder') {
    const relative = path.relative(source, root);
    if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
      throw new Error('请从工作区外导入文件夹。');
    }
  }
  const parent = EXTENSIONS[kind] ? null : targetFolder(project.assets, request.parent);
  const requested = checkName(request.name ?? path.basename(source), kind);
  const name = EXTENSIONS[kind] ? uniqueName(project.assets, kind, parent, requested) : requested;
  const existing = inSlot(project.assets, kind, parent, name);
  const blocked = conflict(project.assets, existing, replace, name, kind, parent);
  if (blocked) return { conflict: blocked };

  const item = entry(name, kind, parent, sourceStat);
  if (EXTENSIONS[kind]) item.enabled = !project.assets.some((asset) => asset.kind === kind);
  const entries = [item];
  const snapshot = path.join(root, project.id, item.id);
  async function copy(local, relative, asset, stat) {
    if (stat.isFile()) {
      const destination = path.join(snapshot, relative);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.copyFile(local, destination);
      asset.file = `${item.id}/${relative}`;
      return;
    }
    if (!stat.isDirectory()) throw new Error(`无法导入链接或特殊文件：${asset.name}`);
    const children = await fs.readdir(local, { withFileTypes: true });
    for (const child of children) {
      if (IGNORED.has(fold(child.name))) continue;
      const filename = path.join(local, child.name);
      const childStat = await fs.lstat(filename);
      const nested = entry(checkName(child.name), childStat.isDirectory() ? 'folder' : 'file', asset.id, childStat);
      if (inSlot(entries, nested.kind, nested.parent, nested.name)) throw new Error(`文件夹中存在重名：${child.name}`);
      entries.push(nested);
      await copy(filename, relative ? `${relative}/${child.name}` : child.name, nested, childStat);
    }
  }
  try {
    await copy(source, kind === 'folder' ? '' : path.basename(source), item, sourceStat);
  } catch (error) {
    await fs.rm(snapshot, { recursive: true, force: true });
    throw error;
  }
  if (existing) sendToTrash(project, existing, '覆盖');
  project.assets.push(...entries);
  return { snapshot, name };
}

function changeItem(project, action, request) {
  const assets = project.assets;
  if (action === 'createFolder') {
    const parent = targetFolder(assets, request.parent);
    const name = checkName(request.name, 'folder');
    if (inSlot(assets, 'folder', parent, name)) throw new Error('此位置已有同名文件或文件夹。');
    assets.push(entry(name, 'folder', parent));
    return {};
  }
  const item = itemById(assets, request.asset);
  if (action === 'lockAsset') {
    if (trail(assets, item).some((folder) => folder.locked)) throw new Error('请先解锁上级文件夹。');
    item.locked = !item.locked;
    return {};
  }
  if (action === 'enableAsset') {
    if (!item.enabled && EXTENSIONS[item.kind]) {
      for (const other of assets) if (other !== item && other.kind === item.kind) other.enabled = false;
    }
    item.enabled = !item.enabled;
    return {};
  }
  assertEditable(assets, item, true);
  if (action === 'removeAsset') {
    sendToTrash(project, item, '删除');
    return {};
  }
  if (action === 'renameAsset') {
    const name = checkName(request.name, item.kind);
    if (inSlot(assets, item.kind, item.parent, name, item.id)) throw new Error('此位置已有同名文件或文件夹。');
    item.name = name;
    return {};
  }
  if (action !== 'moveAsset' || EXTENSIONS[item.kind]) throw new Error('当前文件无法移动。');
  const parent = targetFolder(assets, request.parent);
  if (branch(assets, item).some((child) => child.id === parent)) throw new Error('无法移入自身或下级文件夹。');
  const name = checkName(request.name ?? item.name, item.kind);
  const existing = inSlot(assets, item.kind, parent, name, item.id);
  if (existing && branch(assets, existing).includes(item)) throw new Error('无法覆盖当前文件的上级文件夹。');
  const blocked = conflict(assets, existing, request.replace, name, item.kind, parent);
  if (blocked) return { conflict: blocked };
  if (existing) sendToTrash(project, existing, '覆盖');
  item.parent = parent;
  item.name = name;
  return {};
}

function restore(project, request) {
  const record = project.trash.find((item) => item.id === request.record);
  if (!record) throw new Error('回收站中的文件已不存在。');
  const [item] = record.entries;
  const assets = project.assets;
  const parent = targetFolder(assets, assets.some((asset) => asset.id === item.parent) ? item.parent : null);
  const name = checkName(request.name ?? item.name, item.kind);
  const existing = inSlot(assets, item.kind, parent, name);
  const blocked = conflict(assets, existing, request.replace, name, item.kind, parent);
  if (blocked) return { conflict: blocked };
  if (existing) sendToTrash(project, existing, '覆盖');
  project.trash = project.trash.filter((other) => other !== record);
  if (EXTENSIONS[item.kind] && project.assets.some((asset) => asset.kind === item.kind && asset.enabled)) item.enabled = false;
  item.parent = parent;
  item.name = name;
  project.assets.push(...record.entries);
  return {};
}

async function stagePurge(root, project, action, request) {
  const selected = project.trash.filter((record) => action === 'clearTrash' || record.id === request.record);
  if (!selected.length) throw new Error('回收站中的文件已不存在。');
  const remaining = project.trash.filter((record) => !selected.includes(record));
  const keep = new Set([...project.assets, ...remaining.flatMap((record) => record.entries)].map((asset) => asset.file));
  const files = [...new Set(selected.flatMap((record) => record.entries).map((asset) => asset.file))]
    .filter((file) => file && !keep.has(file));
  project.trash = remaining;
  if (!files.length) return {};
  const base = await fs.realpath(root);
  const directory = await fs.realpath(path.join(base, project.id));
  const projectPath = path.relative(base, directory);
  if (!projectPath || projectPath === '..' || projectPath.startsWith('..' + path.sep) || path.isAbsolute(projectPath)) {
    throw new Error('回收站位置不在项目工作区内。');
  }
  const staged = await fs.mkdtemp(path.join(directory, '.purge-'));
  const moved = [];
  const cleanup = () => fs.rm(staged, { recursive: true, force: true });
  const rollback = async () => {
    for (const { local, temporary } of moved.reverse()) await fs.rename(temporary, local);
    await cleanup();
  };
  try {
    for (const file of files) {
      const local = path.resolve(directory, file);
      const relative = path.relative(directory, local);
      if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
        throw new Error('回收站文件位置无效。');
      }
      const temporary = path.join(staged, String(moved.length));
      try {
        if (!(await fs.lstat(local)).isFile()) throw new Error('回收站快照不是常规文件。');
        if (path.relative(local, await fs.realpath(local))) throw new Error('回收站快照指向了其他位置。');
        await fs.rename(local, temporary);
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      moved.push({ local, temporary });
    }
  } catch (error) {
    await rollback();
    throw error;
  }
  return { cleanup, rollback };
}

function uploadList(root, project) {
  const files = [];
  const directories = [];
  for (const asset of project.assets) {
    if (asset.kind === 'main' || asset.kind === 'firmware') continue;
    const parents = trail(project.assets, asset);
    if (!asset.enabled || parents.some((parent) => !parent.enabled)) continue;
    const target = '/' + [...parents.map((parent) => parent.name), asset.name].join('/');
    if (asset.kind === 'folder') directories.push(target);
    else files.push({ target, local: path.join(root, project.id, asset.file) });
  }
  const main = project.assets.find((asset) => asset.kind === 'main' && asset.enabled);
  const rootMain = files.findIndex((file) => fold(file.target) === '/main.py');
  if (main) {
    if (rootMain !== -1 || directories.some((folder) => fold(folder) === '/main.py')) {
      throw new Error('「其他文件」中的 /main.py 与启用的 main 冲突，请重命名、移入文件夹或停用。');
    }
    files.push({ target: '/main.py', local: path.join(root, project.id, main.file) });
  } else if (rootMain !== -1) {
    const [script] = files.splice(rootMain, 1);
    files.push({ ...script, target: '/main.py' });
  }
  directories.sort((a, b) => a.split('/').length - b.split('/').length);
  return { files, directories };
}

module.exports = { migrate, importItem, changeItem, restore, stagePurge, uploadList, checkName };
