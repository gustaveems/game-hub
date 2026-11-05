import { getGames, saveGames, addGames, normalize, isValid, loadStarter } from './lib/storage.js';

const $ = (id) => document.getElementById(id);
const say = (m) => { $('msg').textContent = m; };

async function showUsage() {
  const bytes = await chrome.storage.local.getBytesInUse(null);
  const games = (await getGames()).length;
  $('usage').textContent = `${games} games, ${(bytes / 1024).toFixed(1)} KB used (limit about 10 MB).`;
}

$('export').addEventListener('click', async () => {
  const games = await getGames();
  const blob = new Blob([JSON.stringify(games, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `game-hub-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  say(`Exported ${games.length} games.`);
});

$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return say('That file is not valid JSON.');
  }
  if (!Array.isArray(data)) return say('Expected a JSON array of games.');
  const good = data.map(normalize).filter(isValid);
  const skipped = data.length - good.length;
  if (!good.length) return say(`No valid games found (${skipped} entries skipped: each needs a title and an http(s) URL).`);
  if ($('replace').checked) {
    await saveGames(good);
    say(`Replaced library with ${good.length} games. Skipped ${skipped} invalid.`);
  } else {
    const r = await addGames(good);
    say(`Added ${r.added}, skipped ${r.skipped + skipped} (duplicates or invalid).`);
  }
  showUsage();
});

$('reset').addEventListener('click', async () => {
  if (!confirm('Replace your whole library with the starter games?')) return;
  await saveGames(await loadStarter());
  say('Library reset to the starter list.');
  showUsage();
});

showUsage();
