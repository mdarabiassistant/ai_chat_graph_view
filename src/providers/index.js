// Every AI chat site the extension supports, as plain descriptors (no DOM, no extension APIs).
// build.mjs reads this list to write the manifest; the service worker uses it to open chats.
//
// To add a site, see "Adding an AI chat provider" in README.md.

import gemini from './gemini/provider.js';

export const PROVIDERS = [gemini];

/** Data saved before the extension supported several sites belongs to Gemini. */
export const DEFAULT_PROVIDER_ID = 'gemini';

export const providerById = id => PROVIDERS.find(p => p.id === (id || DEFAULT_PROVIDER_ID)) || null;

export function providerForUrl(url) {
  const { origin } = new URL(url);
  return PROVIDERS.find(p => p.origin === origin) || null;
}
