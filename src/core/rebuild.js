// Rebuild a graph from chats read off the chat site (pure; the UI reads the chats).
//
// Forks and merges made with the extension start a new chat whose first message quotes the
// conversation(s) it builds on (see prompts.js). That quote is exactly what the extension sent:
// the source's history up to the fork point. So a fork's source is the chat whose own messages
// end the quote, and the fork point is how many of them it quotes. Merges are matched branch by
// branch. Chats without such a first message are roots.
//
// What can't be recovered: card positions, which graph a chat was in, and names given to nodes
// (except names quoted in a child's first message, which the extension writes there).

import { norm, mdToPlain, autoTitle } from './util.js';
import { parseSeed, userKeyText, strategyOf, mergeTitle } from './prompts.js';
import { mergeTranscript } from './graph.js';

const key = m => m.role + ':' + norm(mdToPlain(m.role === 'user' ? userKeyText(m.text) : m.text)).slice(0, 200);

// Share of quoted messages that must match a candidate source (the fork point always must).
const MIN_SCORE = 0.75;

/**
 * The chat and fork point a quoted history was taken from, or null.
 * `history` is the source's history up to the fork point, as the extension quoted it.
 */
function findSource(history, self, items, title) {
  const hk = history.map(key);
  let best = null;
  for (const p of items) {
    if (p === self) continue;
    const inh = p.inherited; // keys of what p itself was given as context (a fork's quote)
    const at = hk.length - inh.length;
    if (at < 1 || at > p.keys.length || p.keys[at - 1] !== hk[hk.length - 1]) continue;
    let same = 0;
    for (let i = 0; i < inh.length; i++) if (inh[i] === hk[i]) same++;
    for (let i = 0; i < at; i++) if (p.keys[i] === hk[inh.length + i]) same++;
    const score = same / hk.length;
    if (score < MIN_SCORE) continue;
    const named = !!title && p.names.includes(norm(title));
    if (!best || score > best.score || (score === best.score && named && !best.named)) best = { p, at, score, named };
  }
  return best;
}

/**
 * chats: [{ id, title, messages: [{ role, text }] }], oldest first, each as read from its page.
 * Returns { nodes, stats }. nodes are in creation order (sources before what builds on them):
 *   { chatId, title, kind: 'root'|'fork'|'merge', parents: [{ chatId, at }], messages,
 *     notice (set when a source wasn't among the chats), standalone (linked to no other chat) }
 */
export function rebuildFromChats(chats) {
  const items = chats.filter(c => c.messages?.some(m => m.text?.trim())).map((c, order) => {
    const first = c.messages.find(m => m.text?.trim());
    const seed = first.role === 'user' ? parseSeed(first.text) : null;
    const own = mergeTranscript([], c.messages); // a seeded first message becomes what the user typed
    return {
      c, order, seed, own, keys: own.map(key),
      inherited: seed?.type === 'fork' ? seed.history.map(key) : [],
      names: [c.title, own.find(m => m.role === 'user')?.text].filter(Boolean).map(t => norm(t)).concat(own[0] ? [norm(autoTitle(own[0].text))] : []),
    };
  });

  // Link each fork and merge to its sources.
  const link = new Map(); // item → { kind, parents: [{ p, at, title }], missing }
  for (const it of items) {
    if (!it.seed) { link.set(it, { kind: 'root', parents: [], missing: 0 }); continue; }
    const sources = it.seed.type === 'fork' ? [{ title: it.seed.sourceTitle, messages: it.seed.history }] : it.seed.branches;
    const found = sources.map(s => ({ s, hit: s.messages.length ? findSource(s.messages, it, items, s.title) : null }));
    link.set(it, {
      kind: it.seed.type,
      parents: found.filter(f => f.hit).map(f => ({ p: f.hit.p, at: f.hit.at, title: f.s.title })),
      missing: found.filter(f => !f.hit).length,
      total: sources.length,
    });
  }

  // Never keep a cycle (it would take a wrong match to make one).
  const reaches = (from, target, seen = new Set()) => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return link.get(from).parents.some(x => reaches(x.p, target, seen));
  };
  for (const it of items) {
    const l = link.get(it);
    const ok = l.parents.filter(x => !reaches(x.p, it));
    l.missing += l.parents.length - ok.length;
    l.parents = ok;
  }

  const unresolved = it => link.get(it).missing > 0;
  const children = new Map(items.map(it => [it, []]));
  for (const it of items) for (const x of link.get(it).parents) children.get(x.p).push({ child: it, title: x.title });

  // Sources first, then oldest first.
  const order = [];
  const placed = new Set();
  const place = it => {
    if (placed.has(it)) return;
    placed.add(it);
    for (const x of link.get(it).parents) place(x.p);
    order.push(it);
  };
  [...items].sort((a, b) => a.order - b.order).forEach(place);

  const titles = new Map();
  const nodes = order.map(it => {
    const l = link.get(it);
    const kind = unresolved(it) ? 'root' : l.kind;
    // The name a child quoted for it is the node's name at the time (the newest child wins).
    const quoted = children.get(it).filter(x => x.title).sort((a, b) => b.child.order - a.child.order)[0]?.title;
    const firstUser = it.own.find(m => m.role === 'user')?.text || '';
    const title = quoted
      || (kind === 'merge' ? mergeTitle(strategyOf(it.seed.instruction), l.parents.map(x => titles.get(x.p))) : '')
      || (firstUser ? autoTitle(firstUser) : '') || it.c.title || 'Untitled';
    titles.set(it, title);

    let messages = it.own;
    let notice = null;
    if (kind === 'merge') {
      messages = [{ role: 'user', merge: true, text: it.seed.instruction }, ...it.own.slice(1)];
    } else if (unresolved(it)) {
      // Keep the quoted conversation in the first message, so its context isn't lost.
      messages = [{ role: 'user', text: it.c.messages.find(m => m.text?.trim()).text }, ...it.own.slice(1)];
      notice = l.kind === 'fork'
        ? `Rebuilt without its link: the chat it was forked from${l.parents.length || !it.seed.sourceTitle ? '' : ` (“${it.seed.sourceTitle}”)`} wasn’t among the chats read. Its first message still carries that conversation.`
        : `Rebuilt without its links: ${l.missing} of the ${l.total} merged chats weren’t among the chats read. Its first message still carries their conversations.`;
    }
    return {
      chatId: it.c.id, title, kind, messages, notice,
      parents: kind === 'root' ? [] : l.parents.map(x => ({ chatId: x.p.c.id, at: x.at })),
      standalone: !it.seed && !children.get(it).length,
    };
  });

  const count = k => nodes.filter(n => n.kind === k).length;
  return {
    nodes,
    stats: {
      chats: nodes.length,
      forks: count('fork'),
      merges: count('merge'),
      unresolved: nodes.filter(n => n.notice).length,
      standalone: nodes.filter(n => n.standalone).length,
    },
  };
}
