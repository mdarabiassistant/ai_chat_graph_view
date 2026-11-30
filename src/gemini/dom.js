// Reading and driving the Gemini page. Only this module (and selectors.js) knows Gemini's DOM.

import { SELECTORS } from './selectors.js';
import { htmlToMarkdown } from './markdown.js';
import { sleep } from '../core/util.js';

/** First element matching any selector registered under `key`. */
export function q(key, root = document) {
  for (const s of SELECTORS[key]) {
    try {
      const el = root.querySelector(s);
      if (el) return el;
    } catch { /* selector unsupported */ }
  }
  return null;
}

/** All elements for the first selector under `key` that matches anything. */
export function qa(key, root = document) {
  for (const s of SELECTORS[key]) {
    try {
      const list = root.querySelectorAll(s);
      if (list.length) return [...list];
    } catch { /* selector unsupported */ }
  }
  return [];
}

const shown = el => !!el && (el.offsetParent !== null || el.getClientRects().length > 0);

export const getEditor = () => q('editor');

export function isGenerating() {
  return shown(q('stopButton'));
}

/** Each turn as { el, userEl, modelEl }. Falls back to pairing user/model elements in order. */
export function turns() {
  const containers = qa('turn');
  if (containers.length) {
    return containers.map(el => ({ el, userEl: q('userQuery', el), modelEl: q('modelResponse', el) }));
  }
  const out = [];
  const all = [...qa('userQuery'), ...qa('modelResponse')].sort((a, b) =>
    a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  for (const el of all) {
    if (el.matches(SELECTORS.userQuery.join(','))) out.push({ el, userEl: el, modelEl: null });
    else if (out.length && !out[out.length - 1].modelEl) out[out.length - 1].modelEl = el;
    else out.push({ el, userEl: null, modelEl: el });
  }
  return out;
}

function withoutHidden(el) {
  const clone = el.cloneNode(true);
  for (const s of SELECTORS.hiddenText) clone.querySelectorAll(s).forEach(x => x.remove());
  return clone;
}

export function userText(userEl) {
  if (!userEl) return '';
  const box = q('userText', userEl) || userEl;
  const clean = withoutHidden(box);
  const lines = qa('userTextLine', clean);
  if (lines.length) return lines.map(l => l.textContent.replace(/ /g, ' ').trimEnd()).join('\n').trim();
  return (clean.innerText ?? clean.textContent ?? '').trim();
}

export function modelMarkdown(modelEl) {
  if (!modelEl) return '';
  const box = q('modelText', modelEl);
  return box ? htmlToMarkdown(box) : '';
}

export function modelHasError(modelEl) {
  return !!(modelEl && q('responseError', modelEl));
}

/** The conversation as messages, oldest first (only the turns Gemini has rendered). */
export function readTranscript() {
  const msgs = [];
  for (const t of turns()) {
    const u = userText(t.userEl);
    if (u) msgs.push({ role: 'user', text: u });
    const m = modelMarkdown(t.modelEl);
    if (m) msgs.push({ role: 'model', text: m });
  }
  return msgs;
}

export const responseCount = () => qa('modelResponse').length;
export const lastResponse = () => qa('modelResponse').at(-1) || null;

/** Scroll the chat to the top until Gemini stops loading older turns. */
export async function loadFullHistory({ maxRounds = 25 } = {}) {
  const scroller = q('chatScroller');
  if (!scroller) return;
  let count = turns().length;
  for (let i = 0; i < maxRounds; i++) {
    scroller.scrollTop = 0;
    await sleep(700);
    const now = turns().length;
    if (now === count) break;
    count = now;
  }
  scroller.scrollTop = scroller.scrollHeight;
}

/**
 * Put text into the prompt box without moving keyboard focus (workers run in hidden frames
 * while the user is typing elsewhere). Falls back to execCommand, which needs focus.
 */
export async function setPrompt(text) {
  const editor = getEditor();
  if (!editor) throw new Error('Could not find Gemini’s prompt box. Are you signed in?');
  const html = text.split('\n').map(line => `<p>${escapeHtml(line) || '<br>'}</p>`).join('');
  editor.innerHTML = html;
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
  await sleep(150);
  if (await waitForSendEnabled(1500)) return;
  editor.focus();
  document.execCommand('selectAll', false);
  document.execCommand('insertText', false, text);
  if (!(await waitForSendEnabled(3000))) throw new Error('Gemini’s send button did not become available.');
}

const escapeHtml = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function sendEnabled() {
  const b = q('sendButton');
  return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true';
}

async function waitForSendEnabled(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (sendEnabled()) return true;
    await sleep(100);
  }
  return sendEnabled();
}

export function clickSend() {
  const b = q('sendButton');
  if (b && sendEnabled()) { b.click(); return true; }
  const editor = getEditor();
  if (!editor) return false;
  editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
  return true;
}

export function clickStop() {
  const b = q('stopButton');
  if (b) b.click();
  return !!b;
}

export function chatTitle() {
  const el = q('selectedChatTitle');
  const t = el?.textContent?.trim();
  if (t) return t;
  const dt = document.title.replace(/\s*[-|–]\s*Gemini.*$/i, '').trim();
  return dt && !/^gemini$/i.test(dt) ? dt : '';
}

export function sidebarRight() {
  const el = q('sidebar');
  if (!el) return 0;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.left < 40 && r.right < window.innerWidth * 0.6 ? Math.round(r.right) : 0;
}

/** What the compatibility check reports. */
export function probe() {
  const found = key => !!q(key);
  return {
    editor: found('editor'),
    sendButton: found('sendButton') || found('stopButton'),
    turns: turns().length,
    modelText: qa('modelResponse').some(m => !!q('modelText', m)),
    responseActions: qa('modelResponse').some(m => !!q('responseActions', m)),
    sidebar: found('sidebar'),
    newChat: found('newChat'),
    modelPicker: found('modelPicker'),
    // 'network': sees Gemini's reply stream. 'page-only': this browser can't run code in the
    // page's world (Safari), so replies are judged finished from the page alone.
    replyHook: document.documentElement.dataset.ggHook || null,
  };
}
