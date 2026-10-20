import { createHash } from 'node:crypto';
import type { ReportPayload, ShareCardData } from '../report/payload';

const TTL_MS = 24 * 60 * 60 * 1000;
const CAP = 200;
const KEY_PREFIX = 'roasttube:share:';
const ORDER_KEY = 'roasttube:share:order';

export interface ShareEntry {
  card: ShareCardData;
  name: string | null;
  picture: string | null;
  expiresAt: number;
}

/**
 * Two backends, one API:
 * - Upstash Redis (REST) when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set —
 *   required in production, because serverless instances do not share memory and cold starts
 *   would drop every link.
 * - A process-local Map otherwise, so `next dev`, unit tests and a zero-config clone still work.
 *
 * Upstash is called over its REST API directly (a JSON command array), so no client dependency.
 */
const memory = new Map<string, ShareEntry>();
let memoryOrder: string[] = [];

interface RedisConfig {
  url: string;
  token: string;
}

function redisConfig(): RedisConfig | null {
  const url = process.env['UPSTASH_REDIS_REST_URL'];
  const token = process.env['UPSTASH_REDIS_REST_TOKEN'];
  if (typeof url !== 'string' || url.length === 0) return null;
  if (typeof token !== 'string' || token.length === 0) return null;
  return { url: url.replace(/\/+$/, ''), token };
}

async function command(config: RedisConfig, args: ReadonlyArray<string | number>): Promise<unknown> {
  const response = await fetch(config.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(args),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Upstash responded ${response.status}`);
  const body = (await response.json()) as { result?: unknown; error?: string };
  if (typeof body.error === 'string') throw new Error(body.error);
  return body.result;
}

function cardOf(payload: ReportPayload): ShareCardData {
  // The card is a projection, not the payload: the public page cannot grow more roast detail than
  // these three fields even if the card component changes later.
  return {
    score: payload.score,
    headline: payload.roast.headline.text,
    archetype: { id: payload.archetype.id, label: payload.archetype.label },
  };
}

export async function createShare(
  payload: ReportPayload,
  name: string | null,
  picture: string | null,
): Promise<string> {
  // Server-built payloads are stable in key order, so stringify is the digest input; the same
  // report therefore keeps the same link for its lifetime.
  const shareId = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  const entry: ShareEntry = {
    card: cardOf(payload),
    name,
    picture,
    expiresAt: Date.now() + TTL_MS,
  };
  const config = redisConfig();

  if (config === null) {
    const existing = memory.get(shareId);
    if (existing !== undefined && Date.now() <= existing.expiresAt) return shareId;
    if (existing === undefined && memory.size >= CAP) {
      const oldest = memoryOrder.shift();
      if (oldest !== undefined) memory.delete(oldest);
    }
    memory.set(shareId, entry);
    if (existing === undefined) memoryOrder.push(shareId);
    return shareId;
  }

  try {
    const exists = await command(config, ['EXISTS', KEY_PREFIX + shareId]);
    if (exists === 1) return shareId;

    await command(config, [
      'SET',
      KEY_PREFIX + shareId,
      JSON.stringify(entry),
      'EX',
      Math.ceil(TTL_MS / 1000),
    ]);
    await command(config, ['LPUSH', ORDER_KEY, shareId]);

    // Cap the store the same way the memory backend does: oldest share goes first.
    const length = await command(config, ['LLEN', ORDER_KEY]);
    if (typeof length === 'number' && length > CAP) {
      const oldest = await command(config, ['RPOP', ORDER_KEY]);
      if (typeof oldest === 'string') await command(config, ['DEL', KEY_PREFIX + oldest]);
    }
  } catch {
    // shortcut: a Redis outage must not fail a scan — the report still renders, the link may 404.
    // Upgrade: queue the write and surface an error when share delivery has to be guaranteed.
  }
  return shareId;
}

/** Test seam for the process-local backends (shares and the rate limiter); Redis entries expire on their own. */
export function resetShareStore(): void {
  memory.clear();
  memoryOrder = [];
  rateBuckets.clear();
}

const RATE_PREFIX = 'roasttube:rate:';
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

/**
 * Fixed-window counter. With Redis configured the window is shared by every serverless instance;
 * without it, each process counts for itself (fine for dev and tests).
 *
 * Returns true when the call is allowed — including when Redis is unreachable. A limiter outage
 * must not take scans down; the cost of failing open is bounded by the provider quota alarms.
 */
export async function consumeRateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const key = RATE_PREFIX + bucket;
  const config = redisConfig();
  const now = Date.now();

  if (config === null) {
    const current = rateBuckets.get(key);
    if (current === undefined || now >= current.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowSeconds * 1000 });
      return true;
    }
    if (current.count >= limit) return false;
    current.count += 1;
    return true;
  }

  try {
    const count = await command(config, ['INCR', key]);
    if (count === 1) await command(config, ['EXPIRE', key, windowSeconds]);
    return typeof count === 'number' && count <= limit;
  } catch {
    // shortcut: fail open so a Redis outage cannot block scans. Upgrade to fail closed if abuse matters.
    return true;
  }
}

export async function getShare(shareId: string): Promise<ShareEntry | null> {
  const config = redisConfig();

  if (config === null) {
    const entry = memory.get(shareId);
    if (entry === undefined) return null;
    if (Date.now() > entry.expiresAt) {
      memory.delete(shareId);
      memoryOrder = memoryOrder.filter((id) => id !== shareId);
      return null;
    }
    return entry;
  }

  try {
    const raw = await command(config, ['GET', KEY_PREFIX + shareId]);
    if (typeof raw !== 'string') return null;
    const entry = JSON.parse(raw) as ShareEntry;
    // Redis expires the key itself; this guards a stale read against clock skew.
    if (Date.now() > entry.expiresAt) return null;
    return entry;
  } catch {
    return null;
  }
}
