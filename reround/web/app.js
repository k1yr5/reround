(() => {
  'use strict';
  const get = id => document.getElementById(id);
  const report = JSON.parse(get('review-data').textContent);
  const states = {
    same: { label: 'Same', symbol: '=' }, edited: { label: 'Edited', symbol: '≈' },
    removed: { label: 'Removed', symbol: '−' }, added: { label: 'Added', symbol: '+' },
  };
  const reviewed = new Set();
  let filter = 'all';
  let search = '';
  let selected = report.rows.findIndex(row => row.status === 'edited');
  if (selected < 0 && report.rows.length) selected = 0;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function id(patch) {
    return patch ? `#${patch.position} / ${patch.sha}` : '—';
  }

  function visibleRows() {
    return report.rows.map((row, index) => ({row, index})).filter(({row, index}) =>
      (filter === 'all' || filter === row.status || (filter === 'todo' && !reviewed.has(index))) &&
      (!search || `${row.subject} ${row.old?.sha ?? ''} ${row.new?.sha ?? ''}`.toLowerCase().includes(search)));
  }

  function drawList(focusIndex) {
    const visible = visibleRows();
    if (!visible.some(({index}) => index === selected)) selected = visible[0]?.index ?? -1;
    get('count').textContent = `${visible.length}/${report.rows.length} · ${reviewed.size} done`;
    get('progress-label').textContent = `${reviewed.size} / ${report.rows.length}`;
    get('review-progress').max = report.rows.length || 1;
    get('review-progress').value = reviewed.size;
    const entries = visible.map(({row, index}) => {
      const li = make('li');
      const button = make('button', 'patch');
      button.type = 'button';
      if (index === selected) button.setAttribute('aria-current', 'true');
      const icon = make('span', `icon ${row.status}`, reviewed.has(index) ? '✓' : states[row.status].symbol);
      icon.setAttribute('aria-hidden', 'true');
      const label = make('span');
      label.append(make('span', 'patch-title', row.subject),
                   make('span', 'patch-meta', `${states[row.status].label} · ${row.old?.position ?? '–'} → ${row.new?.position ?? '–'}${reviewed.has(index) ? ' · Reviewed' : ''}`));
      button.append(icon, label);
      button.addEventListener('click', () => {
        selected = index;
        drawList(index);
        drawDetail();
      });
      button.addEventListener('keydown', event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const offset = event.key === 'ArrowUp' ? -1 : 1;
        const next = visible[visible.findIndex(entry => entry.index === index) + offset];
        if (!next) return;
        selected = next.index;
        drawList(selected);
        drawDetail();
      });
      li.append(button);
      return {li, button, index};
    });
    get('patches').replaceChildren(...entries.map(({li}) => li));
    entries.find(({index}) => index === focusIndex)?.button.focus();
  }

  function pair(left, right, changed = false) {
    const line = make('div', 'grid');
    for (const [value, side] of [[left, 'before'], [right, 'after']]) {
      const cell = make('code', `line${value === undefined ? ' missing' : changed ? ` ${side}` : ''}`, value ?? ' ');
      line.append(cell);
    }
    return line;
  }

  function drawDelta(row) {
    const panel = make('div', 'delta');
    const header = make('div', 'grid');
    header.append(make('div', 'side', `BEFORE · ${id(row.old)}`), make('div', 'side', `AFTER · ${id(row.new)}`));
    panel.append(header);
    let removed = [];
    let added = [];
    const flush = () => {
      for (let i = 0; i < Math.max(removed.length, added.length); i++) {
        panel.append(pair(removed[i], added[i], true));
      }
      removed = [];
      added = [];
    };
    const limit = 2000;
    for (const line of row.delta.slice(0, limit)) {
      // The first marker belongs to the interdiff. The second is part of the patch.
      if (line.startsWith('-')) removed.push(line.slice(1));
      else if (line.startsWith('+')) added.push(line.slice(1));
      else {
        flush();
        if (line.startsWith('@@')) panel.append(make('div', 'file-title', line));
        else panel.append(pair(line.slice(1), line.slice(1)));
      }
    }
    flush();
    if (row.delta.length > limit) {
      const full = make('details', 'full-patch');
      full.append(make('summary', '', `Side-by-side shows ${limit} lines. Open the full raw interdiff.`),
                  make('pre', '', row.delta.join('\n')));
      panel.append(full);
    }
    return panel;
  }

  function drawDetail() {
    const target = get('detail');
    const row = report.rows[selected];
    if (!row) {
      target.replaceChildren(make('p', 'notice', report.rows.length ? 'No patches match this filter.' : 'Neither range contains a non-merge commit.'));
      return;
    }
    const head = make('header', 'detail-head');
    const title = make('div');
    title.append(make('span', 'badge', states[row.status].label), make('h3', '', row.subject));
    const label = make('label', 'review-box');
    const review = make('input');
    review.type = 'checkbox';
    review.checked = reviewed.has(selected);
    review.addEventListener('change', () => {
      if (review.checked) reviewed.add(selected);
      else reviewed.delete(selected);
      drawList();
      if (filter === 'todo') {
        drawDetail();
        (get('detail').querySelector('input') || get('filters').querySelector('[aria-pressed="true"]')).focus();
      }
    });
    label.append(review, ' Mark reviewed');
    head.append(title, label);
    const delta = drawDelta(row);
    if (!row.delta.length) {
      const notes = {
        same: 'Git matched the same patch in both ranges. A new commit ID alone does not indicate an edit.',
        edited: 'Git marked this patch edited but did not emit any interdiff lines.',
        removed: 'Git found this patch only in the previous range. It may have been dropped, folded, or substantially rewritten.',
        added: 'Git found this patch only in the proposed range.',
      };
      delta.append(make('p', 'notice', notes[row.status]));
    }
    if (row.patch) {
      const full = make('details', 'full-patch');
      full.append(make('summary', '', 'Show commit patch'), make('pre', '', row.patch));
      delta.append(full);
    }
    target.replaceChildren(head, delta);
  }

  function downloadSummary() {
    const plain = value => value.replace(/\s+/g, ' ').replace(/[\\`*_[\]<>#!|&~]/g, '\\$&');
    const lines = ['# ' + plain(report.title), '',
      `Previous: ${plain(report.old.label)} · Proposed: ${plain(report.new.label)}`, '',
      ...report.rows.map((row, index) => `- [${reviewed.has(index) ? 'x' : ' '}] **${states[row.status].label}** · ${plain(row.subject)} · ${row.old?.sha ?? '–'} → ${row.new?.sha ?? '–'}`), ''];
    const url = URL.createObjectURL(new Blob([lines.join('\n')], {type: 'text/markdown;charset=utf-8'}));
    const link = make('a');
    link.href = url;
    link.download = 'reround-review.md';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  get('review-title').textContent = report.title;
  get('git-version').textContent = report.git;
  for (const side of ['old', 'new']) {
    get(side).textContent = report[side].label;
    get(side).title = report[side].range;
  }
  function setFilter(key) {
    filter = key;
    for (const item of document.querySelectorAll('[data-filter]')) {
      item.setAttribute('aria-pressed', String(item.dataset.filter === filter));
    }
    drawList();
    drawDetail();
  }
  const filters = [['all', 'All patches'], ['todo', 'Unreviewed']];
  for (const [key, label] of filters) {
    const button = make('button', 'filter', label);
    button.type = 'button';
    button.dataset.filter = key;
    button.setAttribute('aria-pressed', String(key === filter));
    button.addEventListener('click', () => setFilter(key));
    get('filters').append(button);
  }
  for (const key of ['edited', 'added', 'removed', 'same']) {
    const button = make('button', 'stat');
    button.type = 'button';
    button.dataset.filter = key;
    button.setAttribute('aria-pressed', 'false');
    button.append(make('span', `icon ${key}`, states[key].symbol),
      make('strong', '', report.rows.filter(row => row.status === key).length),
      make('span', 'stat-label', states[key].label));
    button.addEventListener('click', () => setFilter(filter === key ? 'all' : key));
    get('cards').append(button);
  }
  get('search').addEventListener('input', event => {
    search = event.target.value.trim().toLowerCase();
    drawList();
    drawDetail();
  });
  get('download').addEventListener('click', downloadSummary);
  drawList();
  drawDetail();
  get('workbench').hidden = false;
})();
