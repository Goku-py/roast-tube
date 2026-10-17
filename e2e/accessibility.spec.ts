import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * An automated accessibility floor for the five surfaces a visitor can actually reach.
 *
 * Axe checks the mechanical categories — contrast, accessible names, landmarks, heading order,
 * form labels. It cannot judge whether the roast is funny or the composition is good, so a pass
 * here means "nothing broken", not "well designed".
 *
 * `/report/live` is reachable without an account: its signed-out state is what a browser with no
 * session sees, and it is the only state of that page a test can reach.
 */
const SURFACES = [
  '/',
  '/report/productivity-procrastinator',
  '/report/sparse',
  '/report/empty-library',
  '/report/live',
];

for (const path of SURFACES) {
  test(`no detectable accessibility violations on ${path}`, async ({ page }) => {
    await page.goto(path);

    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    // Report the rule, the offending selector and the measured numbers, so a failure is
    // actionable rather than a diff.
    expect(
      violations.map(
        (violation) =>
          `${violation.id}: ${violation.help} (${violation.nodes.length} node(s)) — ` +
          violation.nodes
            .map((node) => {
              const check = node.any.find((entry) => entry.id === violation.id) ?? node.any[0];
              return `${node.target.join(' ')} ${check?.data ? JSON.stringify(check.data) : ''}`;
            })
            .join(' | '),
      ),
    ).toEqual([]);
  });
}
