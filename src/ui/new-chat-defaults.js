// Applies the configured model and thinking level when the user starts a new chat in the
// site's own UI (chats the extension starts get them in the worker; see content/worker.js).
// Only for sites whose adapter can drive a model menu (`site.models`).
//
// It acts once each time the page arrives at an empty new chat, before the user types, so a
// choice the user then makes by hand in the site's menu is left alone.

import { S, toast } from './state.js';
import { esc } from '../core/util.js';
import { siteSettings } from '../core/store.js';
import * as G from '../page/dom.js';
import { site } from '../providers/active.js';

let armed = true; // true until defaults are applied to the new chat on screen
let busy = false;

const editorEmpty = () => !(G.getEditor()?.textContent || '').trim();

/** Called by the page watcher a few times a second. */
export function checkNewChatDefaults() {
  if (!site.models) return;
  const s = siteSettings(S.settings, site.id);
  if (S.convId) { armed = true; return; } // in a chat: apply again next time a new chat opens
  if (!armed || busy || !s.newChatNative || !(s.newChatModel || s.newChatThinking)) return;
  if (!G.getEditor() || G.isGenerating() || !site.models.pickerButtons().length) return; // not ready yet
  armed = false;
  if (!editorEmpty()) return; // the user is already writing; don't touch their menu
  busy = true;
  const marker = document.documentElement.dataset;
  marker.ggNewChatDefaults = 'applying'; // visible in DevTools; the e2e tests wait on it
  site.models.applyChatDefaults({ model: s.newChatModel, thinking: s.newChatThinking })
    .then(({ problems }) => {
      marker.ggNewChatDefaults = problems.length ? 'problems' : 'applied';
      if (problems.length) toast(problems.map(esc).join('<br>'), null, null, 9000);
    })
    .finally(() => { busy = false; });
}
