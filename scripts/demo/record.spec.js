// Records the overview demo shown in the README.
//
// It drives the real extension (dist/) against the stand-in Gemini page used by the end-to-end
// tests, with scripted replies, captions and a visible mouse pointer. Every screen update is
// saved as a PNG with its timestamp in build/demo/; make-gif.py turns them into docs/demo.gif.
//
//   npm run demo        (builds the extension, records, and writes docs/demo.gif)

import fs from 'node:fs';
import path from 'node:path';
import { test as base, expect, ui, card, waitDone } from '../../test/e2e/fixtures.js';

const OUT = path.resolve('build/demo');
const SIZE = { width: 1280, height: 760 };

// Replies the stand-in page streams back, a few paragraphs at a time. Keyed by the last line of
// the prompt: what was typed for a root or fork, or the merge instruction.
const REPLIES = {
  'How should I price my notes app?': [
    '<p>There are three realistic ways to price a note-taking app: <b>freemium</b>, <b>usage-based</b>, or a <b>one-time purchase</b>.</p>',
    '<p>Which one fits depends on what each user costs you and how people will find the app.</p>',
    '<ul><li>Freemium: widest reach, slow to convert</li><li>Usage-based: revenue follows your AI costs</li><li>One-time: simple, but no recurring income</li></ul>',
    '<p>Want me to go deeper on any of these?</p>',
  ],
  'Freemium angle': [
    '<p>Freemium wins on reach: a generous free tier drives sign-ups, and typically 2–5% upgrade.</p>',
    '<ul><li>Free: unlimited notes on two devices</li><li>Pro at $6/month: sync everywhere, sharing, history</li></ul>',
    '<p>Risk: heavy free users cost you money for AI features.</p>',
  ],
  'Usage-based angle': [
    '<p>Usage-based pricing keeps AI costs covered: people pay for what they actually use.</p>',
    '<ul><li>100 AI summaries a month included</li><li>Then $0.02 per summary, shown up front</li></ul>',
    '<p>Risk: unpredictable bills feel stressful for individuals.</p>',
  ],
  'One-time purchase': [
    '<p>A one-time $39 purchase appeals to people who are tired of subscriptions.</p>',
    '<ul><li>Strong launch revenue and goodwill</li><li>Paid upgrades for major versions</li></ul>',
    '<p>Risk: no recurring revenue to pay for ongoing AI costs.</p>',
  ],
  merge: [
    '<p><b>Recommended plan:</b> a free tier for reach, a $6/month Pro plan, and pay-as-you-go AI credits.</p>',
    '<ul><li>From freemium: the free tier with unlimited notes</li><li>From usage-based: AI credits, so heavy use pays for itself</li><li>From one-time: a lifetime Pro deal at launch</li></ul>',
    '<p>Reach stays high while AI costs stay covered.</p>',
  ],
};

/** Runs in every frame of the stand-in page: scripted replies, plus captions and a pointer on top. */
function pageScript(replies) {
  window.ggDemoReply = tail => (/^Combine the branches/.test(tail) ? replies.merge : replies[tail.trim()]);
  if (window.top !== window) return;

  const css = `
    #demo-layer{position:fixed;inset:0;z-index:2147483647;pointer-events:none;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
    #demo-card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;
      background:radial-gradient(ellipse at 50% 40%,#1d2b4a 0%,#0e1016 70%);color:#e8eaed;text-align:center;opacity:0;transition:opacity .45s}
    #demo-card.on{opacity:1}
    #demo-card h1{margin:0;font-size:46px;font-weight:650;letter-spacing:-.5px}
    #demo-card p{margin:0;max-width:760px;font-size:21px;color:#c4c7c5}
    #demo-card small{margin-top:18px;font-size:14px;color:#8e918f}
    #demo-card .graph{margin-bottom:6px}
    #demo-cap{position:absolute;left:50%;bottom:26px;transform:translate(-50%,12px);max-width:900px;padding:11px 22px;border-radius:14px;
      background:rgba(14,16,22,.92);color:#fff;font-size:19px;font-weight:500;box-shadow:0 8px 30px rgba(0,0,0,.45);
      border:1px solid rgba(138,180,248,.35);opacity:0;transition:opacity .3s,transform .3s;white-space:nowrap}
    #demo-cap.on{opacity:1;transform:translate(-50%,0)}
    #demo-cap b{color:#8ab4f8;margin-right:10px}
    #demo-ptr{position:absolute;left:0;top:0;width:22px;height:22px;transform:translate(-100px,-100px);transition:none}
    #demo-ptr svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.6))}
    #demo-ptr i{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;background:rgba(138,180,248,.55);transform:scale(0);opacity:0}
    #demo-ptr i.go{animation:demo-ripple .45s ease-out}
    @keyframes demo-ripple{from{transform:scale(.3);opacity:1}to{transform:scale(1.5);opacity:0}}`;
  const graph = `<svg class="graph" width="170" height="74" viewBox="0 0 170 74" fill="none" stroke="#8ab4f8" stroke-width="2.5">
      <path d="M22 37 C50 37 50 12 78 12 M22 37 H78 M22 37 C50 37 50 62 78 62 M92 12 C120 12 120 37 148 37 M92 37 H148 M92 62 C120 62 120 37 148 37"/>
      <g fill="#8ab4f8" stroke="none"><circle cx="16" cy="37" r="8"/><circle cx="85" cy="12" r="7"/><circle cx="85" cy="37" r="7"/><circle cx="85" cy="62" r="7"/><circle cx="154" cy="37" r="8" fill="#81c995"/></g></svg>`;
  const pointer = `<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 18 L7.5 13.8 L10.5 20.5 L13.2 19.3 L10.3 12.8 L16.5 12.6 Z" fill="#fff" stroke="#000" stroke-width="1.3" stroke-linejoin="round"/></svg><i></i>`;

  function mount() {
    const layer = document.createElement('div');
    layer.id = 'demo-layer';
    layer.innerHTML = `<style>${css}</style><div id="demo-card"></div><div id="demo-cap"></div><div id="demo-ptr">${pointer}</div>`;
    document.documentElement.appendChild(layer);
    const cardEl = layer.querySelector('#demo-card');
    const cap = layer.querySelector('#demo-cap');
    const ptr = layer.querySelector('#demo-ptr');
    addEventListener('mousemove', e => { ptr.style.transform = `translate(${e.clientX - 3}px,${e.clientY - 2}px)`; }, true);
    addEventListener('mousedown', () => {
      const ring = ptr.querySelector('i');
      ring.classList.remove('go');
      void ring.offsetWidth;
      ring.classList.add('go');
    }, true);
    window.demo = {
      card(html) {
        if (html) { cardEl.innerHTML = graph + html; cardEl.classList.add('on'); } else cardEl.classList.remove('on');
      },
      caption(step, text) {
        if (!text) { cap.classList.remove('on'); return; }
        cap.innerHTML = `<b>${step}</b>${text}`;
        cap.classList.add('on');
      },
    };
  }
  if (document.documentElement) mount();
  else addEventListener('DOMContentLoaded', mount);
}

const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript(pageScript, REPLIES);
    await use(context);
  },
});

test('record the overview demo', async ({ page }, testInfo) => {
  testInfo.setTimeout(180000);
  page.on('pageerror', e => console.log('pageerror', e.message));
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });
  await page.setViewportSize(SIZE);
  await page.reload();
  await ui(page, '.topbar').waitFor();
  await page.evaluate(() => window.demo.card(`<h1>AI Chat Graph</h1>
    <p>Explore a question in several directions at once, then bring the best ideas back together.</p>
    <small>An add-on to the AI chat you already use · No new account, API key or cost · Shown with Gemini (scripted replies)</small>`));
  await page.waitForTimeout(1000); // let the title card finish fading in

  // ---- Recording helpers -------------------------------------------------------------------
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `f${String(frames.length).padStart(5, '0')}.png`;
    fs.writeFileSync(path.join(OUT, 'frames', file), Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  let at = { x: SIZE.width - 260, y: SIZE.height - 150 }; // start away from the title
  const pause = ms => page.waitForTimeout(ms);
  const caption = (step, text) => page.evaluate(([s, t]) => window.demo.caption(s, t), [step, text]);
  const showCard = html => page.evaluate(h => window.demo.card(h), html);

  /** Glide the pointer to a point, easing in and out like a hand would. */
  async function moveTo(x, y, ms = 420) {
    const from = at;
    const steps = Math.max(6, Math.round(ms / 22));
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
      await pause(ms / steps);
    }
    at = { x, y };
  }
  async function pointAt(locator, { dx = 0.5, dy = 0.5, ms } = {}) {
    const b = await locator.boundingBox();
    if (!b) throw new Error(`Not visible: ${locator}`);
    await moveTo(b.x + b.width * dx, b.y + b.height * dy, ms);
  }
  async function click(locator, { shift = false, ...opts } = {}) {
    await pointAt(locator, opts);
    await pause(120);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
  }
  async function typeInto(locator, text) {
    await locator.pressSequentially(text, { delay: 32 });
    await pause(250);
    await locator.press('Enter');
  }
  const quickInput = () => ui(page, '.node.quick .node-quick input').last();
  async function fork(fromTitle, prompt) {
    const c = card(page, fromTitle);
    await pointAt(c.locator('.node-head'), { ms: 380 });
    await click(c.locator('[data-act=fork]'), { ms: 220 });
    await expect(quickInput()).toBeFocused();
    await typeInto(quickInput(), prompt);
    await closePanel();
  }
  /** Keep the canvas wide while branches are created (each new node opens the side panel). */
  async function closePanel() {
    const close = ui(page, '#insClose');
    if (await close.isVisible()) await close.click();
  }

  // ---- The demo --------------------------------------------------------------------------------
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await page.mouse.move(at.x, at.y); // shows the pointer, so the first frame is a fresh paint
  await pause(2500);
  await showCard('');
  await pause(500);

  // 1. Ask
  const root = 'How should I price'; // cards are found by the start of their title
  await caption('1', 'Ask a question. It becomes a node on the graph.');
  await pause(700);
  await click(ui(page, '#newRoot'));
  await typeInto(quickInput(), 'How should I price my notes app?');
  await waitDone(page, root);
  await pause(900);
  await closePanel();

  // 2. Diverge
  await caption('2', 'Fork it to explore different directions. Branches run in parallel.');
  await fork(root, 'Freemium angle');
  await fork(root, 'Usage-based angle');
  await fork(root, 'One-time purchase');
  for (const t of ['Freemium angle', 'Usage-based angle', 'One-time purchase']) await waitDone(page, t);
  await pause(600);
  await click(ui(page, '#zFit'));
  await pause(900);

  // 3. Converge
  await caption('3', 'Merge the branches to combine what each one learned.');
  await expect(ui(page, '.toast')).toHaveCount(0, { timeout: 8000 }); // "finished" notices cover the top card
  await pause(300);
  // Select from right to left: the side panel opens on the right when the first card is selected.
  await click(card(page, 'One-time purchase').locator('.node-head'), { dx: 0.35 });
  await pause(250);
  await click(card(page, 'Usage-based angle').locator('.node-head'), { dx: 0.35, shift: true });
  await pause(250);
  await click(card(page, 'Freemium angle').locator('.node-head'), { dx: 0.35, shift: true });
  await pause(500);
  await click(ui(page, '[data-sb=merge]'));
  await expect(ui(page, '#mergeModal')).toBeVisible();
  await pause(900);
  await click(ui(page, '#mGo'));
  const mergeTitle = 'Merge:';
  await waitDone(page, mergeTitle);
  await pause(1300);

  // 4. Rename, status, open as a chat
  await caption('4', 'Rename any node, and open it as a normal Gemini chat.');
  await ui(page, '#insClose').click().catch(() => {});
  const merged = card(page, mergeTitle);
  await pointAt(merged.locator('.title'));
  await merged.locator('.title').dblclick();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Pricing plan', { delay: 45 });
  await page.keyboard.press('Enter');
  await pause(900);
  await pointAt(card(page, 'Pricing plan').locator('.node-head'), { ms: 300 });
  await click(card(page, 'Pricing plan').locator('[data-act=open]'), { ms: 250 });
  await expect(ui(page, '#chatbar')).toBeVisible();
  await pause(2100);

  // Outro
  await caption('', '');
  await showCard(`<h1>Diverge to explore. Converge to decide.</h1>
    <p>Free and open source: github.com/mdarabiassistant/ai_chat_graph_view</p>
    <small>Works on your existing account · Chrome · Edge · Brave · Firefox · Safari</small>`);
  await pause(2800);

  await cdp.send('Page.stopScreencast');
  const end = (await cdp.send('Runtime.evaluate', { expression: 'Date.now()/1000', returnByValue: true })).result.value;
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ frames, end }, null, 1));
  console.log(`Saved ${frames.length} frames, ${(end - frames[0].t).toFixed(1)} s`);
});
