import {
  getGames, saveGames, addGames, normalize, normalizeUrl, isHttpUrl, loadStarter,
  getThumbTried, setThumbTried,
} from './lib/storage.js';
import { fetchMetadata } from './lib/metadata.js';
import { checkEmbeddable } from './lib/embed.js';
import { parseBulk, toClipboardText } from './lib/bulk.js';

const $ = (id) => document.getElementById(id);
const state = { games: [], query: '', chip: 'all', sort: 'title', editingId: null };

// ---------- helpers ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
const sameDay = (iso) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
const parseTags = (s) => s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
function hue(str) {
  let n = 0;
  for (const c of str) n = (n * 31 + c.charCodeAt(0)) % 360;
  return n;
}
function initials(title) {
  return title.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
}
let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}
async function persist() {
  await saveGames(state.games);
}

// ---------- filtering ----------
function allTags() {
  const counts = new Map();
  for (const g of state.games) for (const t of g.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
function visibleGames() {
  const q = state.query.trim().toLowerCase();
  let list = state.games.filter((g) => {
    if (q && !(`${g.title} ${g.description} ${g.tags.join(' ')}`.toLowerCase().includes(q))) return false;
    switch (state.chip) {
      case 'all': return true;
      case 'favorites': return g.favorite;
      case 'recent': return !!g.lastPlayedAt;
      case 'unplayed': return !g.lastPlayedAt;
      default: return g.tags.includes(state.chip);
    }
  });
  if (state.chip === 'recent') {
    list = list.sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt)).slice(0, 10);
    return list;
  }
  const sorters = {
    title: (a, b) => a.title.localeCompare(b.title),
    added: (a, b) => b.addedAt.localeCompare(a.addedAt),
    played: (a, b) => b.playCount - a.playCount || a.title.localeCompare(b.title),
  };
  return list.sort(sorters[state.sort]);
}

// ---------- rendering ----------
function renderChips() {
  const chips = [
    ['all', 'All'], ['favorites', 'Favorites'], ['recent', 'Recently played'], ['unplayed', 'Not played yet'],
    ...allTags().map((t) => [t, t]),
  ];
  const nav = $('chips');
  nav.replaceChildren(...chips.map(([id, label]) =>
    h('button', { class: 'chip', 'aria-pressed': String(state.chip === id), onclick: () => { state.chip = id; render(); } }, label)));
}

function cardFor(g) {
  const ph = h('div', { class: 'ph', style: `background:hsl(${hue(g.title)} 55% 38%)` }, initials(g.title));
  let media = ph;
  if (g.thumbnail) {
    media = h('img', {
      class: 'thumb', src: g.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
      onerror: (e) => e.target.replaceWith(ph),
    });
  }
  const tags = h('div', { class: 'tags' },
    g.tags.slice(0, 5).map((t) => h('span', { class: `tag${t === 'daily' ? ' daily' : ''}` }, t)),
    g.tags.includes('daily') && sameDay(g.lastPlayedAt) ? h('span', { class: 'tag done' }, '✓ played today') : null);

  const fav = h('button', {
    class: 'fav', 'aria-pressed': String(g.favorite), title: 'Favorite',
    onclick: (e) => { e.stopPropagation(); updateGame(g.id, { favorite: !g.favorite }); },
  }, g.favorite ? '★' : '☆');
  const more = h('button', {
    title: 'More', 'aria-haspopup': 'menu',
    onclick: (e) => { e.stopPropagation(); openMenu(card, g); },
  }, '⋯');

  const card = h('div', { class: 'card', role: 'button', tabindex: '0', 'data-id': g.id,
    onclick: () => launch(g),
    onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); launch(g); } },
  },
    media,
    h('div', { class: 'tools' }, fav, more),
    h('div', { class: 'body' }, h('h3', {}, g.title), g.description ? h('p', {}, g.description) : null, tags));
  return card;
}

function render() {
  renderChips();
  const list = visibleGames();
  $('grid').replaceChildren(...list.map(cardFor));
  $('count').textContent = `${list.length} of ${state.games.length} games`;
  $('empty').hidden = list.length > 0;
  $('tagList').replaceChildren(...allTags().map((t) => h('option', { value: t })));
}

// ---------- card menu ----------
function closeMenus() {
  document.querySelectorAll('.menu').forEach((m) => m.remove());
}
function openMenu(card, g) {
  const existing = card.querySelector('.menu');
  closeMenus();
  if (existing) return;
  const item = (label, fn) => h('button', { role: 'menuitem', onclick: (e) => { e.stopPropagation(); closeMenus(); fn(); } }, label);
  card.append(h('div', { class: 'menu', role: 'menu' },
    item('Edit', () => openEdit(g)),
    item(g.favorite ? 'Remove favorite' : 'Add favorite', () => updateGame(g.id, { favorite: !g.favorite })),
    item(g.launchMode === 'tab' ? 'Switch to embed mode' : 'Switch to tab mode',
      () => updateGame(g.id, { launchMode: g.launchMode === 'tab' ? 'embed' : 'tab' })),
    item('Copy link', async () => { await navigator.clipboard.writeText(g.url); toast('Link copied'); }),
    item('Delete', () => { if (confirm(`Delete "${g.title}"?`)) deleteGame(g.id); })));
}
document.addEventListener('click', closeMenus);

// ---------- mutations ----------
async function updateGame(id, patch) {
  state.games = state.games.map((g) => (g.id === id ? { ...g, ...patch } : g));
  await persist();
  render();
}
async function deleteGame(id) {
  state.games = state.games.filter((g) => g.id !== id);
  await persist();
  render();
  toast('Deleted');
}

// ---------- launching ----------
async function recordPlay(g) {
  state.games = state.games.map((x) => (x.id === g.id
    ? { ...x, lastPlayedAt: new Date().toISOString(), playCount: x.playCount + 1 } : x));
  await persist();
}
async function launch(g) {
  await recordPlay(g);
  if (g.launchMode === 'embed') {
    openOverlay(g);
  } else {
    await chrome.tabs.create({ url: g.url });
    render();
  }
}
async function openOverlay(g) {
  $('overlayTitle').textContent = g.title;
  $('overlayNote').textContent = 'Checking if this site allows embedding…';
  $('overlayFrame').removeAttribute('src');
  $('overlay').hidden = false;
  $('overlayTab').onclick = () => { chrome.tabs.create({ url: g.url }); closeOverlay(); };
  const check = await checkEmbeddable(g.url);
  if ($('overlay').hidden) return;
  if (!check.ok) {
    $('overlayNote').textContent = `${check.reason} Use "Open in tab" instead.`;
    return;
  }
  $('overlayNote').textContent = check.reason || 'If the page stays blank, use "Open in tab".';
  $('overlayFrame').src = g.url;
}
function closeOverlay() {
  $('overlay').hidden = true;
  $('overlayFrame').removeAttribute('src');
  render();
}
$('overlayClose').addEventListener('click', closeOverlay);

$('surprise').addEventListener('click', () => {
  const pool = state.games.filter((g) => !sameDay(g.lastPlayedAt));
  const list = pool.length ? pool : state.games;
  if (!list.length) return toast('No games yet');
  launch(list[Math.floor(Math.random() * list.length)]);
});

// ---------- add / edit dialog ----------
const editForm = $('editForm');
function openEdit(g = null) {
  state.editingId = g?.id || null;
  $('editTitle').textContent = g ? 'Edit game' : 'Add game';
  editForm.reset();
  $('editStatus').textContent = '';
  const f = editForm.elements;
  f.url.value = g?.url || '';
  f.title.value = g?.title || '';
  f.description.value = g?.description || '';
  f.thumbnail.value = g?.thumbnail || '';
  f.tags.value = g?.tags.join(', ') || '';
  f.launchMode.value = g?.launchMode || 'tab';
  $('editDlg').showModal();
  f.url.focus();
}
async function autofillFromUrl() {
  const f = editForm.elements;
  const url = f.url.value.trim();
  if (!isHttpUrl(url)) return;
  const dup = state.games.find((g) => g.id !== state.editingId && normalizeUrl(g.url) === normalizeUrl(url));
  $('editStatus').textContent = dup ? `Heads up: "${dup.title}" already uses this URL.` : 'Fetching page details…';
  const meta = await fetchMetadata(url);
  if (!dup) $('editStatus').textContent = meta ? '' : 'Could not read the page. Fill in the details yourself.';
  if (!meta) return;
  if (!f.title.value) f.title.value = meta.title;
  if (!f.description.value) f.description.value = meta.description;
  if (!f.thumbnail.value && meta.thumbnail) f.thumbnail.value = meta.thumbnail;
}
editForm.elements.url.addEventListener('change', autofillFromUrl);
editForm.elements.url.addEventListener('paste', () => setTimeout(autofillFromUrl, 0));
$('editCancel').addEventListener('click', () => $('editDlg').close());
editForm.addEventListener('submit', async () => {
  const f = editForm.elements;
  if (!isHttpUrl(f.url.value.trim())) return toast('URL must start with http:// or https://');
  const data = {
    url: f.url.value.trim(), title: f.title.value.trim(), description: f.description.value.trim(),
    thumbnail: f.thumbnail.value.trim() || null, tags: parseTags(f.tags.value), launchMode: f.launchMode.value,
  };
  if (state.editingId) {
    await updateGame(state.editingId, normalize({ ...state.games.find((g) => g.id === state.editingId), ...data }));
  } else {
    const { added } = await addGames([data]);
    state.games = await getGames();
    render();
    toast(added ? 'Game added' : 'Already in your library');
  }
});
$('add').addEventListener('click', () => openEdit());
$('emptyAdd').addEventListener('click', () => openEdit());
$('restore').addEventListener('click', async () => {
  const { added } = await addGames(await loadStarter());
  state.games = await getGames();
  render();
  toast(`Restored ${added} starter games`);
});

// ---------- paste games dialog ----------
let pasteRows = [];
function classify(row) {
  if (!isHttpUrl(row.url)) return 'invalid';
  const key = normalizeUrl(row.url);
  if (state.games.some((g) => normalizeUrl(g.url) === key)) return 'duplicate';
  if (pasteRows.some((r) => r !== row && r.status !== 'invalid' && r.key === key && pasteRows.indexOf(r) < pasteRows.indexOf(row))) return 'duplicate';
  return 'new';
}
function renderPaste() {
  const body = $('pasteTable').tBodies[0];
  body.replaceChildren(...pasteRows.map((r) => h('tr', {},
    h('td', {}, h('input', { type: 'checkbox', checked: r.checked && r.status === 'new', disabled: r.status !== 'new',
      onchange: (e) => { r.checked = e.target.checked; updatePasteSave(); } })),
    h('td', { title: r.title }, r.title || '…'),
    h('td', { title: r.url }, r.url || '—'),
    h('td', { class: r.status === 'new' ? 'new' : r.status === 'duplicate' ? 'dup' : 'bad' }, r.status))));
  updatePasteSave();
}
function updatePasteSave() {
  const n = pasteRows.filter((r) => r.checked && r.status === 'new').length;
  $('pasteSave').disabled = n === 0;
  $('pasteSave').textContent = n ? `Add ${n} game${n === 1 ? '' : 's'}` : 'Add games';
  const dups = pasteRows.filter((r) => r.status === 'duplicate').length;
  const bad = pasteRows.filter((r) => r.status === 'invalid').length;
  $('pasteStatus').textContent = pasteRows.length ? `${pasteRows.length} rows: ${dups} duplicate, ${bad} invalid.` : '';
}
let pasteTimer;
function reparse() {
  pasteRows = parseBulk($('pasteText').value).map((r) => ({ ...r, key: normalizeUrl(r.url), checked: true, title: r.title || '' }));
  pasteRows.forEach((r) => { r.status = classify(r); });
  renderPaste();
  fillMissingTitles(pasteRows);
}
async function fillMissingTitles(rows) {
  const queue = rows.filter((r) => r.status === 'new' && !r.title);
  const worker = async () => {
    while (queue.length) {
      const r = queue.shift();
      const meta = await fetchMetadata(r.url);
      if (rows !== pasteRows) return; // text changed; a newer parse owns the table
      r.title = meta?.title || new URL(r.url).hostname.replace(/^www\./, '');
      if (meta) { r.description = meta.description; r.thumbnail = meta.thumbnail; }
      renderPaste();
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
}
$('paste').addEventListener('click', () => {
  $('pasteText').value = '';
  $('pasteTags').value = '';
  pasteRows = [];
  renderPaste();
  $('pasteDlg').showModal();
  $('pasteText').focus();
});
$('pasteText').addEventListener('input', () => { clearTimeout(pasteTimer); pasteTimer = setTimeout(reparse, 250); });
$('pasteCancel').addEventListener('click', () => $('pasteDlg').close());
$('pasteForm').addEventListener('submit', async () => {
  const tags = parseTags($('pasteTags').value);
  const picked = pasteRows.filter((r) => r.checked && r.status === 'new').map((r) => ({
    title: r.title || new URL(r.url).hostname, url: r.url, description: r.description || '',
    thumbnail: r.thumbnail || null, tags: [...new Set([...(r.tags || []), ...tags])],
  }));
  const { added, skipped } = await addGames(picked);
  state.games = await getGames();
  render();
  toast(`Added ${added}${skipped ? `, skipped ${skipped}` : ''}`);
});

// ---------- copy library as text ----------
function addCopyButton() {
  const btn = h('button', { id: 'copy', title: 'Copy the games currently shown as "Title - URL" lines',
    onclick: async () => {
      await navigator.clipboard.writeText(toClipboardText(visibleGames()));
      toast('Copied list');
    } }, 'Copy list');
  $('paste').after(btn);
}

// ---------- thumbnails backfill (background, polite) ----------
async function backfillThumbnails() {
  const tried = await getThumbTried();
  const queue = state.games.filter((g) => !g.thumbnail && !tried.has(g.id));
  let dirty = 0;
  const worker = async () => {
    while (queue.length) {
      const g = queue.shift();
      const meta = await fetchMetadata(g.url);
      tried.add(g.id);
      const current = state.games.find((x) => x.id === g.id);
      if (current && meta?.thumbnail) {
        current.thumbnail = meta.thumbnail;
        dirty++;
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await setThumbTried(tried);
  if (dirty) {
    await persist();
    render();
  }
}

// ---------- boot ----------
$('search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === 'Escape' && !$('overlay').hidden) return closeOverlay();
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); $('search').focus(); }
  if (e.key === 'n') { e.preventDefault(); openEdit(); }
});

(async () => {
  addCopyButton();
  state.games = await getGames();
  render();
  backfillThumbnails();
})();
