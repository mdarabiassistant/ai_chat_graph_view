// Every assumption about Gemini's page markup lives in this file.
//
// Gemini has no public API for its web app, so the extension reads and drives the page.
// When Google changes the markup, update the lists below (most specific first) and run
// "Check Gemini compatibility" from the graph view's menu to see what still matches.
// Prefer structural selectors (custom element names, classes) over aria-labels, which are
// translated into the user's language.

export const SELECTORS = {
  // Prompt box (a Quill editor inside <rich-textarea>).
  editor: [
    'rich-textarea .ql-editor[contenteditable="true"]',
    'rich-textarea [contenteditable="true"]',
    '.ql-editor[contenteditable="true"]',
    'div[contenteditable="true"][role="textbox"]',
  ],
  sendButton: [
    'button.send-button:not(.stop)',
    '.send-button-container button:not(.stop)',
    'button[data-test-id="send-button"]',
    'button[aria-label="Send message"]',
  ],
  stopButton: [
    'button.send-button.stop',
    'button[data-test-id="stop-button"]',
    'button[aria-label="Stop response"]',
    'button:has(mat-icon[fonticon="stop"])',
  ],
  // One element per question/answer pair.
  turn: ['.conversation-container', 'div.conversation-container'],
  userQuery: ['user-query'],
  userText: ['.query-text', 'user-query-content'],
  userTextLine: ['.query-text-line'],
  modelResponse: ['model-response'],
  modelText: ['message-content .markdown', '.model-response-text .markdown', 'message-content', '.response-content'],
  // Row of buttons under a finished reply (copy, thumbs…); the Fork button goes here.
  responseActions: ['message-actions', '.response-container-footer', '.actions-container-v2'],
  // Text shown in place of a reply when Gemini fails.
  responseError: ['.error-message', 'model-response .error', '[data-test-id="error-message"]'],
  chatScroller: ['infinite-scroller.chat-history', 'infinite-scroller', '.chat-history', 'chat-window [cdkscrollable]'],
  newChat: [
    '[data-test-id="new-chat-button"] a',
    '[data-test-id="new-chat-button"] button',
    'side-nav-action-button[data-test-id="new-chat-button"] button',
    'a[href="/app"]',
  ],
  sidebar: ['bard-sidenav', 'side-navigation-v2', 'mat-sidenav', 'bard-sidenav-container mat-drawer'],
  // Links to the user's chats in the sidebar's recent list (for rebuilding a graph from them).
  chatLink: ['a[data-test-id="conversation"]', 'a.conversation', '[data-test-id="conversation"] a'],
  chatLinkTitle: ['.conversation-title'],
  // "Show more" under the recent list, where Gemini shows one instead of loading on scroll.
  moreChats: ['[data-test-id="show-more-button"] button', 'button[data-test-id="show-more-button"]', 'button.show-more-button'],
  // Title of the open chat in the sidebar's recent list.
  selectedChatTitle: [
    '.conversation.selected .conversation-title',
    '[data-test-id="conversation"].selected .conversation-title',
    'a.conversation.selected',
  ],
  // Elements whose text is screen-reader only ("You said", "Gemini said").
  hiddenText: ['.cdk-visually-hidden', '.screen-reader-only', '.visually-hidden'],

  // ---- Model menu (see picker.js). Choices inside it are matched by their visible label. ----
  // The button that opens the model menu ("Fast", "Pro", …).
  modelPicker: [
    '[data-test-id="bard-mode-menu-button"]',
    'bard-mode-switcher button',
    'button.gds-mode-switch-button',
    'button[data-test-id*="model-selector"]',
    'button[data-test-id*="mode-menu"]',
    '.model-picker-container button',
    'button[aria-label*="mode picker" i]',
    'button[aria-label*="model" i][aria-haspopup]',
  ],
  // A separate thinking-level button, if Gemini shows one outside the model menu.
  thinkingPicker: [
    'button[data-test-id*="thinking-level"]',
    'button[data-test-id*="thinking-menu"]',
    'button[aria-label*="thinking level" i]',
    'button[aria-label*="reasoning" i][aria-haspopup]',
  ],
  menuPanel: ['.mat-mdc-menu-panel', '.cdk-overlay-pane [role="menu"]', '[role="menu"]', '[role="listbox"]'],
  menuItem: ['[role="menuitemradio"]', '[role="menuitem"]', '[role="menuitemcheckbox"]', '[role="option"]', '.mat-mdc-menu-item'],
  menuItemTitle: ['.mode-title', '.gds-title-m', '.title'],
  menuItemDesc: ['.mode-desc', '.gds-body-s', '.description'],
  submenuTrigger: ['.mat-mdc-menu-item-submenu-trigger'],
  menuBackdrop: ['.cdk-overlay-backdrop'],
  // Hidden while the extension drives the menus, so they don't flash on screen.
  menuOverlay: ['.cdk-overlay-container'],
  // Icon fonts render their name as text ("check", "expand_more"); ignored when reading labels.
  iconText: ['mat-icon', '.mat-icon', '.material-symbols-outlined', '.google-symbols', '.material-icons'],
};

/** Elements skipped when converting a reply to Markdown. */
export const MARKDOWN_SKIP = [
  'button', 'mat-icon', 'svg', 'script', 'style', 'template',
  '.cdk-visually-hidden', '.screen-reader-only', '.visually-hidden',
  '.code-block-decoration', 'sources-carousel', 'sources-list', 'source-footnote',
  'sup.superscript', '.citation', 'message-actions', '.gg-fork-here',
].join(',');
