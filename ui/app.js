/*! This bundle includes Motion, licensed under MIT. See the notice included in this report. */
import { animate } from 'motion/mini';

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
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const easing = [0.22, 1, 0.36, 1];
  const mobile = matchMedia('(max-width: 730px)');
  const mapSize = 8;
  let mapPage = 0;
  let progressAnimation;
  let lastProgress = 0;
  let repositionMap = () => {};
  let selected = report.rows.findIndex(row => row.status === 'edited');
  if (selected < 0 && report.rows.length) selected = 0;

  function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function enter(node, distance = 8, delay = 0) {
    if (!reduced.matches) animate(node, { opacity: [0, 1], transform: [`translateY(${distance}px)`, 'translateY(0)'] }, { duration: .29, ease: easing, delay });
  }

  function svg(tag, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }

  function drawMap(play = false) {
    const map = get('patch-map');
    const count = report.rows.length;
    const start = mapPage * mapSize;
    const slice = report.rows.slice(start, start + mapSize);
    const ends = {old: new Map(), new: new Map()};
    const paths = svg('svg', {class: 'map-svg', 'aria-hidden': 'true'});
    map.replaceChildren(paths);
    for (const [side, label] of [['old', 'PREVIOUS'], ['new', 'PROPOSED']]) {
      const line = make('div', 'map-row');
      const nodes = make('div', 'map-nodes');
      nodes.style.setProperty('--map-columns', slice.length || 1);
      const ordered = slice.map((row, offset) => ({row, index: start + offset}))
        .sort((a, b) => (a.row[side]?.position ?? Infinity) - (b.row[side]?.position ?? Infinity));
      ordered.forEach(({row, index}) => {
        if (!row[side]) { nodes.append(make('span')); return; }
        const button = make('button', `map-node ${row.status}`, row[side].position);
        button.type = 'button';
        button.title = `${label.toLowerCase()} #${row[side].position}: ${row.subject}`;
        button.setAttribute('aria-label', button.title);
        button.setAttribute('aria-pressed', String(index === selected));
        button.addEventListener('click', () => {
          selected = index;
          search = '';
          get('search').value = '';
          setFilter('all', index);
          get('detail').focus({preventScroll: true});
          get('detail').scrollIntoView({block: 'nearest', behavior: reduced.matches ? 'instant' : 'smooth'});
        });
        nodes.append(button);
        ends[side].set(index, button);
      });
      line.append(make('span', 'map-label', label), nodes);
      map.append(line);
    }
    const links = [];
    for (const [index, top] of ends.old) {
      const bottom = ends.new.get(index);
      if (!bottom) continue;
      const path = svg('path', {class: `map-line${selected === index ? ' selected' : ''}`, pathLength: '1'});
      paths.append(path);
      links.push({path, top, bottom});
      if (play && !reduced.matches && selected === index) {
        animate(path, {strokeDasharray: ['0 1', '1 0']}, {duration: .45, ease: easing});
      }
    }
    repositionMap = () => {
      // Offset coordinates stay stable while the card is animating into view.
      for (const {path, top, bottom} of links) {
        const x1 = top.offsetLeft + top.offsetWidth / 2, x2 = bottom.offsetLeft + bottom.offsetWidth / 2;
        const y1 = top.offsetTop + top.offsetHeight, y2 = bottom.offsetTop;
        path.setAttribute('d', `M ${x1} ${y1} C ${x1} ${(y1+y2)/2} ${x2} ${(y1+y2)/2} ${x2} ${y2}`);
      }
    };
    repositionMap();
    get('map-count').textContent = count ? `${start + 1}–${start + slice.length} / ${count}` : '0 patches';
    get('map-caption').textContent = selected >= start && selected < start + slice.length
      ? report.rows[selected].subject : count ? 'Choose a commit to jump to its patch.' : 'There are no patches in these ranges.';
    get('map-toggle').hidden = count <= mapSize;
    get('map-toggle').textContent = start + mapSize < count ? 'Next patches →' : 'Back to first →';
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
    const fraction = reviewed.size / (report.rows.length || 1);
    if (fraction !== lastProgress) {
      const fill = get('progress-fill');
      const from = `scaleX(${lastProgress})`, to = `scaleX(${fraction})`;
      progressAnimation?.stop();
      fill.style.transform = to;
      if (!reduced.matches) progressAnimation = animate(fill, {transform: [from, to]}, {duration: .34, ease: easing});
      lastProgress = fraction;
    }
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
        if (mobile.matches) {
          get('detail').focus({preventScroll: true});
          get('detail').scrollIntoView({block: 'nearest', behavior: reduced.matches ? 'instant' : 'smooth'});
        }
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
    if (selected >= 0) mapPage = Math.floor(selected / mapSize);
    drawMap(true);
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
    enter(delta, 6);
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
  function setFilter(key, index) {
    filter = key;
    for (const item of document.querySelectorAll('[data-filter]')) {
      item.setAttribute('aria-pressed', String(item.dataset.filter === filter));
    }
    drawList(index);
    drawDetail();
    enter(get('patches'), 5);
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
  get('map-toggle').addEventListener('click', () => {
    mapPage = (mapPage + 1) % Math.ceil(report.rows.length / mapSize);
    drawMap(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName) || event.target.isContentEditable) return;
    event.preventDefault();
    get('search').focus();
  });
  window.addEventListener('resize', () => repositionMap());
  document.querySelector('.map-card').hidden = false;
  get('workbench').hidden = false;
  drawList();
  drawDetail();
  enter(document.querySelector('.hero-copy'), 12);
  enter(document.querySelector('.map-card'), 12, .06);
})();
