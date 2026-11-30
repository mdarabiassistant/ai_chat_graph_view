import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inherited, transcript, lineage, descendants, effectiveHistory, tidyLayout, freeSpot,
  mergeTranscript, findModelMessage, nodeByConversation,
} from '../../src/core/graph.js';
import { buildForkPrompt, buildMergePrompt, isSeed, seedTail, SEED_MARKER, mergeTitle } from '../../src/core/prompts.js';

const node = (id, fields = {}) => ({ id, graphId: 'g', title: id, kind: 'root', parents: [], x: 0, y: 0, messages: [], status: 'done', createdAt: +id.replace(/\D/g, '') || 0, ...fields });
const msgs = (...pairs) => pairs.flatMap(([u, m]) => [{ role: 'user', text: u }, ...(m ? [{ role: 'model', text: m }] : [])]);

function sample() {
  const nodes = new Map();
  const add = n => nodes.set(n.id, n);
  add(node('r1', { messages: msgs(['q1', 'a1'], ['q2', 'a2']) }));
  add(node('f2', { kind: 'fork', parents: [{ id: 'r1', at: 4 }], messages: msgs(['q3', 'a3']) }));
  add(node('f3', { kind: 'fork', parents: [{ id: 'r1', at: 2 }], messages: msgs(['q4', 'a4']) }));
  add(node('f4', { kind: 'fork', parents: [{ id: 'f2', at: 2 }], messages: msgs(['q5']) }));
  add(node('m5', { kind: 'merge', parents: [{ id: 'f2', at: 2 }, { id: 'f3', at: 2 }], messages: [{ role: 'user', merge: true, text: 'combine' }, { role: 'model', text: 'merged' }] }));
  add(node('f6', { kind: 'fork', parents: [{ id: 'm5', at: 2 }], messages: msgs(['q6', 'a6']) }));
  return nodes;
}

test('forks inherit their parent conversation up to the fork point', () => {
  const N = sample();
  assert.deepEqual(inherited(N, N.get('f3')).map(m => m.text), ['q1', 'a1']);
  assert.deepEqual(transcript(N, N.get('f4')).map(m => m.text), ['q1', 'a1', 'q2', 'a2', 'q3', 'a3', 'q5']);
  assert.deepEqual(inherited(N, N.get('m5')), [], 'merges do not inherit as plain messages');
});

test('lineage follows first parents of forks and stops at merges', () => {
  const N = sample();
  assert.deepEqual(lineage(N, N.get('f4')).map(n => n.id), ['r1', 'f2', 'f4']);
  assert.deepEqual(lineage(N, N.get('f6')).map(n => n.id), ['m5', 'f6']);
});

test('descendants include merge children of any parent', () => {
  const N = sample();
  assert.deepEqual([...descendants(N, ['f3'])].sort(), ['f3', 'f6', 'm5']);
  assert.deepEqual([...descendants(N, ['r1'])].length, 6);
});

test('effective history flattens forks and embeds merge context', () => {
  const N = sample();
  assert.deepEqual(effectiveHistory(N, N.get('f2')).map(m => m.text), ['q1', 'a1', 'q2', 'a2', 'q3', 'a3']);
  assert.deepEqual(effectiveHistory(N, N.get('f2'), 1).map(m => m.text), ['q1', 'a1', 'q2', 'a2', 'q3']);
  const h = effectiveHistory(N, N.get('f6'));
  assert.equal(h.length, 4);
  assert.match(h[0].text, /Branch 1: "f2"/);
  assert.match(h[0].text, /Branch 2: "f3"/);
  assert.match(h[0].text, /User: q3/);
  assert.match(h[0].text, /\[My instruction\]\ncombine$/);
  assert.ok(!h[0].text.includes(SEED_MARKER), 'nested merge context is not marked as a seed');
  assert.deepEqual(h.slice(1).map(m => m.text), ['merged', 'q6', 'a6']);
});

test('fork prompt round-trips through the seed marker', () => {
  const p = buildForkPrompt({ history: msgs(['hello', 'hi']), prompt: 'what next?', sourceTitle: 'Kickoff', assistant: 'Gemini' });
  assert.ok(isSeed(p));
  assert.equal(seedTail(p), 'what next?');
  assert.match(p, /User: hello\n\nGemini: hi/);
  assert.match(p, /between me \(User\) and you \(Gemini\)/);
  // Another site's name labels its turns; without one, a neutral label is used.
  assert.match(buildForkPrompt({ history: msgs(['hello', 'hi']), prompt: 'q', assistant: 'ChatGPT' }), /User: hello\n\nChatGPT: hi/);
  assert.match(buildForkPrompt({ history: msgs(['hello', 'hi']), prompt: 'q' }), /User: hello\n\nAssistant: hi/);
  // Chats created before the project was renamed still count as seeded.
  const old = p.replace(SEED_MARKER, '[Gemini Graph · context]');
  assert.ok(isSeed(old));
  assert.equal(seedTail(old), 'what next?');
  assert.equal(buildForkPrompt({ history: [], prompt: 'plain' }), 'plain', 'no history → no seed');
  const mp = buildMergePrompt({ sources: [{ title: 'A', messages: msgs(['x', 'y']) }, { title: 'B', messages: [] }], instruction: 'merge them' });
  assert.ok(isSeed(mp));
  assert.equal(seedTail(mp), 'merge them');
  assert.equal(mergeTitle('compare', ['Budget version long title', 'Hokkaido']), 'Compare: Budget version lo… vs Hokkaido');
});

test('mergeTranscript appends only the turns after the stored tail', () => {
  const stored = msgs(['q1', 'a1'], ['q2', 'a2']);
  const page = msgs(['q2', 'a2'], ['q3', 'a3']); // page shows only recent turns
  assert.deepEqual(mergeTranscript(stored, page).map(m => m.text), ['q1', 'a1', 'q2', 'a2', 'q3', 'a3']);
  assert.equal(mergeTranscript(stored, msgs(['zz', 'yy'])), stored, 'no overlap → stored wins');
  assert.equal(mergeTranscript(stored, stored), stored, 'nothing new → same array');
  const longer = mergeTranscript(msgs(['q1', 'partial']), [{ role: 'user', text: 'q1' }, { role: 'model', text: 'partial' }]);
  assert.equal(longer.length, 2);
});

test('mergeTranscript recognises a seeded first message', () => {
  const seeded = buildForkPrompt({ history: msgs(['a', 'b']), prompt: 'branch q' });
  const stored = [{ role: 'user', text: 'branch q', seeded: true }];
  const page = [{ role: 'user', text: seeded }, { role: 'model', text: 'branch a' }];
  assert.deepEqual(mergeTranscript(stored, page).map(m => m.text), ['branch q', 'branch a']);
  const imported = mergeTranscript([], page);
  assert.deepEqual(imported[0], { role: 'user', text: 'branch q', seeded: true });
});

test('findModelMessage matches a reply by its text', () => {
  const m = msgs(['q1', '**Bold** answer one'], ['q2', 'answer two']);
  assert.equal(findModelMessage(m, 'Bold answer one'), 1);
  assert.equal(findModelMessage(m, 'answer two'), 3);
  assert.equal(findModelMessage(m, 'nope'), -1);
});

test('tidyLayout puts depth in columns and never overlaps within a column', () => {
  const N = sample();
  const size = () => ({ w: 276, h: 190 });
  const pos = tidyLayout([...N.values()], size);
  assert.equal(pos.get('r1').x, 0);
  assert.equal(pos.get('f2').x, 400);
  assert.equal(pos.get('m5').x, 800);
  assert.equal(pos.get('f6').x, 1200);
  const col1 = ['f2', 'f3'].map(id => pos.get(id).y).sort((a, b) => a - b);
  assert.ok(col1[1] - col1[0] >= 190 + 44);
});

test('freeSpot steps past occupied space', () => {
  const list = [node('a1', { x: 400, y: 0 }), node('a2', { x: 400, y: 230 })];
  const spot = freeSpot(list, () => ({ w: 276, h: 190 }), 400, 0);
  assert.ok(spot.y >= 230 + 190);
  assert.deepEqual(freeSpot(list, () => ({ w: 276, h: 190 }), 900, 0), { x: 900, y: 0 });
});

test('nodeByConversation', () => {
  const N = sample();
  N.get('f3').conversationId = 'abc123';
  assert.equal(nodeByConversation(N, 'abc123').id, 'f3');
  assert.equal(nodeByConversation(N, null), null);
});
