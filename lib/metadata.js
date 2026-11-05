const MAX_HTML_BYTES = 256 * 1024; // <head> tags are near the top; never download a whole page.

// Reads at most `limit` bytes, then cancels, so a huge or endless response can't stall us.
async function readCapped(res, limit) {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < limit) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(await new Blob(chunks).arrayBuffer());
}

function absolute(value, base) {
  if (!value) return null;
  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

// Returns { ok, title, description, thumbnail }. `ok: false` means the site could not be read,
// which is different from a site that was read and simply has no preview image.
// Needs host permission for the URL; without it the fetch fails and `ok` is false.
export async function fetchMetadata(url, { timeoutMs = 5000, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    const res = await fetch(url, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok || !(res.headers.get('content-type') || '').includes('html')) return { ok: false };
    const doc = new DOMParser().parseFromString(await readCapped(res, MAX_HTML_BYTES), 'text/html');
    const meta = (sel) => doc.querySelector(sel)?.getAttribute('content')?.trim() || '';
    return {
      ok: true,
      title: meta('meta[property="og:title"]') || doc.querySelector('title')?.textContent?.trim() || '',
      description: meta('meta[property="og:description"]') || meta('meta[name="description"]'),
      thumbnail: absolute(meta('meta[property="og:image"]') || meta('meta[name="twitter:image"]'), res.url || url),
    };
  } catch {
    return { ok: false };
  }
}

// Classifies a link. Bot walls and rate limits answer with errors for healthy sites, so only a
// clear "gone" or an unreachable host counts as broken.
export async function checkLink(url, timeoutMs = 10000) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), credentials: 'omit', referrerPolicy: 'no-referrer' });
    res.body?.cancel().catch(() => {});
    if (res.status === 404 || res.status === 410) return 'broken';
    return res.ok ? 'ok' : 'unknown';
  } catch (err) {
    return err?.name === 'TimeoutError' ? 'unknown' : 'broken';
  }
}
