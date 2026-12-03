// Chat view. The site's own chat stays in charge; the extension adds:
//   • a floating bar with the Graph/Chat switch, the node's lineage and status
//   • a "Branches" drawer (parents, siblings, children, fork/merge actions)
//   • "Fork from here" on every reply, and collapsing of carried-over context in forked chats
//   • a panel for nodes that have no chat on the site yet (drafts, or the first reply in progress)
//   • syncing of turns the user sends directly in the site's chat back into the node

import { S, invalidate, onRender, $, currentGraph } from './state.js';
import * as A from './actions.js';
import { ic, chipHTML, threadHTML, statusKey, nodeSubtitle } from './render.js';
import { esc, clip, sleep, autoTitle } from '../core/util.js';
import { lineage, childrenOf, nodeByConversation, mergeTranscript } from '../core/graph.js';
import { isSeed, seedTail } from '../core/prompts.js';
import { makeGist } from '../core/gist.js';
import { handleThreadClick } from './inspector.js';
import { startPick, focusNode, startRename } from './graph-view.js';
import { wireComposer } from './composer.js';
import * as G from '../page/dom.js';
import { site } from '../providers/active.js';

let drawerOpen = false;
let navigatingFor = null;

export function mountChatView() {
  $('#chatbar').addEventListener('click', onBarClick);
  $('#chatbar').addEventListener('dblclick', e => {
    if (e.target.classList.contains('cur')) {
      const n = barNode();
      if (n) startRename(e.target, n);
    }
  });
  $('#drawer').addEventListener('click', onDrawerClick);
  $('#draftView').addEventListener('click', e => {
    if (e.target.closest('#draftCrumbs')) return onBarClick(e);
    handleThreadClick(e, 'chat');
  });
  wireComposer($('#draftInput'), $('#draftSend'), () => S.nodes.get(S.chatNodeId));
  onRender(render);
  injectPageStyles();
  document.addEventListener('click', onForkHereClick, true);
  new MutationObserver(schedulePageDecor).observe(document.body, { childList: true, subtree: true });
  schedulePageDecor();
  setInterval(watchNativeGeneration, 800);
}

/** Node whose chat is open in this tab, if any. */
const barNode = () => (S.chatNodeId && S.nodes.get(S.chatNodeId)) || nodeByConversation(S.nodes, S.convId);

export function showsDraftPanel() {
  const n = S.chatNodeId && S.nodes.get(S.chatNodeId);
  if (S.view !== 'chat' || !n || A.opensNatively(n)) return false;
  return !n.conversationId || (n.status === 'generating' && S.convId !== n.conversationId);
}

/* ---------------- rendering ---------------- */

function render() {
  const chat = S.view === 'chat';
  const draft = showsDraftPanel();
  $('#chatbar').classList.toggle('on', chat && !draft);
  $('#drawer').classList.toggle('on', chat && drawerOpen);
  if (!chat) return;

  // A node with a finished chat on the site should be shown natively.
  const n = S.chatNodeId && S.nodes.get(S.chatNodeId);
  if (n && !draft && n.conversationId && S.convId !== n.conversationId && navigatingFor !== n.id) {
    navigatingFor = n.id;
    A.navigateToConversation(n).finally(() => { navigatingFor = null; });
  }
  // An empty node is shown as the site's own new-chat page.
  if (A.opensNatively(n) && S.convId && navigatingFor !== n.id) {
    navigatingFor = n.id;
    A.navigateToNewChat().finally(() => { navigatingFor = null; });
  }

  const crumbs = crumbsHTML(barNode());
  if (draft) {
    if (!$('#draftCrumbs .cur')?.isContentEditable) $('#draftCrumbs').innerHTML = crumbs;
    renderDraft(n);
  } else if (!$('#chatbar .cur')?.isContentEditable) {
    $('#chatbar').innerHTML = crumbs;
  }
  if (drawerOpen) renderDrawer(barNode());
}

function crumbsHTML(n) {
  const seg = `<div class="seg mini"><button data-view="graph">${ic('graph')}Graph</button><button class="on" data-view="chat">${ic('chat')}Chat</button></div>`;
  if (!n) {
    if (!S.convId) return seg + `<span class="hint">New ${esc(site.name)} chat. It isn't part of a graph.</span>`;
    const g = currentGraph();
    return seg + `<span class="hint">This chat isn't in a graph.</span><button class="btn sm primary" data-bar="import">${ic('addchat')}Add to ${esc(clip(g?.title || 'graph', 24))}</button>`;
  }
  let path = '';
  if (n.kind === 'merge') {
    path = n.parents.map(p => S.nodes.get(p.id)).filter(Boolean)
      .map(p => `<button class="c" data-open="${p.id}">${esc(clip(p.title, 18))}</button>`).join('<span class="plus">+</span>') + ic('chevron');
  } else {
    path = lineage(S.nodes, n).slice(0, -1).map(c => `<button class="c" data-open="${c.id}">${esc(clip(c.title, 18))}</button>${ic('chevron')}`).join('');
  }
  const kids = childrenOf(S.nodes, n.id).length;
  const stale = S.staleConv && S.staleConv === n.conversationId && S.convId === n.conversationId
    ? `<button class="btn sm primary" data-bar="refresh">${ic('retry')}Show latest reply</button>` : '';
  const bg = n.status === 'generating' && S.convId === n.conversationId && !S.live.get(n.id)?.native
    ? `<span class="hint">Generating in the background…</span>` : '';
  return seg + `<div class="crumbs">${path}<span class="cur" title="Double-click to rename">${esc(n.title)}</span></div>${chipHTML(n, S.live.get(n.id))}${bg}${stale}` +
    `<button class="btn sm ghost" data-bar="drawer">${ic('panel')}Branches${kids ? ` · ${kids}` : ''}</button>`;
}

function renderDraft(n) {
  const box = $('#draftScroll');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  $('#draftCol').innerHTML = threadHTML(S.nodes, n, 'chat', { live: S.live.get(n.id), ctxOpen: S.chatCtx });
  if (atBottom || n.status === 'generating') box.scrollTop = box.scrollHeight;
  const input = $('#draftInput');
  input.disabled = n.status === 'generating' || (n.status === 'error' && !n.conversationId && n.messages.length > 0);
  input.placeholder = n.status === 'generating' ? `${site.name} is responding…`
    : input.disabled ? 'Retry the failed message first'
    : n.kind === 'root' ? `Ask ${site.name}` : 'What should this branch explore?';
  if (n.status === 'draft' && document.activeElement !== S.root.host) setTimeout(() => input.focus(), 30);
}

function card(n, cur) {
  return `<button class="bcard${cur ? ' cur' : ''}" data-open="${n.id}"><span class="sdot ${statusKey(n)}"></span><div><div class="bt">${esc(n.title)}</div><div class="bg">${esc(nodeSubtitle(n, S.live.get(n.id)))}</div></div></button>`;
}

function renderDrawer(n) {
  const d = $('#drawerBody');
  if (!n) {
    d.innerHTML = `<p class="none">This chat isn't in a graph yet.</p><div class="acts"><button class="btn primary" data-dr="import">${ic('addchat')}Add to graph</button></div>`;
    return;
  }
  const parents = n.parents.map(p => S.nodes.get(p.id)).filter(Boolean);
  const kids = childrenOf(S.nodes, n.id);
  const sibs = n.kind === 'fork' && parents[0] ? childrenOf(S.nodes, parents[0].id).filter(s => s.id !== n.id && s.kind === 'fork') : [];
  const canFork = n.messages.some(m => m.role === 'model');
  d.innerHTML = `<h5>This chat</h5>${card(n, true)}` +
    (parents.length ? `<h5>${n.kind === 'merge' ? 'Merged from' : 'Forked from'}</h5>${parents.map(p => card(p)).join('')}` : '') +
    `<h5>Branches from here · ${kids.length}</h5>${kids.length ? kids.map(k => card(k)).join('') : '<div class="none">None yet.</div>'}` +
    (sibs.length ? `<h5>Sibling branches · ${sibs.length}</h5>${sibs.map(s => card(s)).join('')}` : '') +
    `<div class="acts">
       <button class="btn" data-dr="fork" ${canFork ? '' : 'disabled'}>${ic('fork')}Fork this chat</button>
       <button class="btn ghost" data-dr="merge" ${canFork ? '' : 'disabled'}>${ic('merge')}Merge with…</button>
       <button class="btn ghost" data-dr="graph">${ic('graph')}Show in graph</button>
     </div>`;
}

/* ---------------- events ---------------- */

async function onBarClick(e) {
  const v = e.target.closest('[data-view]');
  if (v) { A.setView(v.dataset.view); return; }
  const o = e.target.closest('[data-open]');
  if (o) { A.openInChat(S.nodes.get(o.dataset.open)); return; }
  const b = e.target.closest('[data-bar]');
  if (!b) return;
  if (b.dataset.bar === 'drawer') { drawerOpen = !drawerOpen; invalidate(); }
  if (b.dataset.bar === 'import') { const n = await A.importCurrentChat(); if (n) invalidate(); }
  if (b.dataset.bar === 'refresh') refreshConversation();
}

async function onDrawerClick(e) {
  if (e.target.closest('[data-close]')) { drawerOpen = false; invalidate(); return; }
  const o = e.target.closest('[data-open]');
  if (o) { A.openInChat(S.nodes.get(o.dataset.open)); return; }
  const b = e.target.closest('[data-dr]');
  if (!b) return;
  const n = barNode();
  if (b.dataset.dr === 'import') { await A.importCurrentChat(); invalidate(); return; }
  if (!n) return;
  if (b.dataset.dr === 'fork') {
    const child = await A.forkNode(n);
    if (child) { S.chatNodeId = child.id; S.sel = new Set([child.id]); drawerOpen = false; invalidate(); }
  }
  if (b.dataset.dr === 'merge') { A.setView('graph'); startPick(n.id); }
  if (b.dataset.dr === 'graph') { A.setView('graph'); focusNode(n.id); }
}

export function toggleDrawer(open = !drawerOpen) { drawerOpen = open; invalidate(); }

/** Called by the app when a background job finishes for a node. */
export function noteJobEnded(nodeId) {
  const n = S.nodes.get(nodeId);
  if (n?.conversationId && n.conversationId === S.convId) { S.staleConv = n.conversationId; invalidate(); }
}

/** Re-open the current chat in place so the site shows turns added by a background job. */
async function refreshConversation() {
  const n = barNode();
  if (!n?.conversationId) return;
  S.staleConv = null;
  window.postMessage({ __gg: 'navigate', url: site.newChatPath(location.pathname) }, location.origin);
  await sleep(500);
  S.convId = null;
  await A.navigateToConversation(n);
}

/* ---------------- decorations on the site's page ---------------- */

let decorQueued = false;
function schedulePageDecor() {
  if (decorQueued) return;
  decorQueued = true;
  requestAnimationFrame(() => { decorQueued = false; decoratePage(); });
}

/**
 * "Fork from here" clicks, handled at the document so that the button works wherever the site
 * puts it: sites re-render a reply's action bar, or copy it along with the button.
 */
async function onForkHereClick(ev) {
  const b = ev.target.closest?.('.gg-fork-here');
  const resp = b && G.responseOf(b);
  if (!resp) return;
  ev.preventDefault();
  ev.stopImmediatePropagation(); // once, even if another copy of the extension also listens
  await A.forkFromPage(G.modelMarkdown(resp));
  A.setView('chat');
}

/**
 * Exactly one "Fork from here" per finished reply, in its current action bar. A reply can end
 * up with more than one (the site re-renders the bar or copies it, button included): the one
 * in the current bar is kept and the others are removed. The rule doesn't depend on which copy
 * the extension made, so two copies of the extension running on one page agree on it.
 */
function placeForkButton(resp) {
  const bar = G.q('responseActions', resp);
  if (!bar) return;
  const mine = [...resp.querySelectorAll('.gg-fork-here')].filter(b => G.responseOf(b) === resp);
  let keep = mine.find(b => bar.contains(b)) || mine[0];
  if (!keep) {
    keep = document.createElement('button');
    keep.className = 'gg-fork-here';
    keep.type = 'button';
    keep.title = 'Start a new branch that continues from this reply';
    keep.innerHTML = ic('fork', 'gg-i') + '<span>Fork from here</span>';
  }
  if (keep.parentElement !== bar) bar.appendChild(keep);
  for (const b of mine) if (b !== keep) b.remove();
}

function decoratePage() {
  for (const resp of G.qa('modelResponse')) placeForkButton(resp);
  // Collapse the carried-over context in the first message of forked/merged chats.
  for (const uq of G.qa('userQuery')) {
    if (uq.dataset.ggSeed) continue;
    const text = G.userText(uq);
    if (!isSeed(text)) continue;
    uq.dataset.ggSeed = '1';
    uq.classList.add('gg-seed');
    const n = barNode();
    const from = n?.kind === 'merge' ? `${n.parents.length} branches` : n?.parents?.[0] ? `“${S.nodes.get(n.parents[0].id)?.title || 'parent'}”` : 'an earlier conversation';
    const view = document.createElement('div');
    view.className = 'gg-seed-view';
    view.innerHTML = `<button type="button" class="gg-seed-label">${ic('fork', 'gg-i')}<span>Context carried over from ${esc(from)}</span><span class="gg-seed-toggle">Show</span></button><div class="gg-seed-tail"></div>`;
    view.querySelector('.gg-seed-tail').textContent = seedTail(text);
    view.querySelector('.gg-seed-label').addEventListener('click', () => {
      const open = uq.classList.toggle('gg-seed-open');
      view.querySelector('.gg-seed-toggle').textContent = open ? 'Hide' : 'Show';
    });
    const box = G.q('userText', uq) || uq.firstElementChild;
    box?.parentElement?.insertBefore(view, box);
  }
}

function injectPageStyles() {
  if (document.getElementById('gg-page-css')) return;
  const st = document.createElement('style');
  st.id = 'gg-page-css';
  st.textContent = `
    .gg-fork-here{display:inline-flex;align-items:center;gap:6px;margin-left:6px;padding:5px 12px;border-radius:999px;border:1px solid var(--gg-line,#2d4a7a);
      background:transparent;color:var(--gg-accent,#8ab4f8);font:500 12.5px/1.2 system-ui,sans-serif;cursor:pointer;vertical-align:middle}
    .gg-fork-here:hover{background:var(--gg-hover,rgba(138,180,248,.12))}
    .gg-i{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
    .gg-seed:not(.gg-seed-open) ${site.selectors.userText[0]}{display:none!important}
    .gg-seed-view{display:flex;flex-direction:column;gap:8px;margin-bottom:6px;max-width:100%}
    .gg-seed-label{display:inline-flex;align-items:center;gap:8px;align-self:flex-end;padding:6px 12px;border-radius:12px;border:1px dashed var(--gg-line,#4f5357);
      background:transparent;color:var(--gg-muted,#a8abb0);font:12.5px/1.3 system-ui,sans-serif;cursor:pointer}
    .gg-seed-label:hover{background:var(--gg-hover,rgba(138,180,248,.08))}
    .gg-seed-toggle{color:var(--gg-accent,#8ab4f8);font-weight:500}
    .gg-seed-tail{white-space:pre-wrap;align-self:flex-end}
    .gg-seed.gg-seed-open .gg-seed-tail{display:none}
    html.gg-light{--gg-line:#a8c7fa;--gg-accent:#0b57d0;--gg-hover:rgba(11,87,208,.08);--gg-muted:#444746}
  `;
  document.head.appendChild(st);
}

/* ---------------- syncing turns sent directly in the site's chat ---------------- */

let wasGenerating = false;
let nativeNodeId = null;
let lastSyncedConv = null;

let watching = false;
async function watchNativeGeneration() {
  if (watching) return;
  watching = true;
  try { await watchOnce(); } finally { watching = false; }
}

async function watchOnce() {
  const n = nodeByConversation(S.nodes, S.convId);
  const gen = G.isGenerating();
  // (A chat started for an empty node is linked to it once the site gives it an id, which can
  // be after the reply has started, so this doesn't wait for the start of a generation.)
  if (gen && n && n.status !== 'generating' && nativeNodeId !== n.id) {
    nativeNodeId = n.id;
    S.live.set(n.id, { partial: '', startedAt: Date.now(), native: true });
    await A.patch(n, { status: 'generating', error: null, lastAt: Date.now() });
  }
  if (!gen && wasGenerating && nativeNodeId) {
    const id = nativeNodeId;
    nativeNodeId = null;
    await sleep(1500);
    await syncFromPage(id);
  }
  wasGenerating = gen;
  // When a mapped chat is first opened, pick up anything said here earlier.
  if (n && !gen && S.convId !== lastSyncedConv && G.turns().length) {
    lastSyncedConv = S.convId;
    await sleep(1200);
    if (!G.isGenerating() && n.status !== 'generating') await syncFromPage(n.id, { quiet: true });
  }
}

async function syncFromPage(id, { quiet = false } = {}) {
  const n = S.nodes.get(id);
  if (!n || n.conversationId !== S.convId) return;
  const merged = mergeTranscript(n.messages, G.readTranscript());
  const changed = merged !== n.messages; // mergeTranscript returns the stored array when nothing is new
  S.live.delete(id);
  if (!changed) {
    if (n.status === 'generating') await A.patch(n, { status: 'done' });
    return;
  }
  const lastModel = [...merged].reverse().find(m => m.role === 'model');
  const gist = lastModel ? await makeGist(lastModel.text, { smart: S.settings.smartGist }) : n.gist;
  // A chat started in the site's own new-chat page for an empty node: name the node after it.
  const firstUser = merged.find(m => m.role === 'user');
  const title = n.title === 'New chat' && !n.messages.length && firstUser ? autoTitle(firstUser.text) : n.title;
  await A.patch(n, { title, messages: merged, gist, status: 'done', error: null, lastAt: Date.now(), unread: false });
  if (!quiet) invalidate();
}
