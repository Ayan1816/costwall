import { describe, expect, it } from "vitest";
import {
  enforceApiRateLimit,
  getClientIp,
  SlidingWindowRateLimiter,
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

describe("getClientIp & enforceApiRateLimit", () => {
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

  it("returns HTTP 429 with Retry-After header and RATE_LIMITED payload when exceeded", async () => {
    let nowMs = 1_700_000_000_000;
    const limiter = new SlidingWindowRateLimiter({
      limit: 2,
      windowMs: 60_000,
      now: () => nowMs,
    });

    const req = { headers: new Headers({ "x-forwarded-for": "192.0.2.55" }) };
    expect(enforceApiRateLimit(req, limiter)).toBeNull();
    nowMs += 5_000;
    expect(enforceApiRateLimit(req, limiter)).toBeNull();

    nowMs += 5_000;
    const res = enforceApiRateLimit(req, limiter);
    expect(res).not.toBeNull();
    expect(res!.status).toBe(429);
    expect(res!.headers.get("Retry-After")).toBe("50");
    expect(res!.headers.get("X-RateLimit-Limit")).toBe("2");
    expect(res!.headers.get("X-RateLimit-Remaining")).toBe("0");
    expect(res!.headers.get("Cache-Control")).toBe("no-store");

    const body = (await res!.json()) as {
      error: string;
      message: string;
      retryAfterSeconds: number;
    };
    expect(body.error).toBe("RATE_LIMITED");
    expect(body.retryAfterSeconds).toBe(50);
    expect(body.message).toContain("50s");
  });
});
