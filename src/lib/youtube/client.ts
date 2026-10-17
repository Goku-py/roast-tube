/**
 * The only module that talks to the YouTube Data API.
 *
 * Every call resolves to a `ClientOutcome` and none of them throw. That matters more than it looks:
 * "the read failed" and "there is nothing there" both look like an empty array to a careless caller, and
 * rendering a failed read as an empty library tells the visitor something false about their own account.
 * So a failure is `'unavailable'` and only a real, successful, empty response is `'empty'`.
 *
 * No `process.env` reads. The access token arrives as an argument, so this module can never pick up a
 * credential of its own and every test can drive it with an injected `fetch`.
 */

const API_ROOT = 'https://www.googleapis.com/youtube/v3';
const DEFAULT_TIMEOUT_MS = 10_000;

export type YouTubeFetch = typeof fetch;

/** The one shape every provider call resolves to. Never throws. */
export type ClientOutcome<T> =
  | { kind: 'ok'; value: T }
  | { kind: 'empty' }
  | { kind: 'unavailable'; reason: string }
  | { kind: 'truncated'; value: T };

/** Pages combined, with the cap's effect carried in the kind. */
export type PagedOutcome<T> =
  | { kind: 'ok' | 'truncated'; items: T[] }
  | { kind: 'empty' }
  | { kind: 'unavailable'; reason: string };

export interface YouTubeClient {
  /** One page. `T` is the item type; `'empty'` means the response carried no items at all. */
  get<T>(path: string, params: Record<string, string>): Promise<ClientOutcome<T[]>>;
  /** Up to `maxPages` pages, flattened. `'truncated'` means a `nextPageToken` survived our own cap. */
  listAll<T>(path: string, params: Record<string, string>, maxPages: number): Promise<PagedOutcome<T>>;
}

type JsonRecord = Record<string, unknown>;

export function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

/** Google nests the machine-readable code at `error.errors[0].reason` — measured, not assumed. */
function errorReason(body: unknown): string | null {
  const errors = asRecord(asRecord(body)['error'])['errors'];
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const reason = asRecord(errors[0])['reason'];
  return typeof reason === 'string' && reason.length > 0 ? reason : null;
}

/**
 * A short, safe description of a failed call: the HTTP status and Google's own error code.
 *
 * Deliberately never the token, a request header or a response body — this string can reach a log, and
 * the only thing worth carrying is which failure it was.
 */
function describeFailure(status: number, body: unknown): string {
  const reason = errorReason(body);
  return reason === null ? `HTTP ${status}` : `HTTP ${status} (${reason})`;
}

type PageOutcome =
  | { ok: true; items: unknown[]; nextPageToken: string | undefined }
  | { ok: false; reason: string };

export function createYouTubeClient(
  accessToken: string,
  options: { fetch?: YouTubeFetch; timeoutMs?: number } = {},
): YouTubeClient {
  const fetchImpl: YouTubeFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function request(path: string, params: Record<string, string>): Promise<PageOutcome> {
    const url = new URL(`${API_ROOT}/${path}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      // Offline, DNS, TLS, or the timeout aborting the request. None of these is an empty library.
      const timedOut = error instanceof Error && error.name === 'TimeoutError';
      return { ok: false, reason: timedOut ? 'request timed out' : 'request failed' };
    }

    let body: unknown = null;
    let readable = true;
    try {
      body = await response.json();
    } catch {
      readable = false;
    }

    if (!response.ok) return { ok: false, reason: describeFailure(response.status, body) };
    // A 200 we cannot parse, or a 200 carrying an `error` object, is still a failed read.
    if (!readable) return { ok: false, reason: `HTTP ${response.status} (unreadable response)` };
    if (asRecord(body)['error'] !== undefined) {
      return { ok: false, reason: describeFailure(response.status, body) };
    }

    const record = asRecord(body);
    const token = record['nextPageToken'];
    return {
      ok: true,
      items: Array.isArray(record['items']) ? record['items'] : [],
      nextPageToken: typeof token === 'string' && token.length > 0 ? token : undefined,
    };
  }

  return {
    // Parameter types are written out rather than inferred: an explicit `<T>` on a method suppresses
    // contextual typing from the declared return type, which would otherwise yield implicit `any`s.
    async get<T>(
      path: string,
      params: Record<string, string>,
    ): Promise<ClientOutcome<T[]>> {
      const outcome = await request(path, params);
      if (!outcome.ok) return { kind: 'unavailable', reason: outcome.reason };
      if (outcome.items.length === 0) return { kind: 'empty' };
      return { kind: 'ok', value: outcome.items as T[] };
    },

    async listAll<T>(
      path: string,
      params: Record<string, string>,
      maxPages: number,
    ): Promise<PagedOutcome<T>> {
      const items: T[] = [];
      let pageToken: string | undefined;

      for (let page = 0; page < maxPages; page += 1) {
        const outcome = await request(
          path,
          pageToken === undefined ? params : { ...params, pageToken },
        );
        if (!outcome.ok) {
          // A page we could not read makes the whole source unreadable. Reporting the pages we did get
          // would show a partial library with nothing saying it is partial.
          return { kind: 'unavailable', reason: outcome.reason };
        }

        for (const item of outcome.items) items.push(item as T);
        pageToken = outcome.nextPageToken;

        if (pageToken === undefined) {
          return items.length === 0 ? { kind: 'empty' } : { kind: 'ok', items };
        }
        if (page === maxPages - 1) {
          // We stopped, not the provider. Say so rather than pretending the cap is the end of the list —
          // on a real account this is the ordinary outcome, not the exception.
          return { kind: 'truncated', items };
        }
      }

      return items.length === 0 ? { kind: 'empty' } : { kind: 'truncated', items };
    },
  };
}
