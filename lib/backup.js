// Keeps a gzipped copy of the library in chrome.storage.sync, so it survives a reinstall and
// follows the user's Chrome profile. Sync items are limited to 8 KB each and 100 KB in total.
const META_KEY = 'backupMeta';
const CHUNK_PREFIX = 'backup_';
const CHUNK_CHARS = 7000;
const MAX_TOTAL_CHARS = 90_000;

async function pipe(bytes, transform) {
  const stream = new Blob([bytes]).stream().pipeThrough(transform);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export async function writeSyncBackup({ rev, games, starterSeen }) {
  const { [META_KEY]: meta } = await chrome.storage.sync.get(META_KEY);
  if (meta?.rev === rev) return { status: 'current', at: meta.at };

  const json = new TextEncoder().encode(JSON.stringify({ games, starterSeen }));
  const packed = toBase64(await pipe(json, new CompressionStream('gzip')));
  if (packed.length > MAX_TOTAL_CHARS) {
    await chrome.storage.sync.set({ [META_KEY]: { ...meta, rev, tooBig: true } });
    return { status: 'too-big', at: meta?.at };
  }

  const items = {};
  const count = Math.ceil(packed.length / CHUNK_CHARS);
  for (let i = 0; i < count; i++) items[`${CHUNK_PREFIX}${i}`] = packed.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS);
  const at = new Date().toISOString();
  await chrome.storage.sync.set({ ...items, [META_KEY]: { rev, at, count, tooBig: false } });
  const stale = [];
  for (let i = count; i < (meta?.count || 0); i++) stale.push(`${CHUNK_PREFIX}${i}`);
  if (stale.length) await chrome.storage.sync.remove(stale);
  return { status: 'saved', at };
}

export async function readSyncBackup() {
  try {
    const { [META_KEY]: meta } = await chrome.storage.sync.get(META_KEY);
    if (!meta?.count) return null;
    const keys = Array.from({ length: meta.count }, (_, i) => `${CHUNK_PREFIX}${i}`);
    const items = await chrome.storage.sync.get(keys);
    const packed = keys.map((k) => items[k] || '').join('');
    const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
    const json = await pipe(bytes, new DecompressionStream('gzip'));
    return JSON.parse(new TextDecoder().decode(json));
  } catch (err) {
    console.warn('Game Hub: could not read the sync backup.', err);
    return null;
  }
}

export async function getBackupStatus() {
  const { [META_KEY]: meta } = await chrome.storage.sync.get(META_KEY);
  return meta ? { at: meta.at || null, tooBig: !!meta.tooBig } : null;
}
