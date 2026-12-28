'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const repository = require('./repository');

const MODES = ['combined', 'firmware'];
const PROJECT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function requiredText(value, label, max = 64) {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if (!cleaned || cleaned.length > max || /[\x00-\x1f]/.test(cleaned)) {
    throw new Error(`${label}须填写 1–${max} 个字符。`);
  }
  return cleaned;
}

function newProject(name) {
  return { id: randomUUID(), name, assets: [], trash: [], logs: [] };
}

function withoutSessionLogs(project) {
  return { ...project, logs: [] };
}

class Workspace {
  constructor(root) {
    this.root = root;
    this.index = path.join(root, 'workspace.json');
    this.data = { theme: 'dark', language: 'zh-CN', active: null, projects: [], recycledProjects: [] };
  }

  async init() {
    await fs.mkdir(this.root, { recursive: true });
    try {
      this.data = JSON.parse(await fs.readFile(this.index, 'utf8'));
      const initializeRecycle = !Array.isArray(this.data.recycledProjects);
      if (initializeRecycle) this.data.recycledProjects = [];
      const projects = [...this.data.projects, ...this.data.recycledProjects.map(({ project }) => project)];
      const hasSavedLogs = projects.some((project) => project.logs?.length > 0);
      for (const project of projects) project.logs = [];
      const legacy = this.data.projects.filter((project) => !project.trash);
      for (const project of legacy) await repository.migrate(this.root, project);
      const imported = await this.loadLegacyArchives();
      if (initializeRecycle || legacy.length || imported || hasSavedLogs) await this.save();
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await this.save();
  }

  async save() {
    const stored = {
      ...this.data,
      projects: this.data.projects.map(withoutSessionLogs),
      recycledProjects: this.data.recycledProjects.map((record) => ({
        ...record, project: withoutSessionLogs(record.project),
      })),
    };
    const temporary = `${this.index}.${randomUUID()}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(stored, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    try {
      await fs.rename(temporary, this.index);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }

  project(id) {
    const project = this.data.projects.find((item) => item.id === id);
    if (!project) throw new Error('项目不存在。');
    return project;
  }

  async loadLegacyArchives() {
    const known = new Set([
      ...this.data.projects.map((project) => project.id),
      ...this.data.recycledProjects.map((record) => record.project.id),
    ]);
    let imported = false;
    for (const dir of await fs.readdir(this.root, { withFileTypes: true })) {
      if (!dir.isDirectory() || !PROJECT_ID.test(dir.name) || known.has(dir.name)) continue;
      const archive = path.join(this.root, dir.name, 'archived.json');
      try {
        const stat = await fs.lstat(archive);
        if (!stat.isFile()) continue;
        const project = JSON.parse(await fs.readFile(archive, 'utf8'));
        if (project?.id !== dir.name || typeof project.name !== 'string' || !Array.isArray(project.assets)) continue;
        await repository.migrate(this.root, project);
        project.logs = [];
        this.data.recycledProjects.push({ project, at: stat.mtime.toISOString() });
        imported = true;
      } catch (error) {
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      }
    }
    return imported;
  }

  async saveProjectLists(updates) {
    const previous = this.data;
    this.data = { ...previous, ...updates };
    try {
      await this.save();
    } catch (error) {
      this.data = previous;
      throw error;
    }
  }

  async recycleProject(project) {
    const projects = this.data.projects.filter((other) => other !== project);
    const active = this.data.active === project.id ? projects[0]?.id ?? null : this.data.active;
    const recycledProjects = [{ project, at: new Date().toISOString() }, ...this.data.recycledProjects];
    await this.saveProjectLists({ projects, active, recycledProjects });
  }

  async updateRecycledProjects(action, ids) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('请选择回收站中的项目。');
    if (action !== 'restoreProjects' && action !== 'purgeProjects') throw new Error('回收站操作无效。');
    const selected = new Set(ids);
    const records = this.data.recycledProjects.filter((record) => selected.has(record.project.id));
    if (records.length !== selected.size) throw new Error('部分项目已不在回收站中，请刷新后重试。');
    const recycledProjects = this.data.recycledProjects.filter((record) => !selected.has(record.project.id));
    if (action === 'restoreProjects') {
      const projects = [...this.data.projects, ...records.map((record) => record.project)];
      await this.saveProjectLists({ projects, recycledProjects, active: this.data.active ?? projects[0].id });
      return {};
    }

    const base = await fs.realpath(this.root);
    const stage = await fs.mkdtemp(path.join(base, '.purge-project-'));
    const moved = [];
    try {
      for (const { project } of records) {
        if (!PROJECT_ID.test(project.id)) throw new Error('项目存储位置无效。');
        const snapshot = path.join(base, project.id);
        const temporary = path.join(stage, project.id);
        try {
          const stat = await fs.lstat(snapshot);
          if (!stat.isDirectory() || path.relative(snapshot, await fs.realpath(snapshot))) {
            throw new Error('项目存储位置无效。');
          }
          await fs.rename(snapshot, temporary);
        } catch (error) {
          if (error.code === 'ENOENT') continue;
          throw error;
        }
        moved.push({ snapshot, temporary });
      }
      await this.saveProjectLists({ recycledProjects });
    } catch (error) {
      for (const { snapshot, temporary } of moved.reverse()) await fs.rename(temporary, snapshot);
      await fs.rm(stage, { recursive: true, force: true });
      throw error;
    }
    try {
      await fs.rm(stage, { recursive: true, force: true });
    } catch {
      return { warning: '项目已从回收站移除，但部分临时快照未能清理。' };
    }
    return {};
  }

  async editRepository(project, action, request) {
    const changed = { ...project, assets: structuredClone(project.assets), trash: structuredClone(project.trash) };
    let result;
    if (action === 'import') result = await repository.importItem(this.root, changed, request);
    else if (action === 'restoreAsset') result = repository.restore(changed, request);
    else if (action === 'purgeAsset' || action === 'clearTrash') result = await repository.stagePurge(this.root, changed, action, request);
    else result = repository.changeItem(changed, action, request);
    if (result.conflict) return result;
    const { assets, trash } = project;
    project.assets = changed.assets;
    project.trash = changed.trash;
    try {
      await this.save();
    } catch (error) {
      Object.assign(project, { assets, trash });
      if (result.snapshot) await fs.rm(result.snapshot, { recursive: true, force: true });
      if (result.rollback) await result.rollback();
      throw error;
    }
    try {
      if (result.cleanup) await result.cleanup();
    } catch {
      return { warning: '回收站条目已移除，但部分临时快照未能清理。' };
    }
    return { imported: result.name };
  }

  async flashPlan(project, mode) {
    if (!MODES.includes(mode)) throw new Error('烧录方式无效。');
    const plan = { mode, files: [], directories: [] };
    const asset = project.assets.find((item) => item.kind === 'firmware' && item.enabled);
    if (!asset) throw new Error('请在 UF2 标签中启用固件。');
    plan.firmware = path.join(this.root, project.id, asset.file);
    if (mode === 'combined') {
      Object.assign(plan, repository.uploadList(this.root, project));
      if (!plan.files.length && !plan.directories.length) throw new Error('请启用要上传的 main 或其他文件。');
    }
    for (const filename of [plan.firmware, ...plan.files.map((file) => file.local)]) {
      if (!(await fs.lstat(filename)).isFile()) throw new Error(`工作区文件不可用：${filename}`);
    }
    return plan;
  }
}

module.exports = { Workspace, requiredText, newProject };
