import { ensureReady, addGames, updateGame, getGames, normalizeUrl, isHttpUrl } from './lib/storage.js';

const $ = (id) => document.getElementById(id);
let tab;

// Runs inside the page, so it sees tags added by JavaScript and needs no second download.
function readPageMeta() {
  const meta = (sel) => document.querySelector(sel)?.content?.trim() || '';
  return {
    description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
    thumbnail: document.querySelector('meta[property="og:image"]')?.content || null,
  };
}

async function enrich(url) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPageMeta });
    const thumbnail = result.thumbnail ? new URL(result.thumbnail, url).href : null;
    const game = (await getGames()).find((g) => normalizeUrl(g.url) === normalizeUrl(url));
    if (game) await updateGame(game.id, (cur) => ({ description: cur.description || result.description, thumbnail: cur.thumbnail || thumbnail }));
  } catch {
    // Details are a bonus. Some pages refuse scripts; the game is already saved.
  }
}

(async () => {
  await ensureReady();
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $('title').value = tab?.title || '';
  $('url').textContent = tab?.url || '';
  if (!isHttpUrl(tab?.url)) {
    $('save').disabled = true;
    $('msg').textContent = 'Only http(s) pages can be added.';
  }
})();

// Save first: the popup closes the moment it loses focus, so nothing may delay the write.
$('save').addEventListener('click', async () => {
  $('save').disabled = true;
  const tags = $('tags').value.split(',').map((t) => t.trim()).filter(Boolean);
  if ($('daily').checked) tags.push('daily');
  const { added } = await addGames([{ title: $('title').value.trim() || tab.title || tab.url, url: tab.url, tags }]);
  $('msg').textContent = added ? 'Added. Star it to keep it in Today.' : 'Already in your library.';
  if (added) await enrich(tab.url);
});

$('open').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('newtab.html?hub=1') }));
