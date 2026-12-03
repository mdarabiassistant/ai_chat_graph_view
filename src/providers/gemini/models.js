// Gemini's model menu ("Fast / Thinking / Pro" and the like) and its thinking-level control.
//
// Choices are found by their visible label, never by position or internal ids, so a setting
// such as "Pro" keeps working when Gemini reorders the menu or changes markup details. The
// thinking level may be a submenu of the model menu or a menu of its own; both are searched.
//
// Gemini's menus are Angular Material menus drawn in an overlay. While the extension drives
// them it makes that overlay invisible, so nothing flashes on screen.

import { SELECTORS } from './selectors.js';
import { sleep } from '../../core/util.js';

const OPEN_TIMEOUT = 2500;
const THINKING_GROUP = /think|reason|effort|depth/i;

/* ---------------- matching (pure, unit-tested) ---------------- */

const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** How well a menu item's title matches a saved label: 3 exact, 2 prefix, 1 all words, 0 none. */
export function matchScore(title, label) {
  const t = norm(title);
  const l = norm(label);
  if (!t || !l) return 0;
  if (t === l) return 3;
  if (t.startsWith(l + ' ') || l.startsWith(t + ' ')) return 2;
  const words = t.split(/[^\p{L}\p{N}.]+/u);
  return l.split(' ').every(w => words.includes(w)) ? 1 : 0;
}

/** Which setting a choice belongs to: the model, or the thinking level. */
export function choiceKind(c) {
  if (c.picker === 'thinking') return 'thinking';
  return c.path.length > 1 && THINKING_GROUP.test(c.path[0]) ? 'thinking' : 'model';
}

/** The selectable choice (not a submenu) that best matches `label`, preferring `kind`. */
export function bestChoice(choices, label, kind) {
  const pick = list => {
    let best = null;
    let bestScore = 0;
    for (const c of list) {
      const s = matchScore(c.title, label);
      if (s > bestScore) { best = c; bestScore = s; }
    }
    return best;
  };
  const selectable = choices.filter(c => !c.submenu);
  return pick(selectable.filter(c => choiceKind(c) === kind)) || pick(selectable);
}

/* ---------------- reading the page ---------------- */

const shown = el => !!el && el.getClientRects().length > 0;

/** Every visible element matching any selector under `key`, in document order. */
function all(key, root = document) {
  const found = new Set();
  for (const s of SELECTORS[key]) {
    try { root.querySelectorAll(s).forEach(el => found.add(el)); } catch { /* unsupported selector */ }
  }
  return [...found]
    .filter(shown)
    .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

/** The menu buttons on the page: [{ picker: 'model' | 'thinking', el }]. */
export function pickerButtons() {
  const out = [];
  const seen = new Set();
  for (const picker of ['model', 'thinking']) {
    const el = all(picker === 'model' ? 'modelPicker' : 'thinkingPicker')[0];
    if (el && !seen.has(el)) { seen.add(el); out.push({ picker, el }); }
  }
  return out;
}

const ICON_SELECTOR = () => SELECTORS.iconText.join(',');

/** Text of an element without icon ligatures such as "check" or "expand_more". */
function labelText(el) {
  const clone = el.cloneNode(true);
  clone.querySelectorAll(ICON_SELECTOR()).forEach(i => i.remove());
  return clone.textContent.replace(/\s+/g, ' ').trim();
}

/**
 * Visible text lines of a menu item. Icons are hidden while the extension drives the menus
 * (see driving()), so innerText doesn't run an icon's name into the label ("Highcheck").
 */
function textLines(el) {
  const icons = new Set([...el.querySelectorAll(ICON_SELECTOR())].map(i => i.textContent.trim()));
  const text = el.innerText ?? el.textContent ?? '';
  return text.split('\n').map(l => l.trim()).filter(l => l && !icons.has(l));
}

/** What the model menu's button currently says, e.g. "Pro". */
export function currentModelLabel() {
  const b = pickerButtons().find(p => p.picker === 'model');
  return b ? labelText(b.el) : '';
}

function openPanels() {
  const panels = all('menuPanel');
  return panels.filter(p => !panels.some(o => o !== p && o.contains(p)));
}

function readItems(panel) {
  return all('menuItem', panel).map(el => {
    const lines = textLines(el);
    const titleEl = all('menuItemTitle', el)[0];
    const descEl = all('menuItemDesc', el)[0];
    const title = titleEl ? labelText(titleEl) : lines[0] || '';
    const desc = descEl ? labelText(descEl) : lines.filter(l => l !== title).join(' · ');
    const icons = [...el.querySelectorAll(ICON_SELECTOR())].map(i => i.textContent.trim());
    const popup = el.getAttribute('aria-haspopup');
    return {
      el, title, desc,
      submenu: (popup && popup !== 'false') || el.matches(SELECTORS.submenuTrigger.join(',')),
      disabled: el.getAttribute('aria-disabled') === 'true' || el.disabled === true,
      selected: el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-selected') === 'true'
        || icons.some(t => /^(check|check_circle|done)$/.test(t)),
    };
  }).filter(i => i.title);
}

/* ---------------- driving the menus ---------------- */

/** Click the way a mouse does, for components that listen to pointer or mouse events. */
function press(el) {
  const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
  el.dispatchEvent(new MouseEvent('mouseenter', { ...o, bubbles: false }));
  el.dispatchEvent(new PointerEvent('pointerdown', o));
  el.dispatchEvent(new MouseEvent('mousedown', o));
  el.dispatchEvent(new PointerEvent('pointerup', o));
  el.dispatchEvent(new MouseEvent('mouseup', o));
  el.click();
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v || Date.now() > end) return v;
    await sleep(60);
  }
}

async function closeMenus() {
  for (let i = 0; i < 5 && openPanels().length; i++) {
    const top = openPanels().at(-1);
    const esc = { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true };
    top.dispatchEvent(new KeyboardEvent('keydown', esc));
    if (document.activeElement && !top.contains(document.activeElement)) document.activeElement.dispatchEvent(new KeyboardEvent('keydown', esc));
    await sleep(120);
    if (openPanels().length && i >= 2) all('menuBackdrop').at(-1)?.click();
  }
}

/** Open `el` (a menu button or submenu item) and return the menu panel it opened. */
async function openFrom(el) {
  const before = new Set(openPanels());
  press(el);
  return waitFor(() => openPanels().find(p => !before.has(p)) || null, OPEN_TIMEOUT);
}

/** Open a picker's menu and walk down `titles` (submenu labels). Returns the last panel. */
async function openPath(button, titles) {
  await closeMenus();
  let panel = await openFrom(button);
  for (const t of titles) {
    const item = panel && readItems(panel).find(i => i.title === t && i.submenu);
    panel = item ? await openFrom(item.el) : null;
  }
  return panel;
}

/** The focused element, looking inside open shadow roots. */
function deepActiveElement() {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

let queue = Promise.resolve();

/**
 * Run `fn` with Gemini's menu overlay invisible and keyboard focus put back afterwards.
 * Calls are serialized: only one thing drives the menus at a time.
 */
function driving(fn) {
  const run = async () => {
    if (!document.getElementById('gg-menu-css')) {
      const st = document.createElement('style');
      st.id = 'gg-menu-css';
      const scoped = list => SELECTORS.menuOverlay.flatMap(o => list.map(x => `html.gg-driving-menus ${o}${x}`)).join(',');
      st.textContent = `${scoped([''])}{opacity:0!important;pointer-events:none!important}` +
        `${scoped(SELECTORS.iconText.map(i => ' ' + i))}{display:none!important}`;
      document.head.appendChild(st);
    }
    const focus = deepActiveElement(); // inside the extension's overlay, if focus is there
    document.documentElement.classList.add('gg-driving-menus');
    try {
      return await fn();
    } finally {
      await closeMenus().catch(() => {});
      document.documentElement.classList.remove('gg-driving-menus');
      if (focus && focus !== deepActiveElement() && focus.isConnected) focus.focus?.({ preventScroll: true });
    }
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

async function scan() {
  const out = [];
  for (const { picker, el } of pickerButtons()) {
    const root = await openPath(el, []);
    if (!root) continue;
    const top = readItems(root);
    for (const it of top) out.push(record(picker, el, [it.title], it));
    for (const sub of top.filter(i => i.submenu && !i.disabled)) {
      const panel = await openPath(el, [sub.title]);
      if (!panel) continue;
      for (const it of readItems(panel)) if (!it.submenu) out.push(record(picker, el, [sub.title, it.title], it));
    }
    await closeMenus();
  }
  return out;
}

const record = (picker, button, path, it) => ({
  picker, path, title: it.title, desc: it.desc, submenu: it.submenu, disabled: it.disabled, selected: it.selected, button,
});

/**
 * Every choice in Gemini's model and thinking menus:
 * [{ picker, path: ['Thinking level', 'High'], title, desc, submenu, disabled, selected, kind }].
 */
export async function readChoices() {
  const list = await driving(scan);
  return list.map(({ button, ...c }) => ({ ...c, kind: choiceKind(c) }));
}

/** Select the menu choice labelled `label`. Resolves to { ok, title } or { ok: false, reason }. */
export function choose(label, kind) {
  return driving(async () => {
    const choices = await scan();
    if (!choices.length) return { ok: false, reason: 'Gemini’s model menu did not open' };
    const target = bestChoice(choices, label, kind);
    if (!target) {
      const names = choices.filter(c => !c.submenu && choiceKind(c) === kind).map(c => c.title);
      return { ok: false, reason: `Gemini’s menu has no “${label}”${names.length ? ` (it has ${names.join(', ')})` : ''}` };
    }
    if (target.disabled) return { ok: false, reason: `“${target.title}” is not available for this account right now` };
    if (target.selected) return { ok: true, title: target.title };

    const panel = await openPath(target.button, target.path.slice(0, -1));
    const item = panel && readItems(panel).find(i => i.title === target.title);
    if (!item) return { ok: false, reason: `“${target.title}” disappeared from Gemini’s menu` };
    press(item.el);
    await sleep(250);
    await closeMenus();

    // Confirm, when the menu marks the current choice at all.
    const after = await scan();
    const parent = target.path.slice(0, -1).join('\u0000');
    const level = after.filter(c => c.picker === target.picker && !c.submenu && c.path.slice(0, -1).join('\u0000') === parent);
    const now = level.find(c => c.title === target.title);
    if (now && !now.selected && level.some(c => c.selected)) return { ok: false, reason: `Gemini did not switch to “${target.title}”` };
    return { ok: true, title: target.title };
  });
}

/**
 * Apply the configured defaults to the chat open in this page (call it before the first
 * message). Returns { applied: [titles], problems: [sentences] }; never throws.
 */
export async function applyChatDefaults({ model, thinking } = {}, { timeout = 8000 } = {}) {
  const applied = [];
  const problems = [];
  if (!model && !thinking) return { applied, problems };
  // The menu button renders a moment after the prompt box.
  if (!(await waitFor(() => pickerButtons().length > 0, timeout))) {
    problems.push('Couldn’t find Gemini’s model menu, so this chat uses Gemini’s current model.');
    return { applied, problems };
  }
  for (const [kind, label, name] of [['model', model, 'model'], ['thinking', thinking, 'thinking level']]) {
    if (!label) continue;
    try {
      const r = await choose(label, kind);
      if (r.ok) applied.push(r.title);
      else problems.push(`Couldn’t set the ${name} to “${label}”: ${r.reason}.`);
    } catch (e) {
      problems.push(`Couldn’t set the ${name} to “${label}”: ${e?.message || e}.`);
    }
  }
  return { applied, problems };
}
