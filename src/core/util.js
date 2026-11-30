// Small pure helpers shared by every part of the extension.

export const clip = (s, n) => {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
};

/** Whitespace-collapsed, lower-cased text, for tolerant comparisons. */
export const norm = s => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export const uid = (prefix = '') => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Markdown → single-line plain text (for gists, edge labels and search). */
export function mdToPlain(md) {
  return String(md ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' [code] ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*\|?[-:| ]{3,}\|?\s*$/gm, '')
    .replace(/\|/g, ' ')
    .replace(/\*\*|__/g, '')
    .replace(/(^|[\s(])\*(\S[^*]*?)\*/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A short title from the first words of a prompt. */
export function autoTitle(text, max = 34) {
  const words = mdToPlain(text).replace(/[^\p{L}\p{N}\s'’?&+-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  const t = clip(words || 'Untitled', max);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** First sentence or two of a reply, as a fallback gist when on-device summarization is unavailable. */
export function heuristicGist(md, max = 170) {
  const plain = mdToPlain(md);
  if (!plain) return '';
  const sentences = plain.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(•])/);
  let out = '';
  for (const s of sentences) {
    out = out ? out + ' ' + s : s;
    if (out.length >= 70) break;
  }
  return clip(out.replace(/^•\s*/, ''), max);
}

export function ago(t, now = Date.now()) {
  const s = (now - t) / 1000;
  if (s < 50) return 'just now';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function withTimeout(promise, ms, label = 'operation') {
  let t;
  return Promise.race([
    promise.finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out`)), ms); }),
  ]);
}
