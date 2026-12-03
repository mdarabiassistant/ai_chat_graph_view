import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mdToPlain, autoTitle, heuristicGist, clip, ago } from '../../src/core/util.js';
import gemini from '../../src/providers/gemini/provider.js';
import { PROVIDERS, providerById, providerForUrl } from '../../src/providers/index.js';
import { siteSettings, graphProvider, SITE_DEFAULTS } from '../../src/core/store.js';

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
  assert.equal(gemini.conversationIdFromPath('/app/a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
  assert.equal(gemini.conversationIdFromPath('/u/1/app/a1b2c3d4e5f6'), 'a1b2c3d4e5f6');
  assert.equal(gemini.conversationIdFromPath('/app'), null);
  assert.equal(gemini.accountPathFromPath('/u/2/app/x'), '/u/2');
  assert.equal(gemini.conversationUrl('/u/1', 'abc123'), 'https://gemini.google.com/u/1/app/abc123');
  assert.equal(gemini.conversationUrl('', null), 'https://gemini.google.com/app');
  assert.equal(gemini.newChatPath('/u/1/app/abc123'), '/u/1/app');
  assert.equal(gemini.conversationLinkSelector('abc123'), 'a[href$="/app/abc123"]');
});

test('every provider descriptor is complete and has a unique id and origin', () => {
  const fns = ['conversationIdFromPath', 'accountPathFromPath', 'conversationUrl', 'newChatPath', 'conversationLinkSelector'];
  for (const p of PROVIDERS) {
    for (const k of ['id', 'name', 'origin']) assert.equal(typeof p[k], 'string', `${p.id}.${k}`);
    assert.ok(Array.isArray(p.matches) && p.matches.length, `${p.id}.matches`);
    for (const f of fns) assert.equal(typeof p[f], 'function', `${p.id}.${f}`);
    assert.equal(new URL(p.origin).origin, p.origin, `${p.id}.origin is a bare origin`);
  }
  assert.equal(new Set(PROVIDERS.map(p => p.id)).size, PROVIDERS.length);
  assert.equal(new Set(PROVIDERS.map(p => p.origin)).size, PROVIDERS.length);
});

test('providers are found by id and by page URL; data without one is Gemini’s', () => {
  assert.equal(providerById('gemini'), gemini);
  assert.equal(providerById(undefined), gemini);
  assert.equal(providerById('nope'), null);
  assert.equal(providerForUrl('https://gemini.google.com/u/1/app/x'), gemini);
  assert.equal(providerForUrl('https://example.com/'), null);
  assert.equal(graphProvider({ id: 'g' }), 'gemini');
  assert.equal(graphProvider({ id: 'g', provider: 'other' }), 'other');
});

test('site settings: per-site values, defaults, and Gemini’s from before multi-site support', () => {
  assert.deepEqual(siteSettings({}, 'gemini'), SITE_DEFAULTS);
  // Older versions saved Gemini's model settings at the top level.
  const legacy = { workerHost: 'auto', newChatModel: 'Pro', newChatThinking: 'High' };
  assert.equal(siteSettings(legacy, 'gemini').newChatModel, 'Pro');
  assert.equal(siteSettings(legacy, 'gemini').newChatThinking, 'High');
  assert.equal(siteSettings(legacy, 'other').newChatModel, '');
  // Values saved per site win over the old top-level ones.
  const both = { ...legacy, sites: { gemini: { newChatModel: 'Fast' }, other: { newChatModel: 'X' } } };
  assert.equal(siteSettings(both, 'gemini').newChatModel, 'Fast');
  assert.equal(siteSettings(both, 'gemini').newChatThinking, 'High');
  assert.equal(siteSettings(both, 'other').newChatModel, 'X');
});
