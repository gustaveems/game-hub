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
        .map((g) => ({ title: String(g.title || ''), url: String(g.url || ''), description: g.description || '', tags: g.tags || [] }));
    } catch {
      // Not valid JSON; fall through to line parsing.
    }
  }

  const rows = [];
  for (const raw of trimmed.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    const links = [...line.matchAll(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g)];
    if (links.length) {
      for (const m of links) rows.push({ title: m[1].trim(), url: m[2] });
      continue;
    }

    const urlMatch = line.match(/https?:\/\/[^\s<>"']+/i);
    if (!urlMatch) {
      rows.push({ title: line, url: '' }); // shown as invalid in the preview
      continue;
    }
    const title = line
      .replace(urlMatch[0], '')
      .replace(/^[\s\-–—|,:>*•\d.]+|[\s\-–—|,:(]+$/g, '')
      .trim();
    rows.push({ title, url: urlMatch[0].replace(/[),.;]+$/, '') });
  }
  return rows;
}

export function toClipboardText(games) {
  return games.map((g) => `${g.title} - ${g.url}`).join('\n');
}
