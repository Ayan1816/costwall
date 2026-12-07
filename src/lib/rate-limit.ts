import { NextResponse } from "next/server";

export const DEFAULT_RATE_LIMIT_MAX_REQUESTS = 60;
export const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
export const DEFAULT_RATE_LIMIT_MAX_KEYS = 10_000;

export interface SlidingWindowRateLimiterOptions {
  /** Maximum number of allowed requests per key within `windowMs`. */
  limit?: number;
  /** Sliding window duration in milliseconds. */
  windowMs?: number;
  /** Upper bound on distinct tracked client keys to bound memory usage. */
  maxTrackedKeys?: number;
  /** Optional clock provider (defaults to `Date.now`) for deterministic tests. */
  now?: () => number;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAtMs: number;
}

/**
 * Lightweight, bounded in-memory sliding-window rate limiter.
 * Stores per-client request timestamps without background intervals so
 * Node.js / Next.js serverless runtimes exit cleanly.
 */
export class SlidingWindowRateLimiter {
  public readonly limit: number;
  public readonly windowMs: number;
  public readonly maxTrackedKeys: number;
  private readonly nowFn: () => number;
  private readonly hits = new Map<string, number[]>();
  private checkCounter = 0;

  constructor(options: SlidingWindowRateLimiterOptions = {}) {
    this.limit = Math.max(
      1,
      Math.trunc(options.limit ?? DEFAULT_RATE_LIMIT_MAX_REQUESTS)
    );
    this.windowMs = Math.max(
      1_000,
      Math.trunc(options.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS)
    );
    this.maxTrackedKeys = Math.max(
      1,
      Math.trunc(options.maxTrackedKeys ?? DEFAULT_RATE_LIMIT_MAX_KEYS)
    );
    this.nowFn = options.now ?? Date.now;
  }

  private pruneExpiredEntries(cutoffMs: number): void {
    for (const [key, timestamps] of this.hits.entries()) {
      if (
        timestamps.length === 0 ||
        timestamps[timestamps.length - 1] <= cutoffMs
      ) {
        this.hits.delete(key);
      }
    }
  }

  private evictIfAtCapacity(cutoffMs: number): void {
    if (this.hits.size < this.maxTrackedKeys) return;
    this.pruneExpiredEntries(cutoffMs);
    while (this.hits.size >= this.maxTrackedKeys) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey === undefined) break;
      this.hits.delete(oldestKey);
    }
  }

  check(rawKey: string, nowOverride?: number): RateLimitDecision {
    const key = rawKey.trim().slice(0, 128) || "unknown";
    const now = nowOverride ?? this.nowFn();
    const cutoff = now - this.windowMs;

    this.checkCounter += 1;
    if (this.checkCounter % 256 === 0) {
      this.pruneExpiredEntries(cutoff);
    }

    const existing = this.hits.get(key);
    let active: number[];
    if (existing && existing.length > 0) {
      let firstActiveIdx = 0;
      while (
        firstActiveIdx < existing.length &&
        existing[firstActiveIdx] <= cutoff
      ) {
        firstActiveIdx += 1;
      }
      active = firstActiveIdx === 0 ? existing : existing.slice(firstActiveIdx);
    } else {
      active = [];
    }

    if (active.length >= this.limit) {
      // Refresh active window without appending the rejected request
      this.hits.delete(key);
      this.hits.set(key, active);

      const oldestActive = active[0];
      const resetAtMs = oldestActive + this.windowMs;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((resetAtMs - now) / 1000)
      );

      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterSeconds,
        resetAtMs,
      };
    }

    if (!this.hits.has(key)) {
      this.evictIfAtCapacity(cutoff);
    }

    active.push(now);
    // Refresh Map insertion order so active clients are not evicted first
    this.hits.delete(key);
    this.hits.set(key, active);

    const resetAtMs = active[0] + this.windowMs;
    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - active.length),
      retryAfterSeconds: 0,
      resetAtMs,
    };
  }

  reset(): void {
    this.hits.clear();
    this.checkCounter = 0;
  }

  size(): number {
    this.pruneExpiredEntries(this.nowFn() - this.windowMs);
    return this.hits.size;
  }
}

function normalizeExtractedIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;

  // Handle bracketed IPv6 with optional port: [2001:db8::1]:443 -> 2001:db8::1
  if (value.startsWith("[")) {
    const endBracket = value.indexOf("]");
    if (endBracket > 1) {
      value = value.slice(1, endBracket).trim();
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(value)) {
    // Strip port suffix from IPv4:port
    value = value.slice(0, value.lastIndexOf(":"));
  }

  if (!value) return null;
  return value.slice(0, 64);
}

/**
 * Extracts the best-effort client IP address from standard reverse-proxy headers.
 * Compatible with Next.js 15/16 where `NextRequest.ip` was removed.
 */
export function getClientIp(
  requestOrHeaders: { headers: Headers } | Headers
): string {
  const headers =
    requestOrHeaders instanceof Headers
      ? requestOrHeaders
      : requestOrHeaders.headers;

  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = normalizeExtractedIp(forwardedFor.split(",")[0]);
    if (first) return first;
  }

  const realIp = normalizeExtractedIp(headers.get("x-real-ip"));
  if (realIp) return realIp;

  const cfIp = normalizeExtractedIp(headers.get("cf-connecting-ip"));
  if (cfIp) return cfIp;

  const vercelForwarded = headers.get("x-vercel-forwarded-for");
  if (vercelForwarded) {
    const first = normalizeExtractedIp(vercelForwarded.split(",")[0]);
    if (first) return first;
  }

  return "unknown";
}

/**
 * Shared API sliding-window limiter (60 requests / minute per client IP)
 * protecting `/api/leaderboard`, `/api/token/[address]`, and
 * `/api/wallet/[address]/overlay`.
 */
export const apiRateLimiter = new SlidingWindowRateLimiter({
  limit: DEFAULT_RATE_LIMIT_MAX_REQUESTS,
  windowMs: DEFAULT_RATE_LIMIT_WINDOW_MS,
  maxTrackedKeys: DEFAULT_RATE_LIMIT_MAX_KEYS,
});

/**
 * Checks the sliding-window rate limit for an incoming API request.
 * Returns `null` when allowed, or a ready-to-return HTTP 429 `NextResponse`
 * with `Retry-After` and `X-RateLimit-*` headers when exceeded.
 */
export function enforceApiRateLimit(
  request: { headers: Headers },
  limiter: SlidingWindowRateLimiter = apiRateLimiter
): NextResponse | null {
  const clientIp = getClientIp(request);
  const decision = limiter.check(clientIp);
  if (decision.allowed) {
    return null;
  }

  return NextResponse.json(
    {
      error: "RATE_LIMITED",
      message: `Too many requests. Limit is ${decision.limit} requests per minute per client IP. Please retry in ${decision.retryAfterSeconds}s.`,
      retryAfterSeconds: decision.retryAfterSeconds,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(decision.retryAfterSeconds),
        "X-RateLimit-Limit": String(decision.limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.ceil(decision.resetAtMs / 1000)),
        "Cache-Control": "no-store",
      },
    }
  );
}
