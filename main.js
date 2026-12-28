'use strict';

const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { Workspace, requiredText, newProject } = require('./workspace');
const { exportProjectPackage, reviewProjectPackage, importProjectPackage } = require('./project-package');
const i18n = require('./renderer/i18n');
const { t } = i18n;

const root = process.env.PICO_WORKSPACE || path.join(__dirname, 'Projects');
const workspace = new Workspace(root);
const runtime = path.join(__dirname, 'Runtime');
const appIcon = path.join(__dirname, 'assets', 'app.ico');
const python = path.join(runtime, 'python', 'python.exe');
const pythonReady = existsSync(python);
const colors = { dark: '#0F1117', light: '#F5F7FC' };
const repositoryActions = ['import', 'createFolder', 'renameAsset', 'lockAsset', 'enableAsset', 'moveAsset',
  'removeAsset', 'restoreAsset', 'purgeAsset', 'clearTrash'];
const packageFilter = () => ({ name: t('PICO 项目包'), extensions: ['picoproj'] });
let mainWindow;
let running = null;
let stopping = null;
let automatic = null;
let pendingScan;
let pendingPackage;
let reviewedPackage;
let closing = false;
let mutations = Promise.resolve();

function state(extra = {}) {
  const { theme, language, active, projects, recycledProjects } = workspace.data;
  return { theme, language, active, projects, recycledProjects, python: pythonReady, autoFlash: Boolean(automatic), flashStopping: Boolean(stopping), ...extra };
}

function terminateWorker(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== 'win32') {
    child.kill('SIGKILL');
    return;
  }
  // The Windows venv launcher can have a separate Python process holding the USB handles.
  const taskkill = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
  const killer = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  killer.on('error', () => child.kill());
  killer.on('exit', (code) => { if (code !== 0) child.kill(); });
  killer.unref();
}

function worker(action, plan, onEvent) {
  if (!pythonReady) throw new Error('未找到同目录的 Python 运行环境，请运行 Start.bat。');
  const packaging = action.startsWith('package-');
  const script = packaging ? 'project_package.py' : 'pico.py';
  const child = spawn(python, ['-I', '-S', '-B', '-u', path.join(__dirname, 'tools', script), action], {
    cwd: __dirname,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let cancelled = false;
  const result = new Promise((resolve, reject) => {
    let buffer = '';
    let stderr = '';
    let output;
    let reportedError;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      terminateWorker(child);
    }, action === 'scan' ? 9000 : 12 * 60 * 1000);
    child.stdin.on('error', () => {});
    child.stdin.end(plan ? JSON.stringify(plan) + '\n' : '');
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (cancelled) return;
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.level === 'error') reportedError = event.message;
          else if (action !== 'flash') output = event;
          else onEvent(event);
        } catch {
          stderr += line + '\n';
        }
      }
    });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (cancelled) reject(new Error('操作已停止。'));
      else if (timedOut) reject(new Error(packaging ? '项目包操作超时。' : action === 'scan' ? '设备扫描超时。' : '烧录超时，请检查设备连接。'));
      else if (code !== 0) reject(new Error(reportedError || stderr.trim() || `后台进程退出（${code}）。`));
      else if (action !== 'flash' && !output) reject(new Error('后台进程未返回有效结果。'));
      else resolve(output);
    });
  });
  return { result, cancel() {
    if (cancelled) return;
    cancelled = true;
    terminateWorker(child);
  } };
}

function scan() {
  if (!pendingScan) {
    const task = worker('scan');
    pendingScan = { ...task, result: task.result.finally(() => { pendingScan = undefined; }) };
  }
  return pendingScan.result;
}

async function runPackage(action, plan) {
  if (closing) throw new Error('操作已停止。');
  pendingPackage = worker(action, plan);
  try {
    return await pendingPackage.result;
  } finally {
    pendingPackage = undefined;
  }
}

function send(channel, payload) {
  if (!closing && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

function pushLog(project, { stage, progress, message, level }, notify = true) {
  const event = { id: project.id, stage, progress, level, message, at: new Date().toISOString() };
  if (message) {
    project.logs.push(event);
    project.logs = project.logs.slice(-240);
  }
  if (notify) send('flash:event', event);
}

function startFlash(project, plan, session = null) {
  const task = worker('flash', plan, (event) => { if (running === task) pushLog(project, event); });
  running = task;
  const action = session ? '自动烧录' : '开始烧录';
  pushLog(project, { stage: '准备烧录', progress: 0, message: `${action} · ${project.name}`, level: 'info' });
  void task.result
    .then(() => { if (session && running === task) session.attempted = null; })
    .catch((error) => {
      if (running === task) pushLog(project, { stage: '烧录失败', progress: null, message: error.message, level: 'error' });
    })
    .finally(async () => {
      await mutations;
      if (running === task) running = null;
      else if (stopping === task) stopping = null;
      else return;
      send('flash:done', state());
    });
}

function stopWatching() {
  clearTimeout(automatic?.timer);
  automatic = null;
}

async function watchAutomatic(session) {
  const wasRunning = Boolean(running);
  try {
    const { count, drives } = await scan();
    if (automatic !== session) return;
    const connected = drives.map((drive) => JSON.stringify(drive));
    if (!connected.includes(session.attempted)) session.attempted = null;
    send('flash:auto-scan', { count, needsReconnect: count === 1 && Boolean(session.attempted) && !running });
    if (count !== 1 || wasRunning || running || session.attempted) return;
    session.attempted = connected[0];
    startFlash(session.project, { ...session.plan, expectedDrive: drives[0] }, session);
  } catch (error) {
    if (automatic === session) send('flash:auto-scan', { count: null, error: error.message });
  } finally {
    if (automatic === session) session.timer = setTimeout(() => void watchAutomatic(session), 800);
  }
}

function register() {
  ipcMain.handle('workspace:get', () => state());
  ipcMain.handle('devices:scan', async () => ({ count: (await scan()).count }));
  ipcMain.handle('repository:choose', async (_, category, folder) => {
    if (automatic) throw new Error('请先停止自动烧录。');
    if (!['firmware', 'main', 'other'].includes(category) || (folder && category !== 'other')) throw new Error('导入类型无效。');
    const filters = category === 'firmware' ? [{ name: t('UF2 固件'), extensions: ['uf2'] }]
      : category === 'main' ? [{ name: t('Python 脚本'), extensions: ['py'] }] : [];
    const result = await dialog.showOpenDialog(mainWindow, {
      title: t(folder ? '选择要导入的文件夹' : '选择要导入的文件'),
      filters,
      properties: [folder ? 'openDirectory' : 'openFile'],
    });
    return result.canceled ? null : result.filePaths[0];
  });
  ipcMain.handle('folder:open', async () => {
    if (automatic) throw new Error('请先停止自动烧录。');
    const failure = await shell.openPath(root);
    if (failure) throw new Error(failure);
  });
  ipcMain.handle('window:action', (event, action) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (action === 'min') win.minimize();
    if (action === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
    if (action === 'close') win.close();
  });
  ipcMain.handle('workspace:change', (_, action, payload = {}) => {
    // Dialogs, asset copies, and metadata commits share one queue.
    const next = mutations.then(() => change(action, payload));
    mutations = next.catch(() => {});
    return next;
  });
}

async function change(action, payload) {
  if (closing) return state();
  if (action === 'stopAutoFlash') {
    if (automatic && running) {
      stopping = running;
      running = null;
      pushLog(automatic.project, { stage: '已停止', progress: 0, message: '已中断本次自动烧录。', level: 'info' }, false);
      stopping.cancel();
    }
    stopWatching();
    return state();
  }
  if (automatic) throw new Error('请先停止自动烧录。');
  const data = workspace.data;
  const projectActions = ['rename', 'removeProject', 'flash', 'startAutoFlash', 'exportProjectPackage', ...repositoryActions];
  const project = projectActions.includes(action) ? workspace.project(payload.id) : null;
  if (running && !['theme', 'language', 'activate'].includes(action)) throw new Error('请等待本次烧录结束。');
  if (repositoryActions.includes(action)) return state(await workspace.editRepository(project, action, payload));

  switch (action) {
    case 'activate':
      data.active = workspace.project(payload.id).id;
      break;
    case 'create': {
      const created = newProject(requiredText(payload.name, '项目名称'));
      data.projects.push(created);
      data.active = created.id;
      break;
    }
    case 'rename':
      project.name = requiredText(payload.name, '项目名称');
      break;
    case 'exportProjectPackage': {
      const safeName = project.name.replace(/[<>:"/\\|?*]/g, '_').replace(/[. ]+$/, '') || t('PICO 项目');
      const defaultName = /^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(safeName) ? `_${safeName}` : safeName;
      const selection = await dialog.showSaveDialog(mainWindow, {
        title: t('导出项目'), defaultPath: `${defaultName}.picoproj`, filters: [packageFilter()],
      });
      if (selection.canceled) return state();
      await exportProjectPackage(workspace, project, payload.mode, selection.filePath, runPackage);
      return state({ packageExported: true });
    }
    case 'reviewProjectPackage': {
      reviewedPackage = null;
      const selection = await dialog.showOpenDialog(mainWindow, {
        title: t('导入项目'), properties: ['openFile'], filters: [packageFilter()],
      });
      if (selection.canceled) return state();
      const review = await reviewProjectPackage(selection.filePaths[0], runPackage);
      const token = randomUUID();
      reviewedPackage = { ...review, token };
      const { name, assets, mode } = review.manifest;
      const files = assets.filter((asset) => asset.kind !== 'folder');
      const disabledCount = files.filter((asset) => {
        while (asset.enabled && asset.parent !== null) asset = assets[asset.parent];
        return !asset.enabled;
      }).length;
      return state({ packageReview: {
        token, name, mode, fileCount: files.length, folderCount: assets.length - files.length,
        disabledCount,
        firmware: assets.find((asset) => asset.kind === 'firmware' && asset.enabled)?.name,
        main: assets.find((asset) => asset.kind === 'main' && asset.enabled)?.name,
        existingName: data.projects.some((project) => project.name === name),
      } });
    }
    case 'importProjectPackage': {
      if (!reviewedPackage || reviewedPackage.token !== payload.token) throw new Error('请重新选择并审查项目包。');
      const review = reviewedPackage;
      reviewedPackage = null;
      const imported = await importProjectPackage(workspace, review, runPackage);
      return state({ packageImported: imported.name });
    }
    case 'removeProject':
      await workspace.recycleProject(project);
      return state();
    case 'restoreProjects':
    case 'purgeProjects':
      return state(await workspace.updateRecycledProjects(action, payload.ids));
    case 'theme':
      if (!Object.hasOwn(colors, payload.theme)) throw new Error('主题无效。');
      data.theme = payload.theme;
      mainWindow.setBackgroundColor(colors[data.theme]);
      break;
    case 'language':
      if (!['zh-CN', 'en'].includes(payload.language)) throw new Error('语言无效。');
      data.language = payload.language;
      i18n.setLanguage(data.language);
      mainWindow.setTitle(t('PICO 烧录工具'));
      break;
    case 'flash':
    case 'startAutoFlash': {
      if (stopping) throw new Error('正在释放上一块 Pico 的连接，请稍候。');
      if (!pythonReady) throw new Error('未找到同目录的 Python 运行环境，请运行 Start.bat。');
      if (action === 'startAutoFlash' && project.id !== data.active) throw new Error('请先选择要自动烧录的项目。');
      const plan = await workspace.flashPlan(project, payload.mode);
      if (closing) return state();
      if (action === 'flash') startFlash(project, plan);
      else {
        const session = { project, plan, attempted: null };
        automatic = session;
        session.timer = setTimeout(() => void watchAutomatic(session), 0);
      }
      return state();
    }
    default:
      throw new Error('未知操作。');
  }
  await workspace.save();
  return state();
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    show: false,
    autoHideMenuBar: true,
    title: t('PICO 烧录工具'),
    icon: appIcon,
    backgroundColor: colors[workspace.data.theme],
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (process.platform === 'win32') mainWindow.setAppDetails({ appId: 'PICO.FlashTool', appIconPath: appIcon });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'Tab' || input.code === 'Tab') event.preventDefault();
  });
  mainWindow.on('maximize', () => send('window:maximized', true));
  mainWindow.on('unmaximize', () => send('window:maximized', false));
  mainWindow.once('close', () => {
    closing = true;
    stopWatching();
    running?.cancel();
    stopping?.cancel();
    pendingScan?.cancel();
    pendingPackage?.cancel();
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  const { theme, language = 'zh-CN' } = workspace.data;
  await mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { theme, language } });
}

const profile = path.join(runtime, 'profile');
const temp = path.join(runtime, 'temp');
const crashDumps = path.join(profile, 'Crashpad');
for (const directory of [profile, temp, crashDumps]) mkdirSync(directory, { recursive: true });
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.setPath('crashDumps', crashDumps);
app.setPath('temp', temp);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });
  app.whenReady().then(async () => {
    await workspace.init();
    i18n.setLanguage(workspace.data.language);
    register();
    await createWindow();
  }).catch((error) => {
    dialog.showErrorBox(t('PICO 烧录工具启动失败'), i18n.message(error.message));
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
}
