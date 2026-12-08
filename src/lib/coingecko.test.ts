import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  clearCoinGeckoCache,
  getTokenInfo,
  parseDeveloperHoldingPercentage,
  parseTokenInfoResponse,
} from "./coingecko";

const SAMPLE_SOLANA_MINT = "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr";

function makeRawTokenInfoPayload(developerHoldingPercentage?: unknown) {
  return {
    data: {
      id: `solana_${SAMPLE_SOLANA_MINT}`,
      type: "token",
      attributes: {
        address: SAMPLE_SOLANA_MINT,
        name: "Popcat",
        symbol: "POPCAT",
        decimals: 9,
        gt_score: 88.4,
        gt_verified: true,
        mint_authority: "no",
        freeze_authority: "no",
        ...(developerHoldingPercentage !== undefined
          ? { developer_holding_percentage: developerHoldingPercentage }
          : {}),
      },
    },
  };
}

describe("developer_holding_percentage parsing", () => {
  afterEach(() => {
    clearCoinGeckoCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("parses numeric, zero, decimal string, and percent-suffixed strings cleanly", () => {
    expect(parseDeveloperHoldingPercentage(0)).toBe(0);
    expect(parseDeveloperHoldingPercentage(0.0)).toBe(0);
    expect(parseDeveloperHoldingPercentage(4.5)).toBe(4.5);
    expect(parseDeveloperHoldingPercentage("0")).toBe(0);
    expect(parseDeveloperHoldingPercentage("0.00")).toBe(0);
    expect(parseDeveloperHoldingPercentage("0%")).toBe(0);
    expect(parseDeveloperHoldingPercentage("3.75")).toBe(3.75);
    expect(parseDeveloperHoldingPercentage(" 12.4% ")).toBe(12.4);
  });

  it("returns null for missing, empty, negative, non-finite, or malformed values", () => {
    expect(parseDeveloperHoldingPercentage(null)).toBeNull();
    expect(parseDeveloperHoldingPercentage(undefined)).toBeNull();
    expect(parseDeveloperHoldingPercentage("")).toBeNull();
    expect(parseDeveloperHoldingPercentage("   ")).toBeNull();
    expect(parseDeveloperHoldingPercentage("%")).toBeNull();
    expect(parseDeveloperHoldingPercentage("N/A")).toBeNull();
    expect(parseDeveloperHoldingPercentage(-1.2)).toBeNull();
    expect(parseDeveloperHoldingPercentage("-0.5%")).toBeNull();
    expect(parseDeveloperHoldingPercentage(Number.NaN)).toBeNull();
    expect(parseDeveloperHoldingPercentage(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseDeveloperHoldingPercentage(true)).toBeNull();
    expect(parseDeveloperHoldingPercentage({})).toBeNull();
  });

  it("extracts developerHoldingPercentage from CoinGecko /info payloads across nullable shapes", () => {
    const withNumber = parseTokenInfoResponse(makeRawTokenInfoPayload(2.85));
    expect(withNumber.developerHoldingPercentage).toBe(2.85);
    expect(withNumber.gtScore).toBe(88.4);

    const withZeroString = parseTokenInfoResponse(makeRawTokenInfoPayload("0.0"));
    expect(withZeroString.developerHoldingPercentage).toBe(0);

    const withPercentString = parseTokenInfoResponse(makeRawTokenInfoPayload("6.2%"));
    expect(withPercentString.developerHoldingPercentage).toBe(6.2);

    const withNull = parseTokenInfoResponse(makeRawTokenInfoPayload(null));
    expect(withNull.developerHoldingPercentage).toBeNull();

    const withOmitted = parseTokenInfoResponse(makeRawTokenInfoPayload(undefined));
    expect(withOmitted.developerHoldingPercentage).toBeNull();
  });

  it("fetches and normalizes developer_holding_percentage through getTokenInfo", async () => {
    const prevKey = process.env.COINGECKO_API_KEY;
    process.env.COINGECKO_API_KEY = "test-pro-key";

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(makeRawTokenInfoPayload("1.35")), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    try {
      const info = await getTokenInfo(SAMPLE_SOLANA_MINT, { bypassCache: true });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(info.address).toBe(SAMPLE_SOLANA_MINT);
      expect(info.gtScore).toBe(88.4);
      expect(info.developerHoldingPercentage).toBe(1.35);
    } finally {
      if (prevKey !== undefined) process.env.COINGECKO_API_KEY = prevKey;
      else delete process.env.COINGECKO_API_KEY;
    }
  });
});
