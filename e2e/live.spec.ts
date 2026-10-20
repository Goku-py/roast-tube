import { expect, test } from '@playwright/test';

/**
 * The live-only product, end to end, against the production build.
 *
 * This deployment has Google credentials configured (`.env.local`), but a browser here can never
 * hold a real session, so what is verified is the signed-out product: the page offers the connection
 * the scan needs, the scan cannot run without one, and the browser itself never talks to Google or
 * YouTube — only to this origin. No test in this file fabricates a Google, YouTube or Gemini
 * response, so the signed-in scan path is deliberately left unasserted.
 */

test.describe('landing page', () => {
  test('states what it does, and that a report is live-only', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('opinions');
    await expect(page.getByText('A live report needs your own account.')).toBeVisible();

    // The synthetic surface is gone: no picker, no sample library to open, no sample numbers.
    await expect(page.getByText('Pick a sample library')).toHaveCount(0);
    await expect(page.getByText('Synthetic data only')).toHaveCount(0);
    await expect(page.getByText('Open a sample report')).toHaveCount(0);
  });

  test('asks a signed-out visitor to connect rather than offering a sample library', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await page.goto('/scan');
    await expect(page.getByRole('link', { name: 'Connect with Google to scan' })).toBeVisible();
  });

  test('does not reach for a Google account or a YouTube endpoint', async ({ page }) => {
    const offsite: string[] = [];
    const pageErrors: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith('http://127.0.0.1') && !url.startsWith('data:')) offsite.push(url);
    });
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/');
    // The step the visitor can take without an account is its own page (/scan), and the header
    // and hero CTAs lead there openly. The sign-in link is deliberately not clicked, because
    // following it would leave for Google.
    await expect(page.getByRole('link', { name: 'Roast my YouTube' }).first()).toHaveAttribute('href', '/scan');
    await page.getByRole('link', { name: 'Roast my YouTube' }).first().click();
    await expect(page).toHaveURL(/\/scan/);
    await expect(page.getByRole('heading', { name: 'Your shelf is about to get roasted.' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Connect with Google to scan' })).toBeVisible();
    // The header shows its section links openly — there is no drawer button to open first.
    await expect(page.getByRole('navigation', { name: 'Page sections' }).getByRole('link', { name: 'How it works' })).toBeVisible();

    await page.goto('/report/live');
    await expect(page.getByText('Connect YouTube to read your library')).toBeVisible();

    // Fonts are self-hosted by Next, and reading a library is this server's job, not the browser's.
    expect(offsite).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the scan endpoint', () => {
  test('sends an unconnected visitor back for a connection without touching Google', async ({ page }) => {
    // The client component reads this 307 as "the connection needs renewing"; nothing about it may
    // become a report.
    const response = await page.request.post('/api/analyze/library?timeZone=UTC', { maxRedirects: 0 });

    expect(response.status()).toBe(307);
    expect(response.headers()['location']).toContain('auth=required');
  });
});

test.describe('the live deep link', () => {
  test('asks for a connection instead of rendering an empty report', async ({ page }) => {
    await page.goto('/report/live');

    await expect(page.getByText('Connect YouTube to read your library')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Connect with Google' })).toBeVisible();
  });

  test('an unknown library is a 404, not a silent default', async ({ page }) => {
    const response = await page.goto('/report/my-real-library');
    expect(response?.status()).toBe(404);
  });
});
