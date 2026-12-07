import "server-only";
import { NextResponse } from "next/server";
import { CoinGeckoApiError } from "./coingecko";
import { EXCLUDED_LEADERBOARD_MAJOR_MINTS } from "./costwall-math";

export const COINGECKO_ATTRIBUTION = {
  text: "Data powered by CoinGecko",
  url: "https://www.coingecko.com",
} as const;

export const PUBLIC_EDGE_CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120",
} as const;

export interface ApiErrorBody {
  error: string;
  message: string;
  retryAfterSeconds?: number | null;
  endpoint?: string;
}

export function coinGeckoErrorToResponse(err: unknown): NextResponse<ApiErrorBody> {
  if (err instanceof CoinGeckoApiError) {
    switch (err.code) {
      case "MISSING_API_KEY":
        return NextResponse.json(
          {
            error: "COINGECKO_API_KEY_MISSING",
            message: err.userMessage,
          },
          { status: 503 }
        );
      case "INVALID_ARGUMENT":
        return NextResponse.json(
          {
            error: "INVALID_ADDRESS",
            message: err.userMessage,
          },
          { status: 400 }
        );
      case "NOT_FOUND":
        return NextResponse.json(
          {
            error: "NOT_FOUND",
            message: err.userMessage,
            endpoint: err.endpoint,
          },
          { status: 404 }
        );
      case "RATE_LIMITED":
        return NextResponse.json(
          {
            error: "RATE_LIMITED",
            message: err.userMessage,
            retryAfterSeconds: err.retryAfterSeconds,
          },
          {
            status: 429,
            headers:
              err.retryAfterSeconds !== null
                ? { "Retry-After": String(err.retryAfterSeconds) }
                : undefined,
          }
        );
      case "UNAUTHORIZED":
      case "FORBIDDEN":
        return NextResponse.json(
          {
            error: "COINGECKO_AUTH_ERROR",
            message: err.userMessage,
          },
          { status: 502 }
        );
      case "TIMEOUT":
        return NextResponse.json(
          {
            error: "UPSTREAM_TIMEOUT",
            message: err.userMessage,
          },
          { status: 504 }
        );
      default:
        return NextResponse.json(
          {
            error: "UPSTREAM_ERROR",
            message: err.userMessage,
          },
          { status: 502 }
        );
    }
  }

  return NextResponse.json(
    {
      error: "INTERNAL_ERROR",
      message: "An unexpected server error occurred while fetching live onchain data.",
    },
    { status: 500 }
  );
}

/**
 * Runs async work over `items` with a strict upper bound on simultaneous in-flight tasks.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  maxConcurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const limit = Math.max(1, Math.trunc(maxConcurrency));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Extracts a clean display symbol from a pool pair label like "BONK / SOL 0.3%" when
 * token metadata is not separately embedded.
 */
export function parseBaseSymbolFromPoolName(poolName: string | null | undefined): string | null {
  if (!poolName) return null;
  const slashIdx = poolName.indexOf("/");
  const candidate = (slashIdx > 0 ? poolName.slice(0, slashIdx) : poolName).trim();
  return candidate.length > 0 ? candidate : null;
}

/**
 * Strips CoinGecko's network prefix (e.g. `solana_7GCih...` -> `7GCih...`).
 */
export function stripSolanaPrefix(id: string | null | undefined): string | null {
  if (!id) return null;
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) || null : id;
}

/**
 * Common Solana quote / stablecoin / wrapped-major / LST mints excluded from the
 * default long-tail leaderboard so discovery focuses on genuine Solana long-tail tokens.
 */
export const SOLANA_QUOTE_BASE_MINTS = EXCLUDED_LEADERBOARD_MAJOR_MINTS;
