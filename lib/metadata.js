// Fetches a page and pulls out title, description and a thumbnail. Needs host permissions
// (granted in the manifest) so the extension page can read cross-origin responses.
export async function fetchMetadata(url, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow' });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 400_000);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const meta = (sel) => doc.querySelector(sel)?.getAttribute('content')?.trim() || '';
    const base = res.url || url;
    const abs = (v) => {
      if (!v) return null;
      try {
        return new URL(v, base).href;
      } catch {
        return null;
      }
    };
    const title = meta('meta[property="og:title"]') || doc.querySelector('title')?.textContent?.trim() || '';
    const description = meta('meta[property="og:description"]') || meta('meta[name="description"]');
    const image = abs(meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]'));
    return { title, description, thumbnail: image };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
