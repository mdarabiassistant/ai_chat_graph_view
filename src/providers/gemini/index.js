// Gemini's page adapter. See "Adding an AI chat provider" in README.md for what each field does.

import provider from './provider.js';
import { SELECTORS, MARKDOWN_SKIP } from './selectors.js';
import * as models from './models.js';

export default {
  ...provider,
  selectors: SELECTORS,
  markdownSkip: MARKDOWN_SKIP,
  // Optional: lets the settings pick a default model and thinking level for new chats.
  models,
};
