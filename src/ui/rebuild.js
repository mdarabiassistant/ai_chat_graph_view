// "Rebuild a graph from <site> chats" (⋯ menu). Lists the chats in the site's sidebar, reads
// the ones the user ticks by opening each in this page behind the graph (the same reader as
// "Add the open chat"), links forks and merges (core/rebuild.js) and saves a new graph.

import { S, $, invalidate, toast } from './state.js';
import * as A from './actions.js';
import { esc, clip, uid, sleep, heuristicGist } from '../core/util.js';
import { store } from '../core/store.js';
import { nodeByConversation, tidyLayout } from '../core/graph.js';
import { rebuildFromChats } from '../core/rebuild.js';
import * as G from '../page/dom.js';
import { site } from '../providers/active.js';
import { fit } from './graph-view.js';

const R = {
  step: 'pick',        // 'pick' | 'reading' | 'review'
  list: [],            // chats in the sidebar, newest first: { id, title, accountPath }
  picked: new Set(),   // ids ticked
  more: 'idle',        // loading older chats: 'idle' | 'loading' | 'none'
  done: 0, total: 0, current: '',
  stop: false,         // "Stop" pressed while reading
  closed: false,       // dialog closed while reading: throw the result away
  read: [], failed: [],
  result: null,
  standalone: false,   // also add chats not linked to any other
  name: '',
};

export function mountRebuild() {
  const modal = $('#rebuildModal');
  modal.addEventListener('click', onClick);
  modal.addEventListener('change', onChange);
  modal.addEventListener('input', e => { if (e.target.id === 'rbName') R.name = e.target.value; });
  modal.addEventListener('pointerdown', e => { if (e.target.id === 'rebuildModal' && R.step !== 'reading') close(); });
  modal.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
}

export function openRebuild() {
  Object.assign(R, { step: 'pick', more: 'idle', read: [], failed: [], result: null, standalone: false, name: `Rebuilt from ${site.name}`, stop: false, closed: false });
  relist();
  $('#rebuildModal').classList.add('on');
}

function close() {
  if (R.step === 'reading') { R.stop = true; R.closed = true; }
  $('#rebuildModal').classList.remove('on');
}

/** Chats already in a graph start unticked: adding them again would make a second node for each. */
function relist() {
  R.list = G.listChats();
  R.picked = new Set(R.list.filter(c => !nodeByConversation(S.nodes, c.id)).map(c => c.id));
  render();
}

/* ---------------- rendering ---------------- */

function render() {
  const body = $('#rebuildBody');
  const scroll = body.querySelector('.rb-list')?.scrollTop || 0;
  body.innerHTML = R.step === 'pick' ? pickHTML() : R.step === 'reading' ? readingHTML() : reviewHTML();
  const list = body.querySelector('.rb-list');
  if (list) list.scrollTop = scroll;
}

function pickHTML() {
  const name = esc(site.name);
  const intro = `<p class="note">Opens each chat you tick, one after another, behind the graph, and reads it. Chats that were forked or merged with AI Chat Graph (or Gemini Graph) are linked the way they were. Card positions, and names you gave nodes yourself, can’t be recovered.</p>`;
  if (!R.list.length) {
    return intro + `<p class="rb-empty">No chats found in ${name}’s sidebar. Open the sidebar so your recent chats show, then <button class="link" data-rb="relist">look again</button>.</p>` +
      `<div class="dlg-foot"><button class="btn ghost" data-rb="close">Cancel</button></div>`;
  }
  const rows = R.list.map(c => {
    const n = nodeByConversation(S.nodes, c.id);
    const where = n ? `<small>already in “${esc(clip(S.graphs[n.graphId]?.title || 'a graph', 24))}”</small>` : '';
    return `<label class="rb-row"><input type="checkbox" data-id="${esc(c.id)}" ${R.picked.has(c.id) ? 'checked' : ''}><span class="t">${esc(c.title || c.id)}</span>${where}</label>`;
  }).join('');
  const more = R.more === 'loading' ? 'Loading…' : R.more === 'none' ? 'No older chats' : 'Show older chats';
  return intro +
    `<div class="rb-tools"><span>${R.picked.size} of ${R.list.length} ticked</span>
       <button class="link" data-rb="all">All</button><button class="link" data-rb="none">None</button>
       <button class="btn sm ghost" data-rb="more" ${R.more === 'idle' ? '' : 'disabled'}>${more}</button></div>
     <div class="rb-list">${rows}</div>
     <div class="dlg-foot"><button class="btn ghost" data-rb="close">Cancel</button>
       <button class="btn primary" data-rb="read" ${R.picked.size ? '' : 'disabled'}>Read ${R.picked.size} chat${R.picked.size === 1 ? '' : 's'}</button></div>`;
}

function readingHTML() {
  const pct = R.total ? Math.round((R.done / R.total) * 100) : 0;
  return `<p>Reading ${Math.min(R.done + 1, R.total)} of ${R.total}: <b>${esc(clip(R.current, 60))}</b></p>
    <div class="rb-bar"><i style="width:${pct}%"></i></div>
    <p class="note">Keep this tab open. Each chat opens behind the graph while it’s read.</p>
    <div class="dlg-foot"><button class="btn" data-rb="stop" ${R.stop ? 'disabled' : ''}>${R.stop ? 'Stopping…' : 'Stop and use what’s read'}</button></div>`;
}

const plural = (k, one, many = one + 's') => `${k} ${k === 1 ? one : many}`;

function reviewHTML() {
  const { stats } = R.result;
  const keep = kept();
  const items = [
    `${plural(stats.chats, 'chat')} read`,
    stats.forks || stats.merges
      ? `${[stats.forks && plural(stats.forks, 'fork'), stats.merges && plural(stats.merges, 'merge')].filter(Boolean).join(' and ')} linked to the chats ${stats.forks + stats.merges === 1 ? 'it' : 'they'} came from`
      : 'No forks or merges found among them',
    stats.unresolved ? `${plural(stats.unresolved, 'fork or merge', 'forks or merges')} whose source chat wasn’t read: added as roots that keep the earlier conversation in their first message` : '',
  ].filter(Boolean).map(t => `<li>${esc(t)}</li>`).join('');
  const failed = R.failed.length
    ? `<p class="rb-fail">Couldn’t read ${plural(R.failed.length, 'chat')}: ${R.failed.map(f => esc(clip(f.title || f.id, 40))).join(', ')}.</p>` : '';
  const standalone = stats.standalone
    ? `<label class="check"><input type="checkbox" data-opt="standalone" ${R.standalone ? 'checked' : ''}><span>Also add the ${plural(stats.standalone, 'chat')} not linked to any other</span></label>` : '';
  return `<ul class="rb-sum">${items}</ul>${failed}${standalone}
    <div class="dlg-sec rb-name"><label for="rbName">Graph name</label><input id="rbName" value="${esc(R.name)}"></div>
    <div class="dlg-foot"><button class="btn ghost" data-rb="back">Back</button>
      <button class="btn primary" data-rb="create" ${keep.length ? '' : 'disabled'}>${keep.length ? `Create graph with ${plural(keep.length, 'node')}` : 'Nothing to add'}</button></div>`;
}

const kept = () => (R.result?.nodes || []).filter(n => R.standalone || !n.standalone);

/* ---------------- events ---------------- */

async function onClick(e) {
  const b = e.target.closest('[data-rb]');
  if (e.target.closest('[data-close]')) return close();
  if (!b) return;
  switch (b.dataset.rb) {
    case 'close': close(); break;
    case 'relist': relist(); break;
    case 'all': R.picked = new Set(R.list.map(c => c.id)); render(); break;
    case 'none': R.picked.clear(); render(); break;
    case 'more': await showOlder(); break;
    case 'read': await readAll(); break;
    case 'stop': R.stop = true; render(); break;
    case 'back': R.step = 'pick'; render(); break;
    case 'create': await create(); break;
  }
}

function onChange(e) {
  const id = e.target.dataset.id;
  if (id) {
    if (e.target.checked) R.picked.add(id); else R.picked.delete(id);
    render();
  }
  if (e.target.dataset.opt === 'standalone') { R.standalone = e.target.checked; render(); }
}

async function showOlder() {
  R.more = 'loading';
  render();
  const known = new Set(R.list.map(c => c.id));
  const grew = await G.loadMoreChats();
  R.list = G.listChats();
  for (const c of R.list) if (!known.has(c.id) && !nodeByConversation(S.nodes, c.id)) R.picked.add(c.id);
  R.more = grew ? 'idle' : 'none';
  render();
}

/* ---------------- reading ---------------- */

async function until(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(150);
  }
  return !!fn();
}

/** Wait until the page stops adding or changing turns. */
async function settle(ms = 6000) {
  let sig = '';
  let since = Date.now();
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = G.turns();
    const now = `${t.length}:${t.at(-1)?.el.textContent.length || 0}`;
    if (now !== sig) { sig = now; since = Date.now(); } else if (Date.now() - since > 600) return;
    await sleep(150);
  }
}

/** Show a chat in this page without reloading it. */
function openInPage(id, accountPath) {
  const link = document.querySelector(site.conversationLinkSelector(CSS.escape(id)));
  if (link) link.click();
  else window.postMessage({ __gg: 'navigate', url: site.conversationUrl(accountPath, id) }, location.origin);
}

async function readChat(c) {
  if (site.conversationIdFromPath(location.pathname) !== c.id) {
    const before = G.turns()[0]?.el || null;
    openInPage(c.id, c.accountPath);
    const opened = await until(() => site.conversationIdFromPath(location.pathname) === c.id && G.turns().length > 0 && G.turns()[0].el !== before, 15000);
    if (!opened) throw new Error(`${site.name} didn’t open it`);
  }
  await settle();
  await G.loadFullHistory();
  const messages = G.readTranscript();
  if (!messages.length) throw new Error('it shows no messages');
  return { id: c.id, title: c.title || G.chatTitle(), accountPath: c.accountPath, messages };
}

async function readAll() {
  const chosen = R.list.filter(c => R.picked.has(c.id)).reverse(); // oldest first
  Object.assign(R, { step: 'reading', stop: false, closed: false, read: [], failed: [], done: 0, total: chosen.length, current: chosen[0]?.title || '' });
  render();
  const back = { conv: site.conversationIdFromPath(location.pathname), path: location.pathname };
  await A.whileNavigating(async () => {
    for (const [i, c] of chosen.entries()) {
      if (R.stop) break;
      R.done = i;
      R.current = c.title || c.id;
      render();
      try { R.read.push(await readChat(c)); } catch (err) { R.failed.push({ ...c, error: String(err?.message || err) }); }
    }
    // Back to what the page showed before.
    if (site.conversationIdFromPath(location.pathname) !== back.conv) {
      if (back.conv) openInPage(back.conv, site.accountPathFromPath(back.path));
      else window.postMessage({ __gg: 'navigate', url: site.newChatPath(back.path) }, location.origin);
      await until(() => site.conversationIdFromPath(location.pathname) === back.conv, 8000);
    }
  });
  if (R.closed) return;
  R.result = rebuildFromChats(R.read);
  R.step = 'review';
  render();
}

/* ---------------- saving ---------------- */

async function create() {
  const keep = kept();
  if (!keep.length) return;
  const g = await A.createGraph(R.name.trim() || `Rebuilt from ${site.name}`);
  const ids = new Map(keep.map(n => [n.chatId, uid('n')]));
  const accounts = new Map(R.read.map(c => [c.id, c.accountPath]));
  const now = Date.now();
  const list = keep.map((n, i) => {
    const lastModel = [...n.messages].reverse().find(m => m.role === 'model');
    return {
      id: ids.get(n.chatId), graphId: g.id, title: n.title, kind: n.kind,
      parents: n.parents.filter(p => ids.has(p.chatId)).map(p => ({ id: ids.get(p.chatId), at: p.at })),
      x: 0, y: 0, conversationId: n.chatId, accountPath: accounts.get(n.chatId) ?? S.accountPath,
      messages: n.messages, status: 'done', error: null, notice: n.notice || null,
      gist: lastModel ? heuristicGist(lastModel.text) : '', model: '',
      unread: false, createdAt: now - keep.length + i, lastAt: now, lastJob: null,
    };
  });
  const pos = tidyLayout(list, S.sizeOf);
  for (const n of list) Object.assign(n, { x: pos.get(n.id).x, y: pos.get(n.id).y });
  for (const n of list) S.nodes.set(n.id, n);
  await store.putNodes(list);
  close();
  S.sel.clear();
  A.setView('graph');
  invalidate();
  setTimeout(() => fit(false), 120);
  toast(`Created <b>${esc(clip(g.title, 40))}</b> from ${plural(list.length, `${esc(site.name)} chat`)}.`);
}
