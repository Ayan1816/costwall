import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async () => {
  const actual =
    await vi.importActual<typeof import("next/server")>("next/server");
  return {
    ...actual,
    connection: vi.fn(async () => undefined),
  };
});

import { NextRequest } from "next/server";
import { GET as getLogo, LOGO_MAX_BYTES } from "@/app/api/logo/route";
import {
  buildLogoProxyUrl,
  isAllowedImageContentType,
  validateAllowedLogoUrl,
} from "@/lib/card-export";
import { apiRateLimiter, resetRateLimitStateForTests } from "@/lib/rate-limit";

const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

let ipCounter = 1;
function nextIp(): string {
  ipCounter += 1;
  return `198.51.100.${(ipCounter % 200) + 10}`;
}

function makeLogoRequest(urlParam?: string | null, ip = nextIp()): NextRequest {
  const target =
    urlParam === undefined || urlParam === null
      ? "http://localhost:3000/api/logo"
      : `http://localhost:3000/api/logo?url=${encodeURIComponent(urlParam)}`;
  return new NextRequest(target, {
    headers: { "x-forwarded-for": ip },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  apiRateLimiter.reset();
  resetRateLimitStateForTests();
});

describe("/api/logo allowlist & SSRF protection", () => {
  it("allows strictly coin-images.coingecko.com and assets.geckoterminal.com over https://", () => {
    const validUrls = [
      "https://coin-images.coingecko.com/coins/images/102179377/large/claudia.png?1795766808",
      "https://assets.geckoterminal.com/2qs2ipbm2ofsuqg95spbpojx9lou",
      "HTTPS://COIN-IMAGES.COINGECKO.COM/coins/images/1/large/sol.png",
      "https://coin-images.coingecko.com:443/coins/images/1/large/sol.png",
    ];

    for (const url of validUrls) {
      const result = validateAllowedLogoUrl(url);
      expect(result.ok, `Expected valid URL: ${url}`).toBe(true);
      expect(buildLogoProxyUrl(url)).toMatch(/^\/api\/logo\?url=https%3A%2F%2F/);
    }
  });

  it("rejects non-allowlisted hosts, non-https protocols, credentials, non-443 ports, and SSRF payloads with HTTP 400 without invoking fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const blockedUrls: Array<string | null> = [
      null,
      "",
      "   ",
      "not-a-url",
      // Non-HTTPS protocols
      "http://coin-images.coingecko.com/coins/images/1/large/sol.png",
      "http://assets.geckoterminal.com/logo.png",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:image/png;base64,iVBORw0KGgo=",
      "ftp://coin-images.coingecko.com/logo.png",
      // Non-allowlisted / spoofed hosts
      "https://assets.coingecko.com/coins/images/1/large/sol.png",
      "https://example.com/logo.png",
      "https://evil.coin-images.coingecko.com/logo.png",
      "https://sub.assets.geckoterminal.com/logo.png",
      "https://coin-images.coingecko.com.evil.com/logo.png",
      "https://evilcoin-images.coingecko.com/logo.png",
      "https://coin-images.coingecko.com./logo.png",
      // Internal / metadata / loopback SSRF targets
      "https://localhost/logo.png",
      "https://127.0.0.1/logo.png",
      "https://[::1]/logo.png",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.1/logo.png",
      "https://192.168.1.1/logo.png",
      // Embedded credentials (including empty-credential `@` bypass)
      "https://user:pass@coin-images.coingecko.com/logo.png",
      "https://user@coin-images.coingecko.com/logo.png",
      "https://@coin-images.coingecko.com/logo.png",
      "https://:@coin-images.coingecko.com/logo.png",
      "https://coin-images.coingecko.com@evil.com/logo.png",
      // Non-443 ports
      "https://coin-images.coingecko.com:8443/logo.png",
      "https://coin-images.coingecko.com:80/logo.png",
      "https://coin-images.coingecko.com:0/logo.png",
      "https://assets.geckoterminal.com:444/logo.png",
      "https://coin-images.coingecko.com:/logo.png",
      // Control characters, backslashes, oversized URL
      "https://coin-images.coingecko.com/logo.png\r\nX-Injected: 1",
      "https://coin-images.coingecko.com/logo.png\x00",
      "https://evil.com\\@coin-images.coingecko.com/logo.png",
      `https://coin-images.coingecko.com/${"a".repeat(2100)}.png`,
    ];

    for (const candidate of blockedUrls) {
      const res = await getLogo(makeLogoRequest(candidate));
      expect(res.status, `Expected HTTP 400 for ${String(candidate)}`).toBe(400);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe("INVALID_LOGO_URL");
      expect("endpoint" in body).toBe(false);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("proxies valid allowlisted CoinGecko and GeckoTerminal images with required cache and nosniff headers", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(SAMPLE_PNG_BYTES, {
          status: 200,
          headers: {
            "Content-Type": "image/png",
            "Content-Length": String(SAMPLE_PNG_BYTES.byteLength),
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(SAMPLE_PNG_BYTES, {
          status: 200,
          headers: {
            "Content-Type": "image/webp; charset=binary",
          },
        })
      );

    const cgUrl =
      "https://coin-images.coingecko.com/coins/images/102179377/large/claudia.png?1795766808";
    const cgRes = await getLogo(makeLogoRequest(cgUrl));
    expect(cgRes.status).toBe(200);
    expect(cgRes.headers.get("Content-Type")).toBe("image/png");
    expect(cgRes.headers.get("Cache-Control")).toBe(
      "public, max-age=3600, s-maxage=86400"
    );
    expect(cgRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(new Uint8Array(await cgRes.arrayBuffer())).toEqual(SAMPLE_PNG_BYTES);

    const gtUrl = "https://assets.geckoterminal.com/2qs2ipbm2ofsuqg95spbpojx9lou";
    const gtRes = await getLogo(makeLogoRequest(gtUrl));
    expect(gtRes.status).toBe(200);
    expect(gtRes.headers.get("Content-Type")).toBe("image/webp");
    expect(gtRes.headers.get("Cache-Control")).toBe(
      "public, max-age=3600, s-maxage=86400"
    );
    expect(gtRes.headers.get("X-Content-Type-Options")).toBe("nosniff");

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[0]?.[0]).toBe(cgUrl);
    expect(fetchSpy.mock.calls[0]?.[1]?.redirect).toBe("manual");
    expect(fetchSpy.mock.calls[1]?.[0]).toBe(gtUrl);
    expect(fetchSpy.mock.calls[1]?.[1]?.redirect).toBe("manual");
  });

  it("blocks redirects to non-allowlisted hosts, insecure schemes, credentials, and non-443 ports with HTTP 400", async () => {
    const disallowedTargets = [
      "https://evil.example/payload.png",
      "http://169.254.169.254/latest/meta-data/",
      "http://coin-images.coingecko.com/downgrade.png",
      "https://user:pass@coin-images.coingecko.com/logo.png",
      "https://@coin-images.coingecko.com/logo.png",
      "https://coin-images.coingecko.com:8443/logo.png",
      "//evil.example/protocol-relative.png",
    ];

    for (const location of disallowedTargets) {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { Location: location },
        })
      );

      const res = await getLogo(
        makeLogoRequest(
          "https://coin-images.coingecko.com/coins/images/1/large/sol.png"
        )
      );
      expect(res.status, `Expected HTTP 400 for redirect to ${location}`).toBe(
        400
      );
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.error).toBe("DISALLOWED_REDIRECT");
      // Must NOT follow the disallowed redirect
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      fetchSpy.mockRestore();
    }
  });

  it("follows safe redirects within the strict host allowlist and caps redirect hops", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(null, {
          status: 301,
          headers: {
            Location: "https://assets.geckoterminal.com/canonical-logo",
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(SAMPLE_PNG_BYTES, {
          status: 200,
          headers: { "Content-Type": "image/png" },
        })
      );

    const okRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/sol.png"
      )
    );
    expect(okRes.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1]?.[0]).toBe(
      "https://assets.geckoterminal.com/canonical-logo"
    );

    // Redirect loop exceeding max hops -> 400 TOO_MANY_REDIRECTS
    vi.restoreAllMocks();
    const loopSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(null, {
        status: 302,
        headers: {
          Location: "https://coin-images.coingecko.com/coins/images/1/large/loop.png",
        },
      })
    );

    const loopRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/loop.png"
      )
    );
    expect(loopRes.status).toBe(400);
    const loopBody = (await loopRes.json()) as Record<string, unknown>;
    expect(loopBody.error).toBe("TOO_MANY_REDIRECTS");
    expect(loopSpy).toHaveBeenCalledTimes(3);
  });

  it("rejects SVG, HTML, JSON, and non-image responses with HTTP 415", async () => {
    expect(isAllowedImageContentType("image/png")).toBe(true);
    expect(isAllowedImageContentType("image/jpeg; charset=binary")).toBe(true);
    expect(isAllowedImageContentType("image/webp")).toBe(true);
    expect(isAllowedImageContentType("image/svg+xml")).toBe(false);
    expect(isAllowedImageContentType("image/svg")).toBe(false);
    expect(isAllowedImageContentType("text/html")).toBe(false);
    expect(isAllowedImageContentType("application/xhtml+xml")).toBe(false);
    expect(isAllowedImageContentType(null)).toBe(false);

    const rejectedContentTypes = [
      "image/svg+xml",
      "image/svg+xml; charset=utf-8",
      "text/html; charset=utf-8",
      "application/xhtml+xml",
      "application/json",
      "",
    ];

    for (const ct of rejectedContentTypes) {
      const headers = new Headers();
      if (ct) headers.set("Content-Type", ct);
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response("<svg onload=alert(1)></svg>", { status: 200, headers })
      );

      const res = await getLogo(
        makeLogoRequest(
          "https://coin-images.coingecko.com/coins/images/1/large/xss.svg"
        )
      );
      expect(res.status, `Expected HTTP 415 for Content-Type "${ct}"`).toBe(415);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
      vi.restoreAllMocks();
    }
  });

  it("enforces the 2 MB maximum response size via both Content-Length and streaming body reads", async () => {
    // Case 1: Declared Content-Length exceeds 2 MB
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_PNG_BYTES, {
        status: 200,
        headers: {
          "Content-Type": "image/png",
          "Content-Length": String(LOGO_MAX_BYTES + 1),
        },
      })
    );

    const headerRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/huge.png"
      )
    );
    expect(headerRes.status).toBe(413);
    expect(headerRes.headers.get("Cache-Control")).toBe("no-store");

    // Case 2: Chunked response with no Content-Length exceeds 2 MB
    vi.restoreAllMocks();
    const oversizedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1024 * 1024));
        controller.enqueue(new Uint8Array(1024 * 1024));
        controller.enqueue(new Uint8Array(16));
        controller.close();
      },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(oversizedStream, {
        status: 200,
        headers: { "Content-Type": "image/png" },
      })
    );

    const streamRes = await getLogo(
      makeLogoRequest(
        "https://assets.geckoterminal.com/oversized-chunked-image"
      )
    );
    expect(streamRes.status).toBe(413);
    const body = (await streamRes.json()) as Record<string, unknown>;
    expect(body.error).toBe("IMAGE_TOO_LARGE");
  });

  it("returns 504 on timeout, 404 on missing upstream image, and 429 when rate-limited", async () => {
    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(abortErr);

    const timeoutRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/slow.png"
      )
    );
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.headers.get("Cache-Control")).toBe("no-store");

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not Found", { status: 404 })
    );
    const notFoundRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/missing.png"
      )
    );
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers.get("Cache-Control")).toBe("no-store");

    // Rate limit enforcement
    vi.restoreAllMocks();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ip = "203.0.113.222";
    for (let i = 0; i < 60; i++) {
      apiRateLimiter.check(ip);
    }
    const limitedRes = await getLogo(
      makeLogoRequest(
        "https://coin-images.coingecko.com/coins/images/1/large/sol.png",
        ip
      )
    );
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.headers.get("Retry-After")).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
