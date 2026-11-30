// Convert a rendered reply (HTML) back into Markdown, so replies can be stored, shown in the
// graph, and passed to other chats as context. Works for any provider; each one lists the
// elements to leave out (buttons, citations…) in its selectors file.

import { site } from '../providers/active.js';

const BLOCK_WRAP = s => '\n\n' + s.trim() + '\n\n';

export function htmlToMarkdown(root, skip = site.markdownSkip) {
  const out = conv(root, { pre: false, skip });
  return out
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function conv(node, ctx) {
  if (node.nodeType === 3) {
    if (ctx.pre) return node.data;
    // Formatting whitespace between blocks (contains a newline) is dropped.
    if (!node.data.trim()) return /\n/.test(node.data) ? '' : ' ';
    return node.data.replace(/\s+/g, ' ');
  }
  if (node.nodeType !== 1 && node.nodeType !== 11 && node.nodeType !== 9) return '';
  const el = node;
  if (el.nodeType === 1 && ctx.skip && el.matches?.(ctx.skip)) return '';
  const tag = el.nodeType === 1 ? el.tagName.toLowerCase() : '#fragment';
  const kids = (c = ctx) => [...el.childNodes].map(k => conv(k, c)).join('');

  switch (tag) {
    case 'br': return '\n';
    case 'p': return BLOCK_WRAP(kids());
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
      return BLOCK_WRAP('#'.repeat(+tag[1]) + ' ' + kids().trim());
    case 'strong': case 'b': return wrapInline(kids(), '**');
    case 'em': case 'i': return wrapInline(kids(), '*');
    case 'del': case 's': return wrapInline(kids(), '~~');
    case 'code': return ctx.pre ? el.textContent : '`' + el.textContent.replace(/\n/g, ' ') + '`';
    case 'pre': {
      const lang = codeLanguage(el);
      return BLOCK_WRAP('```' + lang + '\n' + el.textContent.replace(/\n+$/, '') + '\n```');
    }
    case 'ul': case 'ol': return BLOCK_WRAP(list(el, tag === 'ol', ctx));
    case 'blockquote':
      return BLOCK_WRAP(kids().trim().split('\n').map(l => '> ' + l).join('\n'));
    case 'a': {
      const text = kids().trim();
      const href = el.getAttribute('href') || '';
      return /^https?:/i.test(href) && text && text !== href ? `[${text}](${href})` : text || href;
    }
    case 'hr': return '\n\n---\n\n';
    case 'img': {
      const alt = el.getAttribute('alt') || '';
      const src = el.getAttribute('src') || '';
      return /^https?:/i.test(src) ? `![${alt}](${src})` : alt;
    }
    case 'table': return BLOCK_WRAP(table(el, ctx));
    case 'div': case 'section': case 'article': case 'figure': case 'header': case 'footer':
      return '\n' + kids() + '\n';
    default:
      return kids();
  }
}

function wrapInline(s, mark) {
  const t = s.trim();
  if (!t) return s;
  const lead = /^\s/.test(s) ? ' ' : '';
  const trail = /\s$/.test(s) ? ' ' : '';
  return lead + mark + t + mark + trail;
}

function codeLanguage(pre) {
  const block = pre.closest?.('code-block, .code-block');
  const deco = block?.querySelector('.code-block-decoration');
  let fromDeco = '';
  if (deco) {
    const label = deco.cloneNode(true);
    label.querySelectorAll('button, mat-icon, svg').forEach(x => x.remove());
    fromDeco = label.textContent.trim().split(/\s+/)[0];
  }
  if (fromDeco) return fromDeco.toLowerCase();
  const cls = pre.querySelector('code')?.className || '';
  const m = /language-([\w+-]+)/.exec(cls);
  return m ? m[1] : '';
}

function list(el, ordered, ctx) {
  const start = parseInt(el.getAttribute('start') || '1', 10) || 1;
  const items = [...el.children].filter(c => c.tagName === 'LI');
  return items.map((li, i) => {
    const marker = ordered ? `${start + i}.` : '-';
    const body = [...li.childNodes].map(k => conv(k, ctx)).join('').trim().replace(/\n{2,}/g, '\n');
    const pad = ' '.repeat(marker.length + 1);
    const [first, ...rest] = body.split('\n');
    return marker + ' ' + first + rest.map(l => '\n' + (l ? pad + l : '')).join('');
  }).join('\n');
}

function table(el, ctx) {
  const rows = [...el.querySelectorAll('tr')].map(tr =>
    [...tr.children].map(c => [...c.childNodes].map(k => conv(k, ctx)).join('').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')),
  );
  if (!rows.length) return '';
  const width = Math.max(...rows.map(r => r.length));
  const pad = r => [...r, ...Array(width - r.length).fill('')];
  const [head, ...body] = rows.map(pad);
  return ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |', ...body.map(r => '| ' + r.join(' | ') + ' |')].join('\n');
}
