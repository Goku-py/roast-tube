/**
 * Static boundary checks. These read the source from disk rather than importing it, because the
 * rules being enforced are about what the files *contain* — which modules may be imported from where,
 * and where a credential may be read.
 *
 * Two boundaries are load-bearing:
 *  - analysis/ must never import ai/, so the deterministic engine cannot depend on the model layer.
 *  - the Gemini client must never reach client-side code, and its key must be read in exactly one
 *    place that nothing else in the app imports directly.
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const ANALYSIS_DIR = join(SRC, 'lib', 'analysis');
const AI_DIR = join(SRC, 'lib', 'ai');

interface SourceFile {
  readonly name: string;
  readonly path: string;
  readonly source: string;
  /** Comments and string literals are still present; callers strip what they need. */
  readonly code: string;
}

function readDir(dir: string): SourceFile[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => {
      const path = join(dir, name);
      const source = readFileSync(path, 'utf8');
      return { name, path, source, code: stripComments(source) };
    });
}

/** Removes comments so prose about a forbidden pattern does not count as the pattern. */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
}

function importSpecifiers(file: SourceFile): string[] {
  const specifiers: string[] = [];
  const patterns = [/from\s+'([^']+)'/g, /import\s*\(\s*'([^']+)'\s*\)/g, /require\(\s*'([^']+)'\s*\)/g];
  for (const pattern of patterns) {
    for (const match of file.source.matchAll(pattern)) {
      if (match[1] !== undefined) specifiers.push(match[1]);
    }
  }
  return specifiers;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walk(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

const analysisFiles = readDir(ANALYSIS_DIR);
const aiFiles = readDir(AI_DIR);

describe('the analysis layer stays independent of the model layer', () => {
  it('finds the analysis modules to check', () => {
    expect(analysisFiles.length).toBe(10);
  });

  it('has no analysis file importing anything from ai/', () => {
    for (const file of analysisFiles) {
      for (const specifier of importSpecifiers(file)) {
        expect(specifier, `${file.name} imports ${specifier}`).not.toMatch(/(^|\/)ai(\/|$)/);
      }
    }
  });

  it('has no analysis file mentioning the Gemini client or its key', () => {
    for (const file of analysisFiles) {
      expect(file.source, file.name).not.toMatch(/@google\/genai/);
      expect(file.source, file.name).not.toMatch(/GEMINI_API_KEY/);
    }
  });
});

describe('the ai layer imports only what it is allowed to', () => {
  const ALLOWED_PACKAGES = ['zod', '@google/genai'];

  it('finds the ai modules to check', () => {
    expect(aiFiles.map((file) => file.name).sort()).toEqual([
      'gemini.ts',
      'generate.ts',
      'prompt.ts',
      'roast-schema.ts',
      'template.ts',
    ]);
  });

  it('imports only the analysis layer, its own siblings, the two allowed packages, or node builtins', () => {
    for (const file of aiFiles) {
      for (const specifier of importSpecifiers(file)) {
        const allowed =
          specifier.startsWith('./') ||
          specifier.startsWith('../analysis/') ||
          ALLOWED_PACKAGES.includes(specifier) ||
          specifier.startsWith('node:');
        expect(allowed, `${file.name} imports ${specifier}`).toBe(true);
      }
    }
  });

  it('does not reach into the raw-data side of the analysis layer', () => {
    // `AnalysisResult` and config constants are fine; sanitation and metric internals are not.
    for (const file of aiFiles) {
      expect(file.source, file.name).not.toMatch(/from '.*analysis\/(sanitize|metrics|util|keywords)'/);
    }
  });

  it('takes an AnalysisResult rather than raw records', () => {
    const generate = aiFiles.find((file) => file.name === 'generate.ts')?.source ?? '';
    expect(generate).toMatch(/generateRoast\(\s*\n?\s*analysis: AnalysisResult/);
    for (const file of aiFiles) {
      expect(file.source, file.name).not.toMatch(/\bRaw(Activity|LikedVideo|Subscription|Playlist)\b/);
    }
  });

  it('makes no network calls of its own', () => {
    for (const file of aiFiles) {
      expect(file.code, file.name).not.toMatch(/\bfetch\s*\(/);
      expect(file.code, file.name).not.toMatch(/XMLHttpRequest|node:https?['"]/);
    }
  });
});

describe('the Gemini key is read in exactly one place', () => {
  it('reads process.env only in the client module, the auth config and the share store', () => {
    // Three readers by design, and no fourth: `lib/ai/gemini.ts` owns GEMINI_API_KEY,
    // `lib/auth/config.ts` is the only module that may see the OAuth credentials, AUTH_SECRET or
    // NODE_ENV, and `lib/share/store.ts` reads the Upstash REST credentials. Every other file under
    // src/ — including lib/auth/session.ts, lib/auth/oauth.ts and lib/share/* — takes configuration
    // as an argument.
    const offenders = walk(SRC)
      .filter((path) => /process\.env/.test(stripComments(readFileSync(path, 'utf8'))))
      .map((path) => path.slice(SRC.length + 1).replace(/\\/g, '/'))
      .sort();

    expect(offenders).toEqual(['lib/ai/gemini.ts', 'lib/auth/config.ts', 'lib/share/store.ts']);
  });

  it('names the key environment variable in that one module', () => {
    const gemini = aiFiles.find((file) => file.name === 'gemini.ts')?.source ?? '';
    expect(gemini).toContain("GEMINI_API_KEY_ENV = 'GEMINI_API_KEY'");
  });

  it('is imported by the orchestrator only, so no other module can construct it', () => {
    const importers = aiFiles
      .filter((file) => importSpecifiers(file).includes('./gemini'))
      .map((file) => file.name);
    expect(importers).toEqual(['generate.ts']);
  });

  it('keeps the client out of any module marked as client-side', () => {
    for (const path of walk(SRC)) {
      const source = readFileSync(path, 'utf8');
      expect(source, path).not.toContain("'use client'");
      expect(source, path).not.toContain('"use client"');
    }
  });

  it('exposes no public-prefixed environment variable anywhere in src', () => {
    for (const path of walk(SRC)) {
      const source = readFileSync(path, 'utf8');
      expect(source, path).not.toMatch(/NEXT_PUBLIC_|VITE_|PUBLIC_[A-Z]/);
    }
  });

  it('refuses to build a client outside a server runtime', () => {
    const gemini = aiFiles.find((file) => file.name === 'gemini.ts')?.source ?? '';
    expect(gemini).toContain('assertServerRuntime');
    expect(gemini).toMatch(/globalThis as/);
  });

  it('never logs, so the key cannot reach a log line', () => {
    for (const file of aiFiles) {
      expect(file.code, file.name).not.toMatch(/console\./);
    }
  });

  it('never puts the key on a report', () => {
    const schema = aiFiles.find((file) => file.name === 'roast-schema.ts')?.source ?? '';
    expect(schema).not.toMatch(/apiKey/i);
  });
});
