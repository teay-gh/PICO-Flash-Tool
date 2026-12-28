'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { newProject, requiredText } = require('./workspace');
const { checkName } = require('./repository');

const FORMAT = 'pico-flash-studio/project';
const VERSION = 1;
const KINDS = new Set(['firmware', 'main', 'folder', 'file']);
const CATEGORIES = { firmware: 'uf2', main: 'main' };

function requirePackageFile(filename) {
  if (path.extname(filename).toLowerCase() !== '.picoproj') throw new Error('请选择 .picoproj 项目包。');
}

function packagePaths(assets) {
  const paths = new Array(assets.length);
  for (const [index, asset] of assets.entries()) {
    if (!asset || !KINDS.has(asset.kind) || checkName(asset.name, asset.kind) !== asset.name ||
        typeof asset.enabled !== 'boolean' || typeof asset.locked !== 'boolean' ||
        typeof asset.modified !== 'string' || !Number.isFinite(Date.parse(asset.modified))) {
      throw new Error('项目包的文件属性无效。');
    }
    if (asset.parent !== null && (!Number.isInteger(asset.parent) || assets[asset.parent]?.kind !== 'folder' || CATEGORIES[asset.kind])) {
      throw new Error('项目包的文件夹关系无效。');
    }
    paths[index] = asset.name;
  }

  const names = new Set();
  const enabled = new Set();
  return assets.map((asset, index) => {
    const parts = [paths[index]];
    let parent = asset.parent;
    while (parent !== null) {
      if (parts.length >= 64) throw new Error('项目包的目录层级过深或存在循环。');
      parts.push(paths[parent]);
      parent = assets[parent].parent;
    }
    const category = CATEGORIES[asset.kind] || 'file';
    const entry = `${category}/${parts.reverse().join('/')}`;
    const key = entry.toLowerCase();
    if (names.has(key)) throw new Error(`项目包存在同名条目：${entry}`);
    names.add(key);
    if (asset.enabled && CATEGORIES[asset.kind]) {
      if (enabled.has(asset.kind)) throw new Error('项目包启用了多个 UF2 或 main。');
      enabled.add(asset.kind);
    }
    return entry;
  });
}

function checkManifest(manifest) {
  if (manifest?.format !== FORMAT || manifest.version !== VERSION ||
      !Array.isArray(manifest.assets) || !['combined', 'firmware'].includes(manifest.mode)) {
    throw new Error('项目包格式或版本无效。');
  }
  if (requiredText(manifest.name, '项目名称') !== manifest.name) throw new Error('项目包的项目名称无效。');
  const paths = packagePaths(manifest.assets);
  manifest.assets.forEach((asset, index) => {
    if (asset.kind !== 'folder' && asset.entry !== paths[index]) throw new Error('项目包的文件清单与目录结构不一致。');
  });
  return manifest;
}

async function exportProjectPackage(workspace, project, mode, destination, run) {
  requirePackageFile(destination);
  const indices = new Map(project.assets.map((asset, index) => [asset.id, index]));
  const assets = project.assets.map(({ name, kind, parent, enabled, locked, modified }) => ({
    name, kind, parent: parent ? indices.get(parent) : null, enabled, locked, modified,
  }));
  const paths = packagePaths(assets);
  for (const [index, asset] of assets.entries()) {
    if (asset.kind !== 'folder') asset.entry = paths[index];
  }
  const manifest = checkManifest({ format: FORMAT, version: VERSION, name: project.name, mode, assets });
  const directory = path.join(await fs.realpath(workspace.root), project.id);
  const sources = await Promise.all(project.assets.map(async (asset) => {
    if (asset.kind === 'folder') return null;
    const source = path.resolve(directory, asset.file);
    const relative = path.relative(directory, source);
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative) ||
        !(await fs.lstat(source)).isFile() || path.relative(source, await fs.realpath(source))) {
      throw new Error(`项目文件不可用：${asset.name}`);
    }
    return source;
  }));
  const stage = await fs.mkdtemp(path.join(path.dirname(destination), '.picoproj-export-'));
  try {
    const archive = path.join(stage, 'project.picoproj');
    await run('package-export', { archive, manifest, sources });
    await fs.rename(archive, destination);
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

async function reviewProjectPackage(archive, run) {
  requirePackageFile(archive);
  const { manifest, fingerprint } = await run('package-review', { archive });
  return { archive, manifest: checkManifest(manifest), fingerprint };
}

async function importProjectPackage(workspace, review, run) {
  const { manifest, archive, fingerprint } = review;
  const project = newProject(manifest.name);
  project.mode = manifest.mode;
  const ids = manifest.assets.map(() => randomUUID());
  project.assets = manifest.assets.map(({ name, kind, parent, enabled, locked, modified, size }, index) => ({
    id: ids[index], name, kind, parent: parent === null ? null : ids[parent], enabled, locked, modified,
    size: kind === 'folder' ? 0 : size,
    ...(kind === 'folder' ? {} : { file: `${ids[index]}/${name}` }),
  }));
  const stage = await fs.mkdtemp(path.join(workspace.root, '.picoproj-import-'));
  const directory = path.join(workspace.root, project.id);
  try {
    const targets = project.assets.map((asset) => asset.file ? path.join(stage, asset.file) : null);
    await run('package-import', { archive, fingerprint, targets });
    await fs.rename(stage, directory);
    try {
      await workspace.saveProjectLists({ projects: [...workspace.data.projects, project], active: project.id });
    } catch (error) {
      await fs.rm(directory, { recursive: true, force: true });
      throw error;
    }
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
  return project;
}

module.exports = { exportProjectPackage, reviewProjectPackage, importProjectPackage };
