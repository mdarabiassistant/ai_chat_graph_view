// A worker is a chat page of the current provider (hidden frame or background tab) that runs one job:
// send one prompt, follow the reply as it streams, report the result, then get closed.
//
// Protocol over a runtime Port named "gg-worker" (see background/service-worker.js):
//   worker → SW: hello/resume {jobId}, phase {phase}, note {text}, progress {partial, conversationId},
//                beat, done {text, conversationId, gist, stopped, model}, error {error, sent, conversationId}
//   SW → worker: job {job}, nojob, stop

import * as G from '../page/dom.js';
import { site } from '../providers/active.js';
import { makeGist } from '../core/gist.js';
import { sleep } from '../core/util.js';

async function waitFor(fn, ms, message) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(message);
    await sleep(200);
  }
}

export function startWorker(jobId) {
  const net = { active: 0, seen: false, lastStatus: 0 };
  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.__gg !== 'net') return;
    net.active = e.data.active;
    if (e.data.phase === 'start') net.seen = true;
    else net.lastStatus = e.data.status;
  });

  let port = null;
  let started = false;
  let finished = false;
  let stopRequested = false;
  let reconnects = 0;

  const post = m => { try { port?.postMessage(m); } catch { /* reconnecting */ } };

  const connect = first => {
    port = chrome.runtime.connect({ name: 'gg-worker' });
    port.onMessage.addListener(m => {
      if (m.t === 'job' && !started) { started = true; run(m.job); }
      else if (m.t === 'stop') stopRequested = true;
      else if (m.t === 'nojob') finished = true;
    });
    port.onDisconnect.addListener(() => {
      // The service worker may have restarted; reconnect and resume the same job.
      if (!finished && reconnects++ < 8) setTimeout(() => connect(false), 400 * reconnects);
    });
    port.postMessage({ t: first ? 'hello' : 'resume', jobId });
  };
  connect(true);

  async function run(job) {
    let sent = false;
    try {
      const name = site.name;
      await waitFor(() => G.getEditor(), 45000, `${name} did not finish loading. Are you signed in?`);
      if (job.conversationId) {
        await waitFor(() => G.turns().length > 0, 25000, `The ${name} conversation did not load.`);
        const here = site.conversationIdFromPath(location.pathname);
        if (here !== job.conversationId) throw new Error(`${name} opened a different chat than expected.`);
      }
      await waitFor(() => !G.isGenerating(), 10 * 60000, `${name} is still busy with an earlier reply in this chat.`);
      if (!job.conversationId && job.defaults && site.models) {
        // A new chat: choose the configured model and thinking level before the first message.
        post({ t: 'phase', phase: 'model' });
        const { problems } = await site.models.applyChatDefaults(job.defaults);
        for (const text of problems) post({ t: 'note', text });
      }
      if (stopRequested) throw new Error('Stopped before sending.');

      const model = site.models?.currentModelLabel() || '';

      const baseline = G.responseCount();
      await G.setPrompt(job.prompt);
      G.clickSend();
      sent = true;
      const sentAt = Date.now();
      post({ t: 'phase', phase: 'sent' });

      await waitFor(() => G.responseCount() > baseline || G.isGenerating() || net.active > 0, 45000, `${name} did not start responding.`);

      let last = '';
      let stableAt = Date.now();
      let lastPost = 0;
      let lastBeat = 0;
      let conv = null;
      let stopClicked = false;
      for (;;) {
        await sleep(400);
        const now = Date.now();
        if (stopRequested && !stopClicked) stopClicked = G.clickStop() || true;
        const el = G.responseCount() > baseline ? G.lastResponse() : null;
        const text = el ? G.modelMarkdown(el) : '';
        if (text !== last) { last = text; stableAt = now; }
        const c = site.conversationIdFromPath(location.pathname);
        if (c && c !== conv) { conv = c; post({ t: 'progress', partial: last, conversationId: c }); lastPost = now; }
        if (text && now - lastPost > 450) { post({ t: 'progress', partial: text }); lastPost = now; }
        if (now - lastBeat > 5000) { post({ t: 'beat' }); lastBeat = now; }

        const busy = G.isGenerating() || net.active > 0;
        if (!busy && el && text && now - stableAt > 1500) break;
        if (!busy && stopClicked && now - stableAt > 1000) break;
        if (!busy && el && G.modelHasError(el)) break;
        if (!busy && !text && now - sentAt > 90000) break;
        if (now - sentAt > 30 * 60000) throw new Error(`${name} took longer than 30 minutes.`);
      }

      const el = G.responseCount() > baseline ? G.lastResponse() : null;
      const text = el ? G.modelMarkdown(el) : '';
      if (!text && !stopRequested) {
        const err = el && G.modelHasError(el) ? el.innerText.trim().slice(0, 200) : '';
        throw new Error(err || (net.lastStatus >= 400 ? `${name} returned an error (HTTP ${net.lastStatus}).` : `${name} returned an empty reply.`));
      }
      if (!conv) {
        conv = await waitFor(() => site.conversationIdFromPath(location.pathname), 5000, '').catch(() => null);
      }
      const gist = await makeGist(text, { smart: job.smartGist !== false });
      finished = true;
      post({ t: 'done', text, conversationId: conv || job.conversationId || null, gist, stopped: stopRequested, model });
    } catch (e) {
      finished = true;
      post({ t: 'error', error: String(e?.message || e), sent, conversationId: site.conversationIdFromPath(location.pathname) });
    }
  }
}

/** Visible note in a background worker tab, so the user knows why it exists. */
export function showWorkerBanner() {
  const b = document.createElement('div');
  b.textContent = 'AI Chat Graph is running a branch in this tab. It will close by itself when the reply is done.';
  Object.assign(b.style, {
    position: 'fixed', top: '0', left: '0', right: '0', zIndex: '2147483647', padding: '8px 16px',
    background: '#1f3760', color: '#d3e3fd', font: '13px/1.4 system-ui, sans-serif', textAlign: 'center',
  });
  document.documentElement.appendChild(b);
}
