// The graph canvas: node cards, fork/merge edges, pan & zoom, drag, selection, quick replies.

import { S, invalidate, onRender, graphNodes, currentGraph, $ } from './state.js';
import * as A from './actions.js';
import { ic, kindIcon, chipHTML, metaText } from './render.js';
import { esc, clip, mdToPlain, norm } from '../core/util.js';
import { tidyLayout, inherited, transcript } from '../core/graph.js';
import { openMerge } from './merge-dialog.js';
import { site } from '../providers/active.js';

const CARD_W = 276;
const els = new Map(); // nodeId → card element
const V = { tx: 80, ty: 80, k: 1 };
let vp, world, nodesLayer, edgeG, labelsLayer, tempEdge;
let shownGraph = null;
let needFit = false;
let drag = null;
let viewAnim = 0;

export function mountGraphView() {
  vp = $('#viewport');
  world = $('#world');
  nodesLayer = $('#nodes');
  edgeG = $('#edgeG');
  labelsLayer = $('#labels');
  tempEdge = $('#tempEdge');
  S.sizeOf = id => {
    const el = els.get(id);
    return el && el.offsetHeight ? { w: el.offsetWidth, h: el.offsetHeight } : { w: CARD_W, h: 190 };
  };
  wireCanvas();
  wireCards();
  wireChrome();
  onRender(render);
}

const visible = () => S.view === 'graph' && vp && vp.offsetParent !== null;

/* ---------------- rendering ---------------- */

function render() {
  if (S.graphId !== shownGraph) {
    for (const el of els.values()) el.remove();
    els.clear();
    shownGraph = S.graphId;
    const saved = currentGraph()?.view;
    if (saved) Object.assign(V, saved);
    else needFit = true;
    applyView(false);
  }
  if (!visible()) return;
  const list = graphNodes();
  const ids = new Set(list.map(n => n.id));
  for (const [id, el] of els) if (!ids.has(id)) { el.remove(); els.delete(id); }
  for (const n of list) updateCard(n);
  renderEdges();
  renderSelbar();
  $('#empty').classList.toggle('on', list.length === 0);
  vp.classList.toggle('picking', !!S.pick);
  if (needFit && list.length) { needFit = false; fit(false); }
}

function ensureCard(n) {
  let el = els.get(n.id);
  if (el) return el;
  el = document.createElement('div');
  el.className = 'node';
  el.dataset.id = n.id;
  el.innerHTML = `
    <div class="port in"></div><div class="port out" title="Drag onto another node to merge"></div>
    <div class="node-head"><span class="kind"></span><div class="title" spellcheck="false" title="Double-click to rename"></div></div>
    <div class="node-meta"><span class="chip-slot"></span><span class="mt"></span></div>
    <div class="node-body"><div class="clamp"></div></div>
    <div class="node-quick"><input aria-label="Prompt"><button class="qsend" title="Send">${ic('send')}</button></div>
    <div class="node-foot"></div>`;
  nodesLayer.appendChild(el);
  els.set(n.id, el);
  return el;
}

function bodyOf(n) {
  if (n.status === 'draft') return ['muted', 'Waiting for the first prompt. Type below to start this branch.'];
  if (n.status === 'generating') {
    const t = mdToPlain(S.live.get(n.id)?.partial || '');
    return ['', t ? esc(t.length > 210 ? '…' + t.slice(-210) : t) + '<span class="cursor"></span>' : '<span class="shimmer">Thinking…</span>'];
  }
  if (n.status === 'error') return ['err', `<b>${esc(site.name)} stopped before finishing.</b> ` + esc(n.error || '')];
  return ['', esc(n.gist || '(no reply yet)')];
}

function footHTML(n) {
  const b = (act, icon, label, cls = '') => `<button data-act="${act}" class="${cls}">${ic(icon)}${label}</button>`;
  if (n.status === 'generating') return b('stop', 'stop', 'Stop') + b('open', 'open', 'Open', 'push');
  if (n.status === 'error') return (n.lastJob ? b('retry', 'retry', 'Retry') : '') + (n.messages.some(m => m.role === 'model') ? b('fork', 'fork', 'Fork') : '') + b('open', 'open', 'Open', 'push');
  if (n.status === 'draft') return b('discard', 'trash', 'Discard') + b('open', 'open', 'Open', 'push');
  return b('reply', 'reply', 'Reply') + b('fork', 'fork', 'Fork') + b('open', 'open', 'Open', 'push');
}

function matches(n, q) {
  const hay = norm(n.title + ' ' + n.gist + ' ' + n.messages.map(m => m.text).join(' '));
  return hay.includes(norm(q));
}

function updateCard(n) {
  const el = ensureCard(n);
  el.style.left = n.x + 'px';
  el.style.top = n.y + 'px';
  const c = el.classList;
  c.toggle('sel', S.sel.has(n.id));
  c.toggle('merge', n.kind === 'merge');
  c.toggle('generating', n.status === 'generating');
  c.toggle('err', n.status === 'error');
  c.toggle('quick', (!!el._quick && n.status !== 'generating' && n.status !== 'error') || n.status === 'draft');
  c.toggle('dim', !!S.q && !matches(n, S.q));
  const kind = el.querySelector('.kind');
  if (kind.dataset.k !== n.kind) { kind.dataset.k = n.kind; kind.className = 'kind ' + n.kind; kind.innerHTML = kindIcon(n); }
  const t = el.querySelector('.title');
  if (!t.isContentEditable && t.textContent !== n.title) t.textContent = n.title;
  el.querySelector('.chip-slot').innerHTML = chipHTML(n, S.live.get(n.id));
  el.querySelector('.mt').textContent = metaText(S.nodes, n);
  const [cls, html] = bodyOf(n);
  const body = el.querySelector('.node-body');
  body.className = 'node-body ' + cls;
  body.firstElementChild.innerHTML = html;
  const footKey = n.status + (n.lastJob ? 1 : 0) + n.messages.length;
  if (el._foot !== footKey) { el._foot = footKey; el.querySelector('.node-foot').innerHTML = footHTML(n); }
  el.querySelector('.node-quick input').placeholder = n.status === 'draft' ? 'What should this branch explore?' : 'Reply in this branch…';
}

function renderEdges() {
  let paths = '';
  let labels = '';
  for (const n of graphNodes()) {
    const eb = els.get(n.id);
    if (!eb) continue;
    for (const p of n.parents) {
      const a = S.nodes.get(p.id);
      const ea = els.get(p.id);
      if (!a || !ea) continue;
      const x1 = a.x + ea.offsetWidth, y1 = a.y + ea.offsetHeight / 2, x2 = n.x - 2, y2 = n.y + eb.offsetHeight / 2;
      const dx = Math.max(50, Math.abs(x2 - x1) / 2);
      const hi = S.sel.has(n.id) || S.sel.has(a.id);
      const m = n.kind === 'merge';
      paths += `<path class="edge ${m ? 'merge' : 'fork'}${hi ? ' hi' : ''}" d="M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}" marker-end="url(#ah${m ? 'm' : ''}${hi ? 'h' : ''})"/>`;
      if (!m) {
        const first = n.messages.find(x => x.role === 'user');
        let at = '';
        if (p.at < a.messages.length) {
          const cut = inherited(S.nodes, a).length + p.at;
          at = `<span class="at">after turn ${transcript(S.nodes, a).slice(0, cut).filter(x => x.role === 'user').length} · </span>`;
        }
        const txt = first ? esc(clip(first.text.replace(/\s+/g, ' '), 40)) : '<i>new branch</i>';
        labels += `<div class="elabel${hi ? ' hi' : ''}" style="left:${(x1 + x2) / 2}px;top:${(y1 + y2) / 2}px" title="${esc(first?.text || '')}">${at}${txt}</div>`;
      }
    }
  }
  edgeG.innerHTML = paths;
  labelsLayer.innerHTML = labels;
}

function renderSelbar() {
  const bar = $('#selbar');
  const k = S.sel.size;
  const pickNode = S.pick && S.nodes.get(S.pick);
  if (pickNode) {
    bar.innerHTML = `<span class="lead">${ic('merge')}Merge <b>${esc(clip(pickNode.title, 26))}</b> with… <span class="muted">click nodes to add · ${k} selected</span></span>
      <button class="btn primary" data-sb="merge" ${k < 2 ? 'disabled' : ''}>Merge ${k > 1 ? k : ''}</button><button class="btn ghost" data-sb="cancel">Cancel</button>`;
    bar.classList.add('on');
  } else if (k >= 2) {
    bar.innerHTML = `<span><b>${k}</b> nodes selected</span>
      <button class="btn primary" data-sb="merge">${ic('merge')}Merge</button><button class="btn ghost" data-sb="del">${ic('trash')}Remove</button><button class="btn ghost" data-sb="clear">Clear</button>`;
    bar.classList.add('on');
  } else bar.classList.remove('on');
}

/* ---------------- view transform ---------------- */

function applyView(persist = true) {
  world.style.transform = `translate(${V.tx}px,${V.ty}px) scale(${V.k})`;
  const g = 22 * V.k;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${V.tx}px ${V.ty}px`;
  const z = $('#zoomPct');
  if (z) z.textContent = Math.round(V.k * 100) + '%';
  if (persist) A.saveViewTransform({ tx: Math.round(V.tx), ty: Math.round(V.ty), k: +V.k.toFixed(3) });
}

function toWorld(cx, cy) {
  const r = vp.getBoundingClientRect();
  return { x: (cx - r.left - V.tx) / V.k, y: (cy - r.top - V.ty) / V.k };
}

function zoomAt(cx, cy, f) {
  const r = vp.getBoundingClientRect();
  const k = Math.min(2, Math.max(0.2, V.k * f));
  const px = cx - r.left, py = cy - r.top;
  V.tx = px - (px - V.tx) * (k / V.k);
  V.ty = py - (py - V.ty) * (k / V.k);
  V.k = k;
  applyView();
}

function animateView(tx, ty, k, ms = 320) {
  const from = { ...V };
  const t0 = performance.now();
  const id = ++viewAnim;
  const step = now => {
    if (id !== viewAnim) return;
    const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
    V.tx = from.tx + (tx - from.tx) * e;
    V.ty = from.ty + (ty - from.ty) * e;
    V.k = from.k + (k - from.k) * e;
    applyView(t === 1);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const usableWidth = () => vp.clientWidth - ($('#inspector').classList.contains('open') ? 410 : 0);

export function fit(animate = true) {
  const list = graphNodes();
  if (!list.length || !visible()) return;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of list) {
    const s = S.sizeOf(n.id);
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + s.w); y1 = Math.max(y1, n.y + s.h);
  }
  const W = usableWidth(), H = vp.clientHeight, pad = 48;
  const k = Math.min(1, Math.max(0.25, Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (y1 - y0))));
  const tx = (W - (x1 - x0) * k) / 2 - x0 * k, ty = (H - (y1 - y0) * k) / 2 - y0 * k;
  if (animate) animateView(tx, ty, k);
  else { Object.assign(V, { tx, ty, k }); applyView(); }
}

export function revealNode(id, { focusQuick = false } = {}) {
  requestAnimationFrame(() => {
    const n = S.nodes.get(id);
    const el = els.get(id);
    if (!n || !el || !visible()) return;
    const W = usableWidth(), H = vp.clientHeight;
    const sx = n.x * V.k + V.tx, sy = n.y * V.k + V.ty, w = el.offsetWidth * V.k, h = el.offsetHeight * V.k;
    // Pan only as far as needed to bring the card into view (not to the centre), so the cards
    // around it stay where the user last saw them.
    const M = 40;
    const shift = (start, size, room) =>
      start < M || size > room - 2 * M ? M - start : start + size > room - M ? room - M - (start + size) : 0;
    const dx = shift(sx, w, W), dy = shift(sy, h, H);
    if (dx || dy) animateView(V.tx + dx, V.ty + dy, V.k);
    if (focusQuick) setTimeout(() => el.querySelector('.node-quick input')?.focus(), 60);
  });
}

export function tidy() {
  const list = graphNodes();
  if (!list.length) return;
  const target = tidyLayout(list, S.sizeOf);
  const from = new Map(list.map(n => [n.id, { x: n.x, y: n.y }]));
  const t0 = performance.now();
  const step = now => {
    const t = Math.min(1, (now - t0) / 380), e = 1 - Math.pow(1 - t, 3);
    for (const [id, tg] of target) {
      const n = S.nodes.get(id), f = from.get(id), el = els.get(id);
      if (!n || !f || !el) continue;
      n.x = Math.round(f.x + (tg.x - f.x) * e);
      n.y = Math.round(f.y + (tg.y - f.y) * e);
      el.style.left = n.x + 'px';
      el.style.top = n.y + 'px';
    }
    renderEdges();
    if (t < 1) requestAnimationFrame(step);
    else { A.moveNodes(list); fit(); }
  };
  requestAnimationFrame(step);
}

/* ---------------- interactions ---------------- */

function select(ids) {
  S.sel = new Set(ids);
  if (S.sel.size === 1) {
    const n = S.nodes.get(ids[0]);
    S.chatNodeId = n.id;
    A.markRead(n);
  }
  invalidate();
}

export function focusNode(id) {
  select([id]);
  revealNode(id);
}

function clickNode(id, additive) {
  if (S.pick) {
    if (id !== S.pick) S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
    invalidate();
  } else if (additive) {
    S.sel.has(id) ? S.sel.delete(id) : S.sel.add(id);
    if (S.sel.size === 1) select([...S.sel]);
    else invalidate();
  } else {
    select([id]);
    revealNode(id); // keep it clear of the inspector that is about to open
  }
}

export function startPick(id) {
  S.pick = id;
  S.sel = new Set([id]);
  invalidate();
}

function wireCanvas() {
  vp.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const port = e.target.closest('.port.out');
    const card = e.target.closest('.node');
    if (port && card) { e.preventDefault(); drag = { type: 'link', from: card.dataset.id }; return; }
    if (card) {
      if (e.target.closest('button,input,textarea') || e.target.isContentEditable) return;
      const id = card.dataset.id;
      const ids = S.sel.has(id) && S.sel.size > 1 ? [...S.sel] : [id];
      drag = { type: 'node', id, sx: e.clientX, sy: e.clientY, moved: false, add: e.shiftKey || e.metaKey || e.ctrlKey,
        orig: ids.map(i => ({ id: i, x: S.nodes.get(i).x, y: S.nodes.get(i).y })) };
      // Shift-click would otherwise extend a text selection across the page.
      if (drag.add) { e.preventDefault(); document.getSelection()?.removeAllRanges(); }
      return;
    }
    viewAnim++;
    drag = { type: 'pan', sx: e.clientX, sy: e.clientY, tx: V.tx, ty: V.ty, moved: false };
    vp.classList.add('panning');
  });

  window.addEventListener('pointermove', e => {
    if (!drag) return;
    if (drag.type === 'pan') {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      V.tx = drag.tx + dx;
      V.ty = drag.ty + dy;
      applyView(false);
    } else if (drag.type === 'node') {
      const dx = (e.clientX - drag.sx) / V.k, dy = (e.clientY - drag.sy) / V.k;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4 / V.k) return;
      drag.moved = true;
      for (const o of drag.orig) {
        const n = S.nodes.get(o.id), el = els.get(o.id);
        if (!n || !el) continue;
        n.x = Math.round(o.x + dx);
        n.y = Math.round(o.y + dy);
        n._dragging = true;
        el.style.left = n.x + 'px';
        el.style.top = n.y + 'px';
        el.classList.add('dragging');
      }
      renderEdges();
    } else if (drag.type === 'link') {
      const a = S.nodes.get(drag.from), ea = els.get(drag.from);
      if (!a || !ea) return;
      const p = toWorld(e.clientX, e.clientY);
      const x1 = a.x + ea.offsetWidth, y1 = a.y + ea.offsetHeight / 2, dx = Math.max(40, Math.abs(p.x - x1) / 2);
      tempEdge.setAttribute('d', `M${x1},${y1} C${x1 + dx},${y1} ${p.x - dx},${p.y} ${p.x},${p.y}`);
      S.root.querySelectorAll('.node.drop-target').forEach(x => x.classList.remove('drop-target'));
      const t = cardAt(e.clientX, e.clientY);
      if (t && t.dataset.id !== drag.from) t.classList.add('drop-target');
    }
  });

  window.addEventListener('pointerup', e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    vp.classList.remove('panning');
    if (d.type === 'pan') {
      if (d.moved) applyView();
      else if (!S.pick && S.sel.size) { S.sel.clear(); invalidate(); }
    } else if (d.type === 'node') {
      S.root.querySelectorAll('.node.dragging').forEach(x => x.classList.remove('dragging'));
      for (const o of d.orig) { const n = S.nodes.get(o.id); if (n) delete n._dragging; }
      if (d.moved) A.moveNodes(d.orig.map(o => S.nodes.get(o.id)).filter(Boolean));
      else clickNode(d.id, d.add);
    } else if (d.type === 'link') {
      tempEdge.setAttribute('d', '');
      S.root.querySelectorAll('.node.drop-target').forEach(x => x.classList.remove('drop-target'));
      const t = cardAt(e.clientX, e.clientY);
      if (t && t.dataset.id !== d.from) openMerge([d.from, t.dataset.id]);
    }
  });

  vp.addEventListener('wheel', e => {
    e.preventDefault();
    viewAnim++;
    if (e.ctrlKey || e.metaKey) {
      // Trackpad pinch arrives as ctrl+wheel with small deltas; mouse wheels jump in larger steps.
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (Math.abs(e.deltaY) < 50 ? 0.012 : 0.002)));
    } else {
      V.tx -= e.deltaX;
      V.ty -= e.deltaY;
      applyView();
    }
  }, { passive: false });
}

const cardAt = (x, y) => S.root.elementFromPoint(x, y)?.closest('.node') || null;

function wireCards() {
  nodesLayer.addEventListener('click', async e => {
    const b = e.target.closest('button');
    const card = e.target.closest('.node');
    if (!b || !card) return;
    const n = S.nodes.get(card.dataset.id);
    if (!n) return;
    if (b.classList.contains('qsend')) return submitQuick(n, card);
    switch (b.dataset.act) {
      case 'reply':
        card._quick = !card._quick;
        updateCard(n);
        renderEdges();
        if (card._quick) card.querySelector('.node-quick input').focus();
        break;
      case 'fork': {
        const child = await A.forkNode(n);
        if (child) { select([child.id]); revealNode(child.id, { focusQuick: true }); }
        break;
      }
      case 'open': A.openInChat(n); break;
      case 'retry': A.retry(n); break;
      case 'stop': A.stop(n); break;
      case 'discard': A.deleteNodes([n.id]); break;
    }
  });
  nodesLayer.addEventListener('keydown', e => {
    if (!e.target.matches('.node-quick input')) return;
    const card = e.target.closest('.node');
    const n = S.nodes.get(card.dataset.id);
    if (e.key === 'Enter' && !e.isComposing) submitQuick(n, card);
    if (e.key === 'Escape') { card._quick = false; e.target.blur(); updateCard(n); renderEdges(); }
  });
  nodesLayer.addEventListener('dblclick', e => {
    const card = e.target.closest('.node');
    if (!card) return;
    const n = S.nodes.get(card.dataset.id);
    if (e.target.closest('.title')) startRename(e.target.closest('.title'), n);
    else if (e.target.closest('.node-body,.node-meta')) A.openInChat(n);
  });
}

function submitQuick(n, card) {
  const input = card.querySelector('.node-quick input');
  const v = input.value.trim();
  if (!v) return;
  input.value = '';
  card._quick = false;
  A.sendPrompt(n, v);
}

/** Inline rename on any element showing a node title. */
export function startRename(el, n) {
  if (!el || el.isContentEditable) return;
  const old = n.title;
  el.contentEditable = 'true';
  el.focus();
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = S.root.getSelection ? S.root.getSelection() : window.getSelection();
  (sel || window.getSelection()).removeAllRanges();
  (sel || window.getSelection()).addRange(range);
  const done = commit => {
    el.removeEventListener('keydown', kd);
    el.removeEventListener('blur', bl);
    el.contentEditable = 'false';
    const v = el.textContent.trim();
    el.textContent = commit && v ? v : old;
    if (commit && v && v !== old) A.rename(n, v);
    invalidate();
  };
  const kd = e => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
    else if (e.key === 'Escape') { e.preventDefault(); done(false); }
  };
  const bl = () => done(true);
  el.addEventListener('keydown', kd);
  el.addEventListener('blur', bl);
}

function wireChrome() {
  $('#selbar').addEventListener('click', e => {
    const b = e.target.closest('[data-sb]');
    if (!b) return;
    if (b.dataset.sb === 'merge') openMerge([...S.sel]);
    if (b.dataset.sb === 'cancel') { S.pick = null; invalidate(); }
    if (b.dataset.sb === 'clear') { S.sel.clear(); invalidate(); }
    if (b.dataset.sb === 'del') A.deleteNodes([...S.sel]);
  });
  const center = () => { const r = vp.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  $('#zIn').onclick = () => zoomAt(...center(), 1.2);
  $('#zOut').onclick = () => zoomAt(...center(), 1 / 1.2);
  $('#zoomPct').onclick = () => zoomAt(...center(), 1 / V.k);
  $('#zFit').onclick = () => fit();
  $('#zTidy').onclick = () => tidy();
  $('#emptyNew').onclick = async () => { const n = await A.createRoot(); select([n.id]); revealNode(n.id, { focusQuick: true }); };
  $('#emptyImport').onclick = async () => { const n = await A.importCurrentChat(); if (n) select([n.id]); };
}

/** Keyboard shortcuts while the graph view is showing. Returns true if handled. */
export function handleGraphKey(e) {
  const one = S.sel.size === 1 ? S.nodes.get([...S.sel][0]) : null;
  const k = e.key.toLowerCase();
  if (k === 'escape') { S.pick = null; S.sel.clear(); invalidate(); return true; }
  if (k === 'f' && one) {
    A.forkNode(one).then(child => { if (child) { select([child.id]); revealNode(child.id, { focusQuick: true }); } });
    return true;
  }
  if (k === 'm') {
    if (S.sel.size >= 2) openMerge([...S.sel]);
    else if (one && one.status !== 'draft') startPick(one.id);
    return true;
  }
  if (k === 'r' && one) { startRename(els.get(one.id)?.querySelector('.title'), one); return true; }
  if (k === 'enter' && one) { A.openInChat(one); return true; }
  if ((k === 'delete' || k === 'backspace') && S.sel.size) { A.deleteNodes([...S.sel]); return true; }
  if (k === 'a' && (e.metaKey || e.ctrlKey)) { S.sel = new Set(graphNodes().map(n => n.id)); invalidate(); return true; }
  return false;
}

export function newRootFromToolbar() {
  A.createRoot().then(n => { select([n.id]); revealNode(n.id, { focusQuick: true }); });
}

export { select };
