import {
  ensureReady, getGames, addGames, replaceGames, restoreSnapshot, getSnapshotInfo, getQuarantine,
  normalize, isValid, loadStarter, getSettings, setSettings, setLinkHealth,
} from './lib/storage.js';
import { getBackupStatus } from './lib/backup.js';
import { checkLink } from './lib/metadata.js';
import { requestAllSites } from './lib/permissions.js';

const $ = (id) => document.getElementById(id);
const say = (m) => { $('msg').textContent = m; };
const LINK_WORKERS = 6;

function download(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function refreshInfo() {
  const bytes = await chrome.storage.local.getBytesInUse(null);
  const games = (await getGames()).length;
  $('usage').textContent = `${games} games, ${(bytes / 1024).toFixed(1)} KB used (limit about 10 MB).`;

  const snapshot = await getSnapshotInfo();
  $('undoReplace').hidden = !snapshot;
  if (snapshot) $('undoReplace').textContent = `Step back to previous library (${snapshot.count} games)`;

  const damaged = await getQuarantine();
  $('downloadDamaged').hidden = !damaged.length;
  $('downloadDamaged').textContent = `Download ${damaged.length} damaged entries that were set aside`;

  const sync = await getBackupStatus();
  $('syncStatus').textContent = sync?.tooBig
    ? 'Your library is too big for Chrome sync, so only exported files protect it.'
    : sync?.at
      ? `A copy is kept in your Chrome profile, last saved ${new Date(sync.at).toLocaleString()}. It survives a reinstall if Chrome sync is on.`
      : 'A copy will be saved to your Chrome profile the next time Game Hub opens.';
}

$('export').addEventListener('click', async () => {
  const games = await getGames();
  download(`game-hub-${new Date().toISOString().slice(0, 10)}.json`, games);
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
  const good = data.filter(isValid).map(normalize);
  const invalid = data.length - good.length;
  if (!good.length) return say(`No valid games found (${invalid} skipped: each needs a title and an http(s) URL).`);
  if ($('replace').checked) {
    if (!confirm(`Replace your whole library with ${good.length} games from this file? You can step back afterwards.`)) return;
    await replaceGames(good);
    say(`Replaced library with ${good.length} games. Skipped ${invalid} invalid.`);
  } else {
    const r = await addGames(good);
    say(`Added ${r.added}, skipped ${r.skipped + invalid} (duplicates or invalid).`);
  }
  refreshInfo();
});

$('undoReplace').addEventListener('click', async () => {
  say(`Stepped back to ${await restoreSnapshot()} games.`);
  refreshInfo();
});

$('downloadDamaged').addEventListener('click', async () => {
  download('game-hub-damaged-entries.json', await getQuarantine());
});

$('reset').addEventListener('click', async () => {
  if (!confirm('Replace your whole library with the starter games? You can step back afterwards.')) return;
  await replaceGames(await loadStarter());
  say('Library reset to the starter list.');
  refreshInfo();
});

$('newTabHub').addEventListener('change', (e) => setSettings({ newTabHub: e.target.checked }));
$('previewImages').addEventListener('change', async (e) => {
  const box = e.target;
  if (!box.checked) return setSettings({ previewImages: false });
  const granted = await requestAllSites();
  box.checked = granted;
  await setSettings({ previewImages: granted });
});

$('checkLinks').addEventListener('click', async () => {
  const allowed = requestAllSites();
  const btn = $('checkLinks');
  btn.disabled = true;
  if (!(await allowed)) {
    btn.disabled = false;
    return $('linkMsg').textContent = 'Site access was declined, so no links were checked.';
  }
  const games = await getGames();
  const queue = [...games];
  const health = {};
  let finished = 0;
  const worker = async () => {
    while (queue.length) {
      const g = queue.shift();
      health[g.id] = await checkLink(g.url);
      $('linkMsg').textContent = `Checked ${++finished} of ${games.length}…`;
    }
  };
  await Promise.all(Array.from({ length: LINK_WORKERS }, worker));
  await setLinkHealth(health);
  const count = (s) => Object.values(health).filter((v) => v === s).length;
  $('linkMsg').textContent = `${count('ok')} fine, ${count('broken')} may be down, ${count('unknown')} could not be verified (usually bot protection).`;
  btn.disabled = false;
});

(async () => {
  await ensureReady();
  const settings = await getSettings();
  $('newTabHub').checked = settings.newTabHub;
  $('previewImages').checked = !!settings.previewImages;
  refreshInfo();
})();
