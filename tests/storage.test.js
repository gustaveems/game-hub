import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshChrome } from './helpers.js';
import {
  ensureReady, getGames, addGames, updateGame, deleteGame, restoreGame, replaceGames, restoreSnapshot,
  getQuarantine, normalize, normalizeUrl, isValid, getBackupPayload,
} from '../lib/storage.js';
import { writeSyncBackup } from '../lib/backup.js';

beforeEach(() => { freshChrome(); });
const example = (n) => ({ title: `Game ${n}`, url: `https://example.com/${n}` });

test('first run seeds the starter list and stars the two founding games', async () => {
  await ensureReady();
  const games = await getGames();
  assert.ok(games.length > 100);
  assert.deepEqual(games.filter((g) => g.favorite).map((g) => g.title).sort(), ['Dialed', 'Krillion']);
});

test('two pages opening at once seed only once', async () => {
  await Promise.all([ensureReady(), ensureReady(), ensureReady()]);
  const games = await getGames();
  assert.equal(new Set(games.map((g) => g.url)).size, games.length);
});

test('concurrent writes never overwrite each other', async () => {
  await ensureReady();
  const before = (await getGames()).length;
  const [first] = await getGames();
  await Promise.all([
    addGames([example(1)]),
    updateGame(first.id, { favorite: true }),
    addGames([example(2)]),
    updateGame(first.id, (g) => ({ playCount: g.playCount + 1 })),
  ]);
  const after = await getGames();
  assert.equal(after.length, before + 2);
  const game = after.find((g) => g.id === first.id);
  assert.equal(game.favorite, true);
  assert.equal(game.playCount, 1);
});

test('merging a game with a clashing id gives it a new one', async () => {
  await ensureReady();
  const [first] = await getGames();
  await addGames([{ id: first.id, title: 'Clone', url: 'https://clone.example/' }]);
  const games = await getGames();
  assert.equal(new Set(games.map((g) => g.id)).size, games.length);
});

test('duplicate ids already in storage are repaired on read', async () => {
  await chrome.storage.local.set({ games: [{ ...example(1), id: 'x' }, { ...example(2), id: 'x' }], schemaVersion: 2, starterSeen: [] });
  const games = await getGames();
  assert.notEqual(games[0].id, games[1].id);
});

test('duplicate detection ignores protocol, www, slash and tracking', async () => {
  const a = normalizeUrl('http://www.Example.com/game/?ref=dles.gg&utm_source=x#top');
  assert.equal(a, normalizeUrl('https://example.com/game'));
  assert.notEqual(normalizeUrl('https://a.com/?game=1'), normalizeUrl('https://a.com/?game=2'));
});

test('damaged entries are set aside, not dropped', async () => {
  await chrome.storage.local.set({ games: [example(1), { title: 'no url' }], schemaVersion: 2, starterSeen: [] });
  await ensureReady();
  assert.deepEqual(await getQuarantine(), [{ title: 'no url' }]);
});

test('a corrupted library value is kept and the starter list is restored', async () => {
  await chrome.storage.local.set({ games: 'garbage' });
  await ensureReady();
  assert.deepEqual(await getQuarantine(), ['garbage']);
  assert.ok((await getGames()).length > 100);
});

test('deleted starter games stay deleted when a later version adds new ones', async () => {
  await ensureReady();
  const [victim] = await getGames();
  await deleteGame(victim.id);
  await ensureReady();
  assert.ok(!(await getGames()).some((g) => g.url === victim.url));
});

test('new starter games arrive once', async () => {
  await ensureReady();
  const { starterSeen } = await chrome.storage.local.get('starterSeen');
  await chrome.storage.local.set({ starterSeen: starterSeen.slice(1) });
  const { games } = await chrome.storage.local.get('games');
  await chrome.storage.local.set({ games: games.slice(1) });
  assert.equal((await ensureReady()).added, 1);
  assert.equal((await ensureReady()).added, 0);
});

test('schema 1 migrates: tags, new badge, description, no play history invented', async () => {
  await chrome.storage.local.set({
    schemaVersion: 1,
    games: [{
      id: 'a', title: 'Guessly', url: 'https://guessly.me/', launchMode: 'embed', lastPlayedAt: '2026-11-01T10:00:00Z',
      description: 'Three daily riddles. Launched January 2026.', tags: ['trivia', 'daily', 'new', 'wikipedia', 'math'],
    }],
  });
  await ensureReady();
  const g = (await getGames()).find((x) => x.id === 'a');
  assert.deepEqual(g.tags.sort(), ['daily', 'logic', 'trivia']);
  assert.equal(g.description, 'Three daily riddles.');
  assert.equal(g.newSince, '2026-11-05');
  assert.deepEqual(g.doneDays, []);
  assert.equal('launchMode' in g, false);
});

test('undo puts a deleted game back with its history', async () => {
  await ensureReady();
  const [first] = await getGames();
  await updateGame(first.id, { playCount: 5 });
  const removed = await deleteGame(first.id);
  await restoreGame(removed);
  assert.equal((await getGames()).find((g) => g.id === first.id).playCount, 5);
});

test('replacing the library can be stepped back', async () => {
  await ensureReady();
  const count = (await getGames()).length;
  await replaceGames([example(1)]);
  assert.equal((await getGames()).length, 1);
  assert.equal(await restoreSnapshot(), count);
  assert.equal((await getGames()).length, count);
});

test('normalize caps lengths and rejects non-http thumbnails', () => {
  const g = normalize({ title: 'x'.repeat(500), url: 'https://a.com', description: 'y'.repeat(5000), thumbnail: 'javascript:alert(1)', tags: 'One, two' });
  assert.equal(g.title.length, 120);
  assert.equal(g.description.length, 300);
  assert.equal(g.thumbnail, null);
  assert.deepEqual(g.tags, ['one', 'two']);
});

test('isValid rejects anything but http(s)', () => {
  assert.equal(isValid({ title: 'x', url: 'javascript:alert(1)' }), false);
  assert.equal(isValid({ title: 'x', url: 'ftp://a.com' }), false);
  assert.equal(isValid({ title: ' ', url: 'https://a.com' }), false);
  assert.equal(isValid({ title: 'x', url: 'https://a.com' }), true);
});

test('a sync backup restores the library after a reinstall', async () => {
  await ensureReady();
  await addGames([example(1)]);
  const payload = await getBackupPayload();
  assert.equal((await writeSyncBackup(payload)).status, 'saved');
  assert.equal((await writeSyncBackup(payload)).status, 'current');

  const sync = chrome.storage.sync;
  freshChrome();
  chrome.storage.sync = sync;
  const result = await ensureReady();
  assert.equal(result.restored, payload.games.length);
  assert.ok((await getGames()).some((g) => g.title === 'Game 1'));
});

test('the starter list has no duplicates and is well formed', async () => {
  await ensureReady();
  const games = await getGames();
  assert.equal(new Set(games.map((g) => normalizeUrl(g.url))).size, games.length);
  for (const g of games) {
    assert.ok(g.url.startsWith('https://'), g.title);
    assert.ok(g.description, g.title);
    assert.ok(!g.tags.includes('new'), g.title);
  }
});
