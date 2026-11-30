import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchScore, bestChoice, choiceKind } from '../../src/providers/gemini/models.js';

const c = (path, fields = {}) => ({ picker: 'model', path, title: path.at(-1), submenu: false, ...fields });

const MENU = [
  c(['Fast']),
  c(['Thinking']),
  c(['Pro']),
  c(['Deep Think'], { disabled: true }),
  c(['Thinking level'], { submenu: true }),
  c(['Thinking level', 'Low']),
  c(['Thinking level', 'High']),
];

test('matchScore prefers exact, then prefix, then whole words; ignores case and spacing', () => {
  assert.equal(matchScore('Pro', 'pro'), 3);
  assert.equal(matchScore('  Deep   Think ', 'deep think'), 3);
  assert.equal(matchScore('Pro 3.1', 'Pro'), 2);
  assert.equal(matchScore('Pro', 'Pro (preview)'), 2);
  assert.equal(matchScore('3.1 Pro', 'Pro'), 1);
  assert.equal(matchScore('Problem solver', 'Pro'), 0);
  assert.equal(matchScore('Pro', ''), 0);
});

test('choiceKind: thinking submenu and separate thinking menu are thinking; the rest is model', () => {
  assert.equal(choiceKind(c(['Pro'])), 'model');
  assert.equal(choiceKind(c(['Thinking'])), 'model'); // a top-level mode, not a level
  assert.equal(choiceKind(c(['Thinking level', 'High'])), 'thinking');
  assert.equal(choiceKind(c(['Reasoning effort', 'Medium'])), 'thinking');
  assert.equal(choiceKind(c(['More models', '2.5 Flash'])), 'model');
  assert.equal(choiceKind(c(['High'], { picker: 'thinking' })), 'thinking');
});

test('bestChoice picks within the requested kind and never returns a submenu', () => {
  assert.deepEqual(bestChoice(MENU, 'pro', 'model').path, ['Pro']);
  assert.deepEqual(bestChoice(MENU, 'Thinking', 'model').path, ['Thinking']);
  assert.deepEqual(bestChoice(MENU, 'High', 'thinking').path, ['Thinking level', 'High']);
  assert.equal(bestChoice(MENU, 'Medium', 'thinking'), null);
  assert.ok(MENU.includes(bestChoice(MENU, 'Thinking', 'thinking'))); // falls back to the mode; never the submenu itself
  assert.equal(bestChoice(MENU, 'Thinking', 'thinking').submenu, false);
  assert.equal(bestChoice(MENU, 'Ultra', 'model'), null);
});

test('bestChoice falls back to any kind when the label only exists elsewhere', () => {
  // e.g. the user saved "High" as the model by mistake, or Gemini moved it.
  assert.deepEqual(bestChoice(MENU, 'High', 'model').path, ['Thinking level', 'High']);
});

test('bestChoice prefers the closer match over menu order', () => {
  const menu = [c(['3.1 Pro']), c(['Pro'])];
  assert.deepEqual(bestChoice(menu, 'Pro', 'model').path, ['Pro']);
});

test('bestChoice still returns disabled items, so the caller can say why it cannot use them', () => {
  assert.equal(bestChoice(MENU, 'Deep Think', 'model').disabled, true);
});
