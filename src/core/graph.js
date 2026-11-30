// Pure graph logic. A node is a record like:
//   { id, graphId, title, kind: 'root'|'fork'|'merge', parents: [{ id, at }], x, y,
//     conversationId, accountPath, messages: [{ role: 'user'|'model', text, seeded?, merge?, stopped? }],
//     status: 'draft'|'generating'|'done'|'error', error, gist, unread, createdAt, lastAt, lastJob }
//
// `parents[i].at` is how many of that parent's own messages the child builds on.
// A fork shows (and sends) its first parent's conversation up to `at`; a merge starts a
// fresh conversation with every parent's conversation attached as context.

import { norm, mdToPlain } from './util.js';
import { buildMergePrompt, isSeed, seedTail } from './prompts.js';

export const nodesInGraph = (nodes, graphId) => [...nodes.values()].filter(n => n.graphId === graphId);
export const childrenOf = (nodes, id) => [...nodes.values()].filter(n => n.parents.some(p => p.id === id));
export const nodeByConversation = (nodes, conversationId) =>
  conversationId ? [...nodes.values()].find(n => n.conversationId === conversationId) || null : null;

/** Messages a fork shows from its ancestors (for display). */
export function inherited(nodes, n, seen = new Set()) {
  if (n.kind !== 'fork' || !n.parents.length || seen.has(n.id)) return [];
  seen.add(n.id);
  const { id, at } = n.parents[0];
  const p = nodes.get(id);
  if (!p) return [];
  return [...inherited(nodes, p, seen), ...p.messages.slice(0, at).map((m, i) => ({ ...m, from: p.id, idx: i }))];
}

export const transcript = (nodes, n) => [...inherited(nodes, n), ...n.messages.map((m, i) => ({ ...m, from: n.id, idx: i }))];
export const turnCount = (nodes, n) => transcript(nodes, n).filter(m => m.role === 'user').length;

/** Root → … → n, following first parents of forks. */
export function lineage(nodes, n) {
  const chain = [];
  const seen = new Set();
  let c = n;
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    chain.unshift(c);
    c = c.kind === 'fork' ? nodes.get(c.parents[0]?.id) : null;
  }
  return chain;
}

/** The given ids plus everything built on top of them. */
export function descendants(nodes, ids) {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes.values()) {
      if (!out.has(n.id) && n.parents.some(p => out.has(p.id))) { out.add(n.id); grew = true; }
    }
  }
  return out;
}

const plainMsg = m => ({ role: m.role, text: m.text });

/**
 * What the assistant should treat as history when continuing from `n` after its first `upto`
 * own messages. Forks flatten their ancestry; a merge contributes the exact context it was given.
 * `assistant` is the site's name, used to label its turns inside merge context.
 */
export function effectiveHistory(nodes, n, upto = n.messages.length, { assistant = 'Assistant', depth = 0 } = {}) {
  if (depth > 64) return [];
  const own = n.messages.slice(0, upto).filter(m => m.text && m.text.trim());
  if (n.kind === 'fork' && n.parents[0]) {
    const p = nodes.get(n.parents[0].id);
    const base = p ? effectiveHistory(nodes, p, n.parents[0].at, { assistant, depth: depth + 1 }) : [];
    return [...base, ...own.map(plainMsg)];
  }
  if (n.kind === 'merge' && own.length) {
    const sources = n.parents
      .map(pr => ({ pr, s: nodes.get(pr.id) }))
      .filter(x => x.s)
      .map(({ pr, s }) => ({ title: s.title, messages: effectiveHistory(nodes, s, pr.at, { assistant, depth: depth + 1 }) }));
    const first = { role: 'user', text: buildMergePrompt({ sources, instruction: own[0].text, withMarker: false, assistant }) };
    return [first, ...own.slice(1).map(plainMsg)];
  }
  return own.map(plainMsg);
}

/** Layered left-to-right layout: column = depth, rows centred on their parents. */
export function tidyLayout(list, sizeOf, { colWidth = 400, gap = 44 } = {}) {
  const byId = new Map(list.map(n => [n.id, n]));
  const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
  const depth = new Map();
  const d = n => {
    if (depth.has(n.id)) return depth.get(n.id);
    depth.set(n.id, 0);
    const ps = n.parents.map(p => byId.get(p.id)).filter(Boolean);
    const v = ps.length ? Math.max(...ps.map(p => d(p) + 1)) : 0;
    depth.set(n.id, v);
    return v;
  };
  sorted.forEach(d);
  const cols = [];
  sorted.forEach(n => (cols[depth.get(n.id)] ??= []).push(n));
  const target = new Map();
  // Roots stack vertically in column 0.
  cols.forEach((col, i) => {
    if (!col) return;
    const want = new Map();
    col.forEach(n => {
      const ps = n.parents.map(p => target.get(p.id)).filter(Boolean);
      want.set(n.id, ps.length ? ps.reduce((s, p) => s + p.y + p.h / 2, 0) / ps.length : null);
    });
    col.sort((a, b) => (want.get(a.id) ?? 0) - (want.get(b.id) ?? 0) || a.createdAt - b.createdAt);
    let cur = -Infinity;
    const placed = [];
    col.forEach(n => {
      const h = sizeOf(n.id).h;
      const w = want.get(n.id);
      const desired = w == null ? (cur === -Infinity ? 0 : cur) : w - h / 2;
      const y = Math.max(desired, cur);
      placed.push({ n, y, h, w });
      cur = y + h + gap;
    });
    const anchored = placed.filter(p => p.w != null);
    const shift = anchored.length ? anchored.reduce((s, p) => s + (p.w - (p.y + p.h / 2)), 0) / anchored.length : 0;
    placed.forEach(p => target.set(p.n.id, { x: i * colWidth, y: Math.round(p.y + shift), h: p.h }));
  });
  return target;
}

/** First position at or below (x, y) that doesn't overlap an existing node. */
export function freeSpot(list, sizeOf, x, y, skipId) {
  for (let guard = 0; guard < 60; guard++) {
    const hit = list.find(o => {
      if (o.id === skipId) return false;
      const s = sizeOf(o.id);
      return Math.abs(o.x - x) < s.w - 10 && y < o.y + s.h + 30 && o.y < y + 200;
    });
    if (!hit) return { x: Math.round(x), y: Math.round(y) };
    y = hit.y + sizeOf(hit.id).h + 40;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

const msgKey = m => {
  const text = m.role === 'user' && isSeed(m.text) ? seedTail(m.text) : m.text;
  return m.role + ':' + norm(mdToPlain(text)).slice(0, 160);
};

/**
 * Bring a stored transcript up to date with what the chat page shows. The page may show
 * only the most recent turns (older ones load lazily), so we find the stored tail in the
 * page and append whatever follows it. If nothing lines up, the stored copy wins.
 */
export function mergeTranscript(stored, fromPage) {
  const page = fromPage
    .filter(m => m.text && m.text.trim())
    .map(m => (m.role === 'user' && isSeed(m.text) ? { role: 'user', text: seedTail(m.text), seeded: true } : { role: m.role, text: m.text }));
  if (!stored.length) return page;
  const lastKey = msgKey(stored[stored.length - 1]);
  for (let j = page.length - 1; j >= 0; j--) {
    if (msgKey(page[j]) === lastKey) {
      const tail = page.slice(j + 1);
      if (!tail.length) {
        // Same length; refresh the last model reply in case it was captured before it finished.
        const last = stored[stored.length - 1];
        if (last.role === 'model' && page[j].text.length > last.text.length) return [...stored.slice(0, -1), { ...last, text: page[j].text }];
        return stored;
      }
      return [...stored, ...tail];
    }
  }
  return stored;
}

/** Index (within node.messages) of the model message matching `text`, searching from the end. */
export function findModelMessage(messages, text) {
  const k = 'model:' + norm(mdToPlain(text)).slice(0, 160);
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'model' && msgKey(messages[i]) === k) return i;
  return -1;
}
