/**
 * The Upstash backend is the one production actually runs: serverless instances share no memory,
 * so the REST path has to store, read and cap exactly like the process-local store. A fake fetch
 * speaks the handful of commands the store issues; it also proves no client dependency is needed.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumeRateLimit, createShare, getShare } from '../../src/lib/share/store';
import { analyze } from '../../src/lib/analysis/index';
import { renderTemplateRoast } from '../../src/lib/ai/template';
import { buildReportPayload } from '../../src/lib/report/payload';
import type { DemoLabel, ReportPayload } from '../../src/lib/report/payload';
import { FIXTURES_BY_NAME } from '../fixtures/synthetic';
import type { SyntheticFixture } from '../fixtures/synthetic';

function demoLabel(fixture: SyntheticFixture): DemoLabel {
  return {
    fixture: fixture.name,
    label: fixture.name,
    blurb: 'test blurb',
    provenance: 'synthetic',
    note: fixture.notes,
  };
}

function payloadFor(fixture: SyntheticFixture): ReportPayload {
  const analysis = analyze({ activity: fixture.activity, timeZone: fixture.timeZone });
  return buildReportPayload(analysis, renderTemplateRoast(analysis), demoLabel(fixture));
}

function payloadAt(index: number): ReportPayload {
  const payload = payloadFor(FIXTURES_BY_NAME.sparse);
  return { ...payload, generatedAt: `2025-08-01T00:00:00.${String(index).padStart(3, '0')}Z` };
}

interface FakeRedis {
  data: Map<string, string>;
  order: string[];
}

function installFakeRedis(): FakeRedis {
  const redis: FakeRedis = { data: new Map(), order: [] };

  const fetchMock = vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
    const args = JSON.parse(String(init?.body)) as Array<string | number>;
    const command = String(args[0]);
    const key = String(args[1]);
    let result: unknown = null;

    switch (command) {
      case 'EXISTS':
        result = redis.data.has(key) ? 1 : 0;
        break;
      case 'SET':
        redis.data.set(key, String(args[2]));
        break;
      case 'GET':
        result = redis.data.get(key) ?? null;
        break;
      case 'LPUSH':
        redis.order.unshift(String(args[2]));
        break;
      case 'LLEN':
        result = redis.order.length;
        break;
      case 'RPOP':
        result = redis.order.pop() ?? null;
        break;
      case 'DEL':
        redis.data.delete(key);
        break;
      case 'INCR': {
        const next = Number(redis.data.get(key) ?? '0') + 1;
        redis.data.set(key, String(next));
        result = next;
        break;
      }
      case 'EXPIRE':
        result = redis.data.has(key) ? 1 : 0;
        break;
      default:
        throw new Error(`unexpected Redis command ${command}`);
    }

    return new Response(JSON.stringify({ result }), { status: 200 });
  });

  vi.stubGlobal('fetch', fetchMock);
  return redis;
}

beforeEach(() => {
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://fake.upstash.io');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('the Upstash share store', () => {
  it('writes with a 24h TTL and reads the same card back over REST', async () => {
    const redis = installFakeRedis();
    const payload = payloadFor(FIXTURES_BY_NAME.sparse);

    const shareId = await createShare(payload, 'Pratik', null);
    const share = await getShare(shareId);

    expect(share?.name).toBe('Pratik');
    expect(share?.card).toEqual({ score: payload.score, headline: payload.roast.headline.text, archetype: { id: payload.archetype.id, label: payload.archetype.label } });
    expect(redis.data.has(`roasttube:share:${shareId}`)).toBe(true);

    const [, setCall] = (vi.mocked(fetch).mock.calls as Array<[string, RequestInit]>).find(
      ([, init]) => String(init.body).includes('"SET"'),
    ) ?? [];
    expect(String(setCall?.body)).toContain('"EX",86400]');
    expect((setCall?.headers as Record<string, string>).Authorization).toBe('Bearer test-token');
  });

  it('returns null for an unknown or expired id', async () => {
    installFakeRedis();
    expect(await getShare('0'.repeat(64))).toBeNull();
  });

  it('evicts the oldest entry at the 200 cap', async () => {
    installFakeRedis();
    const ids: string[] = [];
    for (let index = 0; index < 200; index += 1) ids.push(await createShare(payloadAt(index), null, null));

    const newest = await createShare(payloadAt(200), null, null);

    expect(await getShare(ids[0] ?? '')).toBeNull();
    expect(await getShare(ids[1] ?? '')).not.toBeNull();
    expect(await getShare(newest)).not.toBeNull();
  });

  it('degrades to a resolvable id when Redis is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));

    const shareId = await createShare(payloadFor(FIXTURES_BY_NAME.sparse), null, null);

    expect(shareId).toMatch(/^[0-9a-f]{64}$/);
    expect(await getShare(shareId)).toBeNull();
  });
});

describe('the scan rate limit', () => {
  it('shares one window across instances through Redis', async () => {
    installFakeRedis();
    const bucket = `account-${Math.random().toString(16).slice(2)}`;

    expect(await consumeRateLimit(bucket, 2, 600)).toBe(true);
    expect(await consumeRateLimit(bucket, 2, 600)).toBe(true);
    expect(await consumeRateLimit(bucket, 2, 600)).toBe(false);
  });

  it('enforces the limit in-process when Redis is not configured', async () => {
    vi.unstubAllEnvs();
    const bucket = `local-${Math.random().toString(16).slice(2)}`;

    expect(await consumeRateLimit(bucket, 1, 60)).toBe(true);
    expect(await consumeRateLimit(bucket, 1, 60)).toBe(false);
  });

  it('fails open when Redis errors, so scans are never blocked by the limiter', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    expect(await consumeRateLimit(`down-${Math.random().toString(16).slice(2)}`, 1, 60)).toBe(true);
  });
});
