// Graph switcher, the "⋯" menu, settings, compatibility check and confirmation dialogs.

import { S, $, toast, currentGraph } from './state.js';
import * as A from './actions.js';
import { ic } from './render.js';
import { esc, clip } from '../core/util.js';
import { store } from '../core/store.js';
import { summarizerStatus, prepareSummarizer } from '../core/gist.js';
import * as G from '../gemini/dom.js';
import { readChoices, pickerButtons } from '../gemini/picker.js';

let openMenu = null;

export function mountMenus() {
  $('#gSwitch').addEventListener('click', e => { e.stopPropagation(); toggleMenu('graphs'); });
  $('#moreBtn').addEventListener('click', e => { e.stopPropagation(); toggleMenu('more'); });
  S.root.addEventListener('pointerdown', e => {
    if (openMenu && !e.composedPath().some(el => el.classList?.contains('menu') || el.id === 'gSwitch' || el.id === 'moreBtn')) closeMenu();
  });
  $('#menu').addEventListener('click', onMenuClick);
  $('#importFile').addEventListener('change', e => {
    const f = e.target.files?.[0];
    if (f) A.importGraphFile(f);
    e.target.value = '';
  });
  $('#settingsModal').addEventListener('click', onSettingsClick);
  $('#settingsModal').addEventListener('change', onSettingsChange);
  $('#settingsModal').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeModal('settingsModal'); });
  $('#confirmModal').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') closeModal('confirmModal'); });
}

function toggleMenu(which) {
  if (openMenu === which) return closeMenu();
  openMenu = which;
  const m = $('#menu');
  // The menu is position:fixed, so place it in viewport coordinates under its button.
  const anchor = $(which === 'graphs' ? '#gSwitch' : '#moreBtn').getBoundingClientRect();
  m.innerHTML = which === 'graphs' ? graphsMenu() : moreMenu();
  m.classList.add('on');
  m.style.top = anchor.bottom + 6 + 'px';
  if (which === 'graphs') { m.style.left = anchor.left + 'px'; m.style.right = ''; }
  else { m.style.left = ''; m.style.right = window.innerWidth - anchor.right + 'px'; }
}

export function closeMenu() {
  openMenu = null;
  $('#menu').classList.remove('on');
}

function graphsMenu() {
  const list = Object.values(S.graphs).sort((a, b) => a.title.localeCompare(b.title));
  const counts = new Map();
  for (const n of S.nodes.values()) counts.set(n.graphId, (counts.get(n.graphId) || 0) + 1);
  return `<div class="mlabel">Graphs</div>` +
    list.map(g => `<button class="mitem${g.id === S.graphId ? ' on' : ''}" data-graph="${g.id}">${ic('graph')}<span>${esc(g.title)}</span><small>${counts.get(g.id) || 0}</small></button>`).join('') +
    `<div class="msep"></div>
     <button class="mitem" data-m="newGraph">${ic('plus')}<span>New graph</span></button>
     <button class="mitem" data-m="renameGraph">${ic('pencil')}<span>Rename this graph</span></button>
     <button class="mitem danger" data-m="deleteGraph">${ic('trash')}<span>Delete this graph</span></button>`;
}

function moreMenu() {
  const unmapped = S.convId && ![...S.nodes.values()].some(n => n.conversationId === S.convId);
  return (unmapped ? `<button class="mitem" data-m="import">${ic('addchat')}<span>Add the open Gemini chat</span></button>` : '') +
    `<button class="mitem" data-m="export">${ic('download')}<span>Export graph (JSON)</span></button>
     <button class="mitem" data-m="importFile">${ic('upload')}<span>Import graph…</span></button>
     <div class="msep"></div>
     <button class="mitem" data-m="settings">${ic('gear')}<span>Settings & compatibility</span></button>`;
}

async function onMenuClick(e) {
  const g = e.target.closest('[data-graph]');
  if (g) { closeMenu(); S.sel.clear(); S.pick = null; await A.rememberGraph(g.dataset.graph); return; }
  const b = e.target.closest('[data-m]');
  if (!b) return;
  closeMenu();
  switch (b.dataset.m) {
    case 'newGraph': {
      await A.createGraph('Untitled graph');
      setTimeout(startGraphRename, 60);
      break;
    }
    case 'renameGraph': startGraphRename(); break;
    case 'deleteGraph': {
      const g0 = currentGraph();
      if (!g0) return;
      const count = [...S.nodes.values()].filter(n => n.graphId === g0.id).length;
      if (await confirmDialog(`Delete “${esc(g0.title)}”?`, `This removes the graph and its ${count} node${count === 1 ? '' : 's'} from the extension. The Gemini chats stay in your Gemini history. This can't be undone.`, 'Delete graph')) {
        await A.deleteGraph(g0.id);
      }
      break;
    }
    case 'import': await A.importCurrentChat(); break;
    case 'export': A.exportGraph(); break;
    case 'importFile': $('#importFile').click(); break;
    case 'settings': openSettings(); break;
  }
}

export function startGraphRename() {
  const el = $('#gTitle');
  const g = currentGraph();
  if (!g) return;
  el.contentEditable = 'true';
  el.focus();
  const r = document.createRange();
  r.selectNodeContents(el);
  const sel = S.root.getSelection?.() || window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  const done = commit => {
    el.removeEventListener('keydown', kd);
    el.removeEventListener('blur', bl);
    el.contentEditable = 'false';
    if (commit) A.renameGraph(g.id, el.textContent);
    el.textContent = currentGraph()?.title || '';
  };
  const kd = e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); };
  const bl = () => done(true);
  el.addEventListener('keydown', kd);
  el.addEventListener('blur', bl);
}

/* ---------------- settings ---------------- */

let choicesState = 'idle'; // 'idle' | 'reading' | 'failed'

async function openSettings() {
  $('#settingsModal').classList.add('on');
  await renderSettings();
  // First time: fill the model dropdowns from Gemini's menu.
  if (!S.settings.pickerChoices?.length && pickerButtons().length) await refreshChoices();
}

/** Read the model and thinking choices from Gemini's model menu on this page. */
async function refreshChoices() {
  choicesState = 'reading';
  await renderSettings();
  try {
    const list = await readChoices();
    choicesState = list.length ? 'idle' : 'failed';
    if (list.length) {
      S.settings = { ...S.settings, pickerChoices: list };
      await store.setSettings({ pickerChoices: list });
    }
  } catch {
    choicesState = 'failed';
  }
  if ($('#settingsModal').classList.contains('on')) await renderSettings();
}

/** <option>s for one setting: Gemini's default, each choice of that kind, and the saved value. */
function choiceOptions(kind, current) {
  const list = (S.settings.pickerChoices || []).filter(c => !c.submenu && c.kind === kind);
  const opt = (value, label, extra = '') => `<option value="${esc(value)}" ${value === current ? 'selected' : ''} ${extra}>${esc(label)}</option>`;
  const out = [opt('', 'Gemini’s default (no change)')];
  for (const c of list) {
    const name = kind === 'model' && c.path.length > 1 ? c.path.join(' › ') : c.title;
    out.push(opt(c.title, `${name}${c.desc ? ' — ' + clip(c.desc, 46) : ''}${c.disabled ? ' (not available)' : ''}`, c.disabled && c.title !== current ? 'disabled' : ''));
  }
  if (current && !list.some(c => c.title === current)) out.push(opt(current, `${current} (not in Gemini’s menu now)`));
  return { html: out.join(''), count: list.length };
}

async function renderSettings() {
  const s = S.settings;
  const sum = await summarizerStatus();
  const p = G.probe();
  const row = (ok, label, detail = '') => `<li class="${ok ? 'ok' : 'bad'}">${ic(ok ? 'check' : 'close')}<span>${label}${detail ? ` <small>${detail}</small>` : ''}</span></li>`;
  const sumText = {
    available: 'Ready. Gists are written on this device by Gemini Nano.',
    downloadable: 'Available after a one-time model download (about 2 GB, done by Chrome).',
    downloading: 'Chrome is downloading the model…',
    unavailable: 'Not supported on this device. Gists use the first sentences of each reply.',
    unsupported: 'Not available in this Chrome version. Gists use the first sentences of each reply.',
  }[sum] || sum;
  const models = choiceOptions('model', s.newChatModel);
  const levels = choiceOptions('thinking', s.newChatThinking);
  const choicesNote = choicesState === 'reading' ? 'Reading Gemini’s model menu…'
    : choicesState === 'failed' ? 'Couldn’t read Gemini’s model menu on this page. Open a Gemini chat and try again, or check the compatibility list below.'
    : models.count ? `Choices come from Gemini’s model menu${levels.count ? '' : ', which has no separate thinking-level control'}.`
    : 'Read the choices from Gemini’s model menu to pick from them.';
  $('#settingsBody').innerHTML = `
    <section>
      <h4>New chats</h4>
      <label class="field"><span>Model</span>
        <select data-set="newChatModel">${models.html}</select></label>
      <label class="field"><span>Thinking level</span>
        <select data-set="newChatThinking" ${levels.count || s.newChatThinking ? '' : 'disabled'}>${levels.html}</select></label>
      <label class="check"><input type="checkbox" data-set="newChatNative" ${s.newChatNative ? 'checked' : ''}><span>Also when I start a new chat in Gemini itself</span></label>
      <p class="note">Used for every new node, fork and merge (each one starts a new Gemini chat). Replies in an existing chat keep that chat’s model.
        ${esc(choicesNote)} <button class="link" data-act="readChoices" ${choicesState === 'reading' ? 'disabled' : ''}>Read choices from Gemini</button></p>
    </section>
    <section>
      <h4>Running branches</h4>
      <label class="field"><span>Where branches run</span>
        <select data-set="workerHost">
          <option value="auto" ${s.workerHost === 'auto' ? 'selected' : ''}>Automatic (hidden frames, else background tabs)</option>
          <option value="frame" ${s.workerHost === 'frame' ? 'selected' : ''}>Hidden frames in this tab</option>
          <option value="tab" ${s.workerHost === 'tab' ? 'selected' : ''}>Background tabs</option>
        </select></label>
      ${s.frameBroken && s.workerHost === 'auto' ? `<p class="note">Hidden frames didn't load Gemini last time, so background tabs are used. <button class="link" data-act="resetFrames">Try frames again</button></p>` : ''}
      <label class="field"><span>Branches generating at once</span>
        <select data-set="maxParallel">${[1, 2, 3, 4, 5].map(k => `<option ${s.maxParallel === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
      <p class="note">Each running branch is a full Gemini page, so more at once uses more memory.</p>
    </section>
    <section>
      <h4>Node gists</h4>
      <label class="check"><input type="checkbox" data-set="smartGist" ${s.smartGist ? 'checked' : ''}><span>Summarize replies with Chrome's on-device AI</span></label>
      <p class="note">${esc(sumText)}${sum === 'downloadable' ? ` <button class="link" data-act="download">Download now</button>` : ''}</p>
    </section>
    <section>
      <h4>Gemini compatibility <button class="link" data-act="recheck">Check again</button></h4>
      <ul class="probe">
        ${row(p.editor, 'Prompt box')}
        ${row(p.sendButton, 'Send / stop button')}
        ${row(p.turns > 0, 'Conversation turns', p.turns ? `${p.turns} visible` : 'open a chat to check')}
        ${row(p.modelText, 'Reply text', p.turns ? '' : 'open a chat to check')}
        ${row(p.responseActions, 'Reply action bar (for “Fork from here”)', p.turns ? '' : 'open a chat to check')}
        ${row(p.sidebar, 'Sidebar')}
        ${row(p.modelPicker, 'Model menu (for new-chat defaults)')}
        ${row(!!p.replyHook, 'Reply-finished detection', p.replyHook === 'page-only' ? 'from the page only; this browser can’t watch Gemini’s requests' : '')}
      </ul>
      <p class="note">Red items mean Gemini changed its page. Selectors live in <code>src/gemini/selectors.js</code>.</p>
    </section>`;
}

async function onSettingsClick(e) {
  if (e.target.id === 'settingsModal' || e.target.closest('[data-close]')) return closeModal('settingsModal');
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'recheck') renderSettings();
  if (b.dataset.act === 'readChoices') refreshChoices();
  if (b.dataset.act === 'resetFrames') { await store.setSettings({ frameBroken: false }); S.settings.frameBroken = false; renderSettings(); }
  if (b.dataset.act === 'download') {
    b.textContent = 'Starting…';
    try {
      await prepareSummarizer(p => { b.textContent = `Downloading ${Math.round(p * 100)}%`; });
      toast('On-device summarizer is ready.');
    } catch (err) {
      toast('Chrome could not prepare the summarizer: ' + esc(err.message));
    }
    renderSettings();
  }
}

async function onSettingsChange(e) {
  const k = e.target.dataset.set;
  if (!k) return;
  const v = e.target.type === 'checkbox' ? e.target.checked : k === 'maxParallel' ? +e.target.value : e.target.value;
  S.settings = { ...S.settings, [k]: v };
  await store.setSettings({ [k]: v });
}

export function closeModal(id) { $('#' + id).classList.remove('on'); }

/* ---------------- confirm ---------------- */

export function confirmDialog(titleHtml, bodyHtml, okLabel) {
  return new Promise(resolve => {
    const m = $('#confirmModal');
    m.querySelector('.cf-title').innerHTML = titleHtml;
    m.querySelector('.cf-body').innerHTML = bodyHtml;
    const ok = m.querySelector('.cf-ok');
    ok.textContent = okLabel;
    m.classList.add('on');
    const finish = v => { m.classList.remove('on'); m.onclick = null; resolve(v); };
    m.onclick = e => {
      if (e.target === m || e.target.closest('.cf-cancel')) finish(false);
      else if (e.target.closest('.cf-ok')) finish(true);
    };
    setTimeout(() => m.querySelector('.cf-cancel').focus(), 30);
  });
}

export function renderTopbar() {
  const g = currentGraph();
  const t = $('#gTitle');
  if (!t.isContentEditable) t.textContent = g?.title || 'Graph';
  const nodes = [...S.nodes.values()].filter(n => n.graphId === S.graphId);
  const gen = nodes.filter(n => n.status === 'generating').length;
  $('#gCount').textContent = `${nodes.length} node${nodes.length === 1 ? '' : 's'}${gen ? ` · ${gen} generating` : ''}`;
  $('#tabGraph').classList.toggle('on', S.view === 'graph');
  $('#tabChat').classList.toggle('on', S.view === 'chat');
}
