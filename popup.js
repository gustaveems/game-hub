import { addGames, isHttpUrl } from './lib/storage.js';
import { fetchMetadata } from './lib/metadata.js';

const $ = (id) => document.getElementById(id);
let tab;

(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  $('title').value = tab?.title || '';
  $('url').textContent = tab?.url || '';
  if (!isHttpUrl(tab?.url)) {
    $('save').disabled = true;
    $('msg').textContent = 'Only http(s) pages can be added.';
  }
})();

$('save').addEventListener('click', async () => {
  $('save').disabled = true;
  $('msg').textContent = 'Saving…';
  const meta = await fetchMetadata(tab.url, 4000);
  const { added } = await addGames([{
    title: $('title').value.trim() || meta?.title || tab.url,
    url: tab.url,
    description: meta?.description || '',
    thumbnail: meta?.thumbnail || null,
    tags: $('tags').value.split(',').map((t) => t.trim()).filter(Boolean),
  }]);
  $('msg').textContent = added ? 'Added. Open a new tab to see it.' : 'Already in your library.';
});
