import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end coverage of the primary demo flow.
 *
 * The app under test is the production build (`next start`), not the dev server, so the spec
 * exercises the same output that would ship. Everything here runs against synthetic fixtures and
 * the deterministic template path: no Google account, no YouTube call, and no Gemini key is
 * involved, which is exactly what CI should be able to do unattended.
 *
 * Specs live in `e2e/` and end in `.spec.ts` so vitest (which includes only `tests/**\/*.test.ts`)
 * never picks them up.
 */

const PORT = 3100;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env['CI']),
  retries: process.env['CI'] ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chrome', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // The build is a separate step (`npm run build`), so this only starts the server.
    command: `npm run start -- --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: !process.env['CI'],
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
