// Runs in the page's own JavaScript world (manifest "world": "MAIN") at document_start.
// Browsers without "world" support (Safari) run it in the extension's isolated world instead,
// where it can't see the page's requests; then it only does (2), and the extension tells that
// a reply has finished from the page alone (see content/worker.js).
//
// 1. Watches the site's streaming reply request (each provider names it in `replyStream`) so
//    the extension knows exactly when a reply has finished arriving, even if the page hasn't
//    finished rendering it.
// 2. Performs in-app (SPA) navigation on request, so opening a chat doesn't reload the page
//    and kill branches that are generating in hidden frames.
//
// It only posts small status messages to the extension's content script; it never reads
// or forwards request or response bodies.

import { providerForUrl } from '../providers/index.js';

(() => {
  if (window.__ggPageHook) return;
  const provider = providerForUrl(location.href);
  if (!provider) return;
  window.__ggPageHook = true;
  // Extension APIs exist only in the isolated world; the page's world has no runtime id.
  const isolated = !!(globalThis.browser?.runtime?.id || globalThis.chrome?.runtime?.id);
  document.documentElement.dataset.ggHook = isolated ? 'page-only' : 'network';
  if (!isolated && provider.replyStream) watchStreams(new RegExp(provider.replyStream));
  handleNavigation();
})();

/** (1) Report when the site's reply stream starts and ends. */
function watchStreams(STREAM) {
  let active = 0;
  const post = (phase, extra = {}) => window.postMessage({ __gg: 'net', phase, active, ...extra }, location.origin);

  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__ggStream = STREAM.test(String(url));
    return open.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    if (this.__ggStream) {
      active++;
      post('start');
      this.addEventListener('loadend', () => { active = Math.max(0, active - 1); post('end', { status: this.status }); }, { once: true });
    }
    return send.apply(this, arguments);
  };

  const fetch0 = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : input?.url;
    if (!STREAM.test(String(url))) return fetch0.apply(this, arguments);
    active++;
    post('start');
    const done = status => { active = Math.max(0, active - 1); post('end', { status }); };
    return fetch0.apply(this, arguments).then(res => {
      res.clone().arrayBuffer().then(() => done(res.status), () => done(0));
      return res;
    }, err => { done(0); throw err; });
  };

}

/** (2) In-app navigation requested by the extension. */
function handleNavigation() {
  window.addEventListener('message', e => {
    if (e.source !== window || e.data?.__gg !== 'navigate') return;
    const url = new URL(e.data.url, location.origin);
    if (url.origin !== location.origin) return;
    history.pushState(history.state, '', url.pathname + url.search);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  });
}
