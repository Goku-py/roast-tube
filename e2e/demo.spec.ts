import { expect, test } from '@playwright/test';

/**
 * The primary demo flow, end to end, against the production build.
 *
 * These assertions are deliberately about what the visitor can see and what the app promises: that
 * the sample data is labelled synthetic, that a report arrives with a score, an archetype and
 * citations, and that the limits of the data are stated rather than glossed over. No credentials are
 * involved anywhere in this file.
 */

const SAMPLE = 'The Ranked-Game Menace';

test.describe('landing page', () => {
  test('states what it does and that the data is synthetic', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1 })).toContainText('on file');
    await expect(page.getByText('Synthetic data only')).toBeVisible();
    await expect(page.getByText('No account needed')).toBeVisible();
    await expect(page.getByText('Pick a sample library')).toBeVisible();
  });

  test('does not reach for a Google account or a YouTube endpoint', async ({ page }) => {
    const offsite: string[] = [];
    page.on('request', (request) => {
      const url = request.url();
      if (!url.startsWith('http://127.0.0.1') && !url.startsWith('data:')) offsite.push(url);
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Roast my YouTube' }).click();

    // Wait for the generated report, not the hero heading. The demo action appends the dashboard to
    // the same document, so once it renders there are two level-1 headings and a heading locator
    // would hit a strict-mode violation. Waiting here also makes the offsite assertion cover the
    // request the click triggered, instead of racing it.
    await expect(page.getByText('Demo · synthetic data')).toBeVisible({ timeout: 30_000 });

    // Fonts are served by Next from the app itself, so nothing should leave the origin.
    expect(offsite).toEqual([]);
  });
});

test.describe('demo action', () => {
  test('produces a full report for the selected library', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/');
    await page.getByRole('radio', { name: SAMPLE }).check();
    await page.getByRole('button', { name: 'Roast my YouTube' }).click();

    // The report arrives in the same viewport, so the demo never navigates away.
    await expect(page.getByText('Demo · synthetic data')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(`Case file · ranked-menace`)).toBeVisible();
    await expect(page.getByText('01 — Brain-rot score')).toBeVisible();
    await expect(page.getByText('/100')).toBeVisible();
    await expect(page.getByText('02 — Archetype')).toBeVisible();
    await expect(page.getByText('03 — The roast')).toBeVisible();

    // Citations are the point of the product: at least one evidence id must be on screen.
    await expect(page.getByText('[counts]')).toBeVisible();

    // And the limits are stated rather than buried. The landing page carries a similar promise, so
    // this targets the sentence only the report's sources panel contains.
    await expect(page.getByText('What this report cannot say')).toBeVisible();
    await expect(page.getByText('This report is built from what you collected')).toBeVisible();
    await expect(page.getByText('05 — Sources and limitations')).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('keeps the report reachable and labelled after switching libraries', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Roast my YouTube' }).click();
    await expect(page.getByText('Case file · productivity-procrastinator')).toBeVisible({
      timeout: 30_000,
    });

    await page.getByRole('radio', { name: 'The Thin Library' }).check();
    await page.getByRole('button', { name: 'Roast my YouTube' }).click();

    await expect(page.getByText('Case file · sparse')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('too few items')).toBeVisible();
    await expect(page.getByText('withheld')).toBeVisible();
  });
});

test.describe('server-rendered reports', () => {
  test('a bookmarked report renders without the demo action being used', async ({ page }) => {
    await page.goto('/report/productivity-procrastinator');

    await expect(page.getByText('Demo · synthetic data')).toBeVisible();
    await expect(page.getByText('tutorial-hoarder')).toBeVisible();
    await expect(page.getByText('49/100')).toBeVisible();
    await expect(page.getByText('What this report cannot say')).toBeVisible();
  });

  test('the empty library says so instead of inventing an opinion', async ({ page }) => {
    await page.goto('/report/empty-library');

    await expect(page.getByText('came back empty')).toBeVisible();
    await expect(page.getByText('nothing to accuse you of')).toBeVisible();
  });

  test('an unknown library is a 404, not a silent default', async ({ page }) => {
    const response = await page.goto('/report/my-real-library');
    expect(response?.status()).toBe(404);
  });
});
