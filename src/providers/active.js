// The provider of the page this content script runs in. content/main.js picks it once at
// startup; everything else imports `site` and reads from it (site.name, site.selectors, …).

export const site = {};

export function useSite(adapter) {
  for (const k of Object.keys(site)) delete site[k];
  Object.assign(site, adapter);
}
