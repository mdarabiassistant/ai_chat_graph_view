// Loads the built extension (dist/) into Chromium and serves the stand-in Gemini page for
// every https://gemini.google.com URL, including hidden worker frames and worker tabs.
import { test as base, expect, chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const EXT = path.resolve('dist');

// Use a Chromium that is already installed if Playwright's own build isn't downloaded:
// set CHROMIUM_PATH, or we look for any Playwright Chromium in the cache.
function chromiumPath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const cache = path.join(process.env.HOME || '', 'Library/Caches/ms-playwright');
  if (!fs.existsSync(cache)) return undefined;
  const builds = fs.readdirSync(cache).filter(d => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1]);
  for (const b of builds) {
    for (const sub of ['chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-linux/chrome']) {
      const p = path.join(cache, b, sub);
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}
const FAKE = fs.readFileSync(path.resolve('test/e2e/fake-gemini/index.html'), 'utf8');

export const test = base.extend({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      executablePath: chromiumPath(),
      headless: true,
      viewport: { width: 1440, height: 900 },
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    await context.route('https://gemini.google.com/**', async route => {
      const url = new URL(route.request().url());
      if (url.pathname.includes('StreamGenerate')) {
        await new Promise(r => setTimeout(r, 900));
        return route.fulfill({ status: 200, contentType: 'application/json', body: ")]}'\n[]" });
      }
      if (/^(\/u\/\d+)?\/app/.test(url.pathname)) return route.fulfill({ status: 200, contentType: 'text/html', body: FAKE });
      return route.fulfill({ status: 404, body: '' });
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    const page = await context.newPage();
    await page.goto('https://gemini.google.com/app');
    await page.locator('ai-chat-graph .topbar').waitFor();
    await use(page);
  },
});

export { expect };

/** Locator inside the extension's overlay (Playwright pierces open shadow roots). */
export const ui = (page, sel) => page.locator(`ai-chat-graph ${sel}`);
export const card = (page, title) => ui(page, '.node').filter({ has: page.locator('.title', { hasText: title }) });

export async function storedNodes(page) {
  const sw = page.context().serviceWorkers()[0];
  return sw.evaluate(async () => {
    const all = await chrome.storage.local.get(null);
    return Object.entries(all).filter(([k]) => k.startsWith('node:')).map(([, v]) => v);
  });
}

/** Create a root node from the toolbar and send its first prompt. */
export async function newRoot(page, prompt) {
  await ui(page, '#newRoot').click();
  const input = ui(page, '.node.quick .node-quick input').last();
  await input.fill(prompt);
  await input.press('Enter');
}

export async function waitDone(page, title) {
  await expect(card(page, title).locator('.chip.done, .chip.new')).toBeVisible({ timeout: 30000 });
}
