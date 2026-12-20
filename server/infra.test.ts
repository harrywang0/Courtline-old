import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NextFunction, Request, Response } from 'express';
import {
  createCachedLoader,
  createRateLimiter,
  envInt,
  mapLimit,
  parseTrustProxy,
  securityHeaders,
  TtlCache,
  UpstreamUnavailableError,
} from './infra';

function fakeClock(start = 1_000) {
  let t = start;
  return { now: () => t, advance: (ms: number) => void (t += ms) };
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('TtlCache', () => {
  it('expires entries after their ttl', () => {
    const clock = fakeClock();
    const cache = new TtlCache<string>(10, clock.now);
    cache.set('a', 'x', 100);
    assert.equal(cache.get('a'), 'x');
    clock.advance(99);
    assert.equal(cache.get('a'), 'x');
    clock.advance(1);
    assert.equal(cache.get('a'), undefined);
    assert.equal(cache.size, 0);
  });

  it('never grows past maxEntries and evicts the least recently used key', () => {
    const cache = new TtlCache<number>(3, fakeClock().now);
    cache.set('a', 1, 1000);
    cache.set('b', 2, 1000);
    cache.set('c', 3, 1000);
    cache.get('a'); // touch: b is now the oldest
    cache.set('d', 4, 1000);
    assert.equal(cache.size, 3);
    assert.equal(cache.get('b'), undefined);
    assert.equal(cache.get('a'), 1);
    assert.equal(cache.get('c'), 3);
    assert.equal(cache.get('d'), 4);
  });

  it('stays bounded under a flood of distinct keys', () => {
    const cache = new TtlCache<number>(50, fakeClock().now);
    for (let i = 0; i < 5000; i += 1) cache.set(`id-${i}`, i, 60_000);
    assert.equal(cache.size, 50);
  });

  it('prefers dropping expired entries over live ones when full', () => {
    const clock = fakeClock();
    const cache = new TtlCache<number>(2, clock.now);
    cache.set('short', 1, 10);
    cache.set('long', 2, 1000);
    clock.advance(20);
    cache.set('new', 3, 1000);
    assert.equal(cache.get('long'), 2);
    assert.equal(cache.get('new'), 3);
  });
});

describe('createCachedLoader', () => {
  const make = (overrides = {}) => {
    const clock = fakeClock();
    const loader = createCachedLoader<string>({
      maxEntries: 10,
      ttlMs: 1000,
      failTtlMs: 200,
      now: clock.now,
      ...overrides,
    });
    return { clock, loader };
  };

  it('serves repeat calls from cache until the ttl passes', async () => {
    const { clock, loader } = make();
    let calls = 0;
    const load = async () => `v${++calls}`;
    assert.equal(await loader.load('k', load), 'v1');
    assert.equal(await loader.load('k', load), 'v1');
    clock.advance(1000);
    assert.equal(await loader.load('k', load), 'v2');
    assert.equal(calls, 2);
  });

  it('shares one upstream call between concurrent requests for a key', async () => {
    const { loader } = make();
    let calls = 0;
    const load = async () => {
      calls += 1;
      await tick();
      return 'shared';
    };
    const results = await Promise.all(Array.from({ length: 25 }, () => loader.load('k', load)));
    assert.equal(calls, 1);
    assert.ok(results.every((r) => r === 'shared'));
  });

  it('does not coalesce different keys', async () => {
    const { loader } = make();
    let calls = 0;
    const load = async () => `v${++calls}`;
    await Promise.all([loader.load('a', load), loader.load('b', load)]);
    assert.equal(calls, 2);
  });

  it('replays a failure during the cool-down, then retries upstream', async () => {
    const { clock, loader } = make();
    let calls = 0;
    const load = async () => {
      calls += 1;
      if (calls === 1) throw new Error('boom');
      return 'recovered';
    };
    await assert.rejects(() => loader.load('k', load), /boom/);
    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(() => loader.load('k', load), (e: unknown) => e instanceof UpstreamUnavailableError);
    }
    assert.equal(calls, 1, 'repeat requests must not hit upstream while cooling down');
    clock.advance(200);
    assert.equal(await loader.load('k', load), 'recovered');
    assert.equal(calls, 2);
  });

  it('gives every concurrent caller the failure but only calls upstream once', async () => {
    const { loader } = make();
    let calls = 0;
    const load = async () => {
      calls += 1;
      await tick();
      throw new Error('down');
    };
    const settled = await Promise.allSettled(Array.from({ length: 10 }, () => loader.load('k', load)));
    assert.equal(calls, 1);
    assert.ok(settled.every((s) => s.status === 'rejected'));
  });

  it('does not wedge a key when the loader throws synchronously', async () => {
    const { clock, loader } = make();
    let calls = 0;
    const load = (() => {
      calls += 1;
      if (calls === 1) throw new Error('sync boom');
      return Promise.resolve('ok');
    }) as () => Promise<string>;
    await assert.rejects(() => loader.load('k', load), /sync boom/);
    clock.advance(200);
    assert.equal(await loader.load('k', load), 'ok');
  });

  it('supports a value-dependent ttl and externally set values', async () => {
    const clock = fakeClock();
    const loader = createCachedLoader<{ final: boolean }>({
      maxEntries: 10,
      ttlMs: (v) => (v.final ? 10_000 : 100),
      failTtlMs: 50,
      now: clock.now,
    });
    let calls = 0;
    const live = async () => ({ final: (calls += 1) > 5 });
    await loader.load('live', live);
    clock.advance(100);
    await loader.load('live', live);
    assert.equal(calls, 2, 'a live value expires quickly');

    loader.set('done', { final: true });
    clock.advance(5_000);
    assert.deepEqual(await loader.load('done', async () => ({ final: false })), { final: true });
  });
});

describe('mapLimit', () => {
  it('preserves order and never exceeds the concurrency limit', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapLimit(Array.from({ length: 20 }, (_, i) => i), 5, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await tick();
      active -= 1;
      return n * 2;
    });
    assert.deepEqual(out, Array.from({ length: 20 }, (_, i) => i * 2));
    assert.equal(peak, 5);
  });

  it('handles empty input', async () => {
    assert.deepEqual(await mapLimit([], 5, async (x) => x), []);
  });
});

describe('createRateLimiter', () => {
  function run(limiter: ReturnType<typeof createRateLimiter>, ip: string) {
    const headers: Record<string, string> = {};
    const result = { status: 200, body: undefined as unknown, passed: false };
    const req = { ip } as Request;
    const res = {
      setHeader: (k: string, v: string) => void (headers[k] = v),
      status(code: number) {
        result.status = code;
        return this;
      },
      json(body: unknown) {
        result.body = body;
        return this;
      },
    } as unknown as Response;
    const next: NextFunction = () => {
      result.passed = true;
    };
    limiter(req, res, next);
    return { ...result, headers };
  }

  it('allows up to max requests per window then answers 429 with Retry-After', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 3, now: clock.now });
    for (let i = 0; i < 3; i += 1) assert.equal(run(limiter, '1.1.1.1').passed, true);
    const blocked = run(limiter, '1.1.1.1');
    assert.equal(blocked.passed, false);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers['Retry-After'], '60');
    assert.equal(blocked.headers['RateLimit-Remaining'], '0');
  });

  it('tracks clients independently and resets after the window', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 1000, max: 1, now: clock.now });
    assert.equal(run(limiter, 'a').passed, true);
    assert.equal(run(limiter, 'a').status, 429);
    assert.equal(run(limiter, 'b').passed, true);
    clock.advance(1000);
    assert.equal(run(limiter, 'a').passed, true);
  });

  it('bounds its own memory when flooded with distinct clients', () => {
    const clock = fakeClock();
    const limiter = createRateLimiter({ windowMs: 60_000, max: 5, maxKeys: 100, now: clock.now });
    for (let i = 0; i < 10_000; i += 1) assert.equal(run(limiter, `10.0.${i >> 8}.${i & 255}`).passed, true);
    // A client that was just seen is still tracked and still limited
    for (let i = 0; i < 5; i += 1) run(limiter, 'victim');
    assert.equal(run(limiter, 'victim').status, 429);
  });
});

describe('env helpers', () => {
  it('parseTrustProxy defaults to one hop only in production', () => {
    assert.equal(parseTrustProxy(undefined, true), 1);
    assert.equal(parseTrustProxy(undefined, false), false);
    assert.equal(parseTrustProxy('', true), 1);
  });
  it('parseTrustProxy honours explicit values', () => {
    assert.equal(parseTrustProxy('false', true), false);
    assert.equal(parseTrustProxy('0', true), false);
    assert.equal(parseTrustProxy('2', false), 2);
    assert.equal(parseTrustProxy('true', false), true);
    assert.equal(parseTrustProxy('loopback', false), 'loopback');
  });
  it('envInt falls back on missing, zero, negative or non-integer input', () => {
    assert.equal(envInt('45', 10), 45);
    for (const bad of [undefined, '', '0', '-3', '2.5', 'abc']) assert.equal(envInt(bad, 10), 10);
  });
});

describe('securityHeaders', () => {
  function headersFor(isProd: boolean) {
    const headers: Record<string, string> = {};
    let passed = false;
    const res = { setHeader: (k: string, v: string) => void (headers[k] = v) } as unknown as Response;
    securityHeaders(isProd)({} as Request, res, (() => {
      passed = true;
    }) as NextFunction);
    return { headers, passed };
  }

  it('sets the baseline headers and continues', () => {
    const { headers, passed } = headersFor(false);
    assert.equal(passed, true);
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.equal(headers['Referrer-Policy'], 'strict-origin-when-cross-origin');
    // Firebase popup sign-in needs the popup to keep its opener
    assert.equal(headers['Cross-Origin-Opener-Policy'], 'same-origin-allow-popups');
    assert.equal(headers['Strict-Transport-Security'], undefined);
  });

  it('adds HSTS only in production', () => {
    assert.match(headersFor(true).headers['Strict-Transport-Security'], /^max-age=\d+/);
  });
});
