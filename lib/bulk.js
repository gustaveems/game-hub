import { isHttpUrl } from './storage.js';

// Turns pasted text into [{ title, url, description?, tags? }]. Accepts a JSON array, markdown
// links, "Title - URL", "Title, URL", "Title | URL", or bare URLs, one per line.
export function parseBulk(text) {
  const trimmed = text.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      const arr = Array.isArray(data) ? data : [data];
      return arr
        .filter((g) => g && typeof g === 'object')
        .map((g) => ({ title: g.title || '', url: String(g.url || ''), description: g.description || '', tags: g.tags || [] }));
    } catch {
      // Not valid JSON; fall through to line parsing.
    }
  }

  const rows = [];
  for (const raw of trimmed.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    for (const m of line.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)) {
      rows.push({ title: m[1].trim(), url: m[2] });
    }
    if (/\[[^\]]*\]\(https?:\/\//.test(line)) continue;

    const urlMatch = line.match(/https?:\/\/[^\s<>"']+/i);
    if (!urlMatch) {
      rows.push({ title: line, url: '' }); // flagged invalid in the preview
      continue;
    }
    const url = urlMatch[0].replace(/[),.;]+$/, '');
    const title = line
      .replace(urlMatch[0], '')
      .replace(/^[\s\-–—|,:>*•\d.]+|[\s\-–—|,:(]+$/g, '')
      .trim();
    rows.push({ title, url });
  }
  return rows.map((r) => ({ ...r, valid: isHttpUrl(r.url) }));
}

export function toClipboardText(games) {
  return games.map((g) => `${g.title} - ${g.url}`).join('\n');
}
