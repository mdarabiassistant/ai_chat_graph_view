// Rendering helpers shared by the graph view, inspector, draft chat panel and chat-view chrome.

import { esc, clip, ago } from '../core/util.js';
import { transcript, turnCount, inherited } from '../core/graph.js';
import { site } from '../providers/active.js';

const ICONS = {
  chat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  fork: '<circle cx="6" cy="5" r="2.2"/><circle cx="18" cy="5" r="2.2"/><circle cx="12" cy="19" r="2.2"/><path d="M6 7.2V9a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7.2M12 12v4.8"/>',
  merge: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="12" r="2.2"/><path d="M6 7.2v9.6M6 7.5c0 2.5 2 4.5 4.5 4.5h5.3"/>',
  open: '<path d="M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v5"/>',
  send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  retry: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  tidy: '<rect x="3" y="9.5" width="6" height="5" rx="1.5"/><rect x="15" y="3.5" width="6" height="5" rx="1.5"/><rect x="15" y="15.5" width="6" height="5" rx="1.5"/><path d="M9 12h3M12 6v12M12 6h3M12 18h3"/>',
  graph: '<circle cx="5" cy="12" r="2.5"/><circle cx="19" cy="5" r="2.5"/><circle cx="19" cy="19" r="2.5"/><path d="M7.3 11 16.7 6M7.3 13l9.4 5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  spark: '<path d="M12 3c.6 4.6 2.9 7.4 9 9-6.1 1.6-8.4 4.4-9 9-.6-4.6-2.9-7.4-9-9 6.1-1.6 8.4-4.4 9-9z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
  addchat: '<path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h8"/><path d="M18 3v6M15 6h6"/>',
  panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
};

export const ic = (name, cls = 'i') =>
  `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export const kindIcon = n => ic(n.kind === 'merge' ? 'merge' : n.kind === 'root' ? 'chat' : 'fork');

/* ---------------- status ---------------- */

export function chipHTML(n, live) {
  if (n.status === 'generating') {
    const secs = live?.startedAt ? Math.max(1, Math.round((Date.now() - live.startedAt) / 1000)) : null;
    return `<span class="chip generating"><span class="spin"></span>Generating${secs ? ' · ' + secs + 's' : '…'}</span>`;
  }
  if (n.status === 'error') return `<span class="chip error"><span class="dot"></span>Error</span>`;
  if (n.status === 'draft') return `<span class="chip"><span class="dot"></span>Draft</span>`;
  if (n.unread) return `<span class="chip new"><span class="dot"></span>New</span>`;
  return `<span class="chip done">${ic('check')}Done</span>`;
}

export const statusKey = n => (n.status === 'done' && n.unread ? 'new' : n.status);

export function metaText(nodes, n) {
  const t = turnCount(nodes, n);
  const parts = [];
  if (n.kind === 'root') parts.push('Root');
  else if (n.kind === 'merge') parts.push('Merge of ' + n.parents.length);
  parts.push(t + (t === 1 ? ' turn' : ' turns'));
  parts.push(n.status === 'generating' ? 'now' : ago(n.lastAt || n.createdAt));
  return parts.join(' · ');
}

/* ---------------- markdown (stored text → safe HTML) ---------------- */

function inline(s) {
  const codes = [];
  let h = esc(s).replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  h = h
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<i>$2</i>')
    .replace(/~~(.+?)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return h.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
}

const LIST = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;

export function renderMarkdown(md) {
  const lines = String(md ?? '').replace(/\r/g, '').split('\n');
  let html = '';
  let i = 0;
  const isBlockStart = l => /^```/.test(l) || /^#{1,6}\s/.test(l) || LIST.test(l) || /^\s*\|.*\|\s*$/.test(l) || /^>\s?/.test(l) || /^\s*(---+|\*\*\*+)\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      html += `<pre><code>${esc(buf.join('\n'))}</code></pre>`;
    } else if (/^#{1,6}\s/.test(l)) {
      html += `<p class="mh">${inline(l.replace(/^#+\s*/, ''))}</p>`;
      i++;
    } else if (LIST.test(l)) {
      let items = '';
      while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items))) {
        const m = LIST.exec(lines[i]);
        if (m) {
          const level = Math.min(4, Math.floor(m[1].replace(/\t/g, '  ').length / 2));
          const mark = /\d/.test(m[2]) ? m[2] : '•';
          items += `<li style="--lvl:${level}"><span class="mk">${mark}</span><span>${inline(m[3])}</span></li>`;
        } else {
          items = items.replace(/<\/span><\/li>$/, '<br>' + inline(lines[i].trim()) + '</span></li>');
        }
        i++;
      }
      html += `<ul class="mdl">${items}</ul>`;
    } else if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => inline(c.trim().replace(/\\\|/g, '|')));
      const body = rows.filter(r => !/^\s*\|[-:| ]+\|\s*$/.test(r));
      html += '<div class="tbl"><table>' + body.map((r, k) => `<tr>${cells(r).map(c => (k ? `<td>${c}</td>` : `<th>${c}</th>`)).join('')}</tr>`).join('') + '</table></div>';
    } else if (/^>\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      html += `<blockquote>${renderMarkdown(buf.join('\n'))}</blockquote>`;
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(l)) {
      html += '<hr>';
      i++;
    } else if (!l.trim()) {
      i++;
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) buf.push(lines[i++]);
      if (!buf.length) buf.push(lines[i++]);
      html += `<p>${buf.map(inline).join('<br>')}</p>`;
    }
  }
  return html;
}

/* ---------------- conversation thread (inspector + draft chat panel) ---------------- */

/**
 * @param mode 'ins' (compact, in the graph inspector) or 'chat' (draft chat panel)
 * @param opts { live, ctxOpen }
 */
export function threadHTML(nodes, n, mode, { live, ctxOpen }) {
  const inh = inherited(nodes, n);
  let h = '';
  if (n.kind === 'merge') {
    h += `<div class="ctx merge">${ic('merge')}<div><b>Context from ${n.parents.length} branches</b><div class="srcs">` +
      n.parents.map(p => {
        const s = nodes.get(p.id);
        if (!s) return '<span class="srclink gone">deleted node</span>';
        const count = inherited(nodes, s).length + p.at;
        return `<button class="srclink" data-goto="${s.id}">${esc(s.title)} <small>${count} msgs</small></button>`;
      }).join('') + '</div></div></div>';
  }
  if (inh.length) {
    const from = nodes.get(n.parents[0].id);
    h += `<button class="ctx${ctxOpen ? ' open' : ''}" data-ctx>${ic('chevron')}<span><b>${inh.length} messages</b> carried over from <i>${esc(from?.title || 'parent')}</i>${ctxOpen ? '' : '. Click to show.'}</span></button>`;
    if (ctxOpen) h += `<div class="inh">${inh.map(m => msgHTML(m, mode)).join('')}</div>`;
  }
  h += n.messages.map((m, i) => msgHTML({ ...m, from: n.id, idx: i }, mode)).join('');
  if (n.status === 'generating') h += msgHTML({ role: 'model', text: live?.partial || '', partial: true }, mode);
  if (n.status === 'error') {
    h += `<div class="msg-err">${ic('info')}<span>${esc(n.error || `${site.name} stopped before finishing.`)}</span>` +
      (n.lastJob ? `<button class="btn sm ghost" data-retry="${n.id}">${ic('retry')}Retry</button>` : '') + '</div>';
  }
  if (n.status === 'draft') {
    h += `<div class="draft-hint">${inh.length || n.kind === 'merge' ? 'This branch starts here, with the conversation above as context.' : `A fresh ${esc(site.name)} chat.`} Ask something to take it in a new direction.</div>`;
  }
  return h;
}

export function msgHTML(m, mode) {
  if (m.role === 'user') {
    return `<div class="msg user${m.merge ? ' mergep' : ''}"><div class="bubble">${m.merge ? `<div class="mtag">${ic('merge')}Merge instruction</div>` : ''}${esc(m.text)}</div></div>`;
  }
  let body;
  if (m.partial) body = m.text ? renderMarkdown(m.text) + '<span class="cursor"></span>' : '<p><span class="shimmer">Thinking…</span></p>';
  else body = renderMarkdown(m.text) + (m.stopped ? '<p class="stopped">(stopped)</p>' : '');
  const tools = m.partial ? '' :
    `<div class="mtools"><button class="forkhere" data-fork="${m.from}" data-at="${m.idx + 1}" title="Start a new branch that ends at this reply">${ic('fork')}Fork from here</button></div>`;
  return `<div class="msg model"><div class="avatar"></div><div class="mbody">${body}${tools}</div></div>`;
}

export const nodeSubtitle = (n, live) =>
  n.status === 'generating' ? (live?.partial ? clip(live.partial.replace(/\s+/g, ' '), 90) : 'Generating…')
    : n.status === 'draft' ? 'Draft: no prompt yet'
    : n.status === 'error' ? 'Error: ' + clip(n.error || 'needs retry', 70)
    : n.gist || '';

export { transcript };
