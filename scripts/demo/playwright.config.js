// Records the README demo (see record.spec.js). Run with `npm run demo`.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  timeout: 180000,
  expect: { timeout: 20000 },
  workers: 1,
  reporter: [['list']],
  outputDir: '../../test-results/demo',
});
