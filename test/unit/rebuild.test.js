import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveHistory } from '../../src/core/graph.js';
import { buildForkPrompt, buildMergePrompt, parseSeed, parseTranscript, SEED_MARKER, STRATEGIES } from '../../src/core/prompts.js';
import { rebuildFromChats } from '../../src/core/rebuild.js';

const msgs = (...pairs) => pairs.flatMap(([u, m]) => [{ role: 'user', text: u }, ...(m ? [{ role: 'model', text: m }] : [])]);

/**
 * A graph made with the extension, and the chats it left on the site: each chat's page shows
 * the first message exactly as the extension sent it (the quoted context for forks and merges).
 */
function made() {
  const N = new Map();
  const add = (id, fields) => N.set(id, { id, kind: 'root', parents: [], messages: [], ...fields });
  add('r1', { title: 'Trip to Japan', messages: msgs(['Plan a trip to Japan', 'Day 1: **Tokyo**.\n\n- Shibuya\n- Asakusa'], ['Make it 10 days', 'Ten days: Tokyo, Kyoto, Osaka.']) });
  add('f1', { title: 'Cheaper version', kind: 'fork', parents: [{ id: 'r1', at: 4 }], messages: msgs(['Cheaper version', 'Hostels and rail pass.'], ['Even cheaper?', 'Camp.']) });
  add('f2', { title: 'Hokkaido instead', kind: 'fork', parents: [{ id: 'r1', at: 2 }], messages: msgs(['Hokkaido instead', 'Sapporo and Otaru.']) });
  add('f3', { title: 'Camping gear', kind: 'fork', parents: [{ id: 'f1', at: 4 }], messages: msgs(['Camping gear', 'Tent, stove.']) });
  add('m1', { title: 'Compare: Cheaper vs Hokkaido', kind: 'merge', parents: [{ id: 'f1', at: 2 }, { id: 'f2', at: 2 }], messages: [{ role: 'user', merge: true, text: STRATEGIES.compare.instruction }, { role: 'model', text: 'Cheaper wins on cost.' }] });
  add('f4', { title: 'After the comparison', kind: 'fork', parents: [{ id: 'm1', at: 2 }], messages: msgs(['After the comparison', 'Book the hostels.']) });
  add('m2', { title: 'Merge: all', kind: 'merge', parents: [{ id: 'm1', at: 2 }, { id: 'f3', at: 2 }], messages: [{ role: 'user', merge: true, text: 'Put it all together.' }, { role: 'model', text: 'Here is everything.' }] });

  const firstMessage = n => {
    if (n.kind === 'fork') {
      const p = N.get(n.parents[0].id);
      return buildForkPrompt({ history: effectiveHistory(N, p, n.parents[0].at, { assistant: 'Gemini' }), prompt: n.messages[0].text, sourceTitle: p.title, assistant: 'Gemini' });
    }
    if (n.kind === 'merge') {
      const sources = n.parents.map(pr => ({ title: N.get(pr.id).title, messages: effectiveHistory(N, N.get(pr.id), pr.at, { assistant: 'Gemini' }) }));
      return buildMergePrompt({ sources, instruction: n.messages[0].text, assistant: 'Gemini' });
    }
    return n.messages[0].text;
  };
  // Oldest first, as the rebuild expects; Gemini's own titles differ from the node names.
  const chats = [...N.values()].map(n => ({ id: 'c_' + n.id, title: 'Gemini title ' + n.id, messages: [{ role: 'user', text: firstMessage(n) }, ...n.messages.slice(1)] }));
  return { N, chats };
}

const byChat = nodes => Object.fromEntries(nodes.map(n => [n.chatId, n]));

test('parseSeed reads back forks and merges, including a merge quoted inside a fork', () => {
  const { chats } = made();
  const f3 = parseSeed(chats.find(c => c.id === 'c_f3').messages[0].text);
  assert.equal(f3.type, 'fork');
  assert.equal(f3.sourceTitle, 'Cheaper version');
  assert.equal(f3.prompt, 'Camping gear');
  assert.deepEqual(f3.history.map(m => m.text), ['Plan a trip to Japan', 'Day 1: **Tokyo**.\n\n- Shibuya\n- Asakusa', 'Make it 10 days', 'Ten days: Tokyo, Kyoto, Osaka.', 'Cheaper version', 'Hostels and rail pass.', 'Even cheaper?', 'Camp.']);

  const f4 = parseSeed(chats.find(c => c.id === 'c_f4').messages[0].text);
  assert.equal(f4.history.length, 2, 'the quoted merge prompt stays one message');
  assert.match(f4.history[0].text, /^Below are 2 separate conversation branches/);
  assert.match(f4.history[0].text, /\[My instruction\]\nCompare the branches above/);

  const m2 = parseSeed(chats.find(c => c.id === 'c_m2').messages[0].text);
  assert.equal(m2.type, 'merge');
  assert.equal(m2.instruction, 'Put it all together.');
  assert.deepEqual(m2.branches.map(b => b.title), ['Compare: Cheaper vs Hokkaido', 'Camping gear']);
  assert.equal(m2.branches[0].messages.length, 2, 'a merge inside a branch is kept whole');
  assert.equal(m2.branches[1].messages.length, 10);

  assert.equal(parseSeed('just a question'), null);
});

test('parseTranscript copes with a page that dropped blank lines', () => {
  const lines = ['User: hello', 'Gemini: hi', 'there', 'User: next', 'Gemini: done'];
  assert.deepEqual(parseTranscript(lines, 'Gemini'), [
    { role: 'user', text: 'hello' }, { role: 'model', text: 'hi\nthere' }, { role: 'user', text: 'next' }, { role: 'model', text: 'done' },
  ]);
});

test('rebuildFromChats links forks and merges to their sources and fork points', () => {
  const { N, chats } = made();
  const { nodes, stats } = rebuildFromChats(chats);
  const B = byChat(nodes);
  for (const n of N.values()) {
    const r = B['c_' + n.id];
    assert.equal(r.kind, n.kind, n.id);
    assert.deepEqual(r.parents, n.parents.map(p => ({ chatId: 'c_' + p.id, at: p.at })), n.id);
    assert.equal(r.notice, null, n.id);
  }
  // Sources come before what builds on them.
  const pos = id => nodes.findIndex(n => n.chatId === id);
  for (const n of nodes) for (const p of n.parents) assert.ok(pos(p.chatId) < pos(n.chatId));
  // Names quoted by children are recovered; others come from the first prompt or the strategy.
  assert.equal(B.c_r1.title, 'Trip to Japan');
  assert.equal(B.c_f1.title, 'Cheaper version');
  assert.equal(B.c_m1.title, 'Compare: Cheaper vs Hokkaido');
  assert.equal(B.c_f4.title, 'After the comparison');
  assert.equal(B.c_m2.title, 'Merge: Compare: Cheaper… + Camping gear');
  // Messages look like the extension's own: what the user typed, flagged.
  assert.deepEqual(B.c_f3.messages[0], { role: 'user', text: 'Camping gear', seeded: true });
  assert.deepEqual(B.c_m1.messages[0], { role: 'user', merge: true, text: STRATEGIES.compare.instruction });
  assert.deepEqual(stats, { chats: 7, forks: 4, merges: 2, unresolved: 0, standalone: 0 });
});

test('rebuilt nodes give the same context to new forks as the original graph', () => {
  const { N, chats } = made();
  const { nodes } = rebuildFromChats(chats);
  const R = new Map(nodes.map(n => [n.chatId, { ...n, id: n.chatId, parents: n.parents.map(p => ({ id: p.chatId, at: p.at })) }]));
  for (const n of N.values()) {
    const a = effectiveHistory(N, n, n.messages.length, { assistant: 'Gemini' });
    const b = effectiveHistory(R, R.get('c_' + n.id), n.messages.length, { assistant: 'Gemini' });
    assert.deepEqual(b.map(m => m.text), a.map(m => m.text), n.id);
  }
});

test('a source that was not read leaves the chat as a root that keeps its quoted context', () => {
  const { chats } = made();
  const { nodes, stats } = rebuildFromChats(chats.filter(c => c.id !== 'c_f1' && c.id !== 'c_f2'));
  const B = byChat(nodes);
  assert.equal(B.c_f3.kind, 'root');
  assert.match(B.c_f3.messages[0].text, /^\[AI Chat Graph · context\]/);
  assert.match(B.c_f3.notice, /forked from \(“Cheaper version”\) wasn’t among the chats read/);
  assert.equal(B.c_m1.kind, 'root');
  assert.match(B.c_m1.notice, /2 of the 2 merged chats/);
  // What was built on them still links to them.
  assert.deepEqual(B.c_f4.parents, [{ chatId: 'c_m1', at: 2 }]);
  assert.deepEqual(B.c_m2.parents, [{ chatId: 'c_m1', at: 2 }, { chatId: 'c_f3', at: 2 }]);
  assert.equal(stats.unresolved, 2);
});

test('chats from Gemini Graph (the old name) rebuild too; unrelated chats are marked standalone', () => {
  const { chats } = made();
  const old = chats.map(c => ({ ...c, messages: c.messages.map((m, i) => (i === 0 ? { ...m, text: m.text.replace(SEED_MARKER, '[Gemini Graph · context]') } : m)) }));
  old.push({ id: 'c_other', title: 'Recipe', messages: msgs(['Bake bread?', 'Yes.']) });
  const { nodes, stats } = rebuildFromChats(old);
  const B = byChat(nodes);
  assert.deepEqual(B.c_f3.parents, [{ chatId: 'c_f1', at: 4 }]);
  assert.equal(B.c_other.standalone, true);
  assert.equal(B.c_r1.standalone, false);
  assert.equal(stats.standalone, 1);
});

test('a reply that reads slightly differently now still matches', () => {
  const { chats } = made();
  const r1 = chats.find(c => c.id === 'c_r1');
  r1.messages[1] = { ...r1.messages[1], text: 'Day 1: Tokyo.\n\n* Shibuya\n* Asakusa' }; // other Markdown, same words
  const { nodes } = rebuildFromChats(chats);
  assert.deepEqual(byChat(nodes).c_f2.parents, [{ chatId: 'c_r1', at: 2 }]);
});
