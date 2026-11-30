// A one- or two-sentence summary of a reply, shown on graph nodes.
// Uses Chrome's built-in on-device Summarizer (Gemini Nano) when it is ready, otherwise
// the first sentences of the reply. Nothing leaves the browser either way.

import { clip, heuristicGist, mdToPlain, withTimeout } from './util.js';

export async function summarizerStatus() {
  try {
    if (!('Summarizer' in self)) return 'unsupported';
    return await self.Summarizer.availability(); // 'available' | 'downloadable' | 'downloading' | 'unavailable'
  } catch {
    return 'unsupported';
  }
}

/** Must be called from a user gesture the first time, because it may start a model download. */
export async function prepareSummarizer(onProgress) {
  const s = await self.Summarizer.create({
    type: 'tldr', format: 'plain-text', length: 'short',
    monitor(m) { m.addEventListener('downloadprogress', e => onProgress?.(e.loaded)); },
  });
  s.destroy();
}

export async function makeGist(markdown, { smart = true } = {}) {
  const fallback = heuristicGist(markdown);
  if (!smart || !markdown || mdToPlain(markdown).length < 220) return fallback;
  try {
    if ((await summarizerStatus()) !== 'available') return fallback;
    const s = await withTimeout(self.Summarizer.create({
      type: 'tldr', format: 'plain-text', length: 'short',
      sharedContext: 'A reply from an AI assistant in a chat. Summarize what it says in one sentence.',
    }), 5000, 'summarizer');
    try {
      const out = await withTimeout(s.summarize(mdToPlain(markdown).slice(0, 6000)), 10000, 'summary');
      const text = out.replace(/\s+/g, ' ').replace(/^[-•*]\s*/, '').trim();
      return text ? clip(text, 220) : fallback;
    } finally {
      s.destroy();
    }
  } catch {
    return fallback;
  }
}
