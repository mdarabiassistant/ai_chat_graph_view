// The "Merge branches" dialog.

import { S, $, toast, invalidate } from './state.js';
import * as A from './actions.js';
import { ic } from './render.js';
import { esc } from '../core/util.js';
import { STRATEGIES, mergeTitle } from '../core/prompts.js';
import { select, revealNode } from './graph-view.js';

const M = { ids: [], strategy: 'synth', titleTouched: false };

export function mountMergeDialog() {
  const strats = $('#mStrat');
  strats.innerHTML = Object.entries(STRATEGIES)
    .map(([k, s]) => `<button type="button" data-s="${k}"><b>${esc(s.label)}</b><span>${esc(s.hint)}</span></button>`).join('');
  strats.addEventListener('click', e => {
    const b = e.target.closest('[data-s]');
    if (!b) return;
    M.strategy = b.dataset.s;
    $('#mInstr').value = STRATEGIES[M.strategy].instruction;
    renderDialog();
    if (M.strategy === 'custom') $('#mInstr').focus();
  });
  $('#mSrc').addEventListener('click', e => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    M.ids = M.ids.filter(i => i !== b.dataset.rm);
    renderDialog();
  });
  $('#mTitle').addEventListener('input', () => { M.titleTouched = true; });
  $('#mCancel').onclick = close;
  $('#mergeModal').addEventListener('pointerdown', e => { if (e.target.id === 'mergeModal') close(); });
  $('#mergeModal').addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) create();
  });
  $('#mGo').onclick = create;
}

const close = () => $('#mergeModal').classList.remove('on');

function renderDialog() {
  $('#mSrc').innerHTML = M.ids.map(id => {
    const n = S.nodes.get(id);
    return `<span class="srclink">${esc(n?.title || 'deleted')}${M.ids.length > 2 ? `<button data-rm="${id}" title="Remove">${ic('close')}</button>` : ''}</span>`;
  }).join('');
  S.root.querySelectorAll('#mStrat button').forEach(b => b.classList.toggle('on', b.dataset.s === M.strategy));
  if (!M.titleTouched) $('#mTitle').value = mergeTitle(M.strategy, M.ids.map(id => S.nodes.get(id)?.title || ''));
}

export function openMerge(ids) {
  ids = [...new Set(ids)].filter(id => {
    const n = S.nodes.get(id);
    return n && n.messages.some(m => m.role === 'model');
  });
  if (ids.length < 2) { toast('Pick at least two nodes that have replies to merge.'); return; }
  const busy = ids.map(id => S.nodes.get(id)).find(n => n.status === 'generating');
  if (busy) { toast(`Wait for <b>${esc(busy.title)}</b> to finish before merging it.`); return; }
  Object.assign(M, { ids, strategy: 'synth', titleTouched: false });
  $('#mInstr').value = STRATEGIES.synth.instruction;
  renderDialog();
  $('#mergeModal').classList.add('on');
  setTimeout(() => $('#mGo').focus(), 30);
}

async function create() {
  const instruction = $('#mInstr').value.trim();
  if (!instruction) { $('#mInstr').focus(); return; }
  if (M.ids.length < 2) return;
  const title = $('#mTitle').value.trim() || mergeTitle(M.strategy, M.ids.map(id => S.nodes.get(id)?.title || ''));
  close();
  S.pick = null;
  const n = await A.createMerge(M.ids, title, instruction);
  if (n) {
    select([n.id]);
    revealNode(n.id);
  }
  invalidate();
}
