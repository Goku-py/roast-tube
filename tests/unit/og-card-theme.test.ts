/**
 * Contract test: the OG share-card colour constants must mirror the light-theme
 * `--color-*` tokens in `app/globals.css`. `next/og` cannot read CSS variables,
 * so the hexes are duplicated in `src/lib/share/card-theme.ts` — this test fails
 * loudly when the two drift apart.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  OG_CARD_EMBER_INK,
  OG_CARD_INK,
  OG_CARD_MUTED,
  OG_CARD_PAPER,
  OG_CARD_RULE,
  OG_CARD_TILE,
  OG_CARD_TINT,
  OG_CARD_TINT_2,
  OG_CARD_VERMILION,
} from '@/lib/share/card-theme';

const constants: Record<string, string> = {
  OG_CARD_PAPER: OG_CARD_PAPER,
  OG_CARD_TILE: OG_CARD_TILE,
  OG_CARD_INK: OG_CARD_INK,
  OG_CARD_MUTED: OG_CARD_MUTED,
  OG_CARD_RULE: OG_CARD_RULE,
  OG_CARD_VERMILION: OG_CARD_VERMILION,
  OG_CARD_TINT: OG_CARD_TINT,
  OG_CARD_TINT_2: OG_CARD_TINT_2,
  OG_CARD_EMBER_INK: OG_CARD_EMBER_INK,
};

const TOKENS = [
  ['OG_CARD_PAPER', '--color-paper'],
  ['OG_CARD_TILE', '--color-tile'],
  ['OG_CARD_INK', '--color-ink'],
  ['OG_CARD_MUTED', '--color-muted'],
  ['OG_CARD_RULE', '--color-rule'],
  ['OG_CARD_VERMILION', '--color-vermilion'],
  ['OG_CARD_TINT', '--color-tint'],
  ['OG_CARD_TINT_2', '--color-tint-2'],
  ['OG_CARD_EMBER_INK', '--color-ember-ink'],
] as const;

test('OG card theme constants mirror the light-theme tokens in app/globals.css', () => {
  const css = readFileSync(join(process.cwd(), 'app', 'globals.css'), 'utf8');
  for (const [constant, token] of TOKENS) {
    const match = css.match(new RegExp(`${token}:\\s*(#[0-9a-fA-F]{6})`));
    expect(match, `token ${token} should exist in the light @theme block`).not.toBeNull();
    const hex = match?.[1];
    if (!hex) throw new Error(`token ${token} matched but had no hex value`);
    expect(constants[constant]).toBe(hex);
  }
});
