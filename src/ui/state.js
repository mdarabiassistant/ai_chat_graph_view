// UI state for the content script in a chat site's tab, plus a batched render loop.

export const S = {
  graphs: {},          // id → { id, title, provider, createdAt, view: { tx, ty, k } } (every site's)
  nodes: new Map(),    // id → node record (see core/graph.js)
  settings: {},
  graphId: null,       // graph shown in the graph view
  view: 'graph',       // 'graph' | 'chat'
  sel: new Set(),      // selected node ids (graph view)
  pick: null,          // node id while picking merge partners
  q: '',               // node search
  chatNodeId: null,    // node the chat view is about
  convId: null,        // the site's conversation open in this tab
  staleConv: null,     // open conversation that a background job has added turns to
  accountPath: '',     // the site's path prefix for a secondary account ("/u/1" on Gemini)
  live: new Map(),     // nodeId → { partial, startedAt } while generating
  insCtx: false,       // inspector: inherited messages expanded
  chatCtx: false,      // draft chat panel: inherited messages expanded
  root: null,          // shadow root
  sizeOf: () => ({ w: 276, h: 190 }), // set by the graph view (rendered card sizes)
};

const renderers = new Set();
let frame = 0;

/** Schedule a re-render of every view on the next animation frame. */
export function invalidate() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    for (const r of renderers) {
      try { r(); } catch (e) { console.error('[AI Chat Graph] render failed', e); }
    }
  });
}

export const onRender = fn => renderers.add(fn);

export const graphNodes = () => [...S.nodes.values()].filter(n => n.graphId === S.graphId);
export const currentGraph = () => S.graphs[S.graphId] || null;
export const $ = sel => S.root.querySelector(sel);
export const $$ = sel => [...S.root.querySelectorAll(sel)];

/** Toasts live in the shadow root; `html` must already be escaped. */
export function toast(html, actionLabel, action, ms = 5000) {
  const box = $('.toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `<span>${html}</span>`;
  if (actionLabel) {
    const b = document.createElement('button');
    b.textContent = actionLabel;
    b.onclick = () => { t.remove(); action(); };
    t.append(b);
  }
  box.append(t);
  setTimeout(() => t.remove(), ms);
}
