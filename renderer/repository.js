'use strict';

const repo = (() => {
  const names = { firmware: 'UF2 固件', main: 'main 脚本', folder: '文件夹', file: '文件' };
  let category = 'firmware';
  let folder = null;
  let projectId = null;
  let menu;
  let dragDepth = 0;

  function ancestors(assets, item) {
    const trail = [];
    let parent = assets.find((asset) => asset.id === item.parent);
    while (parent) {
      trail.unshift(parent);
      const next = parent.parent;
      parent = assets.find((asset) => asset.id === next);
    }
    return trail;
  }

  function control(label, listener, className = 'btn compact') {
    const button = node('button', className, label);
    button.type = 'button';
    button.onclick = listener;
    return button;
  }

  function info(card, key, value) {
    const line = node('div', 'repo-row');
    const text = node('span', 'repo-value', value);
    text.title = value;
    line.append(node('span', 'repo-key', key), text);
    card.append(line);
  }

  function cardFor(project, item) {
    const parents = ancestors(project.assets, item);
    const isFolder = item.kind === 'folder';
    const location = '/' + [...parents.map((asset) => asset.name), item.name].join('/');
    const enabled = item.enabled && parents.every((parent) => parent.enabled);
    const card = node('article', `card repo-card${isFolder ? ' repo-folder' : ''}`);
    card.dataset.id = item.id;
    const head = node('div', 'repo-head');
    const name = node('h2', 'repo-filename', item.name);
    name.title = item.name;
    const marker = isFolder ? icon('folder') : node('span', enabled ? 'repo-dot on' : 'repo-dot');
    head.append(marker, name);
    if (item.locked || parents.some((parent) => parent.locked)) {
      const lock = node('span', 'repo-lock');
      lock.title = t('已锁定');
      lock.append(icon('lock'));
      head.append(lock);
    }
    const more = control('', (event) => {
      event.stopPropagation();
      const rect = more.getBoundingClientRect();
      openMenu(project, item, rect.left, rect.bottom);
    }, 'small-action repo-card-menu');
    more.title = t('文件操作');
    more.setAttribute('aria-label', t('操作 {}', item.name));
    more.append(icon('more'));
    head.append(more);
    card.tabIndex = 0;
    card.oncontextmenu = (event) => {
      event.preventDefault();
      openMenu(project, item, event.clientX, event.clientY);
    };
    card.onkeydown = (event) => {
      if (event.target !== card) return;
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        const rect = card.getBoundingClientRect();
        openMenu(project, item, rect.left + 10, rect.top + 10);
      }
      if (isFolder && event.key === 'Enter') enterFolder(item.id);
    };
    if (isFolder) card.ondblclick = () => enterFolder(item.id);
    card.append(head);
    const tags = node('div', 'repo-tags');
    tags.append(node('span', 'repo-tag kind', t(names[item.kind])));
    tags.append(node('span', enabled ? 'repo-tag on' : 'repo-tag', enabled ? t('已启用') : t('未启用')));
    card.append(tags);
    const children = isFolder ? project.assets.filter((asset) => ancestors(project.assets, asset).includes(item) && asset.file) : [];
    info(card, isFolder ? t('文件数') : t('大小'), isFolder ? t('{} 个', children.length) : formatFileSize(item.size));
    info(card, t('烧录位置'), item.kind === 'firmware' ? 'BOOTSEL' : item.kind === 'main' ? '/main.py' : location);
    info(card, t('更新时间'), formatDate(item.modified));
    return card;
  }

  function render(project) {
    if (!project) return;
    if (project.id !== projectId) {
      projectId = project.id;
      folder = null;
      $('repo-search').value = '';
    }
    const currentFolder = project.assets.find((asset) => asset.id === folder && asset.kind === 'folder');
    if (!currentFolder) folder = null;
    const folders = currentFolder ? [...ancestors(project.assets, currentFolder), currentFolder] : [];
    const inOther = category === 'other';
    const crumb = $('repo-crumb');
    crumb.hidden = !inOther || !folders.length;
    crumb.replaceChildren(control(t('其他文件'), () => enterFolder(null)));
    for (const item of folders) crumb.append(node('span', '', '/'), control(item.name, () => enterFolder(item.id)));
    const query = $('repo-search').value.trim().toLowerCase();
    const entries = project.assets.filter((asset) => {
      if (!inOther) return asset.kind === category && asset.name.toLowerCase().includes(query);
      if (asset.kind !== 'file' && asset.kind !== 'folder') return false;
      if (!query) return asset.parent === folder;
      return (!currentFolder || ancestors(project.assets, asset).includes(currentFolder)) && asset.name.toLowerCase().includes(query);
    });
    $('repo-grid').replaceChildren(...entries.map((asset) => cardFor(project, asset)));
    $('repo-empty').hidden = entries.length > 0;
    $('repo-empty').textContent = query ? t('没有匹配的文件。') : inOther ? t('右键导入文件或文件夹，也可以拖到此处。')
      : t('右键导入{}，也可以将单个文件拖到此处。', t(names[category]));
    fitMode($('repo-tabs'));
    updateLocks();
  }

  function closeMenu() {
    menu?.remove();
    menu = null;
  }

  function updateLocks() {
    const locked = pending || Boolean(flashing);
    for (const button of document.querySelectorAll('.repo-card-menu')) button.disabled = locked;
    if (locked) closeMenu();
  }

  function importBlocked(project) {
    if (!project || pending || flashing) return true;
    const current = project.assets.find((asset) => asset.id === folder);
    return Boolean(current && [current, ...ancestors(project.assets, current)].some((item) => item.locked));
  }

  function enterFolder(id) {
    closeMenu();
    folder = id;
    $('repo-search').value = '';
    render(activeProject());
  }

  async function resolveConflict(action, payload, message) {
    let request = payload;
    while (true) {
      const result = await change(action, request);
      if (!result) return false;
      if (!result.conflict) {
        if (result.imported || message) notice(result.imported ? t('已添加 {}', result.imported) : message);
        return true;
      }
      const duplicate = result.conflict;
      const choice = await prompt(t('发现同名文件或文件夹'), [
        node('div', '', duplicate.locked ? t('「{}」已锁定。可以用新名称添加。', duplicate.name) : t('此位置已有「{}」。覆盖会把原项移入回收站。', duplicate.name)),
        textField(t('新名称'), 'name', duplicate.suggested, 255),
      ], t('重命名'), { label: t('覆盖'), disabled: duplicate.locked });
      if (!choice) return false;
      request = choice.alternate ? { ...request, replace: duplicate.id } : { ...request, name: choice.name, replace: undefined };
    }
  }

  async function importFromDialog(useFolder) {
    const project = activeProject();
    if (importBlocked(project)) return;
    const payload = { id: project.id, category, parent: folder };
    try {
      const source = await api.chooseImport(category, useFolder);
      if (source) await resolveConflict('import', { ...payload, source }, t('已添加'));
    } catch (error) { notice(error.message, true); }
  }

  async function createFolder() {
    const project = activeProject();
    if (importBlocked(project)) return;
    const payload = { id: project.id, parent: folder };
    const result = await prompt(t('新建文件夹'), [textField(t('名称'), 'name', '', 255)], t('创建'));
    if (result) await change('createFolder', { ...payload, ...result }, t('文件夹已创建'));
  }

  async function moveInto(project, item) {
    const select = node('select', 'ask-input');
    select.name = 'parent';
    for (const destination of project.assets.filter((asset) => asset.kind === 'folder')) {
      const parents = ancestors(project.assets, destination);
      if (destination.id === item.id || destination.id === item.parent ||
          parents.includes(item) || [destination, ...parents].some((asset) => asset.locked)) continue;
      const option = node('option', '', '/' + [...parents, destination].map((asset) => asset.name).join('/'));
      option.value = destination.id;
      select.append(option);
    }
    if (!select.options.length) return notice(t('请先在「其他文件」中新建可用的目标文件夹。'));
    const label = node('label', 'ask-row');
    label.append(node('span', 'ask-label', t('目标文件夹')), select);
    const result = await prompt(t('移入文件夹'), [label], t('移动'));
    if (result) await resolveConflict('moveAsset', { id: project.id, asset: item.id, parent: result.parent }, t('已移动'));
  }

  function showMenu(x, y, build) {
    if (pending || flashing) return;
    closeMenu();
    menu = node('div', 'repo-menu');
    menu.setAttribute('role', 'menu');
    function add(label, handler, disabled = false, danger = false) {
      const button = control(label, () => { closeMenu(); void handler(); }, `repo-menu-item${danger ? ' danger' : ''}`);
      button.setAttribute('role', 'menuitem');
      button.disabled = disabled;
      menu.append(button);
    }
    build(add, () => {
      const divider = node('div', 'repo-menu-sep');
      divider.setAttribute('role', 'separator');
      menu.append(divider);
    });
    menu.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const buttons = [...menu.querySelectorAll('button:not(:disabled)')];
      const next = buttons.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
      buttons[(next + buttons.length) % buttons.length]?.focus();
    });
    document.body.append(menu);
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`;
    menu.querySelector('button:not(:disabled)')?.focus();
  }

  function openMenu(project, item, x, y) {
    const parents = ancestors(project.assets, item);
    const ancestorLocked = parents.some((asset) => asset.locked);
    const locked = ancestorLocked || item.locked;
    const groupLocked = locked || project.assets.some((asset) => asset.locked && ancestors(project.assets, asset).includes(item));
    const payload = { id: project.id, asset: item.id };
    showMenu(x, y, (add) => {
      if (item.kind === 'folder') add(t('打开文件夹'), () => enterFolder(item.id));
      add(item.locked ? t('解锁') : t('锁定'), () => change('lockAsset', payload), ancestorLocked);
      add(item.enabled ? t('停用') : t('启用'), () => change('enableAsset', payload));
      add(t('重命名'), async () => {
        const result = await prompt(t('重命名'), [textField(t('名称'), 'name', item.name, 255)], t('保存'));
        if (result) await change('renameAsset', { ...payload, ...result }, t('已重命名'));
      }, groupLocked);
      if (item.kind === 'file' || item.kind === 'folder') {
        add(t('移入文件夹'), () => moveInto(project, item), groupLocked);
        if (item.parent) add(t('移出文件夹'), () => resolveConflict('moveAsset',
          { ...payload, parent: parents.at(-1).parent }, t('已移出文件夹')), groupLocked);
      }
      add(t('移到回收站'), () => change('removeAsset', payload, t('已移到回收站')), groupLocked, true);
    });
  }

  function openImportMenu(x, y) {
    const blocked = importBlocked(activeProject());
    showMenu(x, y, (add, separate) => {
      add(t('导入文件'), () => importFromDialog(false), blocked);
      if (category === 'other') {
        add(t('导入文件夹'), () => importFromDialog(true), blocked);
        separate();
        add(t('新建文件夹'), createFolder, blocked);
      }
    });
  }

  function init() {
    $('repo-tabs').onclick = (event) => {
      const next = event.target.closest('[data-category]')?.dataset.category;
      if (!next || next === category) return;
      closeMenu();
      category = next;
      folder = null;
      for (const button of $('repo-tabs').querySelectorAll('button')) {
        const on = button.dataset.category === category;
        button.classList.toggle('on', on);
        button.setAttribute('aria-pressed', on);
      }
      render(activeProject());
    };
    $('repo-tabs').querySelector('[data-category=firmware]').classList.add('on');
    $('repo-search').oninput = () => render(activeProject());
    $('projects-page').addEventListener('contextmenu', (event) => {
      if (event.defaultPrevented || !activeProject() || event.target.closest('.repo-card, button, input, a')) return;
      event.preventDefault();
      openImportMenu(event.clientX, event.clientY);
    });
    document.addEventListener('pointerdown', (event) => { if (menu && !menu.contains(event.target)) closeMenu(); });
    document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });
    $('content').addEventListener('scroll', closeMenu);
    window.addEventListener('resize', closeMenu);
    const drop = $('repo-drop');
    drop.addEventListener('keydown', (event) => {
      if (event.target !== drop || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10'))) return;
      event.preventDefault();
      const rect = drop.getBoundingClientRect();
      openImportMenu(rect.left + 10, rect.top + 10);
    });
    function highlight(active) { drop.classList.toggle('is-over', active); }
    const hasFiles = (event) => Array.from(event.dataTransfer.types).includes('Files');
    drop.addEventListener('dragenter', (event) => { if (hasFiles(event)) { event.preventDefault(); dragDepth++; highlight(true); } });
    drop.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; highlight(false); } });
    drop.addEventListener('dragover', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = importBlocked(activeProject()) ? 'none' : 'copy';
    });
    drop.addEventListener('drop', async (event) => {
      event.preventDefault();
      dragDepth = 0;
      highlight(false);
      const project = activeProject();
      if (importBlocked(project)) return;
      const request = { id: project.id, category, parent: folder };
      const paths = Array.from(event.dataTransfer.files, (file) => api.filePath(file)).filter(Boolean);
      if (paths.length !== 1) return notice(t('每次请拖入一个文件或文件夹。'), true);
      await resolveConflict('import', { ...request, source: paths[0] }, t('已添加'));
    });
  }

  return { init, render, updateLocks, closeMenu, showMenu, info, resolveConflict };
})();
