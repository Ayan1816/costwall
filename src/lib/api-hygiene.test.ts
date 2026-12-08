import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";

class NotFoundSignal extends Error {
  constructor() {
    super("NEXT_HTTP_ERROR_FALLBACK;404");
    this.name = "NotFoundSignal";
  }
}

const notFoundMock = vi.fn(() => {
  throw new NotFoundSignal();
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  cacheLife: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));
vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return {
    ...actual,
    connection: vi.fn(async () => undefined),
  };
});

import { NextRequest } from "next/server";
import { GET as getLeaderboard } from "@/app/api/leaderboard/route";
import { GET as getTokenObservatory } from "@/app/api/token/[address]/route";
import { GET as getWalletOverlay } from "@/app/api/wallet/[address]/overlay/route";
import TokenObservatoryPage, {
  generateMetadata as generateTokenMetadata,
} from "@/app/token/[address]/page";
import EmbedTokenPage from "@/app/embed/[address]/page";
import { proxy } from "@/proxy";
import { CoinGeckoApiError } from "@/lib/coingecko";
import { coinGeckoErrorToResponse } from "@/lib/api-utils";
import { apiRateLimiter, resetRateLimitStateForTests } from "@/lib/rate-limit";
import nextConfig from "../../next.config";

const VALID_SOLANA_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

afterEach(() => {
  notFoundMock.mockClear();
  apiRateLimiter.reset();
  resetRateLimitStateForTests();
});

describe("API input hygiene — HTTP 400 validation & control characters", () => {
  it("rejects /api/leaderboard search queries longer than 100 characters with HTTP 400", async () => {
    const oversizedQuery = "a".repeat(101);
    const req = new NextRequest(
      `http://localhost:3000/api/leaderboard?q=${oversizedQuery}`,
      { headers: { "x-forwarded-for": "198.51.100.101" } }
    );

    const res = await getLeaderboard(req);
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const body = (await res.json()) as Record<string, unknown>;
    expect(body.error).toBe("INVALID_QUERY");
    expect(String(body.message)).toContain("100");
    expect("endpoint" in body).toBe(false);
  });

  it("rejects /api/leaderboard queries containing ASCII control characters (0x00-0x1f, 0x7f) with HTTP 400 and Cache-Control: no-store", async () => {
    const maliciousQueries = [
      "BONK\x00",
      "\x0aBONK",
      "BONK\r\nX-Injected: 1",
      "BONK\x1ftest",
      "BONK\x7f",
      "\tPOPCAT",
    ];

    for (let i = 0; i < maliciousQueries.length; i++) {
      const q = maliciousQueries[i];
      const url = new URL("http://localhost:3000/api/leaderboard");
      url.searchParams.set("q", q);

      const req = new NextRequest(url, {
        headers: { "x-forwarded-for": `198.51.100.${150 + i}` },
      });

      const res = await getLeaderboard(req);
      expect(res.status).toBe(400);
      expect(res.headers.get("Cache-Control")).toBe("no-store");

      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe("INVALID_QUERY");
      expect(typeof body.message).toBe("string");
      expect(String(body.message).length).toBeGreaterThan(0);
      expect("endpoint" in body).toBe(false);
    }
  });

  it("rejects invalid Solana mint addresses on /api/token/[address] with HTTP 400 and omits endpoint field", async () => {
    const invalidAddresses = [
      "abc",
      "not-a-valid-mint",
      "0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640",
      "0OIlInvalidBase58Chars1111111111111111111",
      "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz",
    ];

    for (let i = 0; i < invalidAddresses.length; i++) {
      const addr = invalidAddresses[i];
      const req = new NextRequest(
        `http://localhost:3000/api/token/${encodeURIComponent(addr)}`,
        { headers: { "x-forwarded-for": `198.51.100.${110 + i}` } }
      );

      const res = await getTokenObservatory(req, {
        params: Promise.resolve({ address: addr }),
      });

      expect(res.status).toBe(400);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe("INVALID_ADDRESS");
      expect("endpoint" in body).toBe(false);
    }
  });

  it("enforces shared rate limiting across /api/leaderboard, /api/token/[address], and /api/wallet/[address]/overlay", async () => {
    const ip = "203.0.113.200";
    // Fill all 60 requests in the shared limiter for this IP
    for (let i = 0; i < 60; i++) {
      apiRateLimiter.check(ip);
    }

    const leaderboardRes = await getLeaderboard(
      new NextRequest("http://localhost:3000/api/leaderboard?q=BONK", {
        headers: { "x-forwarded-for": ip },
      })
    );
    expect(leaderboardRes.status).toBe(429);
    expect(leaderboardRes.headers.get("Retry-After")).toBeTruthy();

    const tokenRes = await getTokenObservatory(
      new NextRequest(`http://localhost:3000/api/token/${VALID_SOLANA_MINT}`, {
        headers: { "x-forwarded-for": ip },
      }),
      { params: Promise.resolve({ address: VALID_SOLANA_MINT }) }
    );
    expect(tokenRes.status).toBe(429);
    expect(tokenRes.headers.get("Retry-After")).toBeTruthy();

    const walletRes = await getWalletOverlay(
      new NextRequest(
        `http://localhost:3000/api/wallet/${VALID_SOLANA_MINT}/overlay?token=${VALID_SOLANA_MINT}`,
        { headers: { "x-forwarded-for": ip } }
      ),
      { params: Promise.resolve({ address: VALID_SOLANA_MINT }) }
    );
    expect(walletRes.status).toBe(429);
    expect(walletRes.headers.get("Retry-After")).toBeTruthy();
  });
});

describe("API error payloads — zero endpoint field leakage", () => {
  it("never includes an `endpoint` field in any API error JSON body (including 404)", async () => {
    const codes = [
      "MISSING_API_KEY",
      "INVALID_ARGUMENT",
      "NOT_FOUND",
      "RATE_LIMITED",
      "UNAUTHORIZED",
      "FORBIDDEN",
      "TIMEOUT",
      "UPSTREAM_ERROR",
    ] as const;

    for (const code of codes) {
      const err = new CoinGeckoApiError({
        code,
        status: code === "NOT_FOUND" ? 404 : 500,
        endpoint: "/onchain/networks/solana/tokens/secret-path",
        message: "Internal error",
        userMessage: "Safe user-facing error message",
        retryAfterSeconds: code === "RATE_LIMITED" ? 15 : null,
      });

      const res = coinGeckoErrorToResponse(err);
      const body = (await res.json()) as Record<string, unknown>;

      expect("endpoint" in body).toBe(false);
      expect(typeof body.error).toBe("string");
      expect(typeof body.message).toBe("string");
      if (code === "NOT_FOUND") {
        expect(res.status).toBe(404);
      }
    }

    const unknownRes = coinGeckoErrorToResponse(new Error("boom"));
    expect(unknownRes.status).toBe(500);
    const unknownBody = (await unknownRes.json()) as Record<string, unknown>;
    expect("endpoint" in unknownBody).toBe(false);
  });
});

describe("Real 404 for invalid mints on /token/[address] and /embed/[address]", () => {
  it("calls notFound() for invalid mints in /token/[address]/page.tsx (loader & generateMetadata)", async () => {
    const invalidMints = ["abc", "not-a-mint", "0OIlInvalidChars111111111111111111111111"];

    for (const invalid of invalidMints) {
      await expect(
        generateTokenMetadata({ params: Promise.resolve({ address: invalid }) })
      ).rejects.toThrow(NotFoundSignal);

      const tree = TokenObservatoryPage({
        params: Promise.resolve({ address: invalid }),
      }) as ReactElement<{
        children: ReactElement<{ params: Promise<{ address: string }> }>;
      }>;
      const LoaderComponent = tree.props.children.type as unknown as (props: {
        params: Promise<{ address: string }>;
      }) => Promise<unknown>;

      await expect(
        LoaderComponent({ params: Promise.resolve({ address: invalid }) })
      ).rejects.toThrow(NotFoundSignal);
    }

    // Valid Solana mint succeeds without calling notFound()
    const validTree = TokenObservatoryPage({
      params: Promise.resolve({ address: VALID_SOLANA_MINT }),
    }) as ReactElement<{
      children: ReactElement<{ params: Promise<{ address: string }> }>;
    }>;
    const LoaderComponent = validTree.props.children.type as unknown as (props: {
      params: Promise<{ address: string }>;
    }) => Promise<ReactElement<{ address: string }>>;

    const rendered = await LoaderComponent({
      params: Promise.resolve({ address: VALID_SOLANA_MINT }),
    });
    expect(rendered.props.address).toBe(VALID_SOLANA_MINT);
  });

  it("calls notFound() for invalid mints in /embed/[address]/page.tsx and renders valid mints", async () => {
    const invalidTree = EmbedTokenPage({
      params: Promise.resolve({ address: "abc" }),
    }) as ReactElement<{
      children: ReactElement<{ params: Promise<{ address: string }> }>;
    }>;
    const EmbedLoader = invalidTree.props.children.type as unknown as (props: {
      params: Promise<{ address: string }>;
    }) => Promise<ReactElement<{ address: string }>>;

    await expect(
      EmbedLoader({ params: Promise.resolve({ address: "abc" }) })
    ).rejects.toThrow(NotFoundSignal);

    const rendered = await EmbedLoader({
      params: Promise.resolve({ address: VALID_SOLANA_MINT }),
    });
    expect(rendered.props.address).toBe(VALID_SOLANA_MINT);
  });

  it("rewrites invalid /token/abc and /embed/abc to /__not-found__ in src/proxy.ts while passing valid mints through", () => {
    const invalidTokenRes = proxy(
      new NextRequest("http://localhost:3000/token/abc")
    );
    expect(invalidTokenRes.headers.get("x-middleware-rewrite")).toContain(
      "/__not-found__"
    );

    const invalidEmbedRes = proxy(
      new NextRequest("http://localhost:3000/embed/abc")
    );
    expect(invalidEmbedRes.headers.get("x-middleware-rewrite")).toContain(
      "/__not-found__"
    );

    const validTokenRes = proxy(
      new NextRequest(`http://localhost:3000/token/${VALID_SOLANA_MINT}`)
    );
    expect(validTokenRes.headers.get("x-middleware-rewrite")).toBeNull();
    expect(validTokenRes.headers.get("x-middleware-next")).toBe("1");

    const validEmbedRes = proxy(
      new NextRequest(`http://localhost:3000/embed/${VALID_SOLANA_MINT}`)
    );
    expect(validEmbedRes.headers.get("x-middleware-rewrite")).toBeNull();
    expect(validEmbedRes.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("Security headers & CSP configuration in next.config.ts", () => {
  it("applies standard security headers everywhere, frame-ancestors 'self' + X-Frame-Options on normal routes, and frame-ancestors * ONLY on /embed/:path*", async () => {
    expect(typeof nextConfig.headers).toBe("function");
    const rules = await nextConfig.headers!();

    const globalRule = rules.find((r) => r.source === "/:path*");
    expect(globalRule).toBeDefined();
    expect(globalRule!.headers).toEqual(
      expect.arrayContaining([
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        expect.objectContaining({ key: "Permissions-Policy" }),
      ])
    );

    // Ensure global rule does NOT set X-Frame-Options or CSP (so /embed/* gets its own frame-ancestors *)
    expect(
      globalRule!.headers.some((h) => h.key.toLowerCase() === "x-frame-options")
    ).toBe(false);
    expect(
      globalRule!.headers.some(
        (h) => h.key.toLowerCase() === "content-security-policy"
      )
    ).toBe(false);

    const normalRule = rules.find((r) =>
      r.headers.some(
        (h) =>
          h.key.toLowerCase() === "x-frame-options" && h.value === "SAMEORIGIN"
      )
    );
    expect(normalRule).toBeDefined();

    const normalCsp = normalRule!.headers.find(
      (h) => h.key === "Content-Security-Policy"
    )?.value;
    expect(normalCsp).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'self';"
    );

    const embedRule = rules.find((r) => r.source === "/embed/:path*");
    expect(embedRule).toBeDefined();
    expect(
      embedRule!.headers.some((h) => h.key.toLowerCase() === "x-frame-options")
    ).toBe(false);

    const embedCsp = embedRule!.headers.find(
      (h) => h.key === "Content-Security-Policy"
    )?.value;
    expect(embedCsp).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'self'; frame-ancestors *;"
    );

    // Verify Next.js source regex patterns match normal routes vs /embed/* cleanly
    const { tryToParsePath } = await import(
      "next/dist/lib/try-to-parse-path.js"
    );

    const parsedNormal = tryToParsePath(normalRule!.source);
    expect(parsedNormal.error).toBeUndefined();
    const normalRegex = new RegExp(parsedNormal.regexStr!);

    expect(normalRegex.test("/")).toBe(true);
    expect(normalRegex.test(`/token/${VALID_SOLANA_MINT}`)).toBe(true);
    expect(normalRegex.test("/api/leaderboard")).toBe(true);
    expect(normalRegex.test("/embed")).toBe(false);
    expect(normalRegex.test(`/embed/${VALID_SOLANA_MINT}`)).toBe(false);
    expect(normalRegex.test("/embed/foo/bar")).toBe(false);

    const parsedEmbed = tryToParsePath(embedRule!.source);
    expect(parsedEmbed.error).toBeUndefined();
    const embedRegex = new RegExp(parsedEmbed.regexStr!);

    expect(embedRegex.test("/embed")).toBe(true);
    expect(embedRegex.test(`/embed/${VALID_SOLANA_MINT}`)).toBe(true);
    expect(embedRegex.test("/embed/foo/bar")).toBe(true);
    expect(embedRegex.test("/")).toBe(false);
    expect(embedRegex.test(`/token/${VALID_SOLANA_MINT}`)).toBe(false);
    expect(embedRegex.test("/api/leaderboard")).toBe(false);
  });
});
