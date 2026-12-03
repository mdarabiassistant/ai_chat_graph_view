// Entry point of the UI in a chat site's tab: builds the overlay (inside a shadow root so the
// site's styles and ours never mix), wires every view, and keeps state in sync with storage, the
// background service worker and the page URL.

import CSS from './styles.css';
import { S, invalidate, onRender, $, toast } from './state.js';
import * as A from './actions.js';
import { store } from '../core/store.js';
import { esc, clip } from '../core/util.js';
import { nodeByConversation } from '../core/graph.js';
import * as G from '../page/dom.js';
import { site } from '../providers/active.js';
import { ic } from './render.js';
import { mountGraphView, handleGraphKey, newRootFromToolbar, focusNode } from './graph-view.js';
import { mountInspector } from './inspector.js';
import { mountMergeDialog } from './merge-dialog.js';
import { mountChatView, showsDraftPanel, noteJobEnded } from './chat-view.js';
import { mountMenus, renderTopbar, startGraphRename, closeMenu } from './menus.js';
import { mountRebuild } from './rebuild.js';

const shell = name => `
<div class="app">
  <div class="overlay" id="overlay">
    <header class="topbar">
      <div class="gname">
        <button class="gswitch" id="gSwitch" title="Switch graph"><span class="t" id="gTitle"></span>${ic('down')}</button>
        <div class="c" id="gCount"></div>
      </div>
      <div class="seg" role="tablist">
        <button id="tabGraph" class="on">${ic('graph')}Graph</button>
        <button id="tabChat">${ic('chat')}Chat</button>
      </div>
      <label class="search">${ic('search')}<input id="q" placeholder="Find a node…"></label>
      <button class="btn primary" id="newRoot">${ic('plus')}New chat node</button>
      <button class="iconbtn" id="moreBtn" title="More">${ic('more')}</button>
    </header>

    <section class="graphview" id="graphView">
      <div id="viewport" tabindex="-1">
        <div id="world">
          <svg id="edges">
            <defs>
              <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9z" class="ah"/></marker>
              <marker id="ahh" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9z" class="ahh"/></marker>
              <marker id="ahm" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9z" class="ahm"/></marker>
              <marker id="ahmh" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L9,5 L0,9z" class="ahmh"/></marker>
            </defs>
            <g id="edgeG"></g>
            <path id="tempEdge" d=""/>
          </svg>
          <div id="labels"></div>
          <div id="nodes"></div>
        </div>
      </div>
      <div class="empty" id="empty"><div>
        <p>This graph is empty.</p>
        <div class="row"><button class="btn primary" id="emptyNew">${ic('plus')}Start a chat node</button>
        <button class="btn ghost" id="emptyImport">${ic('addchat')}Add the open ${name} chat</button></div>
      </div></div>
      <div class="float legend">
        <span><i class="sw draft"></i>Draft</span><span><i class="sw gen"></i>Generating</span><span><i class="sw new"></i>New</span>
        <span><i class="sw done"></i>Done</span><span><i class="sw err"></i>Error</span><span><i class="ln"></i>Fork</span><span><i class="ln m"></i>Merge</span>
      </div>
      <div class="float zoom" id="zoomCtl">
        <button id="zOut" title="Zoom out">${ic('minus')}</button>
        <button id="zoomPct" title="Reset to 100%">100%</button>
        <button id="zIn" title="Zoom in">${ic('plus')}</button>
        <i class="sep"></i>
        <button id="zFit" title="Fit everything">${ic('fit')}Fit</button>
        <button id="zTidy" title="Auto-arrange">${ic('tidy')}Tidy</button>
      </div>
      <div class="float selbar" id="selbar"></div>
      <aside id="inspector">
        <div class="ins-head">
          <span class="kind" id="insKind"></span>
          <div class="title" id="insTitle" title="Double-click to rename"></div>
          <span id="insChip"></span>
          <button class="x" id="insClose" title="Close">${ic('close')}</button>
        </div>
        <div class="ins-lineage" id="insLineage"></div>
        <div class="ins-actions" id="insActions"></div>
        <div class="ins-gist" id="insGist"></div>
        <div class="ins-info" id="insInfo"></div>
        <div class="ins-thread" id="insThread"></div>
        <div class="ins-composer"><div class="cbox"><textarea id="insInput" rows="1"></textarea><button class="sendbtn" id="insSend" title="Send">${ic('send')}</button></div></div>
      </aside>
    </section>

    <section class="draftview" id="draftView">
      <div class="draft-top" id="draftCrumbs"></div>
      <div class="draft-scroll" id="draftScroll"><div class="chat-col" id="draftCol"></div></div>
      <div class="composer"><div class="cbox big"><textarea id="draftInput" rows="1"></textarea><button class="sendbtn" id="draftSend" title="Send">${ic('send')}</button></div>
        <div class="disclaimer">This branch gets its own ${name} chat when you send the first message.</div></div>
    </section>
  </div>

  <div class="chatbar" id="chatbar"></div>
  <aside class="drawer" id="drawer">
    <div class="drawer-head"><b>Branches</b><button class="x" data-close title="Close">${ic('close')}</button></div>
    <div class="drawer-body" id="drawerBody"></div>
  </aside>

  <div class="menu" id="menu"></div>
  <input type="file" id="importFile" accept="application/json,.json" hidden>

  <div class="modal" id="mergeModal"><div class="dlg" role="dialog" aria-label="Merge branches">
    <div class="dlg-head"><span class="kind merge">${ic('merge')}</span><h3>Merge branches</h3></div>
    <div class="dlg-sec"><label>Sources</label><div class="msrc" id="mSrc"></div></div>
    <div class="dlg-sec"><label>How should ${name} combine them?</label><div class="strats" id="mStrat"></div></div>
    <div class="dlg-sec"><label for="mInstr">Instruction sent to ${name}</label><textarea id="mInstr" rows="3"></textarea>
      <div class="hint">${ic('info')}<span>The merge node starts a new ${name} chat that contains each source's conversation, followed by this instruction.</span></div></div>
    <div class="dlg-sec"><label for="mTitle">Node name</label><input id="mTitle"></div>
    <div class="dlg-foot"><button class="btn ghost" id="mCancel" type="button">Cancel</button><button class="btn primary" id="mGo" type="button">${ic('merge')}Create merge node</button></div>
  </div></div>

  <div class="modal" id="settingsModal"><div class="dlg wide" role="dialog" aria-label="Settings">
    <div class="dlg-head"><span class="kind">${ic('gear')}</span><h3>Settings</h3><button class="x" data-close title="Close">${ic('close')}</button></div>
    <div id="settingsBody"></div>
  </div></div>

  <div class="modal" id="rebuildModal"><div class="dlg wide" role="dialog" aria-label="Rebuild a graph">
    <div class="dlg-head"><span class="kind">${ic('tidy')}</span><h3>Rebuild a graph from ${name} chats</h3><button class="x" data-close title="Close">${ic('close')}</button></div>
    <div id="rebuildBody"></div>
  </div></div>

  <div class="modal" id="confirmModal"><div class="dlg narrow" role="alertdialog">
    <h3 class="cf-title"></h3><p class="cf-body"></p>
    <div class="dlg-foot"><button class="btn ghost cf-cancel">Cancel</button><button class="btn danger-fill cf-ok"></button></div>
  </div></div>

  <div class="toasts"></div>
</div>`;

export async function startApp() {
  const data = await store.load();
  S.graphs = data.graphs;
  S.nodes = data.nodes;
  S.settings = data.settings;
  // The graph last shown on this site ("lastGraphId" before the extension supported several sites).
  const saved = await chrome.storage.local.get([A.lastGraphKey(), 'lastGraphId']);
  S.graphId = saved[A.lastGraphKey()] ?? saved.lastGraphId ?? null;
  S.convId = site.conversationIdFromPath(location.pathname);
  S.accountPath = site.accountPathFromPath(location.pathname);
  const savedView = sessionStorage.getItem('gg:view');
  S.view = savedView === 'chat' || savedView === 'graph' ? savedView : S.convId ? 'chat' : 'graph';
  S.chatNodeId = nodeByConversation(S.nodes, S.convId)?.id || null;

  const host = document.createElement('ai-chat-graph');
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>${shell(esc(site.name))}`;
  document.documentElement.appendChild(host);
  S.root = root;

  onRender(renderShell); // first, so views render against the current visibility
  mountGraphView();
  mountInspector();
  mountMergeDialog();
  mountChatView();
  mountMenus();
  mountRebuild();
  wireTopbar();
  wireKeyboard(host);

  store.onChange(applyStorageChange);
  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  setInterval(watchPage, 400);
  watchPage();

  await A.ensureGraph();
  await markInterruptedJobs();
  invalidate();
}

/* ---------------- shell ---------------- */

function renderShell() {
  const app = $('.app');
  const draft = showsDraftPanel();
  app.classList.toggle('view-graph', S.view === 'graph');
  app.classList.toggle('view-chat', S.view === 'chat');
  app.classList.toggle('draft', draft);
  $('#overlay').classList.toggle('on', S.view === 'graph' || draft);
  renderTopbar();
}

function wireTopbar() {
  $('#tabGraph').onclick = () => A.setView('graph');
  $('#tabChat').onclick = () => {
    if (S.sel.size === 1) S.chatNodeId = [...S.sel][0];
    const n = S.chatNodeId && S.nodes.get(S.chatNodeId);
    if (n) A.openInChat(n); else A.setView('chat');
  };
  $('#q').addEventListener('input', e => { S.q = e.target.value.trim(); invalidate(); });
  $('#newRoot').onclick = () => {
    if (S.view === 'graph') newRootFromToolbar();
    else A.createRoot().then(n => { S.chatNodeId = n.id; S.sel = new Set([n.id]); invalidate(); });
  };
  $('#gTitle').addEventListener('dblclick', e => { e.stopPropagation(); closeMenu(); startGraphRename(); });
}

function wireKeyboard(host) {
  // Keys typed inside the overlay must not reach the site's own shortcuts.
  for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, e => e.stopPropagation());
  host.addEventListener('keydown', e => {
    // Only the user's own keys: the extension sends Escape to the focused element when it
    // closes the site's menus (see providers/*/models.js), and that must not clear the graph.
    if (!e.isTrusted) return;
    const t = e.composedPath()[0];
    if (t?.matches?.('input,textarea,select') || t?.isContentEditable) return;
    if (S.root.querySelector('.modal.on')) return;
    if (S.view === 'graph' && !e.altKey && handleGraphKey(e)) e.preventDefault();
  });
  // Alt+G switches views from anywhere on the page (including the site's prompt box).
  window.addEventListener('keydown', e => {
    if (e.altKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyG') {
      e.preventDefault();
      e.stopPropagation();
      if (S.view === 'graph') $('#tabChat').click();
      else A.setView('graph');
    }
  }, true);
  $('#viewport').addEventListener('pointerdown', () => $('#viewport').focus({ preventScroll: true }));
}

/* ---------------- syncing ---------------- */

const isFocused = n => (S.view === 'graph' && S.sel.size === 1 && S.sel.has(n.id)) || (S.view === 'chat' && S.chatNodeId === n.id);

function applyStorageChange(ch) {
  for (const [id, n] of Object.entries(ch.nodes)) {
    if (n) {
      const prev = S.nodes.get(id);
      // Keep positions of cards that are mid-drag in this tab.
      S.nodes.set(id, prev && prev._dragging ? { ...n, x: prev.x, y: prev.y } : n);
      if (n.status !== 'generating') S.live.delete(id);
      if (n.unread && isFocused(n) && document.visibilityState === 'visible') A.markRead(n);
    } else {
      S.nodes.delete(id);
      S.sel.delete(id);
    }
  }
  if (ch.graphs) {
    S.graphs = ch.graphs;
    if (!S.graphs[S.graphId]) A.ensureGraph();
  }
  if (ch.settings) S.settings = ch.settings;
  invalidate();
}

const frames = new Map();

function onRuntimeMessage(msg) {
  switch (msg.t) {
    case 'frame:open': {
      // A hidden, same-origin chat page that runs one job. Kept laid out (not display:none)
      // so the browser keeps rendering it while the user works in the visible page.
      const f = document.createElement('iframe');
      f.name = 'gg-worker:' + msg.jobId;
      f.src = msg.url;
      f.tabIndex = -1;
      f.setAttribute('aria-hidden', 'true');
      f.setAttribute('allow', 'clipboard-read; clipboard-write');
      Object.assign(f.style, {
        position: 'fixed', left: '0', top: '0', width: '1100px', height: '820px', border: '0',
        opacity: '0', pointerEvents: 'none', zIndex: '-1',
      });
      document.documentElement.appendChild(f);
      frames.set(msg.jobId, f);
      break;
    }
    case 'frame:close':
      frames.get(msg.jobId)?.remove();
      frames.delete(msg.jobId);
      break;
    case 'job:progress': {
      const cur = S.live.get(msg.nodeId);
      S.live.set(msg.nodeId, { partial: msg.partial || cur?.partial || '', startedAt: cur?.startedAt || Date.now() });
      invalidate();
      break;
    }
    case 'job:note': {
      const n = S.nodes.get(msg.nodeId);
      toast(`${n ? `<b>${esc(clip(n.title, 32))}</b>: ` : ''}${esc(msg.text)}`, null, null, 9000);
      break;
    }
    case 'job:end': {
      S.live.delete(msg.nodeId);
      noteJobEnded(msg.nodeId);
      const n = S.nodes.get(msg.nodeId);
      if (msg.ok && n && !isFocused(n) && document.visibilityState === 'visible' && n.graphId === S.graphId) {
        toast(`<b>${esc(clip(n.title, 32))}</b> finished`, 'View', () => {
          if (S.view === 'chat') A.openInChat(S.nodes.get(n.id));
          else focusNode(n.id);
        });
      }
      invalidate();
      break;
    }
  }
}

let themeCheck = 0;
function watchPage() {
  S.accountPath = site.accountPathFromPath(location.pathname);
  // Navigating from the site's sidebar while the graph is showing means "show me that chat".
  if (A.applyUrl() && S.view === 'graph' && !A.isNavigating()) A.setView('chat');
  // Keep the site's sidebar usable: the overlay starts at its right edge.
  const left = G.sidebarRight();
  const app = $('.app');
  if (app && app._left !== left) {
    app._left = left;
    app.style.setProperty('--left', left + 'px');
  }
  if (++themeCheck % 4 === 1) applyTheme();
}

function applyTheme() {
  const parse = c => (c.match(/[\d.]+/g) || []).map(Number);
  let light = null;
  for (const el of [document.body, document.documentElement]) {
    const [r, g, b, a = 1] = parse(getComputedStyle(el).backgroundColor);
    if (r !== undefined && a > 0) { light = 0.299 * r + 0.587 * g + 0.114 * b > 140; break; }
  }
  if (light === null) light = !matchMedia('(prefers-color-scheme: dark)').matches;
  const app = $('.app');
  if (app.classList.contains('light') !== light) {
    app.classList.toggle('light', light);
    document.documentElement.classList.toggle('gg-light', light);
  }
}

async function markInterruptedJobs() {
  let active = [];
  try { active = (await chrome.runtime.sendMessage({ t: 'jobs:list' })) || []; } catch { /* service worker starting */ }
  const running = new Set(active.map(j => j.nodeId));
  for (const n of S.nodes.values()) {
    if (n.status === 'generating' && !running.has(n.id) && Date.now() - (n.lastAt || 0) > 30000) {
      await A.patch(n, { status: 'error', error: 'Interrupted: the page or browser closed while this was generating. Retry to send again.' });
    }
  }
}
