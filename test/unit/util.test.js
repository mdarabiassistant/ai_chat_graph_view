import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mdToPlain, autoTitle, heuristicGist, clip, ago } from '../../src/core/util.js';
import { conversationIdFromPath, accountPathFromPath, conversationUrl } from '../../src/gemini/urls.js';

test('mdToPlain strips markdown', () => {
  assert.equal(mdToPlain('# Title\n\n- **Bold** item\n- `code` and [link](https://x.y)\n\n```js\nlet a\n```'), 'Title • Bold item • code and link [code]');
  assert.equal(mdToPlain('| a | b |\n|---|---|\n| 1 | 2 |'), 'a b 1 2');
});

test('autoTitle uses the first words', () => {
  assert.equal(autoTitle('make it a 7-day version please, with trains'), 'Make it a 7-day version please');
  assert.equal(autoTitle(''), 'Untitled');
});

test('heuristicGist takes the first sentences', () => {
  const g = heuristicGist('Short one. Then a longer second sentence that explains things in detail. Third.');
  assert.equal(g, 'Short one. Then a longer second sentence that explains things in detail.');
  assert.ok(heuristicGist('x'.repeat(500)).length <= 170);
});

test('clip and ago', () => {
  assert.equal(clip('abcdef', 4), 'abc…');
  assert.equal(ago(1000, 1000 + 30 * 60000), '30m ago');
});

test('Gemini URL helpers', () => {
  assert.equal(conversationIdFromPath('/app/a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
  assert.equal(conversationIdFromPath('/u/1/app/a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
  assert.equal(conversationIdFromPath('/app'), null);
  assert.equal(accountPathFromPath('/u/2/app/x'), '/u/2');
  assert.equal(conversationUrl('/u/1', 'abc123'), 'https://gemini.google.com/u/1/app/abc123');
  assert.equal(conversationUrl('', null), 'https://gemini.google.com/app');
});
