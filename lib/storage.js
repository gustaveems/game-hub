const KEY = 'games';
const VERSION_KEY = 'schemaVersion';
const VERSION = 1;

export function normalize(g) {
  return {
    id: g.id || crypto.randomUUID(),
    title: String(g.title || '').trim(),
    url: String(g.url || '').trim(),
    description: String(g.description || '').trim(),
    thumbnail: g.thumbnail || null,
    tags: Array.isArray(g.tags) ? [...new Set(g.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))] : [],
    launchMode: g.launchMode === 'embed' ? 'embed' : 'tab',
    favorite: !!g.favorite,
    addedAt: g.addedAt || new Date().toISOString(),
    lastPlayedAt: g.lastPlayedAt || null,
    playCount: Number(g.playCount) || 0,
  };
}

export function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValid(g) {
  return g && typeof g === 'object' && g.title && isHttpUrl(g.url);
}

// Lowercase host, drop hash, trailing slash, and tracking params so duplicates are caught.
export function normalizeUrl(value) {
  try {
    const u = new URL(value);
    for (const p of [...u.searchParams.keys()]) {
      if (p === 'ref' || p.startsWith('utm_')) u.searchParams.delete(p);
    }
    u.hash = '';
    const path = u.pathname.replace(/\/+$/, '');
    return `${u.protocol}//${u.host.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
  } catch {
    return String(value).trim().toLowerCase();
  }
}

export async function loadStarter() {
  const res = await fetch(chrome.runtime.getURL('data/starter-games.json'));
  const list = await res.json();
  return list.map(normalize).filter(isValid);
}

export async function saveGames(games) {
  await chrome.storage.local.set({ [KEY]: games, [VERSION_KEY]: VERSION });
}

const SEEN_KEY = 'starterSeen';

export async function getGames() {
  const data = await chrome.storage.local.get([KEY, VERSION_KEY, SEEN_KEY]);
  if (!Array.isArray(data[KEY])) {
    if (data[KEY] !== undefined) console.warn('Game Hub: corrupted storage value, restoring starter list.');
    const starter = await loadStarter();
    await chrome.storage.local.set({ [SEEN_KEY]: starter.map((g) => normalizeUrl(g.url)) });
    await saveGames(starter);
    return starter;
  }
  // Future schema migrations hook in here, keyed on data[VERSION_KEY].
  const games = data[KEY].map(normalize).filter(isValid);

  // Offer starter games added in an update exactly once. Ones you deleted stay deleted.
  const seen = new Set(Array.isArray(data[SEEN_KEY]) ? data[SEEN_KEY] : []);
  const have = new Set(games.map((g) => normalizeUrl(g.url)));
  const fresh = (await loadStarter()).filter((g) => !seen.has(normalizeUrl(g.url)) && !have.has(normalizeUrl(g.url)));
  if (fresh.length || !Array.isArray(data[SEEN_KEY])) {
    const starter = await loadStarter();
    games.push(...fresh);
    await saveGames(games);
    await chrome.storage.local.set({ [SEEN_KEY]: starter.map((g) => normalizeUrl(g.url)) });
  }
  return games;
}

export async function addGames(newGames) {
  const games = await getGames();
  const seen = new Set(games.map((g) => normalizeUrl(g.url)));
  let added = 0;
  let skipped = 0;
  for (const g of newGames.map(normalize)) {
    if (!isValid(g) || seen.has(normalizeUrl(g.url))) {
      skipped++;
      continue;
    }
    seen.add(normalizeUrl(g.url));
    games.push(g);
    added++;
  }
  await saveGames(games);
  return { added, skipped };
}

const THUMB_KEY = 'thumbTried';
export async function getThumbTried() {
  const data = await chrome.storage.local.get(THUMB_KEY);
  return new Set(Array.isArray(data[THUMB_KEY]) ? data[THUMB_KEY] : []);
}
export async function setThumbTried(set) {
  await chrome.storage.local.set({ [THUMB_KEY]: [...set] });
}
