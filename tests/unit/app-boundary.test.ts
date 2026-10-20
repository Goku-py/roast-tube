/**
 * Static boundary checks for the application layer.
 *
 * These are source greps, not runtime enforcement: they exist to catch the mistake of importing a
 * server-only module into a component or of reaching for the environment from the browser side. The
 * build and the client-bundle inspection are the real proof; this is the guard that runs on every
 * commit and names the offending file.
 *
 * Comments are stripped before scanning, because this codebase documents what it refuses to do.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');

interface SourceFile {
  /** Path relative to the repo root, with forward slashes. */
  readonly path: string;
  /** Full source text, comments intact. */
  readonly source: string;
  /** Source with block and line comments removed. */
  readonly code: string;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}

function walk(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (/\.tsx?$/.test(entry)) found.push(full);
  }
  return found;
}

function readAll(...directories: string[]): SourceFile[] {
  return directories
    .flatMap((directory) => walk(join(ROOT, directory)))
    .map((full) => {
      const source = readFileSync(full, 'utf8');
      return { path: relative(ROOT, full).split(sep).join('/'), source, code: stripComments(source) };
    });
}

function find(files: readonly SourceFile[], path: string): SourceFile {
  const match = files.find((file) => file.path === path);
  if (match === undefined) throw new Error(`expected ${path} to exist`);
  return match;
}

interface ImportStatement {
  readonly typeOnly: boolean;
  readonly specifier: string;
}

function importsOf(file: SourceFile): ImportStatement[] {
  const statements: ImportStatement[] = [];
  const named = /import\s+(?:(\w+)\s*,\s*)?(type\s+)?([^;]*?)\s*from\s*['"]([^'"]+)['"]/g;
  for (const match of file.code.matchAll(named)) {
    const clause = match[3] ?? '';
    statements.push({
      // `import type { X }` or `import { type X }` — either form keeps the module out of the graph.
      typeOnly: (match[2] ?? '').length > 0 || /^\s*type\s*\{/.test(clause),
      specifier: match[4] ?? '',
    });
  }
  // Side-effect imports (`import './globals.css'`), re-exports and dynamic imports all pull the
  // module into the graph, so they are runtime by definition. Note the pattern is `import` directly
  // followed by a quote: a `from '...'` alternative here would also match the tail of every named
  // import above and report type-only imports as runtime ones.
  for (const match of file.code.matchAll(/import\s+['"]([^'"]+)['"]/g)) {
    statements.push({ typeOnly: false, specifier: match[1] ?? '' });
  }
  for (const match of file.code.matchAll(/export\s+[^;]*?\sfrom\s*['"]([^'"]+)['"]/g)) {
    statements.push({ typeOnly: false, specifier: match[1] ?? '' });
  }
  for (const match of file.code.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    statements.push({ typeOnly: false, specifier: match[1] ?? '' });
  }
  return statements;
}

const APP_AND_COMPONENTS = readAll('app', 'components');
const SRC = readAll('src');
const PRODUCTION = [...SRC, ...APP_AND_COMPONENTS];

const CLIENT_FILE = 'components/live-roast.tsx';
const NEWSLETTER_FILE = 'components/newsletter-section.tsx';
const SHARE_MODAL_FILE = 'components/share-modal.tsx';
const CLIENT_FILES = [CLIENT_FILE, NEWSLETTER_FILE, SHARE_MODAL_FILE];
const ROUTE_FILE = 'app/api/analyze/library/route.ts';

describe('the application layer is laid out as expected', () => {
  it('keeps every page, route and component in the expected place', () => {
    expect(APP_AND_COMPONENTS.map((file) => file.path).sort()).toEqual([
      'app/api/analyze/library/route.ts',
      'app/api/auth/google/callback/route.ts',
      'app/api/auth/google/route.ts',
      'app/api/auth/signout/route.ts',
      'app/api/og/share/route.tsx',
      'app/api/share/route.ts',
      'app/layout.tsx',
      'app/not-found.tsx',
      'app/opengraph-image.tsx',
      'app/page.tsx',
      'app/privacy/page.tsx',
      'app/report/live/loading.tsx',
      'app/report/live/page.tsx',
      'app/robots.ts',
      'app/scan/page.tsx',
      'app/share/[shareId]/page.tsx',
      'app/site.ts',
      'app/sitemap.ts',
      'components/auth-notice.tsx',
      'components/brand-flame.tsx',
      'components/hero-preview.tsx',
      'components/live-roast.tsx',
      'components/newsletter-section.tsx',
      'components/report/evidence-panel.tsx',
      'components/report/report-dashboard.tsx',
      'components/report/score-gauge.tsx',
      'components/report/sources-panel.tsx',
      'components/scan-animation.tsx',
      'components/share-card.tsx',
      'components/share-modal.tsx',
    ]);
  });
});

describe('nothing in the browser graph can read configuration', () => {
  it('never reads process.env outside the AI layer', () => {
    const offenders = APP_AND_COMPONENTS.filter(
      // `app/site.ts` reads BASE_URL and PRIVACY_CONTACT_EMAIL: public presentation config, never a
      // secret, and metadata/robots/sitemap all need it in one place.
      (file) => file.path !== 'app/site.ts' && file.code.includes('process.env'),
    ).map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('uses no public environment variable naming anywhere in src, app or components', () => {
    const offenders = PRODUCTION.filter((file) =>
      /NEXT_PUBLIC_|VITE_|PUBLIC_[A-Z]/.test(file.code),
    ).map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('never touches the api key by name in the browser layer', () => {
    const offenders = APP_AND_COMPONENTS.filter((file) => /apiKey|API_KEY/.test(file.code)).map(
      (file) => file.path,
    );
    expect(offenders).toEqual([]);
  });
});

describe('rendering stays escaped', () => {
  it('renders no raw HTML anywhere in the browser graph', () => {
    const offenders = APP_AND_COMPONENTS.filter((file) =>
      /dangerouslySetInnerHTML|\.innerHTML\s*=|outerHTML/.test(file.code),
    ).map((file) => file.path);
    // Everything renders through React's escaping. The old pre-paint theme script is gone with
    // the dark theme; if raw HTML is ever needed again, this test must be re-narrowed on purpose.
    expect(offenders).toEqual([]);
  });

  it('leaves the documented mention of innerHTML in a comment while the check ignores comments', () => {
    // Guards the guard: the dashboard's own docblock says it never uses innerHTML, so a scan that
    // did not strip comments would fail on prose rather than on code.
    const dashboard = find(APP_AND_COMPONENTS, 'components/report/report-dashboard.tsx');
    expect(dashboard.source).toContain('innerHTML');
    expect(dashboard.code).not.toContain('innerHTML');
  });
});

describe('only the interactive islands are client components', () => {
  it('marks the scan, the updates form and the share modal as client-side, and nothing under src', () => {
    const withDirective = PRODUCTION.filter((file) => /['"]use client['"]/.test(file.code)).map(
      (file) => file.path,
    );
    expect(withDirective.sort()).toEqual([...CLIENT_FILES]);
  });

  it('keeps the server-only pipeline out of every client component', () => {
    const forbidden = CLIENT_FILES.flatMap((path) => {
      const client = find(APP_AND_COMPONENTS, path);
      return importsOf(client)
        .filter(
          (statement) =>
            statement.specifier.includes('@google/genai') ||
            statement.specifier.includes('ai/gemini') ||
            statement.specifier.includes('lib/report/library') ||
            statement.specifier.includes('lib/ai/'),
        )
        .map((statement) => `${path} -> ${statement.specifier}`);
    });
    expect(forbidden).toEqual([]);
  });
});

describe('the Gemini SDK stays on the server', () => {
  it('has no SDK import anywhere in app or components', () => {
    const offenders = APP_AND_COMPONENTS.flatMap((file) =>
      importsOf(file)
        .filter((statement) => statement.specifier.includes('@google/genai'))
        .map((statement) => `${file.path} -> ${statement.specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('has no import of the Gemini client module anywhere in app or components', () => {
    const offenders = APP_AND_COMPONENTS.flatMap((file) =>
      importsOf(file)
        .filter((statement) => /gemini/i.test(statement.specifier))
        .map((statement) => `${file.path} -> ${statement.specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('pins the analyse route to the node runtime so the key is never read on an edge runtime', () => {
    const route = find(APP_AND_COMPONENTS, ROUTE_FILE);
    expect(route.code).toMatch(/export const runtime = 'nodejs'/);
  });
});

describe('the payload type crosses the boundary without its graph', () => {
  it('imports the payload type only, never for its runtime values', () => {
    const offenders = APP_AND_COMPONENTS.flatMap((file) =>
      importsOf(file)
        .filter((statement) => statement.specifier.includes('report/payload'))
        .filter((statement) => !statement.typeOnly)
        // The share route is the one deliberate exception: it validates an incoming payload body
        // against the strict schema at runtime. Everything else stays type-only.
        .filter((statement) => file.path !== 'app/api/share/route.ts')
        .map((statement) => `${file.path} -> ${statement.specifier}`),
    );
    expect(offenders).toEqual([]);
  });

  it('does not reach into the AI internals for types when a published type will do', () => {
    const offenders = APP_AND_COMPONENTS.flatMap((file) =>
      importsOf(file)
        .filter((statement) => statement.specifier.includes('lib/ai/'))
        .map((statement) => `${file.path} -> ${statement.specifier}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe('sign-out is a state change, not a link', () => {
  it('posts to /api/auth/signout instead of navigating to it with GET', () => {
    // GET on that route is a 405 by design. A plain anchor here shipped once and broke the button.
    const landing = find(APP_AND_COMPONENTS, 'app/page.tsx');
    expect(landing.source).toContain('<form action="/api/auth/signout" method="post"');
    expect(landing.source).not.toMatch(/href="\/api\/auth\/signout"/);
  });
});
