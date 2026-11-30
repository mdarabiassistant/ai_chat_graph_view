# Gemini Graph

A browser extension (Chrome, Firefox and Safari) that adds a **graph view** to
[Gemini](https://gemini.google.com). Each node is a Gemini chat. You can fork a node into as many
branches as you like, run them in parallel, and merge branches back together. All of Gemini's own
features stay available in the **chat view**.

![A 40-second walkthrough: ask a question, fork it into three directions that run in parallel, merge them into one answer, rename the result and open it as a chat](docs/demo.gif)

<sub>A 40-second walkthrough. It was recorded with the real extension on the stand-in Gemini page the
tests use, with scripted replies; `npm run demo` records it again.</sub>

> Unofficial project, not affiliated with or endorsed by Google. Your graphs are stored only in
> your browser; nothing is sent anywhere except to Gemini itself.

The approved design is a clickable mockup in `design/graph-view-mockup.html`; open it in a browser.

## Install

Download the latest build from **[Releases](https://github.com/mdarabiassistant/gemini_graph_view/releases)**.
Each release lists step-by-step instructions; in short:

> **Using an AI agent?** Point it at [`llms.txt`](llms.txt)
> (`https://raw.githubusercontent.com/mdarabiassistant/gemini_graph_view/main/llms.txt`). It walks the
> agent through downloading a release or building from source, for your browser.

| Browser | File | How |
| --- | --- | --- |
| Chrome, Edge, Brave | `gemini-graph-chrome-v*.zip` | Unzip to a folder you keep → `chrome://extensions` → **Developer mode** → **Load unpacked** |
| Firefox 140+ | `gemini-graph-firefox-v*.xpi` (signed) or `.zip` | Open the `.xpi` in Firefox. Without a signed build: `about:debugging` → **Load Temporary Add-on…** → the `.zip` |
| Safari (macOS) | `gemini-graph-safari-macos-v*.zip` | Unzip, move the app to Applications, run `xattr -dr com.apple.quarantine "/Applications/Gemini Graph.app"`, open it once, then in Safari turn on **Settings → Developer → Allow unsigned extensions** and enable the extension |

### From source

```bash
npm install
npm run build          # Chrome → dist/   (load it with "Load unpacked")
npm run build:all      # also Firefox → dist-firefox/ and Safari → dist-safari/
npm run package        # ready-to-install archives in release/ (Safari needs macOS + Xcode)
```

After changing code, run `npm run build` (or `npm run watch`), click the reload icon on the
extension card, and reload the Gemini tab. Keep loading Chrome builds from the same `dist/` folder:
an unpacked extension's id, and with it your saved graphs, is tied to its folder path.

## Using it

| Do this | How |
| --- | --- |
| Switch between graph and chat | **Graph / Chat** toggle at the top, or <kbd>Alt</kbd>+<kbd>G</kbd> |
| Start a new chat node | **New chat node**, then type the first prompt in the card |
| Add an existing Gemini chat | Open it, then **Add to ‹graph›** in the bar at the top |
| Reply in a node | **Reply** on the card, the side panel's reply box, or Gemini's own prompt box in chat view |
| Fork | **Fork** on a card or in the side panel (<kbd>F</kbd>), or **Fork from here** under any reply (graph or Gemini's chat) |
| Merge | Shift-click two or more nodes, then **Merge** (<kbd>M</kbd>); or drag a card's right-edge handle onto another card; or **Merge…** on one node, then click partners |
| Rename | Double-click a title (<kbd>R</kbd>). Graphs too: double-click the graph name |
| Open a node's chat | **Open**, double-click the card body, or <kbd>Enter</kbd> |
| Remove nodes | <kbd>Delete</kbd> or the trash button. Removes everything built on them, with Undo. The Gemini chats stay in your history |
| Navigate the canvas | Scroll to pan, <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+scroll or pinch to zoom, **Fit**, **Tidy** |
| Several graphs | Click the graph name (top left) to switch, create, rename or delete graphs |
| Back up | **⋯ → Export graph (JSON)** / **Import graph…** |
| Default model for new chats | **⋯ → Settings → New chats**: pick a model and thinking level from Gemini's own menu |

Node status: **Draft** (no prompt yet), **Generating** (live text on the card), **New** (finished
while you were looking elsewhere), **Done** (shows a one-line gist of the latest reply), **Error**
(with **Retry**).

## How it works

Gemini has no public API for its web app, so the extension works in the page itself.

- **A node is a Gemini chat.** The extension stores the graph (titles, positions, edges, and a
  copy of each conversation) in `chrome.storage.local`. Nothing is sent anywhere except to Gemini.
- **Fork:** Gemini can't branch a chat, so a fork's first message starts a *new* Gemini chat that
  contains the earlier conversation up to the fork point, followed by your new prompt. That message
  starts with `[Gemini Graph · context]`; in the chat view it is collapsed to a small
  "Context carried over from …" label.
- **Merge:** a new Gemini chat containing each source branch's conversation, followed by the merge
  instruction (Synthesize, Compare, Pick the best, or your own).
- **Running branches in parallel:** each prompt you send from the graph runs in a hidden Gemini page
  (an invisible frame inside your Gemini tab), up to 3 at once (configurable). If Gemini ever refuses
  to load in a frame, the extension switches to background tabs automatically.
- **Chat view** is Gemini's own UI. The extension adds a bar showing the node's lineage and status,
  a **Branches** drawer, and **Fork from here** under each reply. Turns you send there are synced
  back into the node.
- **Default model and thinking level:** every new node, fork and merge starts a new Gemini chat.
  Before its first message, the extension opens Gemini's model menu (invisibly), picks the
  configured choice by its label, and checks that it took. If a choice is missing (Gemini renamed
  it, or your plan doesn't include it), the message still goes out on Gemini's current model and
  the node shows a warning. Optionally the same happens when you start a new chat in Gemini itself.
  Replies in an existing chat keep that chat's model. The side panel shows the model each node used.
- **Gists** come from Chrome's on-device Summarizer (Gemini Nano) when it's available (Chrome only; see
  **⋯ → Settings**), otherwise from the first sentences of the reply.

### Code map

```
src/
  background/service-worker.js  Job queue: opens workers, relays progress, writes results
  content/main.js               Entry: worker frame/tab → worker; otherwise → UI
  content/page-hook.js          Runs in the page: detects when Gemini's reply stream ends; in-app navigation
  gemini/selectors.js           EVERY assumption about Gemini's markup (update here when Gemini changes)
  gemini/dom.js                 Read/drive the Gemini page (prompt box, send, turns, transcript)
  gemini/markdown.js            Rendered reply HTML → Markdown
  gemini/picker.js              Reads and drives Gemini's model / thinking-level menu by label
  gemini/worker.js              Runs one job inside a hidden Gemini page
  core/graph.js                 Pure graph logic: lineage, inherited context, layout, transcript sync
  core/prompts.js               Fork/merge prompt formats and merge strategies
  core/store.js                 chrome.storage persistence (one key per node)
  core/gist.js                  On-device summary with fallback
  ui/                           Overlay (shadow DOM): graph view, inspector, merge dialog, chat view, menus
  ui/new-chat-defaults.js       Applies the default model when you start a new chat in Gemini itself
test/
  unit/                         node:test unit tests
  e2e/                          Playwright tests: the built extension against a stand-in Gemini page
design/graph-view-mockup.html   The approved design mockup
build.mjs                       Builds Chrome (dist/), Firefox (dist-firefox/), Safari (dist-safari/)
scripts/package.mjs             Release archives for every browser → release/
scripts/build-safari.sh         Wraps the Safari build in a macOS app (Xcode)
scripts/release-notes.sh        Install instructions attached to each GitHub Release
scripts/demo/                   Records the README walkthrough (docs/demo.gif)
.github/workflows/              CI (tests on every push) and Release (on version tags)
```

## When Gemini changes its page

Open **⋯ → Settings & compatibility**. Red items mean a selector no longer matches. Fix the list in
`src/gemini/selectors.js`, rebuild, and reload the extension. The stand-in page used by the
end-to-end tests (`test/e2e/fake-gemini/index.html`) documents the markup the extension expects.

## Tests

```bash
npm test               # unit tests
npm run test:e2e       # builds, then runs Playwright against the stand-in Gemini page
npm run lint:firefox   # Mozilla's linter on the Firefox build
npm run demo           # re-records docs/demo.gif (needs Python 3 with Pillow)
```

The end-to-end tests load `dist/` into Chromium. If Playwright's own browser isn't installed they use
any Playwright Chromium found in the cache, or the one at `CHROMIUM_PATH`.

## Making a release

1. Set `version` in `package.json` (for example `0.2.0`) and commit.
2. Push a matching tag: `git tag v0.2.0 && git push origin v0.2.0`.

The **Release** workflow runs every test, builds all three browsers (Safari on a macOS runner), and
publishes a GitHub Release with the archives, checksums, and install instructions.

**Signed Firefox build (optional):** create an API key at
[addons.mozilla.org → Developer Hub → API keys](https://addons.mozilla.org/developers/addon/api/key/)
and add it as repository secrets `AMO_JWT_ISSUER` and `AMO_JWT_SECRET`. Releases then include a
Mozilla-signed `.xpi` (unlisted: not shown on the add-ons site) that installs permanently in any Firefox.

**Signed Safari build:** requires an Apple Developer account (Developer ID signing and
notarization); until then the Safari app is ad-hoc signed and needs "Allow unsigned extensions".

## Known limits

- A forked or merged chat sees earlier conversations as one pasted block of context, not as real
  earlier turns. Very long histories use up Gemini's context window.
- Branches that run in hidden frames stop if the Gemini tab running them is closed or reloaded. They
  show **Error** with **Retry**.
- Removing a node doesn't delete its Gemini chat; manage those from Gemini's own history.
- Images, files and other attachments in a conversation are not carried into forks. Only text is.
- The graph is stored in this browser profile only (use Export/Import to move it).
- Safari can't run code in the page's own context, so there the extension tells that a reply has
  finished from the page alone (buttons and text), not from Gemini's network requests.
- The Chrome build is covered by the end-to-end tests. The Firefox and Safari builds pass their
  build checks (Mozilla's linter, Xcode) but haven't been tested in those browsers yet. Please
  report problems.
