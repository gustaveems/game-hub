import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBulk, toClipboardText } from '../lib/bulk.js';

test('every paste format parses', () => {
  const rows = parseBulk(['https://a.com/x', 'My Game - https://b.com', 'Foo, https://c.com/p?x=1.', 'Bar | https://f.com', '[Md](https://d.com) and [Two](https://e.com)', '1. https://g.com', 'just words'].join('\n'));
  assert.deepEqual(rows.map((r) => [r.title, r.url]), [
    ['', 'https://a.com/x'], ['My Game', 'https://b.com'], ['Foo', 'https://c.com/p?x=1'], ['Bar', 'https://f.com'],
    ['Md', 'https://d.com'], ['Two', 'https://e.com'], ['', 'https://g.com'], ['just words', ''],
  ]);
});

test('JSON arrays and single objects parse; bad JSON falls back to lines', () => {
  assert.equal(parseBulk('[{"title":"J","url":"https://g.com"}]')[0].title, 'J');
  assert.equal(parseBulk('{"title":"J","url":"https://g.com"}')[0].url, 'https://g.com');
  assert.equal(parseBulk('[not json https://x.com')[0].url, 'https://x.com');
  assert.deepEqual(parseBulk('   '), []);
});

test('the copied list round-trips through the parser', () => {
  const games = [{ title: 'One', url: 'https://a.com/' }, { title: 'Two Words', url: 'https://b.com/x' }];
  const back = parseBulk(toClipboardText(games));
  assert.deepEqual(back.map((r) => [r.title, r.url]), games.map((g) => [g.title, g.url]));
});
