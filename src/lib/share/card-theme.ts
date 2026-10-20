/**
 * Light-theme colour tokens for the OG share-card PNG (`app/api/og/share/route.tsx`).
 *
 * These constants must mirror the light-theme `--color-*` values in `app/globals.css`,
 * because CSS variables cannot be imported into next/og code — ImageResponse only sees
 * literal values. `tests/unit/og-card-theme.test.ts` parses globals.css and fails when
 * the two drift apart, so update both sides together.
 */

export const OG_CARD_PAPER = '#fafaf9'; // --color-paper (canvas behind the card)
export const OG_CARD_TILE = '#ffffff'; // --color-tile / --color-white (card fill, button text)
export const OG_CARD_INK = '#1f2937'; // --color-ink (headings, score)
export const OG_CARD_MUTED = '#4b5563'; // --color-muted / --color-ink-2 (kicker, score label)
export const OG_CARD_RULE = '#e4e7ee'; // --color-rule / --color-line (avatar plate)
export const OG_CARD_VERMILION = '#ea580c'; // --color-vermilion (archetype, button)
export const OG_CARD_TINT = '#fff7ed'; // --color-tint (card canvas)
export const OG_CARD_TINT_2 = '#ffedd5'; // --color-tint-2 (band chip)
export const OG_CARD_EMBER_INK = '#7c2d12'; // --color-ember-ink (band chip text)
