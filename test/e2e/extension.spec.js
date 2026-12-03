import { test, expect, ui, card, storedNodes, newRoot, waitDone } from './fixtures.js';

test('graph view appears on Gemini and a root node runs in a hidden worker', async ({ page }) => {
  await expect(ui(page, '#overlay')).toBeVisible();
  await expect(ui(page, '#gTitle')).toHaveText('My graph');
  await newRoot(page, 'Plan a trip to Japan');
  const c = card(page, 'Plan a trip to Japan');
  await expect(c.locator('.chip.generating')).toBeVisible();
  await expect(page.locator('iframe[name^="gg-worker:"]')).toHaveCount(1);
  await waitDone(page, 'Plan a trip to Japan');
  await expect(c.locator('.node-body')).toContainText('Answer to Plan a trip to Japan');
  await expect(page.locator('iframe[name^="gg-worker:"]')).toHaveCount(0);
  const [n] = await storedNodes(page);
  expect(n.conversationId).toMatch(/^c[0-9a-f]+$/);
  expect(n.messages.map(m => m.role)).toEqual(['user', 'model']);
  expect(n.messages[1].text).toContain('- Point one');
  expect(n.status).toBe('done');
});

test('fork carries the parent conversation; merge combines branches', async ({ page }) => {
  await newRoot(page, 'Root question');
  await waitDone(page, 'Root question');
  await card(page, 'Root question').locator('[data-act=fork]').click();
  const input = ui(page, '.node.quick .node-quick input').last();
  await expect(input).toBeFocused();
  await input.fill('Cheaper version');
  await input.press('Enter');
  await waitDone(page, 'Cheaper version');
  await card(page, 'Cheaper version').locator('.node-head').click();
  await expect(ui(page, '#insThread')).toContainText('Context lines seen: 2');
  await expect(ui(page, '.elabel')).toContainText('Cheaper version');

  // Shift-click both, merge.
  await ui(page, '#insClose').click();
  await ui(page, '#zFit').click();
  // Select the right-hand card first: selecting one card opens the side panel on the right, which
  // could cover a card further right. Merge sources keep the order they were selected in.
  await card(page, 'Cheaper version').locator('.node-head').click();
  await card(page, 'Root question').locator('.node-head').click({ modifiers: ['Shift'] });
  await ui(page, '[data-sb=merge]').click();
  await expect(ui(page, '#mergeModal')).toBeVisible();
  await expect(ui(page, '#mTitle')).toHaveValue('Merge: Cheaper version + Root question');
  await ui(page, '#mStrat [data-s=compare]').click();
  await expect(ui(page, '#mTitle')).toHaveValue('Compare: Cheaper version vs Root question');
  await ui(page, '#mGo').click();
  await waitDone(page, 'Compare: Cheaper version vs Root question');
  // Root (2 lines) + fork (inherited 2 + own 2) = 6 transcript lines in the merge prompt.
  await expect(ui(page, '#insThread')).toContainText('Context lines seen: 6');
  const nodes = await storedNodes(page);
  const merge = nodes.find(n => n.kind === 'merge');
  expect(merge.parents).toHaveLength(2);
  expect(merge.messages[0]).toMatchObject({ role: 'user', merge: true });
});

test('drag a handle onto another node to merge; several branches run in parallel', async ({ page }) => {
  await newRoot(page, 'Alpha slow');
  await newRoot(page, 'Beta slow');
  await expect(page.locator('iframe[name^="gg-worker:"]')).toHaveCount(2);
  await expect(ui(page, '.node.generating')).toHaveCount(2);
  await waitDone(page, 'Alpha slow');
  await waitDone(page, 'Beta slow');
  const a = card(page, 'Alpha slow');
  await a.hover();
  const port = await a.locator('.port.out').boundingBox();
  const target = await card(page, 'Beta slow').boundingBox();
  await page.mouse.move(port.x + 7, port.y + 7);
  await page.mouse.down();
  await page.mouse.move(target.x + 120, target.y + 60, { steps: 8 });
  await page.mouse.up();
  await expect(ui(page, '#mergeModal')).toBeVisible();
  await expect(ui(page, '#mSrc .srclink')).toHaveCount(2);
});

test('rename, stop and delete with undo', async ({ page }) => {
  await newRoot(page, 'Slow topic please');
  const c = card(page, 'Slow topic please');
  await expect(c.locator('.chip.generating')).toBeVisible();
  await c.locator('[data-act=stop]').click();
  await expect(c.locator('.chip.done, .chip.new')).toBeVisible({ timeout: 20000 });
  await c.locator('.title').dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Renamed node');
  await page.keyboard.press('Enter');
  await expect(card(page, 'Renamed node')).toHaveCount(1);
  await page.reload();
  await expect(card(page, 'Renamed node')).toHaveCount(1);
  await card(page, 'Renamed node').locator('.node-head').click();
  await page.keyboard.press('Delete');
  await expect(card(page, 'Renamed node')).toHaveCount(0);
  await ui(page, '.toast button', { hasText: 'Undo' }).click();
  await expect(card(page, 'Renamed node')).toHaveCount(1);
});

test('chat view: open a node natively, collapse carried-over context, fork from a reply', async ({ page }) => {
  await newRoot(page, 'Native root');
  await waitDone(page, 'Native root');
  await card(page, 'Native root').locator('[data-act=fork]').click();
  const input = ui(page, '.node.quick .node-quick input').last();
  await input.fill('Native fork');
  await input.press('Enter');
  await waitDone(page, 'Native fork');
  await card(page, 'Native fork').locator('[data-act=open]').click();
  await expect(page).toHaveURL(/\/app\/c[0-9a-f]+$/);
  await expect(ui(page, '#overlay')).toBeHidden();
  await expect(ui(page, '#chatbar')).toBeVisible();
  await expect(ui(page, '#chatbar .cur')).toHaveText('Native fork');
  await expect(ui(page, '#chatbar .crumbs')).toContainText('Native root');
  // The seeded first message is collapsed and shows only what the user typed.
  await expect(page.locator('.gg-seed-view')).toBeVisible();
  await expect(page.locator('.gg-seed-tail')).toHaveText('Native fork');
  await expect(page.locator('.gg-seed .query-text')).toBeHidden();
  // One "Fork from here" per reply, even when Gemini re-renders the reply's action bar or
  // copies it with the button in it; a copied button works too.
  const reply = page.locator('model-response').last();
  await expect(reply.locator('.gg-fork-here')).toHaveCount(1);
  await reply.evaluate(r => {
    const bar = r.querySelector('message-actions');
    const copy = bar.cloneNode(true); // the button comes along, without its listener
    bar.replaceWith(copy);
    copy.after(copy.cloneNode(true));
  });
  await expect(reply.locator('message-actions')).toHaveCount(2);
  await expect(reply.locator('.gg-fork-here')).toHaveCount(1);
  await expect(reply.locator('message-actions').first().locator('.gg-fork-here')).toHaveCount(1);
  await reply.evaluate(r => r.prepend(document.createElement('message-actions'))); // a new, empty bar
  await expect(reply.locator('message-actions').first().locator('.gg-fork-here')).toHaveCount(1);
  await expect(reply.locator('.gg-fork-here')).toHaveCount(1);
  // Fork from the reply in Gemini's own UI → draft panel for the new branch.
  await page.locator('.gg-fork-here').first().click();
  await expect(ui(page, '#draftView')).toBeVisible();
  await ui(page, '#draftInput').fill('Third level');
  await ui(page, '#draftInput').press('Enter');
  await expect(page).toHaveURL(/\/app\/c[0-9a-f]+$/, { timeout: 30000 });
  await expect(ui(page, '#chatbar .cur')).toHaveText('Third level', { timeout: 30000 });
  await expect(page.locator('model-response').last()).toContainText('Context lines seen: 4');
  // Back to the graph: three generations deep.
  await ui(page, '#chatbar [data-view=graph]').click();
  await expect(ui(page, '.node')).toHaveCount(3);
});

test('turns sent directly in Gemini are synced into the node', async ({ page }) => {
  await newRoot(page, 'Sync me');
  await waitDone(page, 'Sync me');
  await card(page, 'Sync me').locator('[data-act=open]').click();
  await expect(page.locator('model-response')).toHaveCount(1);
  await page.locator('.ql-editor').click();
  await page.keyboard.type('Typed natively');
  await page.locator('button.send-button').click();
  await expect(page.locator('model-response message-actions')).toHaveCount(2, { timeout: 20000 });
  await expect.poll(async () => (await storedNodes(page))[0].messages.length, { timeout: 15000 }).toBe(4);
  const [n] = await storedNodes(page);
  expect(n.messages[2].text).toBe('Typed natively');
});

test('an existing Gemini chat can be added to the graph', async ({ page }) => {
  await page.evaluate(() => {
    const c = { id: 'cexisting01', title: 'Old chat', turns: [{ q: 'Old question', a: '<p>Old answer.</p>' }] };
    localStorage.setItem('fake:' + c.id, JSON.stringify(c));
    localStorage.setItem('fake:index', JSON.stringify([c.id]));
  });
  await page.goto('https://gemini.google.com/app/cexisting01');
  await expect(ui(page, '#chatbar')).toBeVisible();
  await ui(page, '#chatbar [data-bar=import]').click();
  await expect(ui(page, '#chatbar .cur')).toHaveText('Old chat');
  const [n] = await storedNodes(page);
  expect(n.conversationId).toBe('cexisting01');
  expect(n.messages).toEqual([{ role: 'user', text: 'Old question' }, { role: 'model', text: 'Old answer.' }]);
});

test('settings show a green compatibility check on Gemini-shaped markup', async ({ page }) => {
  await newRoot(page, 'Check');
  await waitDone(page, 'Check');
  await card(page, 'Check').locator('[data-act=open]').click();
  await ui(page, '#chatbar [data-view=graph]').click();
  await ui(page, '#moreBtn').click();
  await ui(page, '[data-m=settings]').click();
  await expect(ui(page, '.probe li.ok')).toHaveCount(9);
});

/* ---------------- default model and thinking level for new chats ---------------- */

/** Gemini's settings for new chats (each chat site keeps its own under settings.sites). */
const setSettings = (page, patch) => page.context().serviceWorkers()[0].evaluate(async p => {
  const { settings = {} } = await chrome.storage.local.get('settings');
  const sites = settings.sites || {};
  await chrome.storage.local.set({ settings: { ...settings, sites: { ...sites, gemini: { ...sites.gemini, ...p } } } });
}, patch);
// The stand-in remembers the last choice, like Gemini; reset it so only the extension can change it.
const resetGeminiMode = page => page.evaluate(() => { localStorage.setItem('fake:mode', 'Fast'); localStorage.setItem('fake:level', 'Low'); });

test('settings read the model menu; new nodes and forks start with the chosen model and thinking level', async ({ page }) => {
  await ui(page, '#moreBtn').click();
  await ui(page, '[data-m=settings]').click();
  const model = ui(page, 'select[data-site=newChatModel]');
  const level = ui(page, 'select[data-site=newChatThinking]');
  // Opening settings reads Gemini's menu once: modes as models, the submenu as thinking levels.
  await expect(model.locator('option')).toHaveText([/Gemini’s default/, /^Fast — Answers quickly/, /^Thinking — /, /^Pro — /, /^Deep Think — .*\(not available\)/]);
  await expect(model.locator('option[value="Deep Think"]')).toBeDisabled();
  await expect(level.locator('option')).toHaveText([/Gemini’s default/, 'Low', 'High']);
  await expect(page.locator('.cdk-overlay-container .mat-mdc-menu-panel')).toHaveCount(0); // menus closed again
  await expect(page.locator('bard-mode-switcher .label')).toHaveText('Fast'); // reading changed nothing

  await model.selectOption('Pro');
  await level.selectOption('High');
  await ui(page, '#settingsModal [data-close]').click();

  await newRoot(page, 'Model root');
  await waitDone(page, 'Model root');
  await card(page, 'Model root').locator('.node-head').click();
  await expect(ui(page, '#insThread')).toContainText('Mode: Pro · Thinking: High.');
  await expect(ui(page, '#insInfo')).toContainText('Model: Pro');

  // A fork is a new Gemini chat too.
  await resetGeminiMode(page);
  await ui(page, '#insActions [data-ia=fork]').click();
  const input = ui(page, '.node.quick .node-quick input').last();
  await input.fill('Model fork');
  await input.press('Enter');
  await waitDone(page, 'Model fork');
  await card(page, 'Model fork').locator('.node-head').click();
  await expect(ui(page, '#insThread')).toContainText('Mode: Pro · Thinking: High.');

  // A reply in an existing chat leaves the model alone.
  await resetGeminiMode(page);
  await ui(page, '#zFit').click();
  await card(page, 'Model root').locator('.node-head').click();
  await expect(ui(page, '#insTitle')).toHaveText('Model root');
  await ui(page, '#insInput').fill('Follow-up');
  await ui(page, '#insInput').press('Enter');
  await expect.poll(async () => (await storedNodes(page)).find(n => n.title === 'Model root').messages.length, { timeout: 30000 }).toBe(4);
  const root = (await storedNodes(page)).find(n => n.title === 'Model root');
  expect(root.messages[3].text).toContain('Mode: Fast · Thinking: Low.');
  expect(root.notice ?? null).toBeNull();
});

test('Gemini\'s own new-chat page keeps its model; an unknown model warns but still sends', async ({ page }) => {
  // The settings are for chats the graph starts; Gemini's own page is left as it is.
  await setSettings(page, { newChatModel: 'Pro', newChatThinking: 'High' });
  await resetGeminiMode(page);
  await page.goto('https://gemini.google.com/app');
  await expect(ui(page, '#gTitle')).toBeVisible();
  await page.waitForTimeout(1500); // the page watcher runs a few times a second
  await expect(page.locator('bard-mode-switcher .label')).toHaveText('Fast');
  expect(await page.evaluate(() => localStorage.getItem('fake:level'))).toBe('Low');

  // A name Gemini's menu doesn't have: the branch still runs, on Gemini's current model.
  await setSettings(page, { newChatModel: 'Ultra 9', newChatThinking: '' });
  await newRoot(page, 'Unknown model');
  await expect(ui(page, '.toast').filter({ hasText: 'Unknown model' })).toContainText('Couldn’t set the model to “Ultra 9”', { timeout: 20000 });
  await expect(ui(page, '.toast')).toHaveCount(1); // nothing else went wrong
  await waitDone(page, 'Unknown model');
  const n = (await storedNodes(page)).find(x => x.title === 'Unknown model');
  expect(n.messages[1].text).toContain('Mode: Fast · Thinking: Low.');
  expect(n.notice).toContain('it has Fast, Thinking, Pro, Deep Think');
});

test('an empty node opens Gemini\'s own new-chat page; the chat started there becomes the node\'s', async ({ page }) => {
  await setSettings(page, { newChatModel: 'Pro', newChatThinking: 'High' });
  // Start from an existing chat, so opening the empty node has to bring up a new chat.
  await newRoot(page, 'Existing chat');
  await waitDone(page, 'Existing chat');
  await card(page, 'Existing chat').locator('[data-act=open]').click();
  await expect(page).toHaveURL(/\/app\/c[0-9a-f]+$/);
  await ui(page, '#chatbar [data-view=graph]').click();
  await resetGeminiMode(page);

  // Chat view is Gemini's page as it is: no draft panel, Gemini's own prompt box and model menu,
  // which the extension leaves alone.
  await ui(page, '#newRoot').click();
  await ui(page, '#insActions [data-ia=open]').click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(ui(page, '#overlay')).toBeHidden();
  await expect(ui(page, '#chatbar .cur')).toHaveText('New chat');
  await expect(page.locator('bard-mode-switcher button')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(page.locator('bard-mode-switcher .label')).toHaveText('Fast');

  await page.locator('.ql-editor').click();
  await page.keyboard.type('Started in Gemini');
  await page.locator('button.send-button').click();
  await expect(page).toHaveURL(/\/app\/c[0-9a-f]+$/);
  await expect(page.locator('model-response message-actions')).toHaveCount(1, { timeout: 20000 });
  await expect(ui(page, '#chatbar .cur')).toHaveText('Started in Gemini', { timeout: 15000 });
  const n = (await storedNodes(page)).find(x => x.title === 'Started in Gemini');
  expect(n.conversationId).toBe(page.url().split('/').pop());
  expect(n.messages.map(m => m.role)).toEqual(['user', 'model']);
  expect(n.messages[1].text).toContain('Mode: Fast · Thinking: Low.');
  expect(n).toMatchObject({ status: 'done', model: 'Fast' });
  await ui(page, '#chatbar [data-view=graph]').click();
  await expect(ui(page, '.node')).toHaveCount(2); // no extra node was made

  // Opening another chat from Gemini's sidebar while an empty node is shown doesn't take it over.
  await ui(page, '#newRoot').click();
  await ui(page, '#insActions [data-ia=open]').click();
  await expect(page).toHaveURL(/\/app$/);
  await page.locator('a.conversation').first().click();
  await expect(page).toHaveURL(/\/app\/c[0-9a-f]+$/);
  await expect.poll(async () => (await storedNodes(page)).find(x => x.title === 'New chat')?.conversationId ?? null).toBeNull();
});

/* ---------------- rebuilding a graph from the chats on the site ---------------- */

test('a deleted graph is rebuilt from its Gemini chats, forks and merges linked', async ({ page }) => {
  await newRoot(page, 'Root question');
  await newRoot(page, 'Unrelated chat');
  await waitDone(page, 'Root question');
  await card(page, 'Root question').locator('[data-act=fork]').click();
  const input = ui(page, '.node.quick .node-quick input').last();
  await input.fill('Cheaper version');
  await input.press('Enter');
  await waitDone(page, 'Cheaper version');
  await waitDone(page, 'Unrelated chat');
  await ui(page, '#zFit').click();
  await card(page, 'Cheaper version').locator('.node-head').click();
  await card(page, 'Root question').locator('.node-head').click({ modifiers: ['Shift'] });
  await ui(page, '[data-sb=merge]').click();
  await ui(page, '#mGo').click();
  await waitDone(page, 'Merge: Cheaper version + Root question');

  // What the graph looked like, by Gemini chat.
  const shape = list => {
    const byId = new Map(list.map(n => [n.id, n]));
    return Object.fromEntries(list.map(n => [n.conversationId, {
      title: n.title, kind: n.kind, parents: n.parents.map(p => [byId.get(p.id).conversationId, p.at]), messages: n.messages.map(m => m.text),
    }]));
  };
  const before = shape(await storedNodes(page));
  const unrelated = Object.keys(before).find(c => before[c].title === 'Unrelated chat');
  delete before[unrelated];

  // Delete the graph, then reload so Gemini's sidebar lists every chat.
  await ui(page, '#gSwitch').click();
  await ui(page, '[data-m=deleteGraph]').click();
  await ui(page, '.cf-ok').click();
  await expect.poll(async () => (await storedNodes(page)).length).toBe(0);
  await page.reload();
  await page.locator('ai-chat-graph .topbar').waitFor();

  await ui(page, '#moreBtn').click();
  await ui(page, '[data-m=rebuild]').click();
  await expect(ui(page, '.rb-row')).toHaveCount(4);
  await expect(ui(page, '.rb-row input:checked')).toHaveCount(4);
  await ui(page, '[data-rb=read]').click();
  await expect(ui(page, '.rb-sum')).toContainText('4 chats read', { timeout: 60000 });
  await expect(ui(page, '.rb-sum')).toContainText('1 fork and 1 merge linked to the chats they came from');
  await expect(ui(page, '[data-rb=create]')).toHaveText('Create graph with 3 nodes'); // the unrelated chat is left out…
  await ui(page, '[data-opt=standalone]').check();
  await expect(ui(page, '[data-rb=create]')).toHaveText('Create graph with 4 nodes'); // … unless asked for
  await ui(page, '[data-opt=standalone]').uncheck();
  await ui(page, '#rbName').fill('Worlds');
  await ui(page, '[data-rb=create]').click();

  await expect(ui(page, '#rebuildModal')).toBeHidden();
  await expect(ui(page, '#gTitle')).toHaveText('Worlds');
  await expect(ui(page, '.node')).toHaveCount(3);
  expect(shape(await storedNodes(page))).toEqual(before);
  await expect(page).toHaveURL(/\/app$/); // the page is back where it was

  // The rebuilt fork opens its Gemini chat like any other node.
  await ui(page, '.node').filter({ has: page.locator('.title', { hasText: /^Cheaper version$/ }) }).locator('[data-act=open]').click();
  await expect(ui(page, '#chatbar .crumbs')).toContainText('Root question');
  await expect(page.locator('.gg-seed-tail')).toHaveText('Cheaper version');
});

/* ---------------- data saved by "Gemini Graph" (before the project was renamed) ---------------- */

test('graphs, settings and exports saved by Gemini Graph still load', async ({ page }) => {
  // What version 0.1 stored: graphs without a provider, "lastGraphId", and Gemini's model
  // settings at the top level of the settings object. Seeded with no chat page open, so the
  // extension's UI can't react to the storage being replaced.
  await page.goto('about:blank');
  await page.context().serviceWorkers()[0].evaluate(async () => {
    const now = Date.now();
    await chrome.storage.local.clear();
    await chrome.storage.local.set({
      graphs: { gOld: { id: 'gOld', title: 'Old graph', createdAt: now, view: null } },
      lastGraphId: 'gOld',
      'node:nOld': {
        id: 'nOld', graphId: 'gOld', title: 'Old node', kind: 'root', parents: [], x: 0, y: 0,
        conversationId: null, accountPath: '', messages: [], status: 'draft', error: null,
        gist: '', unread: false, createdAt: now, lastAt: now, lastJob: null,
      },
      settings: { workerHost: 'auto', maxParallel: 3, smartGist: true, newChatModel: 'Pro' },
    });
  });
  await page.goto('https://gemini.google.com/app');
  await expect(ui(page, '#gTitle')).toHaveText('Old graph');
  await expect(card(page, 'Old node')).toHaveCount(1);
  await ui(page, '#moreBtn').click();
  await ui(page, '[data-m=settings]').click();
  await expect(ui(page, 'select[data-site=newChatModel]')).toHaveValue('Pro');
  await ui(page, '#settingsModal [data-close]').click();

  // An export file in the old format.
  const file = {
    format: 'gemini-graph', version: 1, graph: { id: 'gX', title: 'Exported', createdAt: 1, view: null },
    nodes: [{ id: 'nX', graphId: 'gX', title: 'From a file', kind: 'root', parents: [], x: 0, y: 0, conversationId: null,
      accountPath: '', messages: [], status: 'draft', error: null, gist: '', unread: false, createdAt: 1, lastAt: 1, lastJob: null }],
  };
  await ui(page, '#importFile').setInputFiles({ name: 'old.gemini-graph.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  await expect(ui(page, '#gTitle')).toHaveText('Exported (imported)');
  await expect(card(page, 'From a file')).toHaveCount(1);
  const graphs = await page.context().serviceWorkers()[0].evaluate(async () => (await chrome.storage.local.get('graphs')).graphs);
  expect(Object.values(graphs).find(g => g.title === 'Exported (imported)').provider).toBe('gemini');
});
