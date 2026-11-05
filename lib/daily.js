// Pure date and streak logic for daily games. No chrome.* here, so it runs under `npm test`.

const MS_PER_DAY = 86_400_000;

function localKey(date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

// The calendar day a game's puzzle belongs to. Games reset at the player's midnight or at UTC.
export function dayKey(game, now = new Date()) {
  return game.resetZone === 'utc' ? now.toISOString().slice(0, 10) : localKey(now);
}

export function isDaily(game) {
  return game.tags.includes('daily');
}

export function isDone(game, now = new Date()) {
  return game.doneDays.includes(dayKey(game, now));
}

// Returns the game's doneDays with today toggled, newest last, capped so storage stays small.
export function toggleDoneDays(game, now = new Date(), cap = 120) {
  const key = dayKey(game, now);
  const days = game.doneDays.includes(key) ? game.doneDays.filter((d) => d !== key) : [...game.doneDays, key];
  return days.sort().slice(-cap);
}

function previousDay(key) {
  return new Date(Date.parse(`${key}T00:00:00Z`) - MS_PER_DAY).toISOString().slice(0, 10);
}

// Consecutive days ending today. Today not being done yet doesn't break a streak from yesterday.
export function streak(days, today) {
  const set = new Set(days);
  let cursor = set.has(today) ? today : previousDay(today);
  let count = 0;
  while (set.has(cursor)) {
    count++;
    cursor = previousDay(cursor);
  }
  return count;
}

export function gameStreak(game, now = new Date()) {
  return streak(game.doneDays, dayKey(game, now));
}

export function overallStreak(games, now = new Date()) {
  return streak(games.flatMap((g) => g.doneDays), localKey(now));
}

export function isNew(game, now = new Date(), windowDays = 90) {
  if (!game.newSince) return false;
  const since = Date.parse(game.newSince);
  return Number.isFinite(since) && now.getTime() - since < windowDays * MS_PER_DAY;
}
