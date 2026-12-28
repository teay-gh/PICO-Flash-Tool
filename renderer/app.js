'use strict';

const $ = (id) => document.getElementById(id);
const api = window.pico;
let data;
let deviceCount = null;
let scanError = '';
let needsReconnect = false;
let scanTask;
let page = 'flash';
let pending = false;
let flashing = null;
let toastTimer;
let formDone;
const progress = new Map();
const modes = new Map();

function icon(name) {
  const result = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(result.namespaceURI, 'use');
  result.setAttribute('class', 'ic');
  result.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  result.append(use);
  return result;
}

function node(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value) {
  return new Date(value).toLocaleString(i18n.locale(), { dateStyle: 'short', timeStyle: 'short', hour12: false });
}

function activeProject() {
  return data?.projects.find((project) => project.id === data.active);
}

function notice(message, error = false) {
  const label = $('toast');
  label.textContent = i18n.message(message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, ''));
  label.classList.toggle('error', error);
  label.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => label.classList.remove('show'), error ? 6000 : 2800);
}

async function change(name, payload, message) {
  if (pending || (data?.autoFlash && name !== 'stopAutoFlash')) return false;
  pending = true;
  renderLocks();
  try {
    data = await api.change(name, payload);
    if (name === 'stopAutoFlash') {
      progress.delete(data.active);
      flashing = null;
    }
    render();
    if (data.warning) notice(data.warning, true);
    else if (message && !data.conflict) notice(message);
    return data;
  } catch (error) {
    notice(error.message, true);
    return false;
  } finally {
    pending = false;
    renderLocks();
  }
}

function projectChange(name, details = {}, message) {
  if (!activeProject()) return false;
  return change(name, { id: data.active, ...details }, message);
}

function showPage(next) {
  if (page === next || pending || data?.autoFlash) return;
  repo.closeMenu();
  page = next;
  $('content').scrollTop = 0;
  render();
  if (page === 'flash') void refresh();
}

function render() {
  if (!data) return;
  localizeWindow(data.language);
  const onFlash = page === 'flash';
  const onProjects = page === 'projects';
  const onTrash = page === 'trash';
  $('flash-page').classList.toggle('active', onFlash);
  $('projects-page').classList.toggle('active', onProjects);
  $('trash-page').classList.toggle('active', onTrash);
  $('new-project').hidden = !onProjects;
  $('import-project').hidden = !onProjects;
  $('project-footer').hidden = !onProjects;
  $('sidebar-title').textContent = onTrash ? t('回收站') : t('项目');
  $('projects').hidden = onTrash;
  $('trash-sections').hidden = !onTrash;
  for (const [id, active] of [['flash-nav', onFlash], ['projects-nav', onProjects], ['trash-nav', onTrash]]) {
    $(id).classList.toggle('active', active);
    $(id).setAttribute('aria-pressed', active);
  }
  document.documentElement.dataset.theme = data.theme;
  const themeLabel = data.theme === 'dark' ? t('切换浅色主题') : t('切换深色主题');
  $('theme-toggle').title = themeLabel;
  $('theme-toggle').setAttribute('aria-label', themeLabel);
  $('theme-toggle').replaceChildren(icon(data.theme === 'dark' ? 'sun' : 'moon'));
  const languageButton = $('language-toggle');
  languageButton.firstElementChild.textContent = data.language === 'en' ? 'EN' : '中';
  languageButton.title = data.language === 'en' ? t('切换为中文') : t('切换为英文');
  languageButton.setAttribute('aria-label', languageButton.title);
  if (!onTrash) renderProjects();
  if (onFlash) renderFlash();
  if (onProjects) renderEditor();
  if (onTrash) recycle.render();
  renderLocks();
}

function renderProjects() {
  const rows = data.projects.map((project) => {
    const selected = project.id === data.active;
    const button = node('button', selected ? 'nav-row active' : 'nav-row');
    button.type = 'button';
    button.title = project.name;
    if (selected) button.setAttribute('aria-current', 'true');
    button.append(node('span', 'bar'), icon('folder'), node('span', 'nav-label', project.name));
    button.addEventListener('click', () => { if (!selected) void change('activate', { id: project.id }); });
    return button;
  });
  $('projects').replaceChildren(...(rows.length ? rows : [node('p', 'side-empty', t('暂无项目'))]));
}

function renderEditor() {
  const project = activeProject();
  $('project-view').hidden = !project;
  $('empty-projects').hidden = Boolean(project);
  if (!project) return;
  $('project-title').textContent = project.name;
  repo.render(project);
}

function renderFlash() {
  const project = activeProject();
  $('flash-view').hidden = !project;
  $('empty-flash').hidden = Boolean(project);
  if (!project) return;
  $('flash-title').textContent = project.name;
  renderFlashFiles(project);
  renderTarget(project);
  renderLog(project);
}

function updateFlashScrollFade(scroller) {
  const frame = scroller.parentElement;
  const above = Math.max(0, scroller.scrollTop);
  const below = Math.max(0, scroller.scrollHeight - scroller.clientHeight - above);
  frame.style.setProperty('--fade-top', Math.min(1, above / 22));
  frame.style.setProperty('--fade-bottom', Math.min(1, below / 22));
}

function renderFlashFiles(project) {
  const mode = flashMode(project);
  const items = project.assets.filter((asset) => !asset.parent && asset.enabled &&
    (mode === 'combined' || asset.kind === 'firmware'));
  const children = new Map();
  for (const asset of project.assets) {
    if (!asset.parent || !asset.enabled) continue;
    if (!children.has(asset.parent)) children.set(asset.parent, []);
    children.get(asset.parent).push(asset);
  }
  function sizeOf(asset) {
    if (asset.kind !== 'folder') return asset.size ?? 0;
    return (children.get(asset.id) ?? []).reduce((sum, child) => sum + sizeOf(child), 0);
  }
  $('flash-asset-count').textContent = t('{} 项', items.length);
  const list = node('ul', 'flash-file-list');
  for (const item of items) {
    const line = node('li', 'flash-file');
    const mark = node('span', 'flash-file-mark');
    const glyph = item.kind === 'firmware' ? 'chip' : item.kind === 'folder' ? 'folder' : 'file';
    mark.append(icon(glyph));
    const primary = item.kind === 'main' || item.kind === 'firmware';
    const name = node(primary ? 'strong' : 'span', 'flash-file-name', item.name);
    name.title = item.name;
    const bytes = sizeOf(item);
    const size = node('span', 'flash-file-size', formatFileSize(bytes));
    size.title = t('{} 字节', bytes.toLocaleString(i18n.locale()));
    line.append(mark, name, size);
    list.append(line);
  }
  const scroller = $('flash-assets');
  scroller.replaceChildren(items.length ? list
    : node('p', 'flash-files-empty', t('请在「项目」页添加并启用烧录所需的文件。')));
  scroller.scrollTop = 0;
  updateFlashScrollFade(scroller);
}

function availableAssets(project) {
  return {
    firmware: project?.assets.some((asset) => asset.kind === 'firmware' && asset.enabled),
    files: project?.assets.some((asset) => !asset.parent && asset.kind !== 'firmware' && asset.enabled),
  };
}

function flashMode(project) {
  const preferred = modes.get(project.id);
  if (preferred) return preferred;
  const { firmware, files } = availableAssets(project);
  return (firmware && !files) || project.mode === 'firmware' ? 'firmware' : 'combined';
}

function deviceReady() {
  return !scanError && deviceCount === 1;
}

function renderTarget(project) {
  const mode = flashMode(project);
  for (const button of $('flash-modes').querySelectorAll('button')) {
    const selected = button.dataset.mode === mode;
    button.classList.toggle('on', selected);
    button.setAttribute('aria-pressed', selected);
  }
  const automatic = Boolean(data.autoFlash);
  const writing = automatic && Boolean(flashing);
  const reconnect = automatic && needsReconnect;
  const ready = !writing && !reconnect && deviceReady();
  const multiple = !writing && !scanError && deviceCount > 1;
  $('target-dot').classList.toggle('ok', ready);
  $('target-dot').classList.toggle('warn', multiple);
  $('target-dot').classList.toggle('err', !writing && Boolean(scanError));
  const status = $('target-status');
  status.title = i18n.message(scanError) || (multiple ? t('请只保留一块处于 BOOTSEL 模式的 Pico。') : '');
  if (writing) {
    status.textContent = t('自动烧录中');
  } else if (scanError) {
    status.textContent = t('识别失败');
  } else if (multiple) {
    status.textContent = t('检测到多块 Pico');
  } else if (ready) {
    status.textContent = t('设备就绪');
  } else if (automatic) {
    status.textContent = reconnect ? t('请重新接入 Pico') : t('等待 BOOTSEL 接入');
  } else {
    status.textContent = deviceCount === null ? t('正在识别') : t('等待连接');
  }
}

function fitMode(segment) {
  const selected = segment.querySelector('.on');
  if (!selected || !selected.offsetWidth) return;
  const thumb = segment.querySelector('.seg-thumb');
  thumb.style.width = `${selected.offsetWidth}px`;
  thumb.style.transform = `translateX(${selected.offsetLeft}px)`;
  requestAnimationFrame(() => thumb.classList.remove('seg-thumb-init'));
}

function logState(project) {
  return progress.get(project.id) || project.logs.at(-1) || { stage: t('等待烧录'), progress: 0 };
}

function renderProgress(project) {
  const current = logState(project);
  const amount = current.progress ?? 0;
  $('flash-stage').textContent = i18n.message(current.stage);
  $('progress-fill').style.width = `${amount}%`;
  $('progress-fill').className = `progress-fill ${current.level || ''}`;
  $('progress').setAttribute('aria-valuenow', amount);
}

function logLine(event) {
  const line = node('div', `log-line ${event.level}`);
  const time = new Date(event.at).toLocaleTimeString(i18n.locale(), { hour12: false });
  line.append(node('time', '', time), node('span', '', i18n.message(event.message)));
  return line;
}

function renderLog(project) {
  const console = $('logs');
  console.replaceChildren(...project.logs.map(logLine));
  if (!project.logs.length) console.append(node('div', 'log-placeholder', t('等待烧录任务。')));
  console.scrollTop = console.scrollHeight;
  updateFlashScrollFade(console);
  renderProgress(project);
}

function renderLocks() {
  const automatic = Boolean(data?.autoFlash);
  const navigationLocked = automatic || pending;
  const locked = Boolean(flashing || navigationLocked);
  const project = activeProject();
  const mode = project ? flashMode(project) : null;
  for (const id of ['new-project', 'empty-new', 'rename-project', 'remove-project']) {
    $(id).disabled = locked;
  }
  for (const id of ['import-project', 'empty-import', 'export-project']) $(id).disabled = locked || !data?.python;
  for (const id of ['projects-nav', 'trash-nav', 'language-toggle', 'theme-toggle']) $(id).disabled = navigationLocked;
  for (const button of $('projects').querySelectorAll('button')) button.disabled = navigationLocked;
  for (const button of $('flash-modes').querySelectorAll('button')) button.disabled = locked;
  const { firmware, files } = availableAssets(project);
  const hasInputs = firmware && (files || mode === 'firmware');
  const ready = deviceReady();
  const releasing = Boolean(data?.flashStopping);
  const autoButton = $('auto-flash');
  autoButton.disabled = pending || (!automatic && (Boolean(flashing) || releasing || !hasInputs || !data?.python));
  autoButton.classList.toggle('auto-flash-on', automatic);
  autoButton.textContent = automatic ? t('停止') : t('自动烧录');
  autoButton.title = automatic ? t('立即停止自动烧录') : releasing ? t('正在释放 Pico 的连接') : t('识别到一块 BOOTSEL 模式的 Pico 后自动烧录');
  $('flash').disabled = locked || releasing || !hasInputs || !data?.python || !ready;
  $('flash').title = automatic ? t('请先停止自动烧录') : releasing ? t('正在释放 Pico 的连接') : !firmware ? t('请在项目页启用 UF2 固件')
    : !hasInputs ? t('请在项目页启用本次上传的文件') : !ready ? t('请连接一块处于 BOOTSEL 模式的 Pico') : '';
  $('flash').querySelector('span').textContent = flashing && !automatic ? t('烧录中…') : t('开始烧录');
  repo.updateLocks();
  recycle.updateLocks();
}

async function refresh() {
  if (data?.autoFlash || scanTask) return scanTask;
  scanTask = (async () => {
    try {
      const result = await api.scan();
      if (!data?.autoFlash) updateDevices(result);
    } catch (error) {
      if (!data?.autoFlash) updateDevices({ count: null, error: error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') });
    } finally {
      scanTask = null;
    }
  })();
  return scanTask;
}

function updateDevices({ count, error = '', needsReconnect: reconnect = false }) {
  if (deviceCount === count && scanError === error && needsReconnect === reconnect) return;
  deviceCount = count;
  scanError = error;
  needsReconnect = reconnect;
  const project = activeProject();
  if (page === 'flash' && project) {
    renderTarget(project);
    renderLocks();
  }
}

function textField(labelText, name, value = '', max = 64) {
  const label = node('label', 'ask-row');
  const input = node('input', 'ask-input');
  input.name = name;
  input.value = value;
  input.required = true;
  input.maxLength = max;
  label.append(node('span', 'ask-label', labelText), input);
  return label;
}

function prompt(title, content, submit = t('确定'), alternate) {
  if ($('modal').open) return Promise.resolve(null);
  $('modal-title').textContent = title;
  $('modal-ok').textContent = submit;
  $('modal-alternate').hidden = !alternate;
  $('modal-alternate').disabled = Boolean(alternate?.disabled);
  if (alternate) $('modal-alternate').textContent = alternate.label;
  $('modal-body').replaceChildren(...content);
  $('modal').showModal();
  const focus = $('modal-body').querySelector('input, select') || $('modal-cancel');
  focus.focus();
  if (focus.type === 'text') focus.select();
  return new Promise((resolve) => { formDone = resolve; });
}

function finishPrompt(value) {
  if (!formDone) return;
  const resolve = formDone;
  formDone = null;
  $('modal').close();
  resolve(value);
}

async function projectDialog(rename = false) {
  const project = activeProject();
  const result = await prompt(rename ? t('重命名项目') : t('新建项目'),
    [textField(t('项目名称'), 'name', rename ? project.name : '')], rename ? t('保存') : t('创建'));
  if (!result) return;
  if (rename) await change('rename', { id: project.id, ...result }, t('项目已重命名'));
  else await change('create', result, t('项目已创建'));
}

async function importProjectDialog() {
  const reviewed = await change('reviewProjectPackage');
  const review = reviewed?.packageReview;
  if (!review) return;
  const fields = node('dl', 'package-review');
  for (const [label, value] of [
    [t('项目名称'), review.name],
    [t('文件'), t('{} 个 · {} 个文件夹', review.fileCount, review.folderCount)],
    [t('未启用文件'), t('{} 个', review.disabledCount)],
    [t('烧录方式'), review.mode === 'firmware' ? 'UF2' : t('UF2+文件')],
    [t('启用的 UF2'), review.firmware || t('无')],
    [t('启用的 main'), review.main || t('无')],
  ]) fields.append(node('dt', '', label), node('dd', '', value));
  const content = [fields];
  if (review.existingName) content.push(node('p', 'muted-note', t('已有同名项目，本次会新增一个独立项目。')));
  const confirmed = await prompt(t('确认导入项目'), content, t('导入'));
  if (confirmed) await change('importProjectPackage', { token: review.token }, t('已导入项目。'));
}

async function initialize() {
  localizeWindow(startup.get('language'));
  repo.init();
  recycle.init();
  const scrollResize = new ResizeObserver((entries) => {
    for (const { target } of entries) updateFlashScrollFade(target);
  });
  for (const scroller of [$('flash-assets'), $('logs')]) {
    scrollResize.observe(scroller);
    scroller.addEventListener('scroll', () => updateFlashScrollFade(scroller), { passive: true });
  }
  data = await api.state();
  render();
  void refresh();
  setInterval(() => { if (page === 'flash' && !document.hidden && !flashing && activeProject()) void refresh(); }, 2300);
}

for (const button of document.querySelectorAll('[data-window]')) {
  button.addEventListener('click', () => api.window(button.dataset.window));
}
api.onMaximized((maximized) => {
  $('maximize').classList.toggle('restore', maximized);
  document.documentElement.classList.toggle('maximized', maximized);
});
api.onAutoScan((result) => { if (data?.autoFlash) updateDevices(result); });
api.onFlashEvent((event) => {
  const starting = !flashing;
  flashing = event.id;
  const project = data.projects.find((item) => item.id === event.id);
  const previous = progress.get(event.id);
  progress.set(event.id, { ...event, progress: event.progress ?? previous?.progress ?? 0 });
  if (event.message && project) {
    project.logs.push(event);
    project.logs = project.logs.slice(-240);
  }
  if (event.id === data.active) {
    if (starting && data.autoFlash) renderTarget(project);
    if (event.message) {
      const console = $('logs');
      const wasAtBottom = console.scrollHeight - console.scrollTop - console.clientHeight < 30;
      console.querySelector('.log-placeholder')?.remove();
      console.append(logLine(event));
      if (console.childElementCount > 240) console.firstElementChild.remove();
      if (wasAtBottom) console.scrollTop = console.scrollHeight;
      updateFlashScrollFade(console);
    }
    renderProgress(project);
  }
  renderLocks();
});
api.onFlashDone((state) => {
  data = state;
  flashing = null;
  if (!data.autoFlash) {
    deviceCount = null;
    scanError = '';
  }
  render();
  if (page === 'flash') void refresh();
});

$('flash-nav').onclick = () => showPage('flash');
$('projects-nav').onclick = $('open-projects').onclick = () => showPage('projects');
$('trash-nav').onclick = () => showPage('trash');
$('theme-toggle').onclick = () => change('theme', { theme: data.theme === 'dark' ? 'light' : 'dark' });
$('language-toggle').onclick = () => change('language', { language: data.language === 'en' ? 'zh-CN' : 'en' });
$('new-project').onclick = $('empty-new').onclick = () => projectDialog();
$('import-project').onclick = $('empty-import').onclick = importProjectDialog;
$('export-project').onclick = async () => {
  const project = activeProject();
  if (!project) return;
  const exported = await projectChange('exportProjectPackage', { mode: flashMode(project) });
  if (exported?.packageExported) notice(t('已导出项目包。'));
};
$('rename-project').onclick = () => projectDialog(true);
$('remove-project').onclick = async () => {
  const project = activeProject();
  const result = await prompt(t('移除项目'), [node('div', '', t('将整个项目「{}」移入回收站？', project.name))], t('移除'));
  if (result) await change('removeProject', { id: project.id }, t('已将项目移入回收站'));
};
$('open-workspace').onclick = () => api.openWorkspace().catch((error) => notice(error.message, true));
$('flash').onclick = () => {
  const project = activeProject();
  if (project && deviceReady()) void projectChange('flash', { mode: flashMode(project) });
};
$('auto-flash').onclick = async () => {
  if (page !== 'flash') return;
  if (data.autoFlash) {
    const stopped = await change('stopAutoFlash', {}, t('已停止自动烧录。'));
    if (stopped) void refresh();
    return;
  }
  const project = activeProject();
  if (project) {
    needsReconnect = false;
    void projectChange('startAutoFlash', { mode: flashMode(project) });
  }
};
$('flash-modes').addEventListener('click', (event) => {
  const mode = event.target.closest('[data-mode]')?.dataset.mode;
  const project = activeProject();
  if (!project || !mode || data.autoFlash || mode === flashMode(project)) return;
  modes.set(project.id, mode);
  renderFlash();
  renderLocks();
});
window.addEventListener('resize', () => {
  fitMode($('repo-tabs'));
  fitMode($('trash-tabs'));
});
$('modal-cancel').onclick = () => finishPrompt(null);
$('modal-alternate').onclick = () => finishPrompt({ alternate: true });
$('modal').addEventListener('cancel', (event) => { event.preventDefault(); finishPrompt(null); });
$('modal-form').onsubmit = (event) => {
  event.preventDefault();
  finishPrompt(Object.fromEntries(new FormData(event.currentTarget)));
};

initialize().catch((error) => notice(error.message, true));
