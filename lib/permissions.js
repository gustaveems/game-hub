// Site access is optional and asked for only when a feature needs it. Chrome requires a user
// gesture, so call these first in a click handler, before anything is awaited.
const ALL_SITES = ['https://*/*', 'http://*/*'];

function originPattern(url) {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
}

export function requestSites(urls) {
  const origins = [...new Set(urls.map(originPattern))];
  return origins.length ? chrome.permissions.request({ origins }) : Promise.resolve(true);
}

export function requestAllSites() {
  return chrome.permissions.request({ origins: ALL_SITES });
}

export function hasAllSites() {
  return chrome.permissions.contains({ origins: ALL_SITES });
}
