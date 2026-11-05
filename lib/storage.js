// Single owner of chrome.storage. Every write is a read-modify-write under a lock shared by all
// extension pages, so a stale tab can never overwrite another tab's changes.
import { readSyncBackup } from './backup.js';

const KEY = 'games';
const VERSION_KEY = 'schemaVersion';
const SEEN_KEY = 'starterSeen';
const QUARANTINE_KEY = 'quarantine';
const SNAPSHOT_KEY = 'snapshot';
const SETTINGS_KEY = 'settings';
const UI_KEY = 'ui';
const REV_KEY = 'rev';
const THUMB_KEY = 'thumbChecked';
const HEALTH_KEY = 'linkHealth';
const VERSION = 2;

const MAX_TITLE = 120;
const MAX_DESCRIPTION = 300;
const MAX_TAGS = 12;
const MAX_URL = 2048;

const DEFAULT_SETTINGS = { previewImages: null, newTabHub: true };
const DEFAULT_UI = { view: 'today', chip: 'all', sort: 'title' };

// Tags retired in schema 2: dropped, or folded into a broader tag.
const RETIRED_TAGS = {
  new: null, categories: null, survey: null, prices: null, flags: null, cards: null, anime: null,
  skill: null, 'higher-lower': null, ranking: null, grid: null, timed: null, misc: null,
  math: 'logic', wikipedia: 'trivia', politics: 'trivia',
};

export function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalize(g) {
  const url = String(g.url || '').trim().slice(0, MAX_URL);
  const thumbnail = String(g.thumbnail || '').trim().slice(0, MAX_URL);
  const rawTags = Array.isArray(g.tags) ? g.tags : typeof g.tags === 'string' ? g.tags.split(',') : [];
  return {
    id: g.id || crypto.randomUUID(),
    title: String(g.title || '').trim().slice(0, MAX_TITLE),
    url,
    description: String(g.description || '').trim().slice(0, MAX_DESCRIPTION),
    thumbnail: isHttpUrl(thumbnail) ? thumbnail : null,
    tags: [...new Set(rawTags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, MAX_TAGS),
    favorite: !!g.favorite,
    resetZone: g.resetZone === 'utc' ? 'utc' : 'local',
    doneDays: Array.isArray(g.doneDays) ? g.doneDays.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [],
    newSince: g.newSince || null,
    addedAt: g.addedAt || new Date().toISOString(),
    lastPlayedAt: g.lastPlayedAt || null,
    playCount: Number(g.playCount) || 0,
  };
}

export function isValid(g) {
  return !!g && typeof g === 'object' && !!String(g.title || '').trim() && isHttpUrl(String(g.url || '').trim());
}

// Protocol, www, hash, trailing slash and tracking params don't make a different game.
export function normalizeUrl(value) {
  try {
    const u = new URL(String(value).trim());
    for (const p of [...u.searchParams.keys()]) {
      if (p === 'ref' || p.startsWith('utm_')) u.searchParams.delete(p);
    }
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.host.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
  } catch {
    return String(value).trim().toLowerCase();
  }
}

let localQueue = Promise.resolve();
function withLock(fn) {
  if (globalThis.navigator?.locks) return navigator.locks.request('game-hub-store', fn);
  const run = localQueue.then(fn, fn);
  localQueue = run.catch(() => {});
  return run;
}

// Splits stored data into usable games and damaged entries, and repairs duplicate ids.
function parseStored(raw) {
  const ids = new Set();
  const games = [];
  const damaged = [];
  for (const entry of raw) {
    if (!isValid(entry)) {
      damaged.push(entry);
      continue;
    }
    const g = normalize(entry);
    if (ids.has(g.id)) g.id = crypto.randomUUID();
    ids.add(g.id);
    games.push(g);
  }
  return { games, damaged };
}

async function readStore() {
  const data = await chrome.storage.local.get([KEY, QUARANTINE_KEY, REV_KEY]);
  const raw = Array.isArray(data[KEY]) ? data[KEY] : null;
  const { games, damaged } = parseStored(raw || []);
  if (!raw && data[KEY] !== undefined) damaged.push(data[KEY]); // keep a corrupted value, don't erase it
  return { raw, games, damaged, quarantine: data[QUARANTINE_KEY] || [], rev: data[REV_KEY] || 0 };
}

async function writeGames(store, games, extra = {}) {
  const damaged = store.damaged.length ? { [QUARANTINE_KEY]: [...store.quarantine, ...store.damaged] } : {};
  if (store.damaged.length) console.warn(`Game Hub: set aside ${store.damaged.length} damaged entries.`);
  await chrome.storage.local.set({
    [KEY]: games, [VERSION_KEY]: VERSION, [REV_KEY]: store.rev + 1, ...damaged, ...extra,
  });
}

// The only write path for the library. `fn` gets the freshest games and returns the new list.
export function mutate(fn) {
  return withLock(async () => {
    const store = await readStore();
    const result = await fn(store.games);
    const games = result?.games ?? result ?? store.games;
    await writeGames(store, games);
    return result?.value;
  });
}

export async function loadStarter() {
  const res = await fetch(chrome.runtime.getURL('data/starter-games.json'));
  const list = await res.json();
  return list.filter(isValid).map(normalize);
}

function migrateV1(games, starter) {
  const byUrl = new Map(starter.map((g) => [normalizeUrl(g.url), g]));
  return games.map((g) => {
    const match = byUrl.get(normalizeUrl(g.url));
    const tags = g.tags.map((t) => (t in RETIRED_TAGS ? RETIRED_TAGS[t] : t)).filter(Boolean);
    const description = g.description.replace(/\s*(Launched|Released|Show HN,) [A-Z][a-z]+ \d{4}\.$/, '').trim();
    return { ...g, tags: [...new Set(tags)], description, newSince: match?.newSince ?? g.newSince };
  });
}

// Run once when a page opens: first-run seeding, restore from sync, migration, new starter games.
export function ensureReady() {
  return withLock(async () => {
    const data = await chrome.storage.local.get([VERSION_KEY, SEEN_KEY]);
    const store = await readStore();
    const starter = await loadStarter();
    const seenNow = starter.map((g) => normalizeUrl(g.url));

    if (!store.raw) {
      const backup = await readSyncBackup();
      if (backup?.games?.length) {
        const { games } = parseStored(backup.games);
        await writeGames(store, games, { [SEEN_KEY]: backup.starterSeen || seenNow });
        return { restored: games.length };
      }
      // First run: the two games this hub was built around start in the Today list.
      const seeded = starter.map((g) => ({ ...g, favorite: /^(krillion|dialed)$/i.test(g.title) }));
      await writeGames(store, seeded, { [SEEN_KEY]: seenNow });
      return { seeded: seeded.length };
    }

    let games = store.games;
    const needsMigration = (data[VERSION_KEY] || 1) < VERSION;
    if (needsMigration) games = migrateV1(games, starter);

    const hadSeenList = Array.isArray(data[SEEN_KEY]);
    const seen = new Set(data[SEEN_KEY] || []);
    const have = new Set(games.map((g) => normalizeUrl(g.url)));
    const fresh = starter.filter((g) => !seen.has(normalizeUrl(g.url)) && !have.has(normalizeUrl(g.url)));
    if (fresh.length || needsMigration || !hadSeenList || store.damaged.length) {
      await writeGames(store, [...games, ...fresh], { [SEEN_KEY]: seenNow });
    }
    return { added: fresh.length };
  });
}

export async function getGames() {
  return (await readStore()).games;
}

export function addGames(newGames) {
  return mutate((games) => {
    const seen = new Set(games.map((g) => normalizeUrl(g.url)));
    const ids = new Set(games.map((g) => g.id));
    let added = 0;
    let skipped = 0;
    const next = [...games];
    for (const entry of newGames) {
      if (!isValid(entry) || seen.has(normalizeUrl(entry.url))) {
        skipped++;
        continue;
      }
      const g = normalize(entry);
      if (ids.has(g.id)) g.id = crypto.randomUUID();
      ids.add(g.id);
      seen.add(normalizeUrl(g.url));
      next.push(g);
      added++;
    }
    return { games: next, value: { added, skipped } };
  });
}

// `patch` is an object, or a function of the current game so toggles use fresh data.
export function updateGame(id, patch) {
  return mutate((games) => games.map((g) => {
    if (g.id !== id) return g;
    return normalize({ ...g, ...(typeof patch === 'function' ? patch(g) : patch), id });
  }));
}

export function deleteGame(id) {
  return mutate((games) => ({
    games: games.filter((g) => g.id !== id),
    value: games.find((g) => g.id === id),
  }));
}

// Puts a deleted game back, unless the same URL came back some other way.
export function restoreGame(game) {
  return mutate((games) => {
    if (games.some((g) => g.id === game.id || normalizeUrl(g.url) === normalizeUrl(game.url))) return games;
    return [...games, game];
  });
}

// Replaces the whole library, keeping the old one so the user can step back.
export function replaceGames(next) {
  return withLock(async () => {
    const store = await readStore();
    await writeGames(store, parseStored(next).games, {
      [SNAPSHOT_KEY]: { at: new Date().toISOString(), games: store.games },
    });
  });
}

export function restoreSnapshot() {
  return withLock(async () => {
    const data = await chrome.storage.local.get(SNAPSHOT_KEY);
    const snapshot = data[SNAPSHOT_KEY];
    if (!snapshot) return 0;
    const store = await readStore();
    await writeGames(store, snapshot.games, { [SNAPSHOT_KEY]: { at: new Date().toISOString(), games: store.games } });
    return snapshot.games.length;
  });
}

export async function getSnapshotInfo() {
  const snapshot = (await chrome.storage.local.get(SNAPSHOT_KEY))[SNAPSHOT_KEY];
  return snapshot ? { at: snapshot.at, count: snapshot.games.length } : null;
}

export async function getQuarantine() {
  return (await chrome.storage.local.get(QUARANTINE_KEY))[QUARANTINE_KEY] || [];
}

async function getObject(key, defaults) {
  const value = (await chrome.storage.local.get(key))[key];
  return { ...defaults, ...(value && typeof value === 'object' ? value : {}) };
}
function setObject(key, defaults, patch) {
  return withLock(async () => {
    const next = { ...(await getObject(key, defaults)), ...patch };
    await chrome.storage.local.set({ [key]: next });
    return next;
  });
}

export const getSettings = () => getObject(SETTINGS_KEY, DEFAULT_SETTINGS);
export const setSettings = (patch) => setObject(SETTINGS_KEY, DEFAULT_SETTINGS, patch);
export const getUi = () => getObject(UI_KEY, DEFAULT_UI);
export const setUi = (patch) => setObject(UI_KEY, DEFAULT_UI, patch);
export const getThumbChecked = () => getObject(THUMB_KEY, {});
export const setThumbChecked = (patch) => setObject(THUMB_KEY, {}, patch);
export const getLinkHealth = () => getObject(HEALTH_KEY, {});
export function setLinkHealth(next) {
  return chrome.storage.local.set({ [HEALTH_KEY]: next });
}

// Everything the sync backup needs, plus the revision that says whether it's already backed up.
export async function getBackupPayload() {
  const data = await chrome.storage.local.get([KEY, SEEN_KEY, REV_KEY]);
  return { rev: data[REV_KEY] || 0, games: data[KEY] || [], starterSeen: data[SEEN_KEY] || [] };
}

// Calls back whenever any extension page changes the given storage areas.
export function subscribe(callback) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') callback(changes);
  });
}
