// Builds every browser target and writes ready-to-install archives to release/:
//   ai-chat-graph-chrome-v<version>.zip        unzip, then chrome://extensions → Load unpacked
//   ai-chat-graph-firefox-v<version>.zip       unsigned Firefox build (the release workflow signs it)
//   ai-chat-graph-safari-macos-v<version>.zip  macOS app; built only on macOS with Xcode
// Usage: node scripts/package.mjs [--skip-safari]

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', ...opts });
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const skipSafari = process.argv.includes('--skip-safari') || process.platform !== 'darwin';

rmSync('release', { recursive: true, force: true });
mkdirSync('release');
run('node', ['build.mjs', '--target=all']);

/** Zip a build folder's contents (manifest.json at the archive root), without Chrome's _metadata. */
function zipDir(dir, name) {
  const out = resolve('release', name);
  run('zip', ['-r', '-X', '-q', out, '.', '-x', '_metadata/*', '-x', '.DS_Store'], { cwd: dir });
  console.log('Packaged', `release/${name}`);
}

zipDir('dist', `ai-chat-graph-chrome-v${version}.zip`);
zipDir('dist-firefox', `ai-chat-graph-firefox-v${version}.zip`);
if (skipSafari) console.log('Skipped Safari (needs macOS with Xcode).');
else run('bash', ['scripts/build-safari.sh']);
