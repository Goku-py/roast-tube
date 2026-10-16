/**
 * The analysis endpoint: input validation, status codes, and the shape of what crosses the wire.
 *
 * The route is called as a plain function with a real `Request`, so these are true request/response
 * assertions rather than mocks. The endpoint takes only a fixture key by design — it never accepts
 * raw records — and every rejection is checked, because a permissive variant of this route would let
 * a caller feed arbitrary data into the pipeline.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST } from '../../app/api/analyze/route';
import type { ReportPayload } from '../../src/lib/report/payload';

const KEY = 'GEMINI_API_KEY';
let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env[KEY];
  delete process.env[KEY];
});

afterEach(() => {
  if (savedKey === undefined) delete process.env[KEY];
  else process.env[KEY] = savedKey;
});

const BASE = 'http://localhost/api/analyze';

function post(body: string, contentType = 'application/json'): Promise<Response> {
  return POST(
    new Request(BASE, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    }),
  );
}

describe('POST /api/analyze', () => {
  it('returns a labelled synthetic report for a known fixture', async () => {
    const response = await post(JSON.stringify({ fixture: 'productivity-procrastinator' }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');

    const payload = (await response.json()) as ReportPayload;
    expect(payload.demo.fixture).toBe('productivity-procrastinator');
    expect(payload.demo.provenance).toBe('synthetic');
    expect(payload.counts.total).toBeGreaterThan(0);
    expect(payload.roast.source).toBe('template');
    expect(payload.archetype.label.length).toBeGreaterThan(0);
  });

  it('serves the empty library without pretending it has data', async () => {
    const response = await post(JSON.stringify({ fixture: 'empty-library' }));

    expect(response.status).toBe(200);
    const payload = (await response.json()) as ReportPayload;
    expect(payload.counts.total).toBe(0);
    expect(payload.archetype.id).toBe('insufficient-data');
    expect(payload.confidence).toBe('low');
  });

  it('rejects a body that is not JSON', async () => {
    const response = await post('not json at all');

    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('invalid-body');
    expect(body.error.message.length).toBeGreaterThan(0);
  });

  it('rejects a valid JSON body that is not the expected shape', async () => {
    for (const body of ['{}', '{"fixture":42}', '{"fixture":""}', '{"fixture":"sparse","extra":1}', '[]', 'null']) {
      const response = await post(body);
      expect(response.status, body).toBe(400);
      const payload = (await response.json()) as { error: { code: string } };
      expect(payload.error.code, body).toBe('invalid-input');
    }
  });

  it('does not accept raw records, only a fixture key', async () => {
    const response = await post(
      JSON.stringify({
        fixture: 'sparse',
        activity: { likedVideos: [{ videoId: 'injected', title: 'injected' }] },
      }),
    );

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe('invalid-input');
  });

  it('refuses an unknown fixture and names the ones it has', async () => {
    const response = await post(JSON.stringify({ fixture: 'my-real-library' }));

    expect(response.status).toBe(404);
    const payload = (await response.json()) as { error: { code: string; message: string } };
    expect(payload.error.code).toBe('unknown-fixture');
    expect(payload.error.message).toContain('productivity-procrastinator');
  });

  it('rejects an oversized fixture key rather than processing it', async () => {
    const response = await post(JSON.stringify({ fixture: 'x'.repeat(200) }));

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: { code: string } };
    expect(payload.error.code).toBe('invalid-input');
  });

  it('never returns a server-stack error shape to the caller', async () => {
    const response = await post(JSON.stringify({ fixture: 'my-real-library' }));
    const payload = (await response.json()) as Record<string, unknown>;

    expect(Object.keys(payload)).toEqual(['error']);
    expect(JSON.stringify(payload)).not.toContain('at ');
    expect(JSON.stringify(payload)).not.toContain('stack');
  });
});
