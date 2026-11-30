// Content script entry, injected into every gemini.google.com frame.
//   • Hidden worker frames (named "gg-worker:<jobId>") and background worker tabs run one job.
//   • The user's own top-level Gemini page gets the Gemini Graph UI.

import { startWorker, showWorkerBanner } from '../gemini/worker.js';
import { startApp } from '../ui/app.js';

(async () => {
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
  startApp().catch(e => console.error('[Gemini Graph] failed to start', e));
})();
