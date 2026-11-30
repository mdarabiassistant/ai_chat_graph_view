#!/usr/bin/env bash
# Prints install instructions for a release, based on the files actually present in release/.
# The list of supported chat sites comes from src/providers/index.js.
# Usage: scripts/release-notes.sh <version>
set -euo pipefail
V="$1"
has() { [ -f "release/$1" ]; }
SITES="$(node --input-type=module -e "
  const { PROVIDERS } = await import('./src/providers/index.js');
  console.log(PROVIDERS.map(p => p.name + ' (' + p.origin + ')').join(', '));
")"
FIRST_SITE="$(node --input-type=module -e "
  const { PROVIDERS } = await import('./src/providers/index.js');
  console.log(PROVIDERS[0].origin);
")"

cat <<EOF
Unofficial browser extension that adds a graph view to the AI chat site you already use: fork a conversation, run branches in parallel, merge them back.

**An add-on, not a new service:** no new account, no API key, no subscription, no servers. It works inside the chat site's own page on your existing account and plan; branches are ordinary chats there. Graphs are stored only in your browser.

**Works with:** ${SITES}.

**Prefer to let an AI agent install it?** Point it at https://raw.githubusercontent.com/mdarabiassistant/ai_chat_graph_view/main/llms.txt

## Install

### Chrome, Edge, Brave (and other Chromium browsers)
1. Download **ai-chat-graph-chrome-v${V}.zip** and unzip it into a folder you'll keep (the browser loads the extension from there).
2. Open \`chrome://extensions\` (Edge: \`edge://extensions\`), turn on **Developer mode**, click **Load unpacked**, and pick that folder.
3. Open a supported chat site, for example ${FIRST_SITE}.

To update later, replace the folder's contents with the new zip and click the reload icon on the extension. Keep the same folder path: the browser ties your saved graphs to it.

EOF

if has "ai-chat-graph-firefox-v${V}.xpi"; then cat <<EOF
### Firefox 140+
1. Download **ai-chat-graph-firefox-v${V}.xpi** in Firefox and confirm **Add**. It's signed by Mozilla, so it stays installed.
2. Open a supported chat site. If Firefox asks, allow the extension on that site (Extensions menu → AI Chat Graph → Always allow).

EOF
else cat <<EOF
### Firefox 140+
This release's Firefox build isn't signed by Mozilla yet, so regular Firefox only loads it temporarily (until Firefox restarts):
1. Download **ai-chat-graph-firefox-v${V}.zip** (don't unzip).
2. Open \`about:debugging#/runtime/this-firefox\` → **Load Temporary Add-on…** → pick the zip.
3. Open a supported chat site and allow the extension on that site if asked.

Firefox Developer Edition and Nightly can install it permanently after setting \`xpinstall.signatures.required\` to \`false\` in \`about:config\`.

EOF
fi

if has "ai-chat-graph-safari-macos-v${V}.zip"; then cat <<EOF
### Safari (macOS)
The app isn't signed with an Apple Developer ID, so macOS and Safari need a few extra steps:
1. Download **ai-chat-graph-safari-macos-v${V}.zip**, unzip it, and move **AI Chat Graph.app** to Applications.
2. In Terminal, clear the download quarantine: \`xattr -dr com.apple.quarantine "/Applications/AI Chat Graph.app"\`
3. Open **AI Chat Graph.app** once (it registers the extension with Safari), then quit it.
4. In Safari: **Settings → Advanced →** turn on **Show features for web developers**. Then **Settings → Developer →** turn on **Allow unsigned extensions**. Safari turns this off again when it quits, so repeat this step after each restart.
5. **Settings → Extensions →** turn on **AI Chat Graph**, and allow it on the chat sites you use.

In Safari, the extension tells that a reply has finished from the page alone, because Safari can't run the part that watches the site's network requests. Everything else works the same.

EOF
fi

cat <<'EOF'
### After installing
Open **⋯ → Settings & compatibility** in the graph view. Every item in the compatibility list should be green; red items mean the chat site changed its page (please open an issue with a screenshot).

Graphs made with earlier versions (named "Gemini Graph") carry over in Chrome, Edge and Brave when you load the new build from the same folder.

Checksums for every file are in **SHA256SUMS.txt**.
EOF
