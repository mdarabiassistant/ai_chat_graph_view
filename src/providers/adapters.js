// Page adapters: each provider's descriptor plus what the content scripts need to read and drive
// its chat page (selectors, optional model menu). Only content scripts import this file.

import gemini from './gemini/index.js';

export const ADAPTERS = [gemini];
