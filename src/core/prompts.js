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

/* ---------------- reading them back (for rebuilding a graph from the site's chats) ---------------- */

const FORK_HEAD = /^Below is an earlier conversation between me \(User\) and you \((.+?)\)(?:, from a chat titled "(.*)")?\. Treat it as our shared history/;
const MERGE_HEAD = /^Below are (\d+) separate conversation branches between me \(User\) and you \((.+?)\)\./;
const BRANCH_OPEN = /^<<< Branch \d+: "(.*)" >>>$/;
const BRANCH_CLOSE = /^<<< End of branch \d+ >>>$/;

/**
 * Lines of a merge prompt (or of one branch): skip a balanced <<< Branch >>> … <<< End >>> block
 * starting at `i`, returning the index after it. Branches can contain merges of their own.
 */
function skipBranches(lines, i) {
  let depth = 0;
  for (; i < lines.length; i++) {
    if (BRANCH_OPEN.test(lines[i])) depth++;
    else if (BRANCH_CLOSE.test(lines[i]) && --depth === 0) {
      // Further branches of the same prompt follow after a blank line.
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j < lines.length && BRANCH_OPEN.test(lines[j])) { i = j - 1; continue; }
      return i + 1;
    }
  }
  return i;
}

/**
 * Messages of a transcript written by formatTranscript(). A new message starts at a line
 * beginning with the other speaker's label after a blank line (or at any such line if the site
 * dropped the blank lines). A user message that is itself a merge prompt runs until its
 * instruction ends, so the transcripts quoted inside it aren't split into messages.
 */
export function parseTranscript(lines, assistant) {
  const label = { user: 'User: ', model: `${assistant}: ` };
  const starts = (line, role) => line.startsWith(label[role]);
  const blanks = lines.some(l => !l.trim());
  const out = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = cur?.role === 'user' ? 'model' : 'user';
    const prevBlank = i === 0 || !lines[i - 1].trim();
    if ((!cur || prevBlank || !blanks) && starts(line, next)) {
      cur = { role: next, lines: [line.slice(label[next].length)] };
      out.push(cur);
      // An inherited merge prompt: keep its branch blocks inside this one message.
      if (next === 'user' && MERGE_HEAD.test(cur.lines[0])) {
        let j = i + 1;
        while (j < lines.length && !BRANCH_OPEN.test(lines[j])) j++;
        const end = skipBranches(lines, j);
        cur.lines.push(...lines.slice(i + 1, end));
        i = end - 1;
      }
    } else if (cur) {
      cur.lines.push(line);
    }
  }
  return out.map(m => ({ role: m.role, text: m.lines.join('\n').trim() }));
}

/** Branches of a merge prompt's body: [{ title, messages }]. */
function parseBranches(lines, assistant) {
  const out = [];
  let depth = 0;
  let cur = null;
  for (const line of lines) {
    if (BRANCH_OPEN.test(line)) {
      if (depth++ === 0) { cur = { title: BRANCH_OPEN.exec(line)[1], lines: [] }; continue; }
    } else if (BRANCH_CLOSE.test(line)) {
      if (--depth === 0) { out.push({ title: cur.title, messages: parseTranscript(cur.lines, assistant) }); cur = null; continue; }
    }
    if (cur) cur.lines.push(line);
  }
  return out;
}

/**
 * Read back the first message of a forked or merged chat.
 * Fork:  { type: 'fork', assistant, sourceTitle, history: [{ role, text }], prompt }
 * Merge: { type: 'merge', assistant, branches: [{ title, messages }], instruction }
 * Anything else: null.
 */
export function parseSeed(text) {
  if (!isSeed(text)) return null;
  const lines = String(text).replace(/\r\n?/g, '\n').trimStart().split('\n').map(l => l.replace(/\s+$/, ''));
  lines.shift(); // the marker
  while (lines.length && !lines[0].trim()) lines.shift();
  const head = lines[0] || '';
  let m = FORK_HEAD.exec(head);
  if (m) {
    const i = lines.lastIndexOf(NEXT);
    if (i < 0) return null;
    return {
      type: 'fork', assistant: m[1], sourceTitle: m[2] ?? '',
      history: parseTranscript(lines.slice(1, i), m[1]),
      prompt: lines.slice(i + 1).join('\n').trim(),
    };
  }
  m = MERGE_HEAD.exec(head);
  if (m) {
    const i = lines.lastIndexOf(INSTRUCTION);
    if (i < 0) return null;
    return {
      type: 'merge', assistant: m[2],
      branches: parseBranches(lines.slice(1, i), m[2]),
      instruction: lines.slice(i + 1).join('\n').trim(),
    };
  }
  return null;
}

/** The text a user message is compared by: what the user typed, for seeded or merge prompts. */
export function userKeyText(text) {
  const t = String(text ?? '');
  if (isSeed(t) || (MERGE_HEAD.test(t.trimStart()) && t.includes(INSTRUCTION))) return seedTail(t);
  return t;
}

/** Which merge strategy an instruction came from ('custom' if none). */
export function strategyOf(instruction) {
  const t = String(instruction ?? '').trim();
  return Object.keys(STRATEGIES).find(k => STRATEGIES[k].instruction && STRATEGIES[k].instruction === t) || 'custom';
}
