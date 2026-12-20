import type { NextFunction, Request, RequestHandler, Response } from 'express';

type Clock = () => number;

/**
 * Bounded cache with per-entry expiry. Least-recently-used entries are evicted once `maxEntries`
 * is exceeded, so a client probing many different ids can never grow memory without limit.
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly now: Clock = Date.now
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Re-insert so Map iteration order doubles as recency order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: this.now() + ttlMs });
    if (this.entries.size > this.maxEntries) this.evict();
  }

  private evict(): void {
    const t = this.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= t) this.entries.delete(key);
    }
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }
}

/** Thrown for a key whose upstream load failed moments ago and is still in its cool-down. */
export class UpstreamUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamUnavailableError';
  }
}

export interface CachedLoaderOptions<T> {
  /** Max distinct keys kept, for both successes and recent failures. */
  maxEntries: number;
  /** How long a successful value stays fresh. May depend on the value (e.g. finished games). */
  ttlMs: number | ((value: T) => number);
  /** After a failed load, replay the failure for this long instead of calling upstream again. */
  failTtlMs: number;
  now?: Clock;
}

export interface CachedLoader<T> {
  /** Return the cached value, join an identical in-flight load, or run `loader` exactly once. */
  load(key: string, loader: () => Promise<T>): Promise<T>;
  /** Store a value obtained elsewhere (uses the same TTL rule as `load`). */
  set(key: string, value: T): void;
}

/**
 * Wraps an upstream call with three protections:
 *  - TTL + LRU cache for successes,
 *  - single-flight: concurrent calls for one key share one upstream request,
 *  - negative cache: a failure is remembered briefly so a down upstream isn't hammered.
 */
export function createCachedLoader<T>(options: CachedLoaderOptions<T>): CachedLoader<T> {
  const now = options.now ?? Date.now;
  const cache = new TtlCache<T>(options.maxEntries, now);
  const failures = new TtlCache<string>(options.maxEntries, now);
  const inflight = new Map<string, Promise<T>>();
  const ttlFor = (value: T): number =>
    typeof options.ttlMs === 'function' ? options.ttlMs(value) : options.ttlMs;

  return {
    load(key, loader) {
      const hit = cache.get(key);
      if (hit !== undefined) return Promise.resolve(hit);

      const failedWith = failures.get(key);
      if (failedWith !== undefined) return Promise.reject(new UpstreamUnavailableError(failedWith));

      const pending = inflight.get(key);
      if (pending) return pending;

      // `Promise.resolve().then(loader)` defers the call by a microtask, so the inflight entry is
      // always registered before `finally` can clear it, even if `loader` throws synchronously.
      const promise = Promise.resolve()
        .then(loader)
        .then(
          (value) => {
            cache.set(key, value, ttlFor(value));
            return value;
          },
          (error: unknown) => {
            failures.set(key, error instanceof Error ? error.message : 'Upstream request failed', options.failTtlMs);
            throw error;
          }
        )
        .finally(() => {
          inflight.delete(key);
        });
      inflight.set(key, promise);
      return promise;
    },
    set(key, value) {
      cache.set(key, value, ttlFor(value));
    },
  };
}

/** Like Promise.all(items.map(fn)) but never runs more than `limit` calls at once. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index], index);
    }
  };
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker);
  await Promise.all(workers);
  return results;
}

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
  /** Upper bound on tracked clients, so the limiter's own memory is bounded too. */
  maxKeys?: number;
  now?: Clock;
}

/**
 * Fixed-window, per-client request limiter. Clients are keyed by `req.ip`, which is only the real
 * client address when Express `trust proxy` matches your deployment (see parseTrustProxy).
 */
export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 10_000;
  const windows = new Map<string, { count: number; resetAt: number }>();

  const sweep = (t: number): void => {
    for (const [key, w] of windows) {
      if (w.resetAt <= t) windows.delete(key);
    }
    // Still full of live windows: drop the oldest clients rather than grow
    while (windows.size >= maxKeys) {
      const oldest = windows.keys().next();
      if (oldest.done) break;
      windows.delete(oldest.value);
    }
  };

  return (req: Request, res: Response, next: NextFunction) => {
    const t = now();
    const key = req.ip ?? req.socket?.remoteAddress ?? 'unknown';
    let w = windows.get(key);
    if (!w || w.resetAt <= t) {
      if (!w && windows.size >= maxKeys) sweep(t);
      w = { count: 0, resetAt: t + options.windowMs };
      windows.set(key, w);
    }
    w.count += 1;

    const resetSeconds = Math.max(1, Math.ceil((w.resetAt - t) / 1000));
    res.setHeader('RateLimit-Limit', String(options.max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.max - w.count)));
    res.setHeader('RateLimit-Reset', String(resetSeconds));

    if (w.count > options.max) {
      res.setHeader('Retry-After', String(resetSeconds));
      res.status(429).json({ error: 'Too many requests. Please slow down and retry shortly.' });
      return;
    }
    next();
  };
}

/**
 * Translate the TRUST_PROXY env var into an Express `trust proxy` value.
 *  - unset: one proxy hop in production (Cloud Run, Heroku, most PaaS), none in development
 *  - "false"/"0": trust nothing (use when the server is exposed directly to the internet)
 *  - "true": trust every hop (spoofable; avoid), a number: that many hops, anything else: passed
 *    through to Express (e.g. "loopback", "10.0.0.0/8")
 */
export function parseTrustProxy(value: string | undefined, isProd: boolean): boolean | number | string {
  if (value === undefined || value.trim() === '') return isProd ? 1 : false;
  const v = value.trim();
  if (v === 'false') return false;
  if (v === 'true') return true;
  if (/^\d+$/.test(v)) return Number(v) === 0 ? false : Number(v);
  return v;
}

/**
 * Baseline security headers for every response. HSTS is only sent in production, where the site is served
 * over HTTPS. Framing is not blocked, because AI Studio previews the app inside an iframe.
 */
export function securityHeaders(isProd: boolean): RequestHandler {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProd) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  };
}

/** Positive integer from an env var, or the default when unset/invalid. */
export function envInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
