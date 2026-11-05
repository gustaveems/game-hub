// Best-effort check of whether a site allows being framed. It cannot be fully reliable:
// some sites frame-bust with JavaScript, and headers can differ between requests.
export async function checkEmbeddable(url, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', signal: ctrl.signal });
    const xfo = (res.headers.get('x-frame-options') || '').toLowerCase();
    if (xfo.includes('deny') || xfo.includes('sameorigin')) {
      return { ok: false, reason: 'The site sends X-Frame-Options and refuses to be embedded.' };
    }
    const csp = res.headers.get('content-security-policy') || '';
    const match = csp.match(/frame-ancestors([^;]*)/i);
    if (match && !match[1].includes('*')) {
      return { ok: false, reason: 'The site restricts embedding with a frame-ancestors policy.' };
    }
    return { ok: true, reason: '' };
  } catch {
    return { ok: true, reason: 'Could not check headers; trying anyway.' };
  } finally {
    clearTimeout(timer);
  }
}
