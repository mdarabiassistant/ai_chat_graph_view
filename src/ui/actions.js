// Every user-level operation on graphs and nodes. Views call these; they update local state
// immediately (so the UI feels instant), persist to storage, and start chat jobs.

import { S, invalidate, graphNodes, toast } from './state.js';
import { store, graphProvider } from '../core/store.js';
import { uid, autoTitle, esc, clip, sleep } from '../core/util.js';
import { effectiveHistory, descendants, freeSpot, childrenOf, mergeTranscript, nodeByConversation, findModelMessage } from '../core/graph.js';
import { buildForkPrompt, buildMergePrompt } from '../core/prompts.js';
import { makeGist } from '../core/gist.js';
import * as G from '../page/dom.js';
import { site } from '../providers/active.js';
import { providerById } from '../providers/index.js';

const COL = 400;

const EXPORT_FORMAT = 'ai-chat-graph';
const LEGACY_EXPORT_FORMATS = ['gemini-graph']; // exports made before the project was renamed

async function save(n) {
  S.nodes.set(n.id, n);
  invalidate();
  await store.putNode(n);
  return n;
}

export async function patch(n, fields) {
  return save({ ...S.nodes.get(n.id), ...fields });
}

function newNode(fields) {
  const now = Date.now();
  return {
    id: uid('n'), graphId: S.graphId, title: 'New chat', kind: 'root', parents: [], x: 0, y: 0,
    conversationId: null, accountPath: S.accountPath, messages: [], status: 'draft', error: null,
    gist: '', unread: false, createdAt: now, lastAt: now, lastJob: null,
    ...fields,
  };
}

/* ---------------- graphs ---------------- */

/** Graphs that belong to the chat site open in this tab. */
export const siteGraphs = () => Object.values(S.graphs).filter(g => graphProvider(g) === site.id);

/** Storage key of the graph last shown on this site. */
export const lastGraphKey = () => `lastGraphId:${site.id}`;

export async function rememberGraph(id) {
  S.graphId = id;
  await chrome.storage.local.set({ [lastGraphKey()]: id });
  invalidate();
}

export async function createGraph(title = 'Untitled graph') {
  const g = { id: uid('g'), title, provider: site.id, createdAt: Date.now(), view: null };
  S.graphs[g.id] = g;
  await store.putGraph(g);
  await rememberGraph(g.id);
  return g;
}

export async function ensureGraph() {
  const cur = S.graphs[S.graphId];
  if (cur && graphProvider(cur) === site.id) return cur;
  const first = siteGraphs().sort((a, b) => b.createdAt - a.createdAt)[0];
  if (first) { await rememberGraph(first.id); return first; }
  return createGraph('My graph');
}

export async function renameGraph(id, title) {
  if (!S.graphs[id] || !title.trim()) return;
  S.graphs[id] = { ...S.graphs[id], title: title.trim() };
  invalidate();
  await store.patchGraph(id, { title: title.trim() });
}

export async function deleteGraph(id) {
  for (const n of [...S.nodes.values()]) {
    if (n.graphId !== id) continue;
    if (n.status === 'generating') chrome.runtime.sendMessage({ t: 'job:stop', nodeId: n.id }).catch(() => {});
    S.nodes.delete(n.id);
  }
  delete S.graphs[id];
  S.sel.clear();
  if (S.graphId === id) S.graphId = null;
  await store.removeGraph(id);
  await ensureGraph();
}

let viewSaveTimer = 0;
export function saveViewTransform(view) {
  const g = S.graphs[S.graphId];
  if (!g) return;
  g.view = view;
  clearTimeout(viewSaveTimer);
  const id = g.id;
  viewSaveTimer = setTimeout(() => store.patchGraph(id, { view }), 600);
}

/* ---------------- nodes ---------------- */

export async function createRoot() {
  await ensureGraph();
  const list = graphNodes();
  const pos = list.length
    ? freeSpot(list, S.sizeOf, Math.min(...list.map(n => n.x)), Math.max(...list.map(n => n.y + S.sizeOf(n.id).h)) + 60)
    : { x: 0, y: 0 };
  return save(newNode({ title: 'New chat', kind: 'root', ...pos }));
}

export async function forkNode(parent, at = parent.messages.length) {
  if (parent.status === 'draft') { toast('Send a first prompt before forking this node.'); return null; }
  const kids = childrenOf(S.nodes, parent.id);
  const y = kids.length ? Math.max(...kids.map(k => k.y + S.sizeOf(k.id).h + 40)) : parent.y;
  const pos = freeSpot(graphNodes(), S.sizeOf, parent.x + COL, y);
  return save(newNode({
    title: 'New branch', kind: 'fork', parents: [{ id: parent.id, at }], ...pos,
    accountPath: parent.accountPath || S.accountPath,
  }));
}

/** Send a prompt in a node: the first prompt of a fork carries its ancestors' conversation. */
export async function sendPrompt(n, text) {
  n = S.nodes.get(n.id);
  text = text.trim();
  if (!n || !text) return;
  if (n.status === 'generating') { toast('This node is still generating.'); return; }
  if (n.status === 'error' && !n.conversationId && n.messages.length) { toast('Retry the failed message first.'); return; }

  let prompt = text;
  const first = !n.conversationId;
  if (first && n.kind === 'fork') {
    const p = S.nodes.get(n.parents[0].id);
    const history = p ? effectiveHistory(S.nodes, p, n.parents[0].at, { assistant: site.name }) : [];
    prompt = buildForkPrompt({ history, prompt: text, sourceTitle: p?.title, assistant: site.name });
  }
  const renamed = n.status === 'draft' && /^(New chat|New branch)$/.test(n.title);
  const next = await save({
    ...n,
    title: renamed ? autoTitle(text) : n.title,
    messages: [...n.messages, { role: 'user', text, ...(first && n.kind === 'fork' ? { seeded: true } : {}) }],
    status: 'generating', error: null, unread: false, lastAt: Date.now(),
    lastJob: { prompt, conversationId: n.conversationId || null },
  });
  await startJob(next);
}

export async function retry(n) {
  n = S.nodes.get(n.id);
  if (!n?.lastJob || n.status === 'generating') return;
  // If the site already created the chat, re-send only the last message there.
  const lastUser = [...n.messages].reverse().find(m => m.role === 'user');
  const job = n.conversationId && lastUser
    ? { prompt: lastUser.text, conversationId: n.conversationId }
    : { prompt: n.lastJob.prompt, conversationId: null };
  const next = await save({ ...n, status: 'generating', error: null, lastAt: Date.now(), lastJob: job });
  await startJob(next);
}

async function startJob(n) {
  if (n.notice) n = await patch(n, { notice: null });
  S.live.set(n.id, { partial: '', startedAt: Date.now() });
  let res;
  try {
    res = await chrome.runtime.sendMessage({
      t: 'job:start',
      job: {
        provider: site.id, nodeId: n.id, prompt: n.lastJob.prompt, conversationId: n.lastJob.conversationId,
        accountPath: n.accountPath || S.accountPath, smartGist: S.settings.smartGist,
      },
    });
  } catch (e) {
    res = { error: `The extension was updated or restarted. Reload this ${site.name} tab and retry.` };
  }
  if (!res || res.error) {
    S.live.delete(n.id);
    await patch(n, { status: 'error', error: res?.error || 'Could not start the job.' });
  }
}

export function stop(n) {
  chrome.runtime.sendMessage({ t: 'job:stop', nodeId: n.id }).catch(() => {});
}

export async function createMerge(ids, title, instruction) {
  const ps = ids.map(id => S.nodes.get(id)).filter(Boolean);
  const busy = ps.find(p => p.status === 'generating');
  if (busy) { toast(`Wait for <b>${esc(clip(busy.title, 30))}</b> to finish before merging it.`); return null; }
  if (ps.length < 2) return null;
  const sources = ps.map(p => ({ title: p.title, messages: effectiveHistory(S.nodes, p, p.messages.length, { assistant: site.name }) }));
  const prompt = buildMergePrompt({ sources, instruction, assistant: site.name });
  const pos = freeSpot(graphNodes(), S.sizeOf, Math.max(...ps.map(p => p.x)) + COL, ps.reduce((s, p) => s + p.y, 0) / ps.length);
  const n = await save(newNode({
    title, kind: 'merge', parents: ps.map(p => ({ id: p.id, at: p.messages.length })), ...pos,
    accountPath: ps[0].accountPath || S.accountPath,
    messages: [{ role: 'user', merge: true, text: instruction }],
    status: 'generating', lastJob: { prompt, conversationId: null },
  }));
  await startJob(n);
  return n;
}

export async function rename(n, title) {
  title = title.trim();
  if (!title || title === n.title) return;
  await patch(n, { title });
}

export async function markRead(n) {
  if (n?.unread) await patch(n, { unread: false });
}

export async function moveNodes(list) {
  await store.putNodes(list.map(n => S.nodes.get(n.id)).filter(Boolean));
}

/** Delete nodes and everything built on them (the site's chats themselves are kept). */
export async function deleteNodes(ids) {
  const all = descendants(S.nodes, ids);
  const removed = [...all].map(id => S.nodes.get(id)).filter(Boolean);
  for (const n of removed) {
    if (n.status === 'generating') stop(n);
    S.nodes.delete(n.id);
    S.sel.delete(n.id);
  }
  if (all.has(S.pick)) S.pick = null;
  if (all.has(S.chatNodeId)) S.chatNodeId = null;
  invalidate();
  await store.removeNodes([...all]);
  const extra = removed.length - ids.length;
  toast(
    `Removed ${removed.length} node${removed.length === 1 ? '' : 's'}${extra > 0 ? ` (including ${extra} built on ${ids.length === 1 ? 'it' : 'them'})` : ''}. The ${site.name} chats stay in your history.`,
    'Undo',
    async () => {
      const restored = removed.map(n => (n.status === 'generating' ? { ...n, status: 'error', error: 'Stopped when the node was removed. Retry to send again.' } : n));
      for (const n of restored) S.nodes.set(n.id, n);
      invalidate();
      await store.putNodes(restored);
    },
    7000,
  );
}

/* ---------------- chat view ---------------- */

/**
 * An empty root node has nothing for the extension to send first, so chat view shows the
 * site's own new-chat page for it, untouched (with the site's model menu). The chat the user
 * starts there becomes the node's (see adoptNewChat).
 */
export const opensNatively = n => !!n && n.kind === 'root' && !n.conversationId && n.status === 'draft' && !n.messages.length;

export function setView(view) {
  S.view = view;
  if (view === 'chat') { S.pick = null; }
  sessionStorage.setItem('gg:view', view);
  invalidate();
}

export async function openInChat(n) {
  S.chatNodeId = n.id;
  S.sel = new Set([n.id]);
  setView('chat');
  await markRead(n);
  if (n.conversationId) await navigateToConversation(n);
}

/**
 * Show a conversation without reloading the page (a reload would stop branches running in
 * hidden frames): click its sidebar link if present, otherwise ask the page's router.
 */
/**
 * Bring S.convId / S.chatNodeId in line with the page URL. Called by the URL watcher and
 * right after the extension navigates, so a quick click can't act on stale state.
 */
export function applyUrl() {
  const conv = site.conversationIdFromPath(location.pathname);
  if (!S.convId && G.isGenerating()) newChatSentAt = Date.now();
  if (conv === S.convId) return false;
  const prev = S.convId;
  S.convId = conv;
  S.staleConv = null;
  const mapped = nodeByConversation(S.nodes, conv) || (conv && !prev ? adoptNewChat(conv) : null);
  if (mapped) S.chatNodeId = mapped.id;
  else if (conv) S.chatNodeId = null;
  else if (S.nodes.get(S.chatNodeId)?.conversationId) S.chatNodeId = null;
  invalidate();
  return true;
}

let newChatSentAt = 0; // last time the site's new-chat page was seen generating a reply

/**
 * The site gave the new-chat page a conversation id. If that page was showing an empty node
 * and the user sent a message there (rather than opening another chat), the chat is the node's.
 */
function adoptNewChat(conv) {
  const n = S.chatNodeId && S.nodes.get(S.chatNodeId);
  if (S.view !== 'chat' || !opensNatively(n)) return null;
  if (!G.isGenerating() && Date.now() - newChatSentAt > 60000) return null;
  const next = { ...n, conversationId: conv, accountPath: S.accountPath, model: site.models?.currentModelLabel() || '', lastAt: Date.now() };
  save(next);
  return next;
}

let navUntil = 0;
let navDepth = 0;
/** True while the extension itself is changing the page URL (so the URL watcher doesn't react). */
export const isNavigating = () => navDepth > 0 || Date.now() < navUntil;

/** Run `fn`, which moves the page between chats, without the URL watcher switching views. */
export async function whileNavigating(fn) {
  navDepth++;
  try {
    return await fn();
  } finally {
    navDepth--;
    navUntil = Date.now() + 1000;
    applyUrl();
  }
}

export async function navigateToConversation(n) {
  const id = n.conversationId;
  if (!id || S.convId === id) return;
  navUntil = Date.now() + 8000;
  try { await navigateInPlace(n, id); } finally { applyUrl(); navUntil = Date.now() + 1000; }
}

/** Show the site's own new-chat page (for an empty node) without reloading the page. */
export async function navigateToNewChat() {
  if (!S.convId) return;
  navUntil = Date.now() + 8000;
  try {
    window.postMessage({ __gg: 'navigate', url: site.newChatPath(location.pathname) }, location.origin);
    for (let i = 0; i < 20 && site.conversationIdFromPath(location.pathname); i++) await sleep(150);
    if (site.conversationIdFromPath(location.pathname)) G.q('newChat')?.click();
  } finally {
    applyUrl();
    navUntil = Date.now() + 1000;
  }
}

async function navigateInPlace(n, id) {
  const before = G.turns()[0]?.el || null;
  const url = site.conversationUrl(n.accountPath || S.accountPath, id);
  const link = document.querySelector(site.conversationLinkSelector(CSS.escape(id)));
  if (link) link.click();
  else window.postMessage({ __gg: 'navigate', url }, location.origin);
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 200));
    const first = G.turns()[0]?.el || null;
    if (site.conversationIdFromPath(location.pathname) === id && first && first !== before) return;
  }
  if (site.conversationIdFromPath(location.pathname) === id && G.turns().length) return;
  const running = [...S.nodes.values()].some(x => x.status === 'generating');
  const go = () => location.assign(url);
  if (!running) go();
  else toast('Opening this chat needs a page reload, which would stop branches that are generating.', 'Reload anyway', go, 9000);
}

/** Add the chat open in this tab to the current graph as a root node. */
export async function importCurrentChat() {
  const conv = S.convId;
  if (!conv) return null;
  const existing = nodeByConversation(S.nodes, conv);
  if (existing) return existing;
  await ensureGraph();
  toast('Reading the whole conversation…', null, null, 2500);
  await G.loadFullHistory();
  const messages = mergeTranscript([], G.readTranscript());
  const lastModel = [...messages].reverse().find(m => m.role === 'model');
  const firstUser = messages.find(m => m.role === 'user');
  const list = graphNodes();
  const pos = list.length
    ? freeSpot(list, S.sizeOf, Math.min(...list.map(n => n.x)), Math.max(...list.map(n => n.y + S.sizeOf(n.id).h)) + 60)
    : { x: 0, y: 0 };
  const n = await save(newNode({
    title: G.chatTitle() || autoTitle(firstUser?.text || 'Imported chat'),
    kind: 'root', ...pos, conversationId: conv, messages,
    status: messages.length ? 'done' : 'draft',
    gist: lastModel ? await makeGist(lastModel.text, { smart: S.settings.smartGist }) : '',
  }));
  S.chatNodeId = n.id;
  toast(`Added <b>${esc(clip(n.title, 40))}</b> to the graph.`);
  return n;
}

/** Fork from a reply shown in the site's own chat view. */
export async function forkFromPage(responseText) {
  applyUrl();
  let n = S.chatNodeId && S.nodes.get(S.chatNodeId);
  if (!n || n.conversationId !== S.convId) n = await importCurrentChat();
  if (!n) return;
  let idx = findModelMessage(n.messages, responseText);
  if (idx < 0) {
    // The reply isn't in the stored copy yet (e.g. chatted here before syncing): sync first.
    const merged = mergeTranscript(n.messages, G.readTranscript());
    if (merged !== n.messages) n = await patch(n, { messages: merged });
    idx = findModelMessage(n.messages, responseText);
  }
  const child = await forkNode(n, idx >= 0 ? idx + 1 : n.messages.length);
  if (child) { S.chatNodeId = child.id; S.sel = new Set([child.id]); invalidate(); }
}

/* ---------------- export / import ---------------- */

export function exportGraph() {
  const g = S.graphs[S.graphId];
  if (!g) return;
  const data = { format: EXPORT_FORMAT, version: 1, exportedAt: new Date().toISOString(), graph: { ...g, provider: graphProvider(g) }, nodes: graphNodes() };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${g.title.replace(/[^\w\- ]+/g, '').trim() || 'graph'}.ai-chat-graph.json`;
  S.root.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export async function importGraphFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { toast('That file is not valid JSON.'); return; }
  if (![EXPORT_FORMAT, ...LEGACY_EXPORT_FORMATS].includes(data?.format) || !Array.isArray(data.nodes)) { toast('That file is not an AI Chat Graph export.'); return; }
  const provider = graphProvider(data.graph);
  const owner = providerById(provider);
  if (!owner) { toast('That graph was made on a chat site this version doesn’t support.'); return; }
  const g = { id: uid('g'), title: (data.graph?.title || 'Imported graph') + ' (imported)', provider, createdAt: Date.now(), view: data.graph?.view || null };
  const ids = new Map(data.nodes.map(n => [n.id, uid('n')]));
  const nodes = data.nodes.map(n => ({
    ...n, id: ids.get(n.id), graphId: g.id,
    parents: (n.parents || []).filter(p => ids.has(p.id)).map(p => ({ ...p, id: ids.get(p.id) })),
    status: n.status === 'generating' ? 'error' : n.status,
    error: n.status === 'generating' ? 'Was generating when exported. Retry to send again.' : n.error,
  }));
  S.graphs[g.id] = g;
  for (const n of nodes) S.nodes.set(n.id, n);
  await store.putGraph(g);
  await store.putNodes(nodes);
  if (provider !== site.id) {
    toast(`Imported <b>${esc(g.title)}</b>. It's a ${esc(owner.name)} graph, so it shows up when you open ${esc(owner.name)}.`, null, null, 9000);
    return;
  }
  await rememberGraph(g.id);
  toast(`Imported <b>${esc(g.title)}</b> with ${nodes.length} nodes.`);
}
