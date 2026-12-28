'use strict';

const recycle = (() => {
  const fileTypes = { firmware: 'UF2 固件', main: 'main 脚本', folder: '文件夹', file: '文件' };
  const selected = new Set();
  let section = 'projects';
  let category = 'firmware';
  let busy = false;

  function entries() {
    const rows = section === 'projects'
      ? (data?.recycledProjects ?? []).map(({ project, at }) => ({
        key: project.id, project, at, name: project.name,
      }))
      : (data?.projects ?? []).flatMap((project) => project.trash.flatMap((record) => {
        const [asset] = record.entries;
        const type = asset.kind === 'firmware' || asset.kind === 'main' ? asset.kind : 'other';
        return type === category ? [{
          key: `${project.id}/${record.id}`, project, record, asset, at: record.at, name: asset.name,
        }] : [];
      }));
    return rows.sort((a, b) => b.at.localeCompare(a.at));
  }

  function locked() {
    return busy || pending || Boolean(flashing);
  }

  function updateLocks() {
    if (page !== 'trash') return;
    $('trash-refresh').disabled = locked();
    $('trash-restore').disabled = locked() || !selected.size;
    $('trash-purge').disabled = locked() || !selected.size;
    $('trash-clear').disabled = locked() || !$('trash-grid').childElementCount;
    for (const checkbox of $('trash-grid').querySelectorAll('input')) checkbox.disabled = locked();
  }

  function cardFor(row) {
    const card = node('article', 'card repo-card trash-card');
    card.classList.toggle('selected', selected.has(row.key));
    const heading = node('div', 'repo-head');
    const title = node('h2', 'repo-filename', row.name);
    title.title = row.name;
    const checkbox = node('input', 'trash-check');
    checkbox.type = 'checkbox';
    checkbox.checked = selected.has(row.key);
    checkbox.setAttribute('aria-label', t('选择 {}', row.name));
    checkbox.onchange = () => {
      if (checkbox.checked) selected.add(row.key);
      else selected.delete(row.key);
      card.classList.toggle('selected', checkbox.checked);
      updateLocks();
    };
    card.onclick = (event) => { if (event.target !== checkbox && !locked()) checkbox.click(); };
    function menuAt(x, y) {
      if (locked()) return;
      repo.showMenu(x, y, (add) => {
        add(t('恢复'), () => operate([row], true));
        add(t('彻底删除'), () => operate([row], false), false, true);
      });
    }
    card.oncontextmenu = (event) => {
      event.preventDefault();
      menuAt(event.clientX, event.clientY);
    };
    card.onkeydown = (event) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      const rect = card.getBoundingClientRect();
      menuAt(rect.left + 10, rect.top + 10);
    };
    heading.append(icon(row.record && row.asset.kind !== 'folder' ? 'file' : 'folder'), title, checkbox);
    const tags = node('div', 'repo-tags');
    tags.append(node('span', 'repo-tag kind', t(row.record ? fileTypes[row.asset.kind] : '项目')));
    if (row.record) tags.append(node('span', 'repo-tag', row.record.reason));
    card.append(heading, tags);
    if (row.record) {
      repo.info(card, t('所属项目'), row.project.name);
      repo.info(card, t('原位置'), '/' + row.record.path);
    } else {
      const count = row.project.assets.filter((asset) => asset.file).length;
      repo.info(card, t('项目文件'), t('{} 个', count));
    }
    repo.info(card, t('移入时间'), formatDate(row.at));
    return card;
  }

  function render() {
    for (const button of $('trash-sections').querySelectorAll('button')) {
      const active = button.dataset.trashSection === section;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    const projectList = section === 'projects';
    $('trash-title').textContent = projectList ? t('项目') : t('文件');
    const tabs = $('trash-tabs');
    tabs.hidden = projectList;
    for (const button of tabs.querySelectorAll('button')) {
      const active = button.dataset.trashCategory === category;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', active);
    }
    if (!projectList) fitMode(tabs);
    const rows = entries();
    const available = new Set(rows.map((row) => row.key));
    for (const key of selected) if (!available.has(key)) selected.delete(key);
    $('trash-grid').replaceChildren(...rows.map(cardFor));
    $('trash-empty').hidden = rows.length > 0;
    updateLocks();
  }

  async function operate(rows, restore, clear = false) {
    if (locked() || !rows.length) return;
    const projects = !rows[0].record;
    const kind = projects ? t('项目') : t('文件');
    const label = clear ? t('清空回收站') : t('彻底删除');
    if (!restore) {
      const scope = clear && !projects ? $('trash-tabs').querySelector('.on').textContent : kind;
      const description = clear ? t('彻底删除「{}」分类中的全部 {} 项？', scope, rows.length)
        : rows.length === 1 ? t('彻底删除「{}」？', rows[0].name) : t('彻底删除选中的 {} 项{}？', rows.length, kind);
      const result = await prompt(label, [node('div', '', description)], label);
      if (!result) return;
    }
    busy = true;
    updateLocks();
    try {
      if (projects) {
        const ids = rows.map((row) => row.project.id);
        await change(restore ? 'restoreProjects' : 'purgeProjects', { ids }, restore ? t('项目已恢复') : t('项目已彻底删除'));
        return;
      }
      let completed = 0;
      for (const { project, record } of rows) {
        const payload = { id: project.id, record: record.id };
        if (restore) {
          if (await repo.resolveConflict('restoreAsset', payload)) completed++;
        } else {
          const result = await change('purgeAsset', payload);
          if (!result || result.warning) return;
          completed++;
        }
      }
      if (completed) notice(restore ? t('已恢复 {} 项', completed) : t('已彻底删除 {} 项', completed));
    } finally {
      busy = false;
      updateLocks();
    }
  }

  function init() {
    $('trash-sections').onclick = (event) => {
      const next = event.target.closest('[data-trash-section]')?.dataset.trashSection;
      if (!next || next === section) return;
      section = next;
      selected.clear();
      $('content').scrollTop = 0;
      render();
    };
    $('trash-tabs').onclick = (event) => {
      const next = event.target.closest('[data-trash-category]')?.dataset.trashCategory;
      if (!next || next === category) return;
      category = next;
      selected.clear();
      render();
    };
    $('trash-refresh').onclick = async () => {
      busy = true;
      updateLocks();
      try { data = await api.state(); }
      catch (error) { notice(error.message, true); }
      finally {
        busy = false;
        if (page === 'trash') render();
      }
    };
    $('trash-restore').onclick = () => operate(entries().filter((row) => selected.has(row.key)), true);
    $('trash-purge').onclick = () => operate(entries().filter((row) => selected.has(row.key)), false);
    $('trash-clear').onclick = () => operate(entries(), false, true);
  }

  return { init, render, updateLocks };
})();
