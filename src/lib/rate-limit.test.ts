import { afterEach, describe, expect, it, vi } from "vitest";
import {
  enforceApiRateLimit,
  getClientIp,
  getUpstashRateLimiter,
  isUpstashRateLimitConfigured,
  resetRateLimitStateForTests,
  SlidingWindowRateLimiter,
  type DistributedRateLimiterLike,
} from "./rate-limit";

describe("SlidingWindowRateLimiter", () => {
  it("allows up to limit requests per IP within the window and rejects excess with Retry-After", () => {
    let nowMs = 1_700_000_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: 3,
      windowMs: 60_000,
      now: () => nowMs,
    });

    const d1 = limiter.check("203.0.113.10");
    expect(d1.allowed).toBe(true);
    expect(d1.remaining).toBe(2);

    nowMs += 10_000;
    const d2 = limiter.check("203.0.113.10");
    expect(d2.allowed).toBe(true);
    expect(d2.remaining).toBe(1);

    nowMs += 10_000;
    const d3 = limiter.check("203.0.113.10");
    expect(d3.allowed).toBe(true);
    expect(d3.remaining).toBe(0);

    // 4th request within 20s of the 1st must be blocked with ~40s retryAfterSeconds
    const blocked = limiter.check("203.0.113.10");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(40);

    // A separate IP is unaffected
    const otherIp = limiter.check("198.51.100.42");
    expect(otherIp.allowed).toBe(true);
    expect(otherIp.remaining).toBe(2);

    // Once 60s have elapsed since the 1st request, one sliding-window slot reopens
    nowMs += 40_001;
    const reopened = limiter.check("203.0.113.10");
    expect(reopened.allowed).toBe(true);
    expect(reopened.remaining).toBe(0);
  });

  it("bounds memory by evicting expired or oldest keys at maxTrackedKeys", () => {
    let nowMs = 1_700_000_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: 5,
      windowMs: 60_000,
      maxTrackedKeys: 2,
      now: () => nowMs,
    });

    limiter.check("10.0.0.1");
    nowMs += 1_000;
    limiter.check("10.0.0.2");
    nowMs += 1_000;
    limiter.check("10.0.0.3");

    expect(limiter.size()).toBe(2);

    // After full window expiry, all entries prune cleanly
    nowMs += 65_000;
    expect(limiter.size()).toBe(0);
  });
});

describe("getClientIp & enforceApiRateLimit (Upstash + in-memory fallback)", () => {
  const origUrl = process.env.UPSTASH_REDIS_REST_URL;
  const origToken = process.env.UPSTASH_REDIS_REST_TOKEN;

  afterEach(() => {
    if (origUrl === undefined) {
      delete process.env.UPSTASH_REDIS_REST_URL;
    } else {
      process.env.UPSTASH_REDIS_REST_URL = origUrl;
    }
    if (origToken === undefined) {
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    } else {
      process.env.UPSTASH_REDIS_REST_TOKEN = origToken;
    }
    resetRateLimitStateForTests();
    vi.restoreAllMocks();
  });

  it("extracts client IP from x-forwarded-for, x-real-ip, cf-connecting-ip, and normalizes ports", () => {
    expect(
      getClientIp(
        new Headers({ "x-forwarded-for": "203.0.113.7:54321, 10.0.0.1" })
      )
    ).toBe("203.0.113.7");

    expect(
      getClientIp(new Headers({ "x-real-ip": "[2001:db8::42]:443" }))
    ).toBe("2001:db8::42");

    expect(
      getClientIp(new Headers({ "cf-connecting-ip": "198.51.100.9" }))
    ).toBe("198.51.100.9");

    expect(getClientIp(new Headers())).toBe("unknown");
  });

  it("returns HTTP 429 with Retry-After header and RATE_LIMITED payload when in-memory limiter is exceeded", async () => {
    let nowMs = 1_700_000_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: 2,
      windowMs: 60_000,
      now: () => nowMs,
    });

    const req = { headers: new Headers({ "x-forwarded-for": "192.0.2.55" }) };
    expect(await enforceApiRateLimit(req, limiter)).toBeNull();
    nowMs += 5_000;
    expect(await enforceApiRateLimit(req, limiter)).toBeNull();

    nowMs += 5_000;
    const res = await enforceApiRateLimit(req, limiter);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(429);
    expect(res!.headers.get("Retry-After")).toBe("50");
    expect(res!.headers.get("X-RateLimit-Limit")).toBe("2");
    expect(res!.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res!.headers.get("Cache-Control")).toBe("no-store");

    const body = (await res!.json()) as Record<string, unknown>;
    expect(body.error).toBe("RATE_LIMITED");
    expect(body.retryAfterSeconds).toBe(50);
    expect(String(body.message)).toContain("50s");
    expect("endpoint" in body).toBe(false);
  });

  it("enforces distributed Upstash limiter and returns HTTP 429 with Retry-After when limit is exceeded", async () => {
    const nowMs = 1_700_000_000_000;
    const limitMock = vi
      .fn<DistributedRateLimiterLike["limit"]>()
      .mockResolvedValueOnce({
        success: true,
        limit: 60,
        remaining: 59,
        reset: nowMs + 60_000,
      })
      .mockResolvedValueOnce({
        success: false,
        limit: 60,
        remaining: 0,
        reset: nowMs + 42_300,
      });

    const distributedLimiter: DistributedRateLimiterLike = {
      limit: limitMock,
    };

    const req = { headers: new Headers({ "x-forwarded-for": "198.51.100.22" }) };
    expect(
      await enforceApiRateLimit(req, {
        distributedLimiter,
        now: () => nowMs,
      })
    ).toBeNull();

    const blockedRes = await enforceApiRateLimit(req, {
      distributedLimiter,
      now: () => nowMs,
    });
    expect(limitMock).toHaveBeenCalledTimes(2);
    expect(limitMock).toHaveBeenCalledWith("198.51.100.22");
    expect(blockedRes).not.toBeNull();
    expect(blockedRes!.status).toBe(429);
    expect(blockedRes!.headers.get("Retry-After")).toBe("43");
    expect(blockedRes!.headers.get("X-RateLimit-Limit")).toBe("60");
    expect(blockedRes!.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(blockedRes!.headers.get("Cache-Control")).toBe("no-store");

    const body = (await blockedRes!.json()) as Record<string, unknown>;
    expect(body.error).toBe("RATE_LIMITED");
    expect(body.retryAfterSeconds).toBe(43);
    expect("endpoint" in body).toBe(false);
  });

  it("falls back cleanly to in-memory limiter and logs exactly ONE warning when Upstash env vars are missing", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetRateLimitStateForTests();

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fallbackLimiter = new SlidingWindowRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: () => 1_700_000_000_000,
    });

    expect(isUpstashRateLimitConfigured()).toBe(false);

    const req = { headers: new Headers({ "x-forwarded-for": "192.0.2.88" }) };
    expect(await enforceApiRateLimit(req, { fallbackLimiter })).toBeNull();

    const second = await enforceApiRateLimit(req, { fallbackLimiter });
    expect(second).not.toBeNull();
    expect(second!.status).toBe(429);
    expect(second!.headers.get("Retry-After")).toBe("60");

    // Multiple requests without Upstash env must only log ONE warning
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/UPSTASH_REDIS_REST_URL/i);
  });

  it("instantiates shared Upstash limiter when UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set", () => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example-redis.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-upstash-token";
    resetRateLimitStateForTests();

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(isUpstashRateLimitConfigured()).toBe(true);
    const limiter1 = getUpstashRateLimiter();
    const limiter2 = getUpstashRateLimiter();

    expect(limiter1).not.toBeNull();
    expect(typeof limiter1?.limit).toBe("function");
    expect(limiter2).toBe(limiter1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("falls back to in-memory limiter if Upstash throws a runtime network error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failingUpstash: DistributedRateLimiterLike = {
      limit: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
    };
    const fallbackLimiter = new SlidingWindowRateLimiter({
      limit: 1,
      windowMs: 60_000,
      now: () => 1_700_000_000_000,
    });

    const req = { headers: new Headers({ "x-forwarded-for": "198.51.100.77" }) };
    expect(
      await enforceApiRateLimit(req, {
        distributedLimiter: failingUpstash,
        fallbackLimiter,
      })
    ).toBeNull();

    const second = await enforceApiRateLimit(req, {
      distributedLimiter: failingUpstash,
      fallbackLimiter,
    });
    expect(second).not.toBeNull();
    expect(second!.status).toBe(429);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
