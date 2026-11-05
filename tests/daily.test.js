import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, isDone, isNew, overallStreak, streak, toggleDoneDays } from '../lib/daily.js';

const game = (o = {}) => ({ resetZone: 'local', doneDays: [], tags: ['daily'], ...o });

test('UTC games use the UTC date', () => {
  const now = new Date('2026-11-05T23:30:00-08:00'); // already Nov 6 in UTC
  assert.equal(dayKey(game({ resetZone: 'utc' }), now), '2026-11-06');
});

test('toggling done twice clears today and keeps other days', () => {
  const now = new Date('2026-11-05T12:00:00Z');
  const g = game({ resetZone: 'utc', doneDays: ['2026-11-04'] });
  const on = toggleDoneDays(g, now);
  assert.deepEqual(on, ['2026-11-04', '2026-11-05']);
  assert.equal(isDone({ ...g, doneDays: on }, now), true);
  assert.deepEqual(toggleDoneDays({ ...g, doneDays: on }, now), ['2026-11-04']);
});

test('done history is capped', () => {
  const doneDays = Array.from({ length: 200 }, (_, i) => `2025-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`);
  assert.ok(toggleDoneDays(game({ doneDays }), new Date('2026-11-05T12:00:00Z')).length <= 120);
});

test('streaks count back from today, and an unfinished today does not break them', () => {
  assert.equal(streak(['2026-11-03', '2026-11-04', '2026-11-05'], '2026-11-05'), 3);
  assert.equal(streak(['2026-11-03', '2026-11-04'], '2026-11-05'), 2);
  assert.equal(streak(['2026-11-02', '2026-11-04'], '2026-11-05'), 1);
  assert.equal(streak(['2026-11-01'], '2026-11-05'), 0);
  assert.equal(streak(['2026-02-28', '2026-03-01'], '2026-03-01'), 2);
});

test('the overall streak merges every game', () => {
  const now = new Date(2026, 10, 5, 12);
  const games = [game({ doneDays: ['2026-11-05'] }), game({ doneDays: ['2026-11-04'] })];
  assert.equal(overallStreak(games, now), 2);
});

test('the new badge expires on its own', () => {
  const g = { newSince: '2026-11-05' };
  assert.equal(isNew(g, new Date('2026-12-01T00:00:00Z')), true);
  assert.equal(isNew(g, new Date('2027-03-01T00:00:00Z')), false);
  assert.equal(isNew({ newSince: null }), false);
});
