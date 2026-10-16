/**
 * Dependency-boundary tests, enforced statically against the source on disk.
 *
 * The plan makes two promises that no runtime test can catch:
 *   - `analysis/` is pure domain logic and must not reach for the network, a database, an LLM, or
 *     the current clock. Ambient time or randomness would break determinism, which the whole report
 *     depends on.
 *   - `analysis/` must never import `ai/`. The model consumes `AnalysisResult`; it never produces
 *     it. If this file fails, the architecture has leaked.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ANALYSIS_DIR = fileURLToPath(new URL('../../src/lib/analysis/', import.meta.url));

/** Comments talk about the code, so they are not evidence about it. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

const FILES = readdirSync(ANALYSIS_DIR)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => {
    const source = readFileSync(ANALYSIS_DIR + name, 'utf8');
    return { name, source, code: stripComments(source) };
  });

/** Every `from '...'` specifier in a module. */
function importSpecifiers(source: string): string[] {
  return [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]!);
}

describe('analysis module hygiene', () => {
  it('finds the module under test', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(8);
    expect(FILES.map((file) => file.name)).toContain('index.ts');
  });

  it('imports nothing but its own siblings', () => {
    const offenders: string[] = [];

    for (const file of FILES) {
      for (const specifier of importSpecifiers(file.code)) {
        // Only './name' is acceptable: no packages, no 'ai/', no path aliases, no subdirectories.
        if (!/^\.\/[A-Za-z0-9_-]+$/.test(specifier)) {
          offenders.push(`${file.name}: ${specifier}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('never reaches for a model, a network client, a database or auth', () => {
    const forbidden = [
      'generative-ai',
      'googleapis',
      '@google',
      'openai',
      'next-auth',
      '@prisma',
      '@auth',
      'node:http',
      'node:https',
      'node:net',
      'node:dns',
      'node:child_process',
      'node:fs',
      'ai/',
    ];
    const offenders: string[] = [];

    for (const file of FILES) {
      for (const specifier of importSpecifiers(file.code)) {
        for (const needle of forbidden) {
          if (specifier.includes(needle)) offenders.push(`${file.name}: ${specifier}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });

  it('stays deterministic: no ambient clock, no randomness, no I/O, no DOM', () => {
    const forbidden: Array<[RegExp, string]> = [
      [/Date\.now\(/, 'Date.now()'],
      [/new Date\(\s*\)/, 'new Date() with no argument'],
      [/Math\.random\(/, 'Math.random()'],
      [/\bfetch\s*\(/, 'fetch()'],
      [/process\.env/, 'process.env'],
      [/require\s*\(/, 'require()'],
      [/readFileSync|\bwriteFile/, 'filesystem access'],
      [/\bglobalThis\b/, 'globalThis'],
      [/\bwindow\s*\.|\bdocument\s*\.|\blocalStorage\b|\bsessionStorage\b/, 'browser global'],
    ];
    const offenders: string[] = [];

    for (const file of FILES) {
      for (const [pattern, label] of forbidden) {
        if (pattern.test(file.code)) offenders.push(`${file.name}: ${label}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('uses an explicit clock argument rather than reading one', () => {
    // metrics.ts stamps results from the fetch time the caller supplied.
    const metrics = FILES.find((file) => file.name === 'metrics.ts')!;
    expect(metrics.code).toContain('activity.fetchedAtMs');
    expect(metrics.code).not.toMatch(/Date\.now|new Date\(\s*\)/);
  });

  it('exposes a public entry point that accepts unvalidated input', () => {
    const index = FILES.find((file) => file.name === 'index.ts')!;
    // Anything narrower would let a caller crash on a malformed API response.
    expect(index.code).toMatch(/export function analyze\(input: unknown\)/);
  });

  it('keeps the model boundary one-way: the analysis layer never imports ai/', () => {
    const analysisImportingAi = FILES.filter((file) =>
      importSpecifiers(file.code).some((specifier) => /(^|\/)ai(\/|$)/.test(specifier)),
    );

    expect(analysisImportingAi.map((file) => file.name)).toEqual([]);
  });
});
