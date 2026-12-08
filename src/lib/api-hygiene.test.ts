import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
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
import nextConfig from "../../next.config";

describe("API input hygiene — HTTP 400 validation", () => {
  it("rejects /api/leaderboard search queries longer than 100 characters with HTTP 400", async () => {
    const oversizedQuery = "a".repeat(101);
    const req = new NextRequest(
      `http://localhost:3000/api/leaderboard?q=${oversizedQuery}`,
      { headers: { "x-forwarded-for": "198.51.100.101" } }
    );

    const res = await getLeaderboard(req);
    expect(res.status).toBe(400);
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("INVALID_QUERY");
    expect(body.message).toContain("100");
  });

  it("rejects invalid Solana mint addresses on /api/token/[address] with HTTP 400", async () => {
    const invalidAddresses = [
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
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe("INVALID_ADDRESS");
    }
  });
});

describe("Security headers configuration in next.config.ts", () => {
  it("applies standard security headers everywhere and X-Frame-Options ONLY on non-embed routes", async () => {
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

    // Ensure global rule does NOT set X-Frame-Options (so /embed/* stays iframe-embeddable)
    expect(
      globalRule!.headers.some((h) => h.key.toLowerCase() === "x-frame-options")
    ).toBe(false);

    const frameRule = rules.find((r) =>
      r.headers.some(
        (h) =>
          h.key.toLowerCase() === "x-frame-options" && h.value === "SAMEORIGIN"
      )
    );
    expect(frameRule).toBeDefined();

    // Verify Next.js source regex pattern matches non-embed paths and excludes /embed & /embed/*
    const { tryToParsePath } = await import(
      "next/dist/lib/try-to-parse-path.js"
    );
    const parsed = tryToParsePath(frameRule!.source);
    expect(parsed.error).toBeUndefined();
    expect(parsed.regexStr).toBeDefined();
    const compiled = new RegExp(parsed.regexStr!);

    expect(compiled.test("/")).toBe(true);
    expect(
      compiled.test("/token/7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr")
    ).toBe(true);
    expect(compiled.test("/api/leaderboard")).toBe(true);
    expect(compiled.test("/embed")).toBe(false);
    expect(
      compiled.test("/embed/7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr")
    ).toBe(false);
    expect(compiled.test("/embed/foo/bar")).toBe(false);
  });
});
