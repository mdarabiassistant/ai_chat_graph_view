// Gemini URL conventions:  https://gemini.google.com[/u/<n>]/app[/<conversationId>]

export const ORIGIN = 'https://gemini.google.com';

export function conversationIdFromPath(path) {
  const m = /\/app\/([A-Za-z0-9_-]{6,})/.exec(path || '');
  return m ? m[1] : null;
}

/** "/u/1" for a secondary signed-in account, "" otherwise. */
export function accountPathFromPath(path) {
  const m = /^\/u\/\d+/.exec(path || '');
  return m ? m[0] : '';
}

export const conversationUrl = (accountPath, conversationId) =>
  `${ORIGIN}${accountPath || ''}/app${conversationId ? '/' + conversationId : ''}`;
