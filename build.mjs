// Builds the extension for each browser from the same source.
//
//   dist/           Chrome, Edge, Brave… (chrome://extensions → Load unpacked). Kept at this path so
//                   an unpacked copy keeps its extension id, and with it the graphs it has stored.
//   dist-firefox/   Firefox 140+ (Manifest V3 with an event-page background script).
//   dist-safari/    Safari web-extension sources; scripts/build-safari.sh wraps them in a macOS app.
//
// Usage: node build.mjs [--target=chrome|firefox|safari|all] [--watch]   (default: chrome)
// The version in package.json is written into every manifest.

import * as esbuild from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const FIREFOX_ID = 'gemini-graph-view@mdarabiassistant.github.io';

const TARGETS = {
  chrome: { outdir: 'dist', esTarget: 'chrome120' },
  firefox: { outdir: 'dist-firefox', esTarget: 'firefox140' },
  safari: { outdir: 'dist-safari', esTarget: 'safari16' },
};

const args = process.argv.slice(2);
const watch = args.includes('--watch');
const targetArg = (args.find(a => a.startsWith('--target=')) || '--target=chrome').split('=')[1];
const names = targetArg === 'all' ? Object.keys(TARGETS) : [targetArg];
for (const n of names) if (!TARGETS[n]) throw new Error(`Unknown target "${n}". Use chrome, firefox, safari or all.`);

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));

/** The Chrome manifest in static/ is the base; the other browsers get small adjustments. */
function manifestFor(name) {
  const m = JSON.parse(readFileSync('static/manifest.json', 'utf8'));
  m.version = version;
  if (name === 'firefox') {
    delete m.minimum_chrome_version;
    // Firefox runs MV3 backgrounds as event pages, not service workers.
    m.background = { scripts: ['background.js'] };
    m.browser_specific_settings = {
      gecko: {
        id: FIREFOX_ID,
        // 140 is the first version (and an ESR) that understands data_collection_permissions,
        // which addons.mozilla.org requires; content scripts in the "MAIN" world need 128.
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: { strict_min_version: '142.0' },
    };
  }
  if (name === 'safari') delete m.minimum_chrome_version;
  return m;
}

function optionsFor(name) {
  const t = TARGETS[name];
  const options = {
    entryPoints: {
      background: 'src/background/service-worker.js',
      content: 'src/content/main.js',
      'page-hook': 'src/content/page-hook.js',
    },
    outdir: t.outdir,
    bundle: true,
    format: 'iife',
    target: t.esTarget,
    loader: { '.css': 'text' },
    legalComments: 'none',
    logLevel: 'info',
  };
  if (name !== 'chrome') {
    // The code uses the promise-based `chrome.*` API. Firefox and Safari provide the same API,
    // promise-based everywhere, as `browser.*`; use it when present.
    options.banner = { js: '(function (chrome) {' };
    options.footer = { js: '})(globalThis.browser ?? globalThis.chrome);' };
  }
  return options;
}

function prepare(name) {
  const { outdir } = TARGETS[name];
  rmSync(outdir, { recursive: true, force: true });
  mkdirSync(outdir, { recursive: true });
  cpSync('static', outdir, { recursive: true });
  writeFileSync(`${outdir}/manifest.json`, JSON.stringify(manifestFor(name), null, 2) + '\n');
}

for (const name of names) {
  prepare(name);
  if (watch) {
    const ctx = await esbuild.context(optionsFor(name));
    await ctx.watch();
  } else {
    await esbuild.build(optionsFor(name));
  }
}
if (watch) console.log(`Watching for changes (${names.join(', ')})…`);
