// How forks and merges are expressed to the AI chat site.
//
// Chat sites have no branching API, so a fork or merge starts a NEW chat whose first message
// carries the earlier conversation(s) as context. That first message starts with SEED_MARKER
// so the extension can recognise it later, collapse it in the chat view, and recover the part
// the user actually typed (the text after the last section header).
//
// `assistant` is the site's name ("Gemini", "ChatGPT", …), used to label its turns.

export const SEED_MARKER = '[AI Chat Graph · context]';
// Chats created before the project was renamed start with this instead.
const LEGACY_SEED_MARKERS = ['[Gemini Graph · context]'];
const NEXT = '[My next message]';
const INSTRUCTION = '[My instruction]';

export const STRATEGIES = {
  synth: {
    label: 'Synthesize', hint: 'One answer that keeps the best of each', prefix: 'Merge: ', joiner: ' + ',
    instruction: 'Combine the branches above into one coherent answer. Keep the strongest ideas from each and resolve conflicts explicitly.',
  },
  compare: {
    label: 'Compare', hint: 'Agreements, differences, trade-offs', prefix: 'Compare: ', joiner: ' vs ',
    instruction: 'Compare the branches above side by side: where they agree, where they differ, and which trade-offs matter most.',
  },
  pick: {
    label: 'Pick the best', hint: 'Recommend one branch and say why', prefix: 'Best of: ', joiner: ' + ',
    instruction: 'Evaluate the branches above and recommend the single best one. Explain why, and note anything worth borrowing from the others.',
  },
  custom: { label: 'Custom', hint: 'Write your own instruction', prefix: 'Merge: ', joiner: ' + ', instruction: '' },
};

export function formatTranscript(messages, assistant = 'Assistant') {
  return messages.map(m => `${m.role === 'user' ? 'User' : assistant}: ${String(m.text).trim()}`).join('\n\n');
}

/** First message of a forked chat: the inherited history followed by the user's new prompt. */
export function buildForkPrompt({ history, prompt, sourceTitle, assistant = 'Assistant' }) {
  if (!history.length) return prompt;
  return [
    SEED_MARKER,
    `Below is an earlier conversation between me (User) and you (${assistant})${sourceTitle ? `, from a chat titled "${sourceTitle}"` : ''}. ` +
      'Treat it as our shared history and continue from where it ends. Do not summarize it or mention this note; just respond to my next message.',
    '',
    formatTranscript(history, assistant),
    '',
    NEXT,
    prompt,
  ].join('\n');
}

/** First message of a merge chat: every source conversation, then the merge instruction. */
export function buildMergePrompt({ sources, instruction, withMarker = true, assistant = 'Assistant' }) {
  const parts = [];
  if (withMarker) parts.push(SEED_MARKER);
  parts.push(
    `Below are ${sources.length} separate conversation branches between me (User) and you (${assistant}). ` +
      'They explored different directions. Read all of them before responding.',
    '',
  );
  sources.forEach((s, i) => {
    parts.push(`<<< Branch ${i + 1}: "${s.title}" >>>`, formatTranscript(s.messages, assistant), `<<< End of branch ${i + 1} >>>`, '');
  });
  parts.push(INSTRUCTION, instruction);
  return parts.join('\n');
}

export const isSeed = text => {
  const t = String(text ?? '').trimStart();
  return [SEED_MARKER, ...LEGACY_SEED_MARKERS].some(m => t.startsWith(m));
};

/** The part of a seeded first message that the user wrote. */
export function seedTail(text) {
  const t = String(text ?? '');
  const i = t.lastIndexOf(NEXT);
  if (i >= 0) return t.slice(i + NEXT.length).trim();
  const j = t.lastIndexOf(INSTRUCTION);
  if (j >= 0) return t.slice(j + INSTRUCTION.length).trim();
  return [SEED_MARKER, ...LEGACY_SEED_MARKERS].reduce((x, m) => x.replace(m, ''), t).trim();
}

export function mergeTitle(strategy, titles, clipLen = 18) {
  const s = STRATEGIES[strategy] || STRATEGIES.synth;
  return s.prefix + titles.map(t => (t.length > clipLen ? t.slice(0, clipLen - 1).trimEnd() + '…' : t)).join(s.joiner);
}
