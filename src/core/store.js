// Persistence in chrome.storage.local. Each node is its own key ("node:<id>") so that
// concurrent writers (the UI in several tabs, the service worker finishing jobs) touch
// small records instead of rewriting one big graph object.

import { DEFAULT_PROVIDER_ID } from '../providers/index.js';

export const NODE_PREFIX = 'node:';

export const DEFAULT_SETTINGS = {
  workerHost: 'auto', // 'auto' | 'frame' | 'tab'
  maxParallel: 3,
  smartGist: true,
  frameBroken: false, // set when hidden frames fail to load the site; 'auto' then uses tabs
  sites: {},          // provider id → settings for that site (see SITE_DEFAULTS)
};

/** Settings that differ per chat site, because each site has its own models and menus. */
export const SITE_DEFAULTS = {
  // Model and thinking level for every new chat, by their label in the site's model menu
  // ('' = whatever the site picks). Applies to new nodes, forks and merges.
  newChatModel: '',
  newChatThinking: '',
  newChatNative: true,  // also apply when the user starts a new chat in the site's own UI
  pickerChoices: [],    // last list read from the site's model menu (for the settings dropdowns)
};

/** Settings for one site. Versions before multi-site support kept Gemini's at the top level. */
export function siteSettings(settings, providerId) {
  const legacy = {};
  if ((providerId || DEFAULT_PROVIDER_ID) === DEFAULT_PROVIDER_ID) {
    for (const k of Object.keys(SITE_DEFAULTS)) if (k in (settings || {})) legacy[k] = settings[k];
  }
  return { ...SITE_DEFAULTS, ...legacy, ...(settings?.sites?.[providerId] || {}) };
}

/** Which site a graph belongs to (graphs saved before multi-site support are Gemini's). */
export const graphProvider = g => g?.provider || DEFAULT_PROVIDER_ID;

const local = () => chrome.storage.local;

/** Drop runtime-only fields (prefixed with "_") before saving. */
const persistable = n => Object.fromEntries(Object.entries(n).filter(([k]) => !k.startsWith('_')));

export const store = {
  async load() {
    const all = await local().get(null);
    const nodes = new Map();
    for (const [k, v] of Object.entries(all)) if (k.startsWith(NODE_PREFIX) && v) nodes.set(v.id, v);
    return { graphs: all.graphs || {}, nodes, settings: { ...DEFAULT_SETTINGS, ...(all.settings || {}) } };
  },

  async getNode(id) {
    const k = NODE_PREFIX + id;
    return (await local().get(k))[k] || null;
  },

  putNode: n => local().set({ [NODE_PREFIX + n.id]: persistable(n) }),

  putNodes: list => local().set(Object.fromEntries(list.map(n => [NODE_PREFIX + n.id, persistable(n)]))),

  /** Read-modify-write one node. `patch` is an object or a function of the current node. */
  async patchNode(id, patch) {
    const cur = await store.getNode(id);
    if (!cur) return null;
    const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
    await store.putNode(next);
    return next;
  },

  removeNodes: ids => local().remove(ids.map(id => NODE_PREFIX + id)),

  async putGraph(g) {
    const { graphs = {} } = await local().get('graphs');
    graphs[g.id] = g;
    await local().set({ graphs });
  },

  async patchGraph(id, patch) {
    const { graphs = {} } = await local().get('graphs');
    if (!graphs[id]) return;
    graphs[id] = { ...graphs[id], ...patch };
    await local().set({ graphs });
  },

  async removeGraph(id) {
    const all = await local().get(null);
    const graphs = all.graphs || {};
    delete graphs[id];
    const nodeKeys = Object.entries(all).filter(([k, v]) => k.startsWith(NODE_PREFIX) && v?.graphId === id).map(([k]) => k);
    await local().remove(nodeKeys);
    await local().set({ graphs });
  },

  async getSettings() {
    const { settings } = await local().get('settings');
    return { ...DEFAULT_SETTINGS, ...(settings || {}) };
  },

  async setSettings(patch) {
    const cur = await store.getSettings();
    await local().set({ settings: { ...cur, ...patch } });
  },

  async setSiteSettings(providerId, patch) {
    const cur = await store.getSettings();
    const sites = { ...cur.sites, [providerId]: { ...siteSettings(cur, providerId), ...patch } };
    await local().set({ settings: { ...cur, sites } });
  },

  /** Calls cb({ nodes: {id: node|null}, graphs?, settings? }) for every change, from any context. */
  onChange(cb) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      const out = { nodes: {} };
      for (const [k, { newValue }] of Object.entries(changes)) {
        if (k.startsWith(NODE_PREFIX)) out.nodes[k.slice(NODE_PREFIX.length)] = newValue ?? null;
        else if (k === 'graphs') out.graphs = newValue || {};
        else if (k === 'settings') out.settings = { ...DEFAULT_SETTINGS, ...(newValue || {}) };
      }
      cb(out);
    });
  },
};
