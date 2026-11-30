// Content script entry, injected into every frame of a supported AI chat site.
//   • Hidden worker frames (named "gg-worker:<jobId>") and background worker tabs run one job.
//   • The user's own top-level chat page gets the AI Chat Graph UI.
// ("gg" is the extension's prefix for everything it adds to a page: "graph".)

import { startWorker, showWorkerBanner } from './worker.js';
import { startApp } from '../ui/app.js';
import { ADAPTERS } from '../providers/adapters.js';
import { useSite } from '../providers/active.js';

(async () => {
  const adapter = ADAPTERS.find(a => a.origin === location.origin);
  if (!adapter) return;
  useSite(adapter);
  if (window.top !== window) {
    const m = /^gg-worker:(.+)$/.exec(window.name || '');
    if (m) startWorker(m[1]);
    return;
  }
  let jobId = null;
  try { jobId = await chrome.runtime.sendMessage({ t: 'worker:whoami' }); } catch { /* service worker unavailable */ }
  if (typeof jobId === 'string') {
    showWorkerBanner();
    startWorker(jobId);
    return;
  }
  startApp().catch(e => console.error('[AI Chat Graph] failed to start', e));
})();
