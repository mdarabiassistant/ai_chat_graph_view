# Prompt template: a graph view for any LLM chat web app

> **Shortcut:** this repository's extension (AI Chat Graph) already contains the shared graph,
> fork, merge and parallel-branch machinery. To support another chat site, it is usually faster to
> ask an agent to add a provider adapter (README → "Adding an AI chat provider") than to build a
> new extension from this template. Use the template for a standalone build or a very different app.

Fill in the `{{…}}` placeholders in **Part 1**, delete the hints you don't need, and paste
everything from "Part 2" down into a new session with a coding agent that can drive a browser.
Part 3 is a checklist for you, not part of the prompt.

---

## Part 1 · Fill in

| Placeholder | What to write | Example |
| --- | --- | --- |
| `{{CHAT_APP}}` | Product name | ChatGPT · Claude · Grok · Gemini |
| `{{ORIGIN}}` | Site origin(s) the extension runs on | `https://chatgpt.com` · `https://claude.ai` · `https://grok.com` |
| `{{CHAT_URL_PATTERN}}` | How a chat's URL looks (fill in what you see in the address bar) | `/c/<id>` · `/chat/<id>` · `/app/<id>` |
| `{{NEW_CHAT_URL}}` | URL of an empty new chat | `/` · `/new` · `/app` |
| `{{BROWSER}}` | Target browser | Chrome (Manifest V3) |
| `{{MODEL_DEFAULTS}}` | Default model / reasoning settings you want applied to new chats, or "none" | "Model: the best reasoning model; thinking: extended" |
| `{{EXTRA_NOTES}}` | Anything specific: accounts, workspaces, projects, features you must keep | "I use Projects; keep them working" |

---

## Part 2 · The prompt (paste from here)

I want to redesign the web UI of **{{CHAT_APP}}** ({{ORIGIN}}) on the client side, as a
**{{BROWSER}} extension**, while keeping all of {{CHAT_APP}}'s own functionality. Assume there is no
public API I can use from the browser for my consumer account, so the extension must work in the
page itself: read the page, type into it, click its buttons, and watch its network traffic.

It must stay an **add-on to the {{CHAT_APP}} I already use**, not a new system: no new account, no
API keys, no backend or servers, and no cost beyond my existing {{CHAT_APP}} plan. Everything runs in
my browser on my signed-in session; every node is a real {{CHAT_APP}} chat that stays in my history if
I remove the extension.

### Why

Linear chats are hard to use for exploring several directions at once. I want to treat chats as
**nodes in a graph**: start a node, **fork** it as many times as I like, run branches in parallel,
and **merge** nodes so their conversations are combined.

### An example graph (use it as the mockup's sample data)

A question about pricing a SaaS product, explored in four steps:

```
                      ① DIVERGE                ② CONVERGE             ③ DIVERGE                ④ CONVERGE
                      ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄     ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄   ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄     ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
                        ┌──────────────────┐
                        │⑂ Usage-based     │
                     ┌─▶│✓ Done            │─┐
                     │  │“Tracks value, but│ │                          ┌──────────────────┐
                     │  │ hard to budget”  │ │                          │⑂ Stress: startups│
                     │  └──────────────────┘ │                       ┌─▶│◌ Generating 0:31 │─┐
┌──────────────────┐ │  ┌──────────────────┐ │  ┌──────────────────┐ │  │“Overage worries  │ │  ┌──────────────────┐
│● Price our SaaS  │ │  │⑂ Per-seat tiers  │ │  │⇉ Compare all 3   │ │  │ early teams…▌    │ │  │⇉ Final pricing   │
│✓ Done            │─┼─▶│✓ Done            │─┼─▶│✓ Done            │─┤  └──────────────────┘ ├─▶│○ Draft           │
│“Levers: seats,   │ │  │“Predictable, but │ │  │“Hybrid: seats +  │ │  ┌──────────────────┐ │  │(waits for both   │
│ usage, free tier”│ │  │ hurts tiny teams”│ │  │ usage overage”   │ │  │⑂ Stress: big orgs│ │  │ stress tests)    │
└──────────────────┘ │  └──────────────────┘ │  └──────────────────┘ └─▶│● New             │─┘  └──────────────────┘
                     │  ┌──────────────────┐ │                          │“Add SSO tier and │
                     │  │⑂ Freemium        │ │                          │ annual commit”   │
                     └─▶│✓ Done            │─┘                          └──────────────────┘
                        │“Big funnel; only │
                        │ 2–4% convert”    │
                        └──────────────────┘
```

Legend: `●` root chat · `⑂` fork · `⇉` merge · `✓ Done` with the gist of the latest reply in
quotes · `◌ Generating` with live streaming text · `● New` finished while I was looking elsewhere ·
`○ Draft` not sent yet · `─▶` edges point from a source to the node built on it. A fork edge can
start after any turn of its parent, not only after the last one.

How the graph helps me think:

1. **Diverge.** From one root, I fork three directions (usage-based, per-seat, freemium) and run
   them **in parallel**. Each branch has its own clean context, so one idea doesn't anchor or
   pollute the others. That doesn't happen in a single linear chat, where every new direction
   inherits everything said before.
2. **Converge.** I merge the three into "Compare all 3". It starts with all three conversations
   and an explicit instruction (compare, synthesize, pick the best, or my own). The result is a
   *combined learning* ("hybrid: seats + usage overage") that none of the branches reached alone.
3. **Diverge again**, from the merged insight rather than from scratch. Here I stress-test the
   hybrid from two viewpoints (startups vs. big organizations).
4. **Converge to a decision.** The final merge waits until both stress tests are done.

Throughout, the cards' statuses and one-line gists let me scan where every line of thought stands
without opening each chat. The edges keep the *provenance* of every conclusion: I can always walk
back to which branch, and which turn, an idea came from, and fork again from any point.

### What I want

Two views, switchable at any time (toolbar toggle plus a keyboard shortcut):

1. **Graph view**, an overlay on top of the app:
   - Nodes are chats; edges show forks (labelled with the turn they forked after) and merges.
   - Create a root node, type its first prompt directly on the card, and see it run.
   - **Fork** any node, or fork from any specific reply ("Fork from here").
   - **Merge** two or more nodes by multi-select, by dragging a handle from one card onto another,
     or by picking partners from one node. Offer merge strategies (synthesize, compare, pick the
     best, custom instruction), and show the exact instruction that will be sent.
   - **Interact with each node directly**: reply, stop, retry, open its chat, rename (double-click),
     delete with undo.
   - **Status** on every card: draft, generating (with live streaming text), new/unread, done
     (with a one-line **gist** of the latest reply), error (with retry).
   - A side panel for the selected node with its lineage, full thread, and a reply box.
   - Pan, zoom, fit, auto-layout ("tidy"), search, several named graphs, export/import as JSON.
2. **Chat view**: {{CHAT_APP}}'s own UI, unchanged, showing the current node's chat. Add a slim bar
   with the node's lineage and status, a drawer listing its branches, and a "Fork from here" button
   under each reply. Turns I send natively must be synced back into the node.

{{EXTRA_NOTES}}

### Process — follow this order

1. **Investigate the real site first.** Before designing or writing code, open {{ORIGIN}} in my
   signed-in browser and inspect:
   - The prompt editor: plain textarea, ProseMirror, Quill, Lexical, or something else? Can text be
     inserted without focusing it, and what makes the send button enable?
   - The send and stop buttons, and how to tell that a reply is still generating.
   - Turn and message containers, user vs. assistant messages, the reply's rendered markdown, code
     blocks, and the action bar under each reply.
   - Chat URLs ({{CHAT_URL_PATTERN}}, new chat at {{NEW_CHAT_URL}}), how the SPA navigates (pushState,
     router), and whether older turns lazy-load on scroll.
   - The streaming request that carries a reply (endpoint name and protocol: fetch with SSE,
     WebSocket, XHR), so completion can be detected from the network, not just the DOM.
   - Whether the app can be loaded in a same-origin iframe (`X-Frame-Options`, CSP `frame-ancestors`,
     framebusting JS), and whether it keeps working in a background tab.
   - The model / reasoning-level picker: what kind of control it is and how choices are labelled.
   - **Native features worth reusing**: does the app already support branching (edit-and-resend
     branches, "branch in new chat"), projects/folders, sharing, or a usable internal endpoint? Prefer
     native capabilities over imitation when they are robust; tell me what you found and what you
     recommend.
   Write the findings down. If you cannot access the live site, say so explicitly, build against
   best-known markup, and add the compatibility check described below so I can verify it.
2. **Design first, then wait.** Make a clickable, single-file HTML mockup of the graph view
   (simulated data, both light and dark themes matching {{CHAT_APP}}), show it to me, and **do not
   start building until I approve it**.
3. **Build the complete extension**, then test it (see "Verification") and report honestly what was
   verified on the real site and what was not.

### Architecture guidance (proven on a previous build for Gemini; adapt to what you find)

- **Manifest V3**, bundled with esbuild into `dist/`; no frameworks needed.
  - Content script (isolated world) for the UI.
  - A tiny MAIN-world script at `document_start` that wraps `fetch`/`XHR`/`WebSocket` to report
    when the reply stream starts and ends, and that performs in-app navigation (pushState plus a
    popstate event) without reloading the page.
  - A background service worker that coordinates jobs.
- **All knowledge of the site's markup lives in one `selectors.js` file**: lists of candidate
  selectors, most specific first, preferring structural selectors over translated aria-labels. A
  single `dom.js` module is the only code that reads or drives the page.
- **Overlay UI in a shadow root**, so the site's CSS and ours never collide. Position it next to the
  site's sidebar, and follow the site's light/dark theme.
- **Fork and merge when the app can't branch natively**: a fork starts a *new* chat whose first
  message carries the earlier conversation up to the fork point, then my new prompt. A merge starts a
  new chat containing each source branch's conversation, then the merge instruction. The carried
  context starts with a recognisable marker (e.g. `[Graph · context]`). In the chat view, collapse
  that block into a small "Context carried over from …" label.
- **Running branches in parallel**: each job runs in a hidden worker page, either an invisible
  same-origin iframe in my tab or a background tab. Fall back to tabs automatically if frames don't
  load within ~30 s (remember that choice). If framing is blocked only by response headers, a
  `declarativeNetRequest` rule limited to sub-frames initiated by {{ORIGIN}} may remove them. Keep
  concurrency configurable (default 3).
  - Protocol between worker and service worker over a runtime Port: hello/resume → job; then phase,
    progress (streamed partial text), heartbeat, done, error, stop.
  - Jobs are mirrored to `chrome.storage.session`, and a watchdog (interval plus `chrome.alarms`)
    retries or fails jobs whose worker vanished.
- **Reply finished** = not generating (stop button gone and the network stream idle) AND reply text
  stable for ~1.5 s; also handle stop, error, and very long replies.
- **Typing a prompt without stealing focus**: set the editor's content and dispatch an input event,
  falling back to `execCommand('insertText')`. Verify that the send button enables.
- **Storage**: `chrome.storage.local`, one key per node (`node:<id>`) plus `graphs` and `settings`,
  so several writers don't clobber each other. Keep a text copy of each node's messages so the graph
  works without reopening chats. Sync tabs via `storage.onChanged`. Export and import as JSON.
- **Transcript sync** between stored messages and the page: tolerant of lazy-loaded history and of
  the carried-over-context first message.
- **Gists**: Chrome's built-in Summarizer API (on-device) when available, with a heuristic fallback
  (first sentences); never spend an extra request to the chat service on it.
- **Default model and reasoning level for new chats** ({{MODEL_DEFAULTS}}): drive the app's own
  picker by the *visible label* of each choice, invisibly (hide its menu overlay while driving it),
  verify that the choice took, and warn (but still send) if it isn't available. Fill the settings
  dropdowns by reading the picker. Optionally apply the same defaults when I start a new chat
  natively. Replies in an existing chat keep that chat's model.
- **Settings and compatibility panel**: where branches run, concurrency, gist mode, model defaults,
  and a live checklist showing which selectors match on the current page (prompt box, send/stop,
  turns, reply text, reply action bar, sidebar, model picker, stream detection). This is how I
  diagnose breakage after the site changes.

### Verification

- Unit tests (`node:test` + linkedom) for the pure logic: graph lineage, inherited context, layout,
  transcript merge, prompt building, HTML→Markdown, label matching.
- End-to-end tests with Playwright that load the built extension into Chromium and route {{ORIGIN}}
  to a **stand-in page** reproducing the markup you found: editor, send/stop, streaming reply,
  URL change on first reply, the streaming request, reply action bars, sidebar, model picker. Cover:
  - root node runs in a hidden worker
  - fork carries context and merge combines it
  - parallel branches
  - rename, stop, delete with undo
  - chat view decorations and fork-from-reply
  - native turns sync back
  - importing an existing chat
  - model defaults
  - the compatibility panel
- When a test fails, find the root cause before changing the test, and say whether it was a product
  bug or a test race.
- If you can drive my real browser, verify on the real site too, without sending messages unless I
  allow it. Clearly list anything still unverified there.

### Respect the platform

Use only my own signed-in session. Don't bypass rate limits, CAPTCHAs, or paywalls. Keep automated
parallelism modest, and tell me if any part of this design may conflict with {{CHAT_APP}}'s terms of
use.

### Deliverables

- `design/graph-view-mockup.html` (the approved mockup).
- The extension source with a clear code map: `background/`, `content/`, `{{chat-app}}/`
  (selectors, dom, markdown, worker, picker), `core/` (graph, prompts, store, gist), `ui/`.
- `npm run build`, `npm test`, `npm run test:e2e`.
- A README covering install (Load unpacked), usage table, how it works, how to fix selectors when the
  site changes, tests, and known limits.

---

## Part 3 · Checklist for you (don't paste)

- [ ] Have the agent connect to your browser (e.g. Claude in Chrome) **before** step 1. Live
      inspection is what separates a working build from best-guess selectors.
- [ ] Approve or adjust the mockup before it builds.
- [ ] After installing, open the settings panel's compatibility list on the real site; anything red
      is a selector to fix in `selectors.js`.
- [ ] Hints worth confirming per app, since they change often:
  - Several apps (e.g. ChatGPT, Claude) already let you branch a conversation by editing an earlier
    message. Ask the agent whether a fork can reuse that instead of carrying context into a new chat.
  - Rich editors differ (ProseMirror vs. Quill vs. textarea), which affects how text is inserted.
  - Some apps stream over SSE `fetch`, others over WebSockets. Make sure the network hook covers the
    one in use.
  - Some apps refuse to load in iframes. Background tabs are the fallback, and they cost more memory.
