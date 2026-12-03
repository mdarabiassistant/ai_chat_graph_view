# AI Chat Graph

A browser extension (Chrome, Firefox and Safari) that adds a **graph view** to the AI chat site you
already use. Each node is a chat. You can fork a node into as many branches as you like, run them in
parallel, and merge branches back together. The site's own chat stays available in the **chat view**,
with all of its features.

**It's an add-on, not a new AI service:** no new account, no API key, no subscription, no servers.
It works inside the chat site you already pay for (or use for free), signed in as you.

![A 40-second walkthrough: ask a question, fork it into three directions that run in parallel, merge them into one answer, rename the result and open it as a chat](docs/demo.gif)

<sub>A 40-second walkthrough, shown with Gemini. It was recorded with the real extension on the
stand-in chat page the tests use, with scripted replies; `npm run demo` records it again.</sub>

> Unofficial project, not affiliated with or endorsed by Google, OpenAI, Anthropic or any other AI
> provider. Your graphs are stored only in your browser; nothing is sent anywhere except to the chat
> site itself, on your existing account.

## An add-on to the chat you already use

AI Chat Graph doesn't replace your AI chat or put anything between you and it. It adds a layer on top
of the site's own page:

- **No new system to sign up for.** There's no AI Chat Graph account, app or service. You stay
  signed in to the chat site as usual, and the extension works in that page.
- **No extra cost.** The extension is free and open source. It doesn't use an API, so there are no
  API keys and no per-token bills. Branches and merges are ordinary chats on the site, covered by
  the plan you already have, free or paid. They count toward that plan's usage limits like any chat
  you start yourself, so several branches running at once use several messages' worth of it.
- **No servers in between.** Nothing runs outside your browser. Prompts go straight from your
  browser to the chat site, exactly as they do without the extension. Graphs are stored in your
  browser's extension storage, and gists are written on your device.
- **Nothing to migrate, nothing locked in.** Every node is a real chat in the site's history. Keep
  using the site normally, and remove the extension any time: your chats stay where they are.
- **The site's own features stay.** Model choice, file uploads, tools and everything else the site
  offers work as before in the chat view.

## Supported chat sites

| Site | Status |
| --- | --- |
| [Gemini](https://gemini.google.com) | Supported |
| ChatGPT, Claude, Grok, … | Not yet. Each site needs a small adapter; see [Adding an AI chat provider](#adding-an-ai-chat-provider). Contributions welcome |

Everything except the adapter (the graph, forks, merges, parallel branches, storage, the UI) is
shared by every site. Each site gets its own graphs and its own settings.

## Install

Download the latest build from **[Releases](https://github.com/mdarabiassistant/ai_chat_graph_view/releases)**.
Each release lists step-by-step instructions; in short:

> **Using an AI agent?** Point it at [`llms.txt`](llms.txt)
> (`https://raw.githubusercontent.com/mdarabiassistant/ai_chat_graph_view/main/llms.txt`). It walks the
> agent through downloading a release or building from source, for your browser.

| Browser | File | How |
| --- | --- | --- |
| Chrome, Edge, Brave | `ai-chat-graph-chrome-v*.zip` | Unzip to a folder you keep → `chrome://extensions` → **Developer mode** → **Load unpacked** |
| Firefox 140+ | `ai-chat-graph-firefox-v*.xpi` (signed) or `.zip` | Open the `.xpi` in Firefox. Without a signed build: `about:debugging` → **Load Temporary Add-on…** → the `.zip` |
| Safari (macOS) | `ai-chat-graph-safari-macos-v*.zip` | Unzip, move the app to Applications, run `xattr -dr com.apple.quarantine "/Applications/AI Chat Graph.app"`, open it once, then in Safari turn on **Settings → Developer → Allow unsigned extensions** and enable the extension |

**Upgrading from Gemini Graph (v0.1):** in Chrome, Edge or Brave, unzip the new build into the same
folder as before and reload the extension; your graphs and settings carry over. In Firefox and
Safari the renamed extension installs as a new one, so export each graph from the old one first
(**⋯ → Export graph**) and import it into the new one. Old exports (`*.gemini-graph.json`) can
always be imported.

### From source

```bash
npm install
npm run build          # Chrome → dist/   (load it with "Load unpacked")
npm run build:all      # also Firefox → dist-firefox/ and Safari → dist-safari/
npm run package        # ready-to-install archives in release/ (Safari needs macOS + Xcode)
```

After changing code, run `npm run build` (or `npm run watch`), click the reload icon on the
extension card, and reload the chat tab. Keep loading Chrome builds from the same `dist/` folder:
an unpacked extension's id, and with it your saved graphs, is tied to its folder path.

## Using it

| Do this | How |
| --- | --- |
| Switch between graph and chat | **Graph / Chat** toggle at the top, or <kbd>Alt</kbd>+<kbd>G</kbd> |
| Start a new chat node | **New chat node**, then type the first prompt in the card |
| Add an existing chat | Open it, then **Add to ‹graph›** in the bar at the top |
| Reply in a node | **Reply** on the card, the side panel's reply box, or the site's own prompt box in chat view |
| Fork | **Fork** on a card or in the side panel (<kbd>F</kbd>), or **Fork from here** under any reply (graph or the site's chat) |
| Merge | Shift-click two or more nodes, then **Merge** (<kbd>M</kbd>); or drag a card's right-edge handle onto another card; or **Merge…** on one node, then click partners |
| Rename | Double-click a title (<kbd>R</kbd>). Graphs too: double-click the graph name |
| Open a node's chat | **Open**, double-click the card body, or <kbd>Enter</kbd> |
| Remove nodes | <kbd>Delete</kbd> or the trash button. Removes everything built on them, with Undo. The chats stay in the site's history |
| Navigate the canvas | Scroll to pan, <kbd>⌘</kbd>/<kbd>Ctrl</kbd>+scroll or pinch to zoom, **Fit**, **Tidy** |
| Several graphs | Click the graph name (top left) to switch, create, rename or delete graphs |
| Back up | **⋯ → Export graph (JSON)** / **Import graph…** |
| Rebuild a lost graph | **⋯ → Rebuild a graph from Gemini chats…**: tick chats from the site's sidebar; forks and merges made with the extension are linked again (see below) |
| Default model for new chats | **⋯ → Settings → New chats**: pick a model and thinking level from the site's own menu (sites whose adapter supports it) |

Node status: **Draft** (no prompt yet), **Generating** (live text on the card), **New** (finished
while you were looking elsewhere), **Done** (shows a one-line gist of the latest reply), **Error**
(with **Retry**).

## How it works

The extension never calls an AI API. It works in the chat site's own page, the same page you use
by hand, so everything runs on your existing account and plan.

- **A node is a chat on the site.** The extension stores the graph (titles, positions, edges, and a
  copy of each conversation) in the browser's extension storage. Nothing is sent anywhere except to
  the chat site.
- **Fork:** chat sites can't branch a chat, so a fork's first message starts a *new* chat that
  contains the earlier conversation up to the fork point, followed by your new prompt. That message
  starts with `[AI Chat Graph · context]`; in the chat view it is collapsed to a small
  "Context carried over from …" label.
- **Merge:** a new chat containing each source branch's conversation, followed by the merge
  instruction (Synthesize, Compare, Pick the best, or your own).
- **Running branches in parallel:** each prompt you send from the graph runs in a hidden copy of the
  site (an invisible frame inside your tab), up to 3 at once (configurable). If the site refuses to
  load in a frame, the extension switches to background tabs automatically.
- **Chat view** is the site's own UI. The extension adds a bar showing the node's lineage and status,
  a **Branches** drawer, and **Fork from here** under each reply. Turns you send there are synced
  back into the node.
- **Default model and thinking level** (for sites whose adapter can drive the model menu; Gemini
  today): before a new chat's first message, the extension opens the site's model menu (invisibly),
  picks the configured choice by its label, and checks that it took. If a choice is missing, the
  message still goes out on the current model and the node shows a warning. This is only for the
  chats the graph starts in the background (new nodes, forks, merges): the site's own page, and
  replies in an existing chat, keep the model chosen there. The side panel shows the model each
  node used.
- **Rebuilding a graph** works because a fork's or merge's first message quotes the
  conversation it builds on, exactly as the extension sent it. The extension opens each ticked
  chat behind the graph, reads it, and finds the chat and reply each quote ends with. That gives
  back the links and fork points, and names that a child quoted. Card positions, and names
  nobody quoted, aren't stored anywhere and can't be recovered. A fork whose source chat wasn't
  read becomes a root that keeps the quoted conversation. Chats linked to no other are left out
  unless you ask for them.
- **Gists** come from Chrome's on-device Summarizer (Gemini Nano) when it's available (Chrome only;
  see **⋯ → Settings**), otherwise from the first sentences of the reply.
- **Browsers:** one code base builds for Chrome-family browsers, Firefox and Safari (`build.mjs`).
  Browser differences (background script type, the `browser.*` namespace, Safari's missing page-world
  scripts) are handled at build time or detected at run time.

### Code map

```
src/
  providers/                    Everything that differs between AI chat sites
    index.js                    The list of supported sites (plain descriptors; also read by build.mjs)
    adapters.js                 The same sites with their page adapters (used by content scripts)
    active.js                   `site`: the adapter of the page the content script runs in
    gemini/provider.js          Gemini's origin, URL scheme, reply-stream request, frame headers
    gemini/selectors.js         EVERY assumption about Gemini's markup (update here when Gemini changes)
    gemini/models.js            Reads and drives Gemini's model / thinking-level menu by label
    gemini/index.js             Gemini's page adapter (the above, combined)
  page/dom.js                   Reads and drives any chat page through its provider's selectors
  page/markdown.js              Rendered reply HTML → Markdown
  background/service-worker.js  Job queue: opens workers, relays progress, writes results
  content/main.js               Entry: picks the provider; worker frame/tab → worker; otherwise → UI
  content/worker.js             Runs one job inside a hidden chat page
  content/page-hook.js          Runs in the page: detects when a reply stream ends; in-app navigation
  core/graph.js                 Pure graph logic: lineage, inherited context, layout, transcript sync
  core/prompts.js               Fork/merge prompt formats (and reading them back) and merge strategies
  core/rebuild.js               Rebuilds a graph from chats: links forks and merges to their sources
  core/store.js                 Extension storage (one key per node; per-site settings)
  core/gist.js                  On-device summary with fallback
  ui/                           Overlay (shadow DOM): graph view, inspector, merge dialog, chat view, menus
  ui/rebuild.js                 "Rebuild a graph from … chats": picks and reads chats, saves the graph
test/
  unit/                         node:test unit tests
  e2e/                          Playwright tests: the built extension against a stand-in chat page
design/graph-view-mockup.html   The original design mockup (from when the project was Gemini-only)
build.mjs                       Builds Chrome (dist/), Firefox (dist-firefox/), Safari (dist-safari/)
scripts/package.mjs             Release archives for every browser → release/
scripts/build-safari.sh         Wraps the Safari build in a macOS app (Xcode)
scripts/release-notes.sh        Install instructions attached to each GitHub Release
scripts/demo/                   Records the README walkthrough (docs/demo.gif)
prompts/                        A prompt template for building a graph view for any chat app from scratch
llms.txt                        Install or build instructions for AI agents
.github/workflows/              CI (tests on every push) and Release (on version tags)
```

## Adding an AI chat provider

A provider is one folder, `src/providers/<id>/`, plus two registry lines. Use `gemini/` as the
model. Before writing selectors, open the site with DevTools and find each element listed below.

1. **`provider.js`: where the site lives.** A plain object with no DOM or extension APIs:

   | Field | What it is |
   | --- | --- |
   | `id`, `name` | Short id (`chatgpt`) and the name shown to people (`ChatGPT`) |
   | `origin`, `matches` | `https://chatgpt.com` and the manifest match patterns for its pages |
   | `conversationIdFromPath(path)` | The chat id in a page path, or `null` on a new-chat page |
   | `conversationUrl(accountPath, id)` | URL of a chat (or of a new chat when `id` is empty) |
   | `accountPathFromPath(path)` | Path prefix for a secondary signed-in account; `''` if the site has none |
   | `newChatPath(path)` | In-app path of a new, empty chat |
   | `conversationLinkSelector(id)` | CSS selector of the sidebar link that opens chat `id` |
   | `replyStream` | Regular-expression source matching the URL of the request that streams a reply (optional) |
   | `frameBlockingHeaders` | Response headers that stop the site from loading in a frame on its own page, e.g. `x-frame-options` (optional) |

2. **`selectors.js`: the page's markup.** `SELECTORS` maps each key to a list of CSS selectors,
   most specific first: `editor` (prompt box), `sendButton`, `stopButton`, `turn` (optional:
   one question-and-answer pair), `userQuery`, `userText`, `userTextLine` (optional),
   `modelResponse`, `modelText`, `responseActions` (where **Fork from here** goes), `responseError`,
   `chatScroller`, `newChat`, `sidebar`, `selectedChatTitle`, `hiddenText` (screen-reader-only text
   to ignore), and for rebuilding graphs `chatLink` and `chatLinkTitle` (the sidebar's chat
   links) and `moreChats` (optional: its "Show more" button). `MARKDOWN_SKIP` lists elements to leave out when a reply is converted to Markdown.
3. **`models.js` (optional):** if the site has a model menu, export `pickerButtons()`,
   `currentModelLabel()`, `readChoices()` and `applyChatDefaults({ model, thinking })`. Without it,
   the **New chats** settings are hidden for that site.
4. **`index.js`:** `export default { ...provider, selectors: SELECTORS, markdownSkip: MARKDOWN_SKIP, models }`.
5. **Register it** in `src/providers/index.js` (`PROVIDERS`, the descriptor) and
   `src/providers/adapters.js` (`ADAPTERS`, the adapter). The build adds the site to the manifest and
   its frame rules automatically.
6. **Test it.** Add a stand-in page that mimics the site's markup, like `test/e2e/fake-gemini/`, and
   route the site's URLs to it in `test/e2e/fixtures.js`. Then load the build, open the real site,
   and check **⋯ → Settings & compatibility**: every item should be green.

Things that differ between sites and may need care: whether the site loads in a frame at all (if not,
branches run in background tabs automatically), how the prompt box accepts text (`page/dom.js`
`setPrompt` handles content-editable editors and falls back to typing), and the chat-id format in URLs.

## When a site changes its page

Open **⋯ → Settings & compatibility**. Red items mean a selector no longer matches. Fix the list in
`src/providers/<site>/selectors.js`, rebuild, and reload the extension. The stand-in page used by
the end-to-end tests (`test/e2e/fake-gemini/index.html` for Gemini) documents the markup the
extension expects.

## Tests

```bash
npm test               # unit tests
npm run test:e2e       # builds, then runs Playwright against the stand-in chat page
npm run lint:firefox   # Mozilla's linter on the Firefox build
npm run demo           # re-records docs/demo.gif (needs Python 3 with Pillow)
```

The end-to-end tests load `dist/` into Chromium. If Playwright's own browser isn't installed they use
any Playwright Chromium found in the cache, or the one at `CHROMIUM_PATH`.

## Making a release

1. Set `version` in `package.json` (for example `0.3.0`) and commit.
2. Push a matching tag: `git tag v0.3.0 && git push origin v0.3.0`.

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
  earlier turns. Very long histories use up the model's context window.
- Branches that run in hidden frames stop if the tab running them is closed or reloaded. They show
  **Error** with **Retry**.
- Removing a node doesn't delete its chat on the site; manage those from the site's own history.
- Images, files and other attachments in a conversation are not carried into forks. Only text is.
- A graph belongs to one site: branches can't mix Gemini and another site's chats.
- The graph is stored in this browser profile only (use Export/Import to move it).
- Safari can't run code in the page's own context, so there the extension tells that a reply has
  finished from the page alone (buttons and text), not from the site's network requests.
- The Chrome build is covered by the end-to-end tests. The Firefox and Safari builds pass their
  build checks (Mozilla's linter, Xcode) but haven't been tested in those browsers yet. Please
  report problems.
