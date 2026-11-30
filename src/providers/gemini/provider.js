// Gemini (gemini.google.com): where it lives and how its URLs work.
// URLs look like https://gemini.google.com[/u/<n>]/app[/<conversationId>].
//
// This file must stay free of DOM and extension APIs: build.mjs reads it to write the manifest,
// and the background service worker uses it to open chats.

const ORIGIN = 'https://gemini.google.com';

export default {
  id: 'gemini',
  name: 'Gemini',
  origin: ORIGIN,
  // Pages the extension runs on (manifest match patterns).
  matches: [`${ORIGIN}/*`],
  // Response headers that stop the site from loading in a hidden frame inside its own tab.
  // build.mjs turns these into declarativeNetRequest rules that apply only to such frames.
  frameBlockingHeaders: ['x-frame-options'],
  // Network request that carries a streaming reply (matched against the URL in the page).
  replyStream: 'StreamGenerate',

  conversationIdFromPath(path) {
    const m = /\/app\/([A-Za-z0-9_-]{6,})/.exec(path || '');
    return m ? m[1] : null;
  },

  /** "/u/1" for a secondary signed-in Google account, "" otherwise. */
  accountPathFromPath(path) {
    const m = /^\/u\/\d+/.exec(path || '');
    return m ? m[0] : '';
  },

  conversationUrl(accountPath, conversationId) {
    return `${ORIGIN}${accountPath || ''}/app${conversationId ? '/' + conversationId : ''}`;
  },

  /** In-app path of a new, empty chat for the account in `path`. */
  newChatPath(path) {
    return `${this.accountPathFromPath(path)}/app`;
  },

  /** Sidebar link that opens a conversation, if the page shows one. */
  conversationLinkSelector: id => `a[href$="/app/${id}"]`,
};
