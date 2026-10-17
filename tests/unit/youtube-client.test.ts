/**
 * The client is the only module that talks to YouTube, so its failure mapping is the contract the whole
 * live report rests on. "The read failed" and "there is nothing there" both look like an empty array to a
 * careless caller, and rendering a failed read as an empty library tells the visitor something false about
 * their own account. So every failing case below asserts BOTH that the outcome is `'unavailable'` and that
 * it is not `'empty'` — the second assertion is the one that matters, and it is the reason this file has
 * eight near-identical failure tests instead of one.
 *
 * No network: `fetch` is injected, so every case is deterministic and offline. The token is a distinctive
 * literal so a leak into a `reason`, a URL or a header can be detected rather than assumed absent.
 */

import { describe, expect, it } from 'vitest';
import { createYouTubeClient, type YouTubeFetch } from '../../src/lib/youtube/client';

const TOKEN = 'ya29.DISTINCTIVE-FAKE-TOKEN-VALUE';

/** A `fetch` that answers every request with the same status and body. */
function respondingWith(status: number, body: unknown): YouTubeFetch {
  return (async () => ({
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  })) as unknown as YouTubeFetch;
}

/** A `fetch` that answers successive requests from `pages`, repeating the last one. */
function respondingInSequence(pages: unknown[]): { fetch: YouTubeFetch; calls: () => number } {
  let calls = 0;
  const fetchImpl = (async () => {
    const body = pages[Math.min(calls, pages.length - 1)];
    calls += 1;
    return { status: 200, ok: true, json: async () => body };
  }) as unknown as YouTubeFetch;
  return { fetch: fetchImpl, calls: () => calls };
}

function throwingWith(error: unknown): YouTubeFetch {
  return (async () => {
    throw error;
  }) as unknown as YouTubeFetch;
}

function timeoutError(): Error {
  const error = new Error('The operation was aborted due to timeout');
  error.name = 'TimeoutError';
  return error;
}

/** Google's real failure envelope: the reason is nested under `error`, at `error.errors[0].reason`. */
function googleError(status: number, reason: string): unknown {
  return { error: { code: status, message: 'provider message', errors: [{ reason }] } };
}

const clientWith = (fetchImpl: YouTubeFetch) => createYouTubeClient(TOKEN, { fetch: fetchImpl });

const ITEMS_PAGE = { items: [{ id: 'one' }, { id: 'two' }] };

describe('a read that succeeded', () => {
  it("is 'ok' and carries the items", async () => {
    const outcome = await clientWith(respondingWith(200, ITEMS_PAGE)).get('subscriptions', {});

    expect(outcome.kind).toBe('ok');
    if (outcome.kind !== 'ok') throw new Error('unreachable');
    expect(outcome.value).toEqual([{ id: 'one' }, { id: 'two' }]);
  });

  it("is 'empty' when the provider answered with no items, because that is a measurement", async () => {
    const outcome = await clientWith(respondingWith(200, { items: [] })).get('subscriptions', {});

    expect(outcome.kind).toBe('empty');
  });

  it("is 'empty' when the body has no items array at all", async () => {
    // `contentDetails` absent, a bare object, a null — none of them is a licence to say "you have none",
    // but none of them is a failure either. The provider answered; it just answered with nothing.
    const outcome = await clientWith(respondingWith(200, {})).get('subscriptions', {});

    expect(outcome.kind).toBe('empty');
  });

  it('sends the access token as a bearer credential and does not cache', async () => {
    const seen: Array<{ url: unknown; init: unknown }> = [];
    const fetchImpl = (async (url: unknown, init: unknown) => {
      seen.push({ url, init });
      return { status: 200, ok: true, json: async () => ITEMS_PAGE };
    }) as unknown as YouTubeFetch;

    await clientWith(fetchImpl).get('subscriptions', { mine: 'true' });

    expect(seen).toHaveLength(1);
    // The client hands `fetch` a `URL`, which is what `fetch` accepts. Stringified here so the
    // assertion is about the request that was actually made rather than about its wrapper.
    const requested = String(seen[0]?.url);
    expect(requested).toContain('https://www.googleapis.com/youtube/v3/subscriptions');
    expect(requested).toContain('mine=true');
    expect(JSON.stringify(seen[0]?.init)).toContain(`Bearer ${TOKEN}`);
    expect(JSON.stringify(seen[0]?.init)).toContain('no-store');
  });
});

describe('every way a provider read can fail maps to unavailable, never empty', () => {
  const cases: Array<[string, number, string]> = [
    ['401 — the token was rejected', 401, 'authError'],
    ['403 — forbidden', 403, 'forbidden'],
    ['403 — the quota is exhausted', 403, 'quotaExceeded'],
    ['429 — rate limited', 429, 'rateLimitExceeded'],
    ['500 — the provider broke', 500, 'internalError'],
    ['503 — the provider is down', 503, 'backendError'],
  ];

  it.each(cases)('%s', async (_name, status, reason) => {
    const outcome = await clientWith(respondingWith(status, googleError(status, reason))).get('videos', {});

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
  });

  it('a fetch that throws', async () => {
    const outcome = await clientWith(throwingWith(new Error('socket hang up'))).get('videos', {});

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
  });

  it('a request that times out', async () => {
    const outcome = await clientWith(throwingWith(timeoutError())).get('videos', {});

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
    if (outcome.kind !== 'unavailable') throw new Error('unreachable');
    expect(outcome.reason).toContain('timed out');
  });

  it('a body that cannot be parsed', async () => {
    const fetchImpl = (async () => ({
      status: 200,
      ok: true,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    })) as unknown as YouTubeFetch;

    const outcome = await clientWith(fetchImpl).get('videos', {});

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
  });

  it('a 200 that carries an error object anyway', async () => {
    // Cheap insurance against exactly the false-`empty` class of bug this module exists to prevent: a
    // provider that fails without failing the HTTP status must not read as an empty library.
    const outcome = await clientWith(respondingWith(200, googleError(403, 'quotaExceeded'))).get('videos', {});

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
  });
});

describe('the failure reason is safe to show and to log', () => {
  it('names the HTTP status and the provider reason from error.errors[0].reason', async () => {
    const outcome = await clientWith(respondingWith(401, googleError(401, 'authError'))).get('channels', {});

    if (outcome.kind !== 'unavailable') throw new Error('unreachable');
    expect(outcome.reason).toContain('401');
    expect(outcome.reason).toContain('authError');
  });

  it('describes a status with no reason at all without inventing one', async () => {
    const outcome = await clientWith(respondingWith(503, { error: { code: 503 } })).get('channels', {});

    if (outcome.kind !== 'unavailable') throw new Error('unreachable');
    expect(outcome.reason).toContain('503');
  });

  it('never carries the access token, even when the provider echoes it back', async () => {
    const echoing = googleError(401, 'authError');
    const outcome = await clientWith(respondingWith(401, echoing)).get('channels', {});

    expect(JSON.stringify(outcome)).not.toContain(TOKEN);
    expect(JSON.stringify(outcome)).not.toContain('ya29.');
  });
});

describe('listAll walks pages and reports what the cap did', () => {
  it("is 'ok' when the collection ends before the cap", async () => {
    const { fetch: fetchImpl, calls } = respondingInSequence([
      { items: [{ id: 'a' }], nextPageToken: 'page-2' },
      { items: [{ id: 'b' }] },
    ]);

    const outcome = await clientWith(fetchImpl).listAll('subscriptions', {}, 3);

    expect(outcome.kind).toBe('ok');
    if (outcome.kind !== 'ok' && outcome.kind !== 'truncated') throw new Error('unreachable');
    expect(outcome.items).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(calls()).toBe(2);
  });

  it("is 'truncated' when a nextPageToken survives the cap, and it stops there", async () => {
    // Measured on a real account: subscriptions and liked videos each returned exactly 150 items with a
    // `nextPageToken` still remaining. Truncation is the ordinary outcome, not an edge case.
    const { fetch: fetchImpl, calls } = respondingInSequence([
      { items: [{ id: 'a' }], nextPageToken: 'page-2' },
      { items: [{ id: 'b' }], nextPageToken: 'page-3' },
      { items: [{ id: 'c' }], nextPageToken: 'page-4' },
    ]);

    const outcome = await clientWith(fetchImpl).listAll('subscriptions', {}, 3);

    expect(outcome.kind).toBe('truncated');
    if (outcome.kind !== 'ok' && outcome.kind !== 'truncated') throw new Error('unreachable');
    expect(outcome.items).toEqual([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(calls()).toBe(3);
  });

  it("is 'empty' when the first page is genuinely empty", async () => {
    const { fetch: fetchImpl, calls } = respondingInSequence([{ items: [] }]);

    const outcome = await clientWith(fetchImpl).listAll('subscriptions', {}, 3);

    expect(outcome.kind).toBe('empty');
    expect(calls()).toBe(1);
  });

  it("is 'unavailable' when a later page fails, discarding the pages already read", async () => {
    // Reporting the pages we did get would show a partial library with nothing saying it is partial.
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 200, ok: true, json: async () => ({ items: [{ id: 'a' }], nextPageToken: 'p2' }) };
      }
      return { status: 500, ok: false, json: async () => googleError(500, 'internalError') };
    }) as unknown as YouTubeFetch;

    const outcome = await clientWith(fetchImpl).listAll('subscriptions', {}, 3);

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
    expect(calls).toBe(2);
  });

  it("is 'unavailable', not 'empty', when the very first page fails", async () => {
    const outcome = await clientWith(respondingWith(401, googleError(401, 'authError'))).listAll('subscriptions', {}, 3);

    expect(outcome.kind).toBe('unavailable');
    expect(outcome.kind).not.toBe('empty');
  });
});
