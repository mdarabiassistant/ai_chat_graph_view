// Applies the configured model and thinking level when the user starts a new chat in Gemini's
// own UI (chats the extension starts get them in the worker; see gemini/worker.js).
//
// It acts once each time the page arrives at an empty new chat, before the user types, so a
// choice the user then makes by hand in Gemini's menu is left alone.

import { S, toast } from './state.js';
import { esc } from '../core/util.js';
import * as G from '../gemini/dom.js';
import { applyChatDefaults, pickerButtons } from '../gemini/picker.js';

let armed = true; // true until defaults are applied to the new chat on screen
let busy = false;

const editorEmpty = () => !(G.getEditor()?.textContent || '').trim();

/** Called by the page watcher a few times a second. */
export function checkNewChatDefaults() {
  const s = S.settings;
  if (S.convId) { armed = true; return; } // in a chat: apply again next time a new chat opens
  if (!armed || busy || !s.newChatNative || !(s.newChatModel || s.newChatThinking)) return;
  if (!G.getEditor() || G.isGenerating() || !pickerButtons().length) return; // not ready yet
  armed = false;
  if (!editorEmpty()) return; // the user is already writing; don't touch their menu
  busy = true;
  const marker = document.documentElement.dataset;
  marker.ggNewChatDefaults = 'applying'; // visible in DevTools; the e2e tests wait on it
  applyChatDefaults({ model: s.newChatModel, thinking: s.newChatThinking })
    .then(({ problems }) => {
      marker.ggNewChatDefaults = problems.length ? 'problems' : 'applied';
      if (problems.length) toast(problems.map(esc).join('<br>'), null, null, 9000);
    })
    .finally(() => { busy = false; });
}
