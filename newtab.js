import {
  ensureReady, getGames, addGames, updateGame, deleteGame, restoreGame, normalizeUrl, isHttpUrl,
  loadStarter, getSettings, setSettings, getUi, setUi, getThumbChecked, setThumbChecked,
  getLinkHealth, getBackupPayload, mutate, subscribe,
} from './lib/storage.js';
import { dayKey, isDaily, isDone, isNew, toggleDoneDays, gameStreak, overallStreak } from './lib/daily.js';
import { fetchMetadata } from './lib/metadata.js';
import { requestSites, requestAllSites, hasAllSites } from './lib/permissions.js';
import { parseBulk, toClipboardText } from './lib/bulk.js';
import { writeSyncBackup } from './lib/backup.js';

const $ = (id) => document.getElementById(id);
const CHIP_LIMIT = 8;
const MAX_PASTE_ROWS = 300;
const FETCH_WORKERS = 4;
const RETRY_FAILED_MS = 7 * 86_400_000;
const RETRY_NO_IMAGE_MS = 30 * 86_400_000;
const EMOJI = {
  trivia: '🧠', geography: '🌍', history: '🏛️', music: '🎵', movies: '🎬', sports: '⚽', words: '🔤',
  logic: '🧩', 'video games': '🎮', colors: '🎨', nature: '🌿', food: '🍜', estimation: '📏',
  transport: '🚇', art: '🖼️', science: '🔬', opinion: '💬', visual: '👁️',
};
const HIDDEN_TAGS = new Set(['daily']);

const state = {
  games: [], query: '', view: 'today', chip: 'all', sort: 'title',
  settings: {}, health: {}, chipsOpen: false,
};
const cardCache = new Map(); // game id -> { sig, el }

// ---------- helpers ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}
function hash(str) {
  let n = 2166136261;
  for (const c of str) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}
function label(title) {
  const words = title.split(/\s+/).filter((w) => w && !/^(the|a|an|of|nyt|daily)$/i.test(w));
  const list = words.length ? words : title.split(/\s+/);
  if (list.length === 1) return list[0].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
  return list.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}
const parseTags = (s) => s.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
const shownTags = (g) => g.tags.filter((t) => !HIDDEN_TAGS.has(t));

let toastTimer;
function toast(msg, action) {
  const t = $('toast');
  $('toastText').textContent = msg;
  const btn = $('toastAction');
  btn.hidden = !action;
  btn.onclick = null;
  if (action) {
    btn.textContent = action.label;
    btn.onclick = () => { t.classList.remove('show'); action.run(); };
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 8000 : 2500);
}

// ---------- filtering ----------
function allTags() {
  const counts = new Map();
  for (const g of state.games) for (const t of shownTags(g)) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}
function matchesQuery(g, q) {
  return !q || `${g.title} ${g.description} ${g.tags.join(' ')}`.toLowerCase().includes(q);
}
function todayGames() {
  const q = state.query.trim().toLowerCase();
  return state.games
    .filter((g) => (q ? matchesQuery(g, q) : g.favorite))
    .sort((a, b) => Number(isDaily(b) && !isDone(b)) - Number(isDaily(a) && !isDone(a)) || a.title.localeCompare(b.title));
}
function libraryGames() {
  const q = state.query.trim().toLowerCase();
  const list = state.games.filter((g) => {
    if (!matchesQuery(g, q)) return false;
    switch (state.chip) {
      case 'all': return true;
      case 'favorites': return g.favorite;
      case 'recent': return !!g.lastPlayedAt;
      case 'unplayed': return !g.lastPlayedAt;
      case 'new': return isNew(g);
      case 'broken': return state.health[g.id] === 'broken';
      default: return g.tags.includes(state.chip);
    }
  });
  if (state.chip === 'recent') return list.sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt)).slice(0, 10);
  const sorters = {
    title: (a, b) => a.title.localeCompare(b.title),
    added: (a, b) => b.addedAt.localeCompare(a.addedAt),
    played: (a, b) => b.playCount - a.playCount || a.title.localeCompare(b.title),
  };
  return list.sort(sorters[state.sort] || sorters.title);
}
const visibleGames = () => (state.view === 'today' ? todayGames() : libraryGames());

// ---------- cards ----------
function placeholder(g) {
  const n = hash(g.title);
  const h1 = n % 360;
  const h2 = (h1 + 50 + (n >>> 9) % 120) % 360;
  const tag = g.tags.find((t) => EMOJI[t]);
  return h('div', { class: `ph pat${(n >>> 5) % 4}`, style: `--h1:${h1};--h2:${h2}` },
    label(g.title), tag ? h('span', { class: 'emoji', 'aria-hidden': 'true' }, EMOJI[tag]) : null);
}
function media(g) {
  const ph = placeholder(g);
  if (!g.thumbnail || !state.settings.previewImages) return h('div', { class: 'media' }, ph);
  return h('div', { class: 'media' }, h('img', {
    src: g.thumbnail, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer',
    onerror: (e) => e.target.replaceWith(ph),
  }));
}
function cardSignature(g) {
  return JSON.stringify([g, dayKey(g), state.settings.previewImages, state.health[g.id], isNew(g)]);
}
function buildCard(g) {
  const done = isDaily(g) && isDone(g);
  const run = gameStreak(g);
  const tags = h('div', { class: 'tags' },
    run >= 2 ? h('span', { class: 'tag streak' }, `🔥 ${run} days`) : null,
    isNew(g) ? h('span', { class: 'tag new' }, 'new') : null,
    state.health[g.id] === 'broken' ? h('span', { class: 'tag warn', title: 'The last link check could not reach this site' }, 'link may be down') : null,
    shownTags(g).slice(0, 4).map((t) => h('span', { class: 'tag' }, t)));

  const open = () => recordOpen(g.id);
  const card = h('article', { class: `card${done ? ' done' : ''}`, 'data-id': g.id },
    media(g),
    h('div', { class: 'tools' },
      h('button', {
        class: 'fav', 'data-act': 'fav', 'aria-pressed': String(g.favorite),
        'aria-label': `Keep ${g.title} in Today`, title: g.favorite ? 'Remove from Today' : 'Add to Today',
        onclick: () => updateGame(g.id, (cur) => ({ favorite: !cur.favorite })),
      }, g.favorite ? '★' : '☆'),
      h('button', {
        'data-act': 'more', 'aria-label': `More for ${g.title}`, 'aria-haspopup': 'menu', 'aria-expanded': 'false',
        onclick: (e) => { e.stopPropagation(); toggleMenu(e.currentTarget, g); },
      }, '⋯')),
    h('div', { class: 'body' },
      h('h3', {}, h('a', {
        class: 'title', 'data-act': 'open', href: g.url, target: '_blank', rel: 'noopener noreferrer',
        onclick: open, onauxclick: (e) => { if (e.button === 1) open(); },
      }, g.title)),
      g.description ? h('p', {}, g.description) : null,
      tags),
    isDaily(g) ? h('button', {
      class: 'donebtn', 'data-act': 'done', 'aria-pressed': String(done),
      onclick: () => updateGame(g.id, (cur) => ({ doneDays: toggleDoneDays(cur) })),
    }, done ? '✓ Done today' : 'Mark done') : null);
  return card;
}

// Reuses unchanged cards and moves as little as possible, so images don't reload and focus stays.
function renderGrid(list) {
  const grid = $('grid');
  const active = document.activeElement;
  const focusCard = active?.closest?.('.card')?.dataset.id;
  const focusAct = active?.dataset?.act;
  const focusIndex = focusCard ? [...grid.children].findIndex((c) => c.dataset.id === focusCard) : -1;

  const wanted = list.map((g) => {
    const sig = cardSignature(g);
    let entry = cardCache.get(g.id);
    if (!entry || entry.sig !== sig) {
      entry = { sig, el: buildCard(g) };
      cardCache.set(g.id, entry);
    }
    return entry.el;
  });
  const keep = new Set(wanted);
  for (const child of [...grid.children]) if (!keep.has(child)) child.remove();
  wanted.forEach((el, i) => {
    if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null);
  });

  if (focusCard && focusAct && !grid.contains(active)) {
    const same = grid.querySelector(`[data-id="${CSS.escape(focusCard)}"] [data-act="${focusAct}"]`);
    if (same) same.focus();
    else if (wanted.length) {
      // The card left this view (e.g. unstarred in Today): land on its neighbour, not on <body>.
      wanted[Math.min(Math.max(focusIndex, 0), wanted.length - 1)].querySelector('[data-act="open"]')?.focus();
    } else {
      $('search').focus();
    }
  }
  grid.removeAttribute('aria-busy');
}

function renderChips() {
  const nav = $('chips');
  if (state.view !== 'library') return nav.replaceChildren();
  const fixed = [['all', 'All'], ['favorites', 'In Today'], ['recent', 'Recently opened'], ['unplayed', 'Never opened']];
  if (state.games.some((g) => isNew(g))) fixed.push(['new', 'New']);
  if (state.games.some((g) => state.health[g.id] === 'broken')) fixed.push(['broken', 'Link may be down']);
  const tags = allTags();
  const shown = state.chipsOpen ? tags : tags.slice(0, CHIP_LIMIT);
  if (state.chip !== 'all' && tags.includes(state.chip) && !shown.includes(state.chip)) shown.push(state.chip);
  const chip = (id, text) => h('button', {
    class: 'chip', 'aria-pressed': String(state.chip === id),
    onclick: () => { state.chip = id; setUi({ chip: id }); render(); },
  }, text);
  nav.replaceChildren(
    ...fixed.map(([id, text]) => chip(id, text)),
    ...shown.map((t) => chip(t, t)),
    tags.length > CHIP_LIMIT ? h('button', {
      class: 'chip', 'aria-expanded': String(state.chipsOpen),
      onclick: () => { state.chipsOpen = !state.chipsOpen; renderChips(); },
    }, state.chipsOpen ? 'Fewer' : `${tags.length - CHIP_LIMIT} more`) : null);
}

function renderSummary() {
  const box = $('summary');
  const dailies = state.games.filter((g) => g.favorite && isDaily(g));
  box.hidden = state.view !== 'today' || !dailies.length || !!state.query;
  if (box.hidden) return;
  const done = dailies.filter((g) => isDone(g)).length;
  const run = overallStreak(state.games);
  box.replaceChildren(
    h('strong', {}, done === dailies.length ? 'All done for today' : `${done} of ${dailies.length} done today`),
    h('div', { class: 'progress', role: 'img', 'aria-label': `${done} of ${dailies.length} done` },
      h('span', { style: `width:${Math.round((done / dailies.length) * 100)}%` })),
    run ? h('span', {}, `🔥 ${run}-day streak`) : null);
}

function renderEmpty(list) {
  const box = $('empty');
  box.hidden = list.length > 0;
  if (box.hidden) return;
  const q = state.query.trim();
  const button = (text, onclick, primary) => h('button', { class: primary ? 'primary' : null, onclick }, text);
  if (!state.games.length) {
    box.replaceChildren(h('p', {}, 'Your library is empty.'),
      button('Add your first game', () => openEdit(), true), button('Restore starter games', restoreStarters));
  } else if (q) {
    box.replaceChildren(h('p', {}, `No games match “${q}”.`),
      button('Clear search', clearFilters, true), button(`Search the web for “${q}”`, () => webSearch(q)));
  } else if (state.view === 'today') {
    box.replaceChildren(h('p', {}, 'Nothing in Today yet. Star the games you play every day and they land here.'),
      button('Browse the library', () => setView('library'), true));
  } else {
    box.replaceChildren(h('p', {}, 'No games match this filter.'), button('Show all games', clearFilters, true));
  }
}

function render() {
  $('viewToday').setAttribute('aria-pressed', String(state.view === 'today'));
  $('viewLibrary').setAttribute('aria-pressed', String(state.view === 'library'));
  $('sort').hidden = state.view !== 'library';
  $('sort').disabled = state.chip === 'recent';
  renderChips();
  renderSummary();
  const list = visibleGames();
  renderGrid(list);
  $('count').textContent = state.view === 'library' || state.query ? `${list.length} of ${state.games.length} games` : '';
  renderEmpty(list);
  $('tagList').replaceChildren(...allTags().map((t) => h('option', { value: t })));
  $('notice').hidden = state.settings.previewImages !== null;
}

function setView(view) {
  state.view = view;
  setUi({ view });
  render();
}
function clearFilters() {
  state.query = '';
  state.chip = 'all';
  $('search').value = '';
  setUi({ chip: 'all' });
  render();
  $('search').focus();
}
function webSearch(text) {
  chrome.search.query({ text, disposition: 'CURRENT_TAB' });
}

// ---------- card menu ----------
let openMenuEl = null;
function closeMenu(returnFocus) {
  if (!openMenuEl) return;
  const { menu, trigger, card } = openMenuEl;
  menu.remove();
  card.classList.remove('menu-open');
  trigger.setAttribute('aria-expanded', 'false');
  openMenuEl = null;
  if (returnFocus) trigger.focus();
}
function toggleMenu(trigger, g) {
  const wasOpen = openMenuEl?.trigger === trigger;
  closeMenu(false);
  if (wasOpen) return trigger.focus();
  const item = (text, fn) => h('button', {
    role: 'menuitem', tabindex: '-1', onclick: (e) => { e.stopPropagation(); closeMenu(true); fn(); },
  }, text);
  const menu = h('div', { class: 'menu', role: 'menu', 'aria-label': `Actions for ${g.title}` },
    item('Edit', () => openEdit(g.id)),
    item(g.favorite ? 'Remove from Today' : 'Add to Today', () => updateGame(g.id, (cur) => ({ favorite: !cur.favorite }))),
    item('Copy link', async () => { await navigator.clipboard.writeText(g.url); toast('Link copied'); }),
    item('Delete', () => removeGame(g.id)));
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.children];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    if (e.key === 'Tab') closeMenu(false);
  });
  const card = trigger.closest('.card');
  card.classList.add('menu-open');
  card.append(menu);
  trigger.setAttribute('aria-expanded', 'true');
  openMenuEl = { menu, trigger, card };
  menu.firstChild.focus();
}
document.addEventListener('click', () => closeMenu(false));

// ---------- actions ----------
async function removeGame(id) {
  const game = await deleteGame(id);
  if (game) toast(`Deleted ${game.title}`, { label: 'Undo', run: () => restoreGame(game) });
}
function recordOpen(id) {
  updateGame(id, (cur) => ({ lastPlayedAt: new Date().toISOString(), playCount: cur.playCount + 1 }));
}
function surprise() {
  const startedToday = (g) => g.lastPlayedAt && dayKey(g, new Date(g.lastPlayedAt)) === dayKey(g);
  const list = visibleGames().length ? visibleGames() : state.games;
  const pool = list.filter((g) => !isDone(g) && !startedToday(g));
  const from = pool.length ? pool : list;
  if (!from.length) return toast('No games yet');
  const g = from[Math.floor(Math.random() * from.length)];
  chrome.tabs.create({ url: g.url });
  recordOpen(g.id);
}
async function restoreStarters() {
  const { added } = await addGames(await loadStarter());
  toast(`Restored ${added} starter games`);
}

// ---------- add / edit dialog ----------
const editForm = $('editForm');
const edit = { id: null, token: 0 };
function editStatus(text, isError) {
  $('editStatus').textContent = text;
  $('editStatus').classList.toggle('error', !!isError);
}
function openEdit(id = null) {
  const g = state.games.find((x) => x.id === id);
  edit.id = g?.id || null;
  edit.token++;
  $('editTitle').textContent = g ? 'Edit game' : 'Add game';
  editForm.reset();
  editStatus('');
  const f = editForm.elements;
  f.url.value = g?.url || '';
  f.title.value = g?.title || '';
  f.description.value = g?.description || '';
  f.thumbnail.value = g?.thumbnail || '';
  f.tags.value = g ? shownTags(g).join(', ') : '';
  f.daily.checked = g ? isDaily(g) : true;
  f.resetZone.value = g?.resetZone || 'local';
  $('editDlg').showModal();
  f.url.focus();
}
function duplicateOf(url) {
  return state.games.find((g) => g.id !== edit.id && normalizeUrl(g.url) === normalizeUrl(url));
}
$('fetchDetails').addEventListener('click', async () => {
  const f = editForm.elements;
  const url = f.url.value.trim();
  if (!isHttpUrl(url)) return editStatus('Enter a URL starting with http:// or https:// first.', true);
  const allowed = requestSites([url]);
  const token = ++edit.token;
  editStatus('Fetching page details…');
  if (!(await allowed)) return editStatus('Site access was declined. Fill in the details yourself.');
  const meta = await fetchMetadata(url);
  if (token !== edit.token) return; // the user fetched again or closed the dialog
  if (!meta.ok) return editStatus('Could not read that page. Fill in the details yourself.');
  f.title.value = f.title.value || meta.title;
  f.description.value = f.description.value || meta.description;
  f.thumbnail.value = f.thumbnail.value || meta.thumbnail || '';
  editStatus('');
});
$('editCancel').addEventListener('click', () => $('editDlg').close());
$('editDlg').addEventListener('close', () => { edit.token++; });
editForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = editForm.elements;
  const url = f.url.value.trim();
  const title = f.title.value.trim();
  const thumbnail = f.thumbnail.value.trim();
  if (!isHttpUrl(url)) { f.url.focus(); return editStatus('The URL must start with http:// or https://.', true); }
  if (!title) { f.title.focus(); return editStatus('Give the game a title.', true); }
  if (thumbnail && !isHttpUrl(thumbnail)) { f.thumbnail.focus(); return editStatus('The image URL must start with http:// or https://.', true); }
  const dup = duplicateOf(url);
  if (dup) { f.url.focus(); return editStatus(`“${dup.title}” already uses this URL.`, true); }
  const tags = [...parseTags(f.tags.value).filter((t) => t !== 'daily'), ...(f.daily.checked ? ['daily'] : [])];
  const data = { url, title, description: f.description.value.trim(), thumbnail: thumbnail || null, tags, resetZone: f.resetZone.value };
  try {
    if (edit.id) {
      await updateGame(edit.id, data);
      toast('Saved');
    } else {
      await addGames([data]);
      toast('Game added');
    }
    $('editDlg').close();
  } catch (err) {
    console.error(err);
    editStatus('Could not save. Try again.', true);
  }
});
$('add').addEventListener('click', () => openEdit());

// ---------- paste games dialog ----------
const paste = { rows: [], memo: new Map(), abort: null, timer: null };
function pasteStatusOf(row, earlier) {
  if (!isHttpUrl(row.url)) return 'invalid';
  const key = normalizeUrl(row.url);
  if (earlier.has(key) || state.games.some((g) => normalizeUrl(g.url) === key)) return 'duplicate';
  earlier.add(key);
  return 'new';
}
function pasteFallbackTitle(row) {
  return row.title || new URL(row.url).hostname.replace(/^www\./, '');
}
function updatePasteControls() {
  const picked = paste.rows.filter((r) => r.checked && r.status === 'new');
  const missing = paste.rows.filter((r) => r.status === 'new' && !r.title);
  const n = picked.length;
  $('pasteSave').disabled = n === 0;
  $('pasteSave').textContent = n ? `Add ${n} game${n === 1 ? '' : 's'}` : 'Add games';
  $('pasteFetch').hidden = missing.length === 0;
  $('pasteFetch').textContent = `Fetch ${missing.length} missing title${missing.length === 1 ? '' : 's'}`;
  if (paste.fetching) return;
  const dups = paste.rows.filter((r) => r.status === 'duplicate').length;
  const bad = paste.rows.filter((r) => r.status === 'invalid').length;
  const capped = paste.capped ? ` Only the first ${MAX_PASTE_ROWS} rows are shown.` : '';
  $('pasteStatus').textContent = paste.rows.length ? `${paste.rows.length} rows: ${dups} duplicate, ${bad} invalid.${capped}` : '';
}
function renderPasteRows() {
  $('pasteTable').tBodies[0].replaceChildren(...paste.rows.map((r) => {
    r.titleInput = h('input', {
      type: 'text', value: r.title, disabled: r.status !== 'new', 'aria-label': `Title for ${r.url || 'this row'}`,
      placeholder: r.status === 'new' ? new URL(r.url).hostname : '',
      oninput: (e) => { r.title = e.target.value; paste.memo.set(r.url, { ...paste.memo.get(r.url), title: r.title }); updatePasteControls(); },
    });
    const tick = h('input', {
      type: 'checkbox', disabled: r.status !== 'new', 'aria-label': `Add ${r.title || r.url}`,
      onchange: (e) => { r.checked = e.target.checked; paste.memo.set(r.url, { ...paste.memo.get(r.url), unticked: !r.checked }); updatePasteControls(); },
    });
    tick.checked = r.checked && r.status === 'new';
    return h('tr', {},
      h('td', {}, tick), h('td', {}, r.titleInput), h('td', { title: r.url }, r.url || '—'),
      h('td', { class: r.status === 'new' ? 'new' : r.status === 'duplicate' ? 'dup' : 'bad' }, r.status));
  }));
  updatePasteControls();
}
function stopPasteFetch() {
  paste.abort?.abort();
  paste.abort = null;
  paste.fetching = false;
  $('pasteFetch').disabled = false;
}
function reparse() {
  stopPasteFetch();
  const parsed = parseBulk($('pasteText').value);
  paste.capped = parsed.length > MAX_PASTE_ROWS;
  const earlier = new Set();
  paste.rows = parsed.slice(0, MAX_PASTE_ROWS).map((r) => {
    const memo = paste.memo.get(r.url) || {};
    const row = { ...r, ...memo, title: memo.title ?? r.title, checked: !memo.unticked };
    row.status = pasteStatusOf(row, earlier);
    return row;
  });
  renderPasteRows();
}
$('pasteFetch').addEventListener('click', async () => {
  const rows = paste.rows.filter((r) => r.status === 'new' && !r.title);
  const allowed = requestSites(rows.map((r) => r.url));
  stopPasteFetch();
  const controller = new AbortController();
  paste.abort = controller;
  paste.fetching = true;
  $('pasteFetch').disabled = true;
  if (!(await allowed)) {
    stopPasteFetch();
    updatePasteControls();
    return $('pasteStatus').textContent = 'Site access was declined. Rows keep their site name as the title.';
  }
  const queue = [...rows];
  let finished = 0;
  const worker = async () => {
    while (queue.length && !controller.signal.aborted) {
      const r = queue.shift();
      const meta = await fetchMetadata(r.url, { signal: controller.signal });
      if (controller.signal.aborted) return;
      finished++;
      $('pasteStatus').textContent = `Fetched ${finished} of ${rows.length}…`;
      if (!meta.ok) continue;
      Object.assign(r, { title: r.title || meta.title, description: meta.description, thumbnail: meta.thumbnail });
      paste.memo.set(r.url, { ...paste.memo.get(r.url), title: r.title, description: r.description, thumbnail: r.thumbnail });
      r.titleInput.value = r.title;
    }
  };
  await Promise.all(Array.from({ length: FETCH_WORKERS }, worker));
  if (controller.signal.aborted) return;
  stopPasteFetch();
  updatePasteControls();
});
$('paste').addEventListener('click', () => {
  $('pasteText').value = '';
  $('pasteTags').value = '';
  paste.memo.clear();
  paste.rows = [];
  paste.capped = false;
  renderPasteRows();
  $('pasteDlg').showModal();
  $('pasteText').focus();
});
$('pasteText').addEventListener('input', () => {
  clearTimeout(paste.timer);
  paste.timer = setTimeout(reparse, 400);
});
$('pasteCancel').addEventListener('click', () => $('pasteDlg').close());
$('pasteDlg').addEventListener('close', () => { clearTimeout(paste.timer); stopPasteFetch(); });
$('pasteForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const tags = parseTags($('pasteTags').value);
  const picked = paste.rows.filter((r) => r.checked && r.status === 'new').map((r) => ({
    title: pasteFallbackTitle(r), url: r.url, description: r.description || '', thumbnail: r.thumbnail || null,
    tags: [...new Set([...(Array.isArray(r.tags) ? r.tags : parseTags(String(r.tags || ''))), ...tags])],
  }));
  const { added, skipped } = await addGames(picked);
  $('pasteDlg').close();
  toast(`Added ${added}${skipped ? `, skipped ${skipped}` : ''}`);
});

// ---------- preview images ----------
async function backfillThumbnails() {
  if (!state.settings.previewImages || !(await hasAllSites())) return;
  const checked = await getThumbChecked();
  const now = Date.now();
  const due = (g) => {
    const c = checked[g.id];
    return !g.thumbnail && (!c || now - c.at > (c.reachable ? RETRY_NO_IMAGE_MS : RETRY_FAILED_MS));
  };
  const queue = state.games.filter(due);
  if (!queue.length) return;
  const found = new Map();
  const marks = {};
  const worker = async () => {
    while (queue.length) {
      const g = queue.shift();
      const meta = await fetchMetadata(g.url);
      marks[g.id] = { at: Date.now(), reachable: meta.ok };
      if (meta.thumbnail) found.set(g.id, meta.thumbnail);
    }
  };
  await Promise.all(Array.from({ length: FETCH_WORKERS }, worker));
  await setThumbChecked(marks);
  if (found.size) {
    await mutate((games) => games.map((g) => (found.has(g.id) && !g.thumbnail ? { ...g, thumbnail: found.get(g.id) } : g)));
  }
}
$('noticeYes').addEventListener('click', async () => {
  const allowed = requestAllSites();
  const granted = await allowed;
  state.settings = await setSettings({ previewImages: granted });
  render();
  if (granted) backfillThumbnails();
  else toast('Site access was declined, so previews stay off');
});
$('noticeNo').addEventListener('click', async () => {
  state.settings = await setSettings({ previewImages: false });
  render();
});

// ---------- backup ----------
let backupTimer;
function scheduleBackup(delay = 15000) {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(async () => {
    try {
      await writeSyncBackup(await getBackupPayload());
    } catch (err) {
      console.warn('Game Hub: sync backup failed.', err);
    }
  }, delay);
}

// ---------- boot ----------
$('viewToday').addEventListener('click', () => setView('today'));
$('viewLibrary').addEventListener('click', () => setView('library'));
$('surprise').addEventListener('click', surprise);
$('copy').addEventListener('click', async () => {
  const list = visibleGames();
  await navigator.clipboard.writeText(toClipboardText(list));
  toast(`Copied ${list.length} game${list.length === 1 ? '' : 's'}`);
});
$('search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
$('search').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && state.query.trim() && !visibleGames().length) webSearch(state.query.trim());
});
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; setUi({ sort: state.sort }); render(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openMenuEl) { e.preventDefault(); closeMenu(true); return; }
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.key === '/') { e.preventDefault(); $('search').focus(); }
  if (e.key === 'n') { e.preventDefault(); openEdit(); }
});
// The page can sit open across midnight; a returning tab must not show yesterday's checkmarks.
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

async function refresh() {
  state.games = await getGames();
  state.health = await getLinkHealth();
  state.settings = await getSettings();
  for (const id of cardCache.keys()) {
    if (!state.games.some((g) => g.id === id)) cardCache.delete(id);
  }
  render();
}

(async () => {
  const settings = await getSettings();
  if (!settings.newTabHub && !new URLSearchParams(location.search).has('hub')) {
    chrome.tabs.update({ url: 'chrome://new-tab-page/' });
    return;
  }
  const ready = await ensureReady();
  const ui = await getUi();
  Object.assign(state, { view: ui.view, chip: ui.chip, sort: ui.sort });
  $('sort').value = ui.sort;
  subscribe((changes) => {
    if (changes.games || changes.linkHealth || changes.settings) refresh();
    if (changes.games) scheduleBackup();
  });
  await refresh();
  if (ready.restored) toast(`Restored ${ready.restored} games from your Chrome sync backup`);
  scheduleBackup(3000);
  backfillThumbnails();
})();
