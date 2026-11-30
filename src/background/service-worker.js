// Background service worker: the job coordinator.
//
// A "job" sends one prompt to an AI chat site for one node. The UI (content script in a tab of
// that site) asks for a job; this worker queues it, opens a worker (a hidden frame inside that
// tab, or a background tab if frames don't work), hands the worker its prompt, relays streaming
// progress to every open chat tab, and writes the result into the node's stored record.
//
// Jobs are mirrored to chrome.storage.session so a service-worker restart doesn't lose them.

import { store, siteSettings } from '../core/store.js';
import { uid } from '../core/util.js';
import { PROVIDERS, providerById } from '../providers/index.js';

/** The site's name for messages, e.g. "Gemini". */
const siteName = job => providerById(job.provider)?.name || 'The chat site';

const FRAME_HELLO_TIMEOUT = 30000;
const TAB_HELLO_TIMEOUT = 60000;
const BEAT_TIMEOUT = 120000;

const jobs = new Map(); // jobId → job
const ports = new Map(); // jobId → Port (not persisted)
let loaded = null;

const loadJobs = () => (loaded ??= chrome.storage.session.get('jobs').then(({ jobs: saved = {} }) => {
  for (const j of Object.values(saved)) jobs.set(j.jobId, j);
}));
const saveJobs = () => chrome.storage.session.set({ jobs: Object.fromEntries(jobs) });

/* ---------------- messages from UI tabs ---------------- */

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    await loadJobs();
    switch (msg.t) {
      case 'job:start': return startJob(msg.job, sender.tab);
      case 'job:stop': return stopJob(msg.nodeId);
      case 'jobs:list': return [...jobs.values()].map(j => ({ nodeId: j.nodeId, state: j.state }));
      case 'worker:whoami': {
        const j = [...jobs.values()].find(x => x.host === 'tab' && x.workerTabId === sender.tab?.id);
        return j ? j.jobId : null;
      }
      default: return undefined;
    }
  })().then(reply, e => reply({ error: String(e?.message || e) }));
  return true;
});

async function startJob(spec, ownerTab) {
  const provider = providerById(spec.provider);
  if (!provider) throw new Error(`Unknown chat site "${spec.provider}".`);
  if (!ownerTab) throw new Error(`Jobs must be started from a ${provider.name} tab.`);
  for (const j of jobs.values()) if (j.nodeId === spec.nodeId) return { error: 'This node is already generating.' };
  const site = siteSettings(await store.getSettings(), provider.id);
  const job = {
    jobId: uid('j'),
    provider: provider.id,
    nodeId: spec.nodeId,
    prompt: spec.prompt,
    conversationId: spec.conversationId || null,
    url: provider.conversationUrl(spec.accountPath, spec.conversationId),
    smartGist: spec.smartGist !== false,
    // Model and thinking level for a new chat (a reply in an existing chat keeps that chat's).
    defaults: spec.conversationId ? null : { model: site.newChatModel, thinking: site.newChatThinking },
    ownerTabId: ownerTab.id,
    ownerWindowId: ownerTab.windowId,
    ownerIndex: ownerTab.index,
    state: 'queued',
    phase: 'queued',
    createdAt: Date.now(),
  };
  jobs.set(job.jobId, job);
  await saveJobs();
  await pump();
  return { jobId: job.jobId };
}

async function stopJob(nodeId) {
  const job = [...jobs.values()].find(j => j.nodeId === nodeId);
  if (!job) return false;
  if (job.state === 'running' && ports.get(job.jobId)) {
    ports.get(job.jobId).postMessage({ t: 'stop' });
    return true;
  }
  await fail(job, `Stopped before ${siteName(job)} started replying.`);
  return true;
}

/* ---------------- scheduling ---------------- */

async function pump() {
  const settings = await store.getSettings();
  const active = [...jobs.values()].filter(j => j.state === 'opening' || j.state === 'running');
  const queued = [...jobs.values()].filter(j => j.state === 'queued').sort((a, b) => a.createdAt - b.createdAt);
  for (const job of queued) {
    const perTab = active.filter(j => j.ownerTabId === job.ownerTabId).length;
    if (perTab >= settings.maxParallel) continue;
    active.push(job);
    await launch(job, settings);
  }
  ensureWatchdog();
}

const pickHost = s => (s.workerHost === 'tab' || (s.workerHost === 'auto' && s.frameBroken) ? 'tab' : 'frame');

async function launch(job, settings) {
  job.host = job.forceHost || pickHost(settings);
  job.state = 'opening';
  job.openedAt = Date.now();
  await saveJobs();
  try {
    if (job.host === 'frame') {
      await chrome.tabs.sendMessage(job.ownerTabId, { t: 'frame:open', jobId: job.jobId, url: job.url }, { frameId: 0 });
    } else {
      const tab = await chrome.tabs.create({ url: job.url, active: false, windowId: job.ownerWindowId, index: job.ownerIndex + 1 });
      job.workerTabId = tab.id;
      await saveJobs();
    }
  } catch {
    await fail(job, `The ${siteName(job)} tab that started this branch is no longer open.`);
  }
}

async function endJob(job) {
  jobs.delete(job.jobId);
  ports.delete(job.jobId);
  await saveJobs();
  if (job.host === 'frame') chrome.tabs.sendMessage(job.ownerTabId, { t: 'frame:close', jobId: job.jobId }, { frameId: 0 }).catch(() => {});
  if (job.host === 'tab' && job.workerTabId) chrome.tabs.remove(job.workerTabId).catch(() => {});
  await pump();
}

async function fail(job, error, conversationId) {
  if (!jobs.has(job.jobId)) return;
  await store.patchNode(job.nodeId, n => ({
    status: 'error', error, lastAt: Date.now(),
    conversationId: conversationId || job.conversationId || n.conversationId || null,
  }));
  broadcast({ t: 'job:end', nodeId: job.nodeId, ok: false });
  await endJob(job);
}

/** Put a job back in the queue (used when its worker died before sending the prompt). */
async function requeue(job, forceHost) {
  if (job.host === 'frame') chrome.tabs.sendMessage(job.ownerTabId, { t: 'frame:close', jobId: job.jobId }, { frameId: 0 }).catch(() => {});
  if (job.host === 'tab' && job.workerTabId) chrome.tabs.remove(job.workerTabId).catch(() => {});
  ports.delete(job.jobId);
  Object.assign(job, { state: 'queued', phase: 'queued', workerTabId: null, forceHost, retries: (job.retries || 0) + 1 });
  await saveJobs();
  await pump();
}

/* ---------------- worker connections ---------------- */

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'gg-worker') return;
  let jobId = null;
  port.onMessage.addListener(async m => {
    await loadJobs();
    if (m.t === 'hello' || m.t === 'resume') {
      const job = jobs.get(m.jobId);
      const ok = job && (m.t === 'resume' ? job.state === 'running' : job.state === 'opening');
      if (!ok) { port.postMessage({ t: 'nojob' }); return; }
      jobId = job.jobId;
      ports.set(jobId, port);
      job.lastBeat = Date.now();
      if (m.t === 'hello') {
        job.state = 'running';
        job.phase = 'loading';
        await saveJobs();
        port.postMessage({ t: 'job', job: { prompt: job.prompt, conversationId: job.conversationId, smartGist: job.smartGist, defaults: job.defaults } });
      }
      return;
    }
    const job = jobs.get(jobId);
    if (!job) return;
    job.lastBeat = Date.now();
    switch (m.t) {
      case 'phase':
        job.phase = m.phase;
        await saveJobs();
        break;
      case 'note':
        // Something the user should know but that doesn't stop the job (e.g. a model not found).
        await store.patchNode(job.nodeId, { notice: m.text });
        broadcast({ t: 'job:note', nodeId: job.nodeId, text: m.text });
        break;
      case 'progress':
        if (m.conversationId && m.conversationId !== job.conversationId) {
          job.conversationId = m.conversationId;
          await saveJobs();
          await store.patchNode(job.nodeId, { conversationId: m.conversationId });
        }
        broadcast({ t: 'job:progress', nodeId: job.nodeId, partial: m.partial });
        break;
      case 'done':
        await store.patchNode(job.nodeId, n => ({
          messages: [...n.messages, { role: 'model', text: m.text, ...(m.stopped ? { stopped: true } : {}) }],
          status: 'done', error: null,
          gist: m.gist || n.gist,
          model: m.model || n.model || '',
          conversationId: m.conversationId || job.conversationId || n.conversationId || null,
          lastAt: Date.now(),
          unread: true,
        }));
        broadcast({ t: 'job:end', nodeId: job.nodeId, ok: true });
        await endJob(job);
        break;
      case 'error':
        if (!m.sent && (job.retries || 0) < 1) await requeue(job);
        else await fail(job, m.error, m.conversationId);
        break;
    }
  });
  port.onDisconnect.addListener(async () => {
    // Only the worker side going away triggers this (frame removed, page reloaded, tab closed).
    await loadJobs();
    const job = jobId && jobs.get(jobId);
    if (!job || ports.get(jobId) !== port) return;
    ports.delete(jobId);
    setTimeout(async () => {
      // Give a restarted worker a moment to resume before deciding it is gone.
      if (!jobs.has(job.jobId) || ports.get(job.jobId)) return;
      if ((job.phase === 'loading' || job.phase === 'model') && (job.retries || 0) < 1) await requeue(job);
      else await fail(job, `The hidden ${siteName(job)} page running this branch was closed (the tab was reloaded or closed). Retry to send again.`);
    }, 4000);
  });
});

/* ---------------- tab lifecycle & watchdog ---------------- */

chrome.tabs.onRemoved.addListener(async tabId => {
  await loadJobs();
  for (const job of [...jobs.values()]) {
    if (job.host === 'frame' && job.ownerTabId === tabId) await fail(job, `The ${siteName(job)} tab running this branch was closed. Retry to send again.`);
    else if (job.host === 'tab' && job.workerTabId === tabId && jobs.has(job.jobId)) await fail(job, 'The background tab running this branch was closed. Retry to send again.');
    else if (job.state === 'queued' && job.ownerTabId === tabId) await fail(job, `The ${siteName(job)} tab that queued this branch was closed.`);
  }
});

let watchdogTimer = null;
function ensureWatchdog() {
  if (jobs.size && !watchdogTimer) watchdogTimer = setInterval(watchdog, 5000);
  if (!jobs.size && watchdogTimer) { clearInterval(watchdogTimer); watchdogTimer = null; }
  chrome.alarms.get('gg-watchdog').then(a => {
    if (jobs.size && !a) chrome.alarms.create('gg-watchdog', { periodInMinutes: 0.5 });
    if (!jobs.size && a) chrome.alarms.clear('gg-watchdog');
  });
}
chrome.alarms.onAlarm.addListener(async a => { if (a.name === 'gg-watchdog') { await loadJobs(); await watchdog(); } });

async function watchdog() {
  const now = Date.now();
  for (const job of [...jobs.values()]) {
    if (job.state === 'opening' && job.host === 'frame' && now - job.openedAt > FRAME_HELLO_TIMEOUT) {
      // The site refused to load inside a frame. Remember that and use background tabs from now on.
      const s = await store.getSettings();
      if (s.workerHost === 'auto') await store.setSettings({ frameBroken: true });
      await requeue(job, 'tab');
    } else if (job.state === 'opening' && job.host === 'tab' && now - job.openedAt > TAB_HELLO_TIMEOUT) {
      await fail(job, `${siteName(job)} did not load in the background tab. Are you signed in?`);
    } else if (job.state === 'running' && now - (job.lastBeat || job.openedAt) > BEAT_TIMEOUT) {
      await fail(job, `Lost contact with the ${siteName(job)} page running this branch. Retry to send again.`);
    }
  }
  ensureWatchdog();
}

/* ---------------- broadcast to UI tabs ---------------- */

async function broadcast(msg) {
  const tabs = await chrome.tabs.query({ url: PROVIDERS.flatMap(p => p.matches) });
  for (const t of tabs) chrome.tabs.sendMessage(t.id, msg, { frameId: 0 }).catch(() => {});
}

// Tidy up after a browser restart: nothing can still be running.
chrome.runtime.onStartup.addListener(() => chrome.storage.session.remove('jobs'));
