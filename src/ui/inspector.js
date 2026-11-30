// Side panel for the selected node in the graph view: its conversation, actions and a reply box.

import { S, invalidate, onRender, $ } from './state.js';
import * as A from './actions.js';
import { ic, kindIcon, chipHTML, threadHTML } from './render.js';
import { esc, clip } from '../core/util.js';
import { lineage } from '../core/graph.js';
import { focusNode, startPick, startRename, revealNode, select } from './graph-view.js';
import { wireComposer } from './composer.js';
import { site } from '../providers/active.js';

let shownId = null;
let stickBottom = false;

export function mountInspector() {
  $('#insClose').onclick = () => { S.sel.clear(); invalidate(); };
  $('#insTitle').addEventListener('dblclick', () => {
    const n = S.nodes.get(shownId);
    if (n) startRename($('#insTitle'), n);
  });
  $('#insLineage').addEventListener('click', e => {
    const g = e.target.closest('[data-goto]');
    if (g) focusNode(g.dataset.goto);
  });
  $('#insActions').addEventListener('click', async e => {
    const b = e.target.closest('[data-ia]');
    const n = S.nodes.get(shownId);
    if (!b || !n) return;
    if (b.dataset.ia === 'open') A.openInChat(n);
    if (b.dataset.ia === 'fork') {
      const child = await A.forkNode(n);
      if (child) { select([child.id]); revealNode(child.id, { focusQuick: true }); }
    }
    if (b.dataset.ia === 'merge') startPick(n.id);
    if (b.dataset.ia === 'del') A.deleteNodes([n.id]);
  });
  $('#insThread').addEventListener('click', e => handleThreadClick(e, 'ins'));
  wireComposer($('#insInput'), $('#insSend'), () => S.nodes.get(shownId));
  onRender(render);
}

/** Clicks inside a rendered thread (shared with the draft chat panel). */
export async function handleThreadClick(e, mode) {
  const f = e.target.closest('[data-fork]');
  const g = e.target.closest('[data-goto]');
  const c = e.target.closest('[data-ctx]');
  const r = e.target.closest('[data-retry]');
  if (f) {
    const src = S.nodes.get(f.dataset.fork);
    if (!src) return;
    const child = await A.forkNode(src, +f.dataset.at);
    if (!child) return;
    if (mode === 'chat') { S.chatNodeId = child.id; S.sel = new Set([child.id]); invalidate(); }
    else { select([child.id]); revealNode(child.id, { focusQuick: true }); }
  } else if (g) {
    if (mode === 'chat') A.openInChat(S.nodes.get(g.dataset.goto));
    else focusNode(g.dataset.goto);
  } else if (c) {
    if (mode === 'chat') S.chatCtx = !S.chatCtx;
    else S.insCtx = !S.insCtx;
    invalidate();
  } else if (r) {
    A.retry(S.nodes.get(r.dataset.retry));
  }
}

function render() {
  const ins = $('#inspector');
  const open = S.view === 'graph' && S.sel.size === 1 && !S.pick && S.nodes.has([...S.sel][0]);
  ins.classList.toggle('open', open);
  $('#zoomCtl').classList.toggle('shift', open);
  if (!open) { shownId = null; return; }
  const n = S.nodes.get([...S.sel][0]);
  if (shownId !== n.id) {
    shownId = n.id;
    $('#insInput').value = '';
    S.insCtx = false;
    stickBottom = true;
  }
  const kind = $('#insKind');
  kind.className = 'kind ' + n.kind;
  kind.innerHTML = kindIcon(n);
  const t = $('#insTitle');
  if (!t.isContentEditable) t.textContent = n.title;
  $('#insChip').innerHTML = chipHTML(n, S.live.get(n.id));

  let lin;
  if (n.kind === 'merge') {
    lin = 'Merges ' + n.parents.map(p => S.nodes.get(p.id)).filter(Boolean)
      .map(p => `<button data-goto="${p.id}">${esc(clip(p.title, 22))}</button>`).join(' + ');
  } else {
    const chain = lineage(S.nodes, n);
    lin = chain.length > 1
      ? chain.slice(0, -1).map(c => `<button data-goto="${c.id}">${esc(clip(c.title, 20))}</button>`).join(ic('chevron')) + ic('chevron') + '<span>this node</span>'
      : 'Root of this graph';
  }
  $('#insLineage').innerHTML = lin;

  const noContent = n.status === 'draft' || !n.messages.some(m => m.role === 'model');
  $('#insActions').innerHTML = `
    <button class="btn sm" data-ia="open">${ic('open')}Open chat</button>
    <button class="btn sm" data-ia="fork" ${noContent ? 'disabled' : ''}>${ic('fork')}Fork</button>
    <button class="btn sm" data-ia="merge" ${noContent ? 'disabled' : ''}>${ic('merge')}Merge…</button>
    <button class="btn sm ghost danger" data-ia="del" title="Remove this node and everything built on it">${ic('trash')}</button>`;

  const gist = $('#insGist');
  gist.style.display = n.status === 'done' && n.gist ? '' : 'none';
  gist.innerHTML = `<span class="lbl">Gist of latest reply</span>${esc(n.gist || '')}`;

  const info = $('#insInfo');
  info.innerHTML = [
    n.model ? `<span>${ic('spark')}Model: ${esc(n.model)}</span>` : '',
    n.notice ? `<span class="warn">${ic('info')}${esc(n.notice)}</span>` : '',
  ].join('');
  info.style.display = info.innerHTML ? '' : 'none';

  const box = $('#insThread');
  const atBottom = stickBottom || box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.innerHTML = threadHTML(S.nodes, n, 'ins', { live: S.live.get(n.id), ctxOpen: S.insCtx });
  if (atBottom) { box.scrollTop = box.scrollHeight; stickBottom = false; }

  const input = $('#insInput');
  input.disabled = n.status === 'generating' || (n.status === 'error' && !n.conversationId);
  input.placeholder = n.status === 'draft' ? 'What should this branch explore?'
    : n.status === 'generating' ? `${site.name} is responding…`
    : input.disabled ? 'Retry the failed message first' : 'Reply in this branch…';
}
