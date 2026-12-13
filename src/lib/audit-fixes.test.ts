import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  formatSpoofSafeCompactUsd,
  formatSpoofSafeSignedUsd,
  formatSpoofSafeUsdPrice,
  shouldSuppressSpoofUsd,
} from "@/lib/spoof-suppression";
import {
  CARD_TOKEN_LOGO_ATTR,
  excludeExternalCardLogo,
  exportCardToPngWithFallback,
  resolveCardLogoUrl,
} from "@/lib/card-export";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE,
  type PoolIntegrityAssessment,
} from "@/lib/costwall-math";
import type { TokenObservatoryResponse } from "@/lib/api-types";
import { HolderLedger } from "@/components/HolderLedger";
import { SmartMoneyPanel } from "@/components/SmartMoneyPanel";
import { EmbedStudioModal } from "@/components/EmbedStudioModal";

const SPOOF_INTEGRITY: PoolIntegrityAssessment = {
  isIlliquidOrSuspectedSpoof: true,
  isSuspectedSpoof: true,
  isIlliquid: true,
  reasons: ["Reported reserve ($216.5M) is severely inflated vs. 24h volume ($59.86)"],
  warningLabel: "Suspected Spoof Pool",
  warningDetail: "Reported reserve ($216.5M) is severely inflated vs. 24h volume ($59.86)",
  liquidityToVolumeRatio: 3_616_772,
  quoteReserveUsd: 12,
};

const ORGANIC_INTEGRITY: PoolIntegrityAssessment = {
  isIlliquidOrSuspectedSpoof: false,
  isSuspectedSpoof: false,
  isIlliquid: false,
  reasons: [],
  warningLabel: null,
  warningDetail: null,
  liquidityToVolumeRatio: 0.5,
  quoteReserveUsd: 1_500_000,
};

const SAMPLE_WHALES: TokenObservatoryResponse["whales"] = {
  lastUpdatedAt: "2026-12-08T12:00:00.000Z",
  keptSupplyPct: 24.5,
  priced: [
    {
      rank: 1,
      address: "WhaleSpoof111111111111111111111111111111111",
      label: null,
      amount: 100_000,
      supplyPct: 12.5,
      averageBuyPriceUsd: 12.34,
      currentValueUsd: 216_500_000,
      costBasisUsd: 1_234_000,
      unrealizedPnlUsd: 215_266_000,
      unrealizedPnlPct: 17444.5,
      priceRatio: 0.0057,
      distanceFromCurrentPct: -99.4,
      zone: "IN_PROFIT",
      totalBuyCount: 3,
      totalSellCount: 1,
      realizedPnlUsd: 987_654,
      explorerUrl: "https://solscan.io/account/WhaleSpoof111111111111111111111111111111111",
      onchainKind: "HUMAN_WALLET",
    },
  ],
  unpriced: [],
};

const SAMPLE_EXCLUDED: TokenObservatoryResponse["excludedAccounts"] = {
  accounts: [
    {
      address: "LpSpoof111111111111111111111111111111111111",
      rank: 2,
      label: "Raydium Pool",
      amount: 500_000,
      percentage: 50.0,
      valueUsd: 999_000_000,
      reason: "LP_POOL",
      matchedRule: "known_token_pool_address",
      onchainKind: "KNOWN_LP_POOL",
      isOnCurve: false,
      ownerProgram: null,
      explorerUrl: "https://solscan.io/account/LpSpoof111111111111111111111111111111111111",
    },
  ],
  counts: {
    LP_POOL: 1,
    BURN_ADDRESS: 0,
    CEX_WALLET: 0,
    VAULT_OR_PROGRAM: 0,
    INVALID_BALANCE: 0,
  },
  excludedSupplyPct: 50.0,
  rpcVerification: {
    rpcEndpoint: "https://api.mainnet-beta.solana.com",
    rpcAttempted: true,
    rpcSucceeded: true,
    rpcError: null,
    checkedCount: 2,
    offCurveCount: 1,
    lpPoolCount: 1,
    programVaultCount: 0,
  },
};

const SAMPLE_TOP_TRADERS: TokenObservatoryResponse["topTraders"] = {
  traders: [
    {
      address: "TraderSpoof11111111111111111111111111111111",
      name: null,
      label: "Early Trader",
      type: null,
      realizedPnlUsd: 5_430_000,
      unrealizedPnlUsd: 8_910_000,
      tokenBalance: 42_000,
      averageBuyPriceUsd: 0.45,
      averageSellPriceUsd: 99.5,
      totalBuyCount: 2,
      totalSellCount: 5,
      totalBuyTokenAmount: 100_000,
      totalSellTokenAmount: 85_000,
      totalBuyUsd: 1_200_000,
      totalSellUsd: 6_630_000,
      explorerUrl: "https://solscan.io/account/TraderSpoof11111111111111111111111111111111",
    },
  ],
  metrics: {
    analyzedTraderCount: 1,
    avgExitRatio: 0.85,
    profitableExitSharePct: 100,
    lossExitSharePct: 0,
    accumulatingTraderSharePct: 0,
    netRealizedPnlUsd: 5_430_000,
  },
};

describe("Spoof-token inflated USD suppression in HolderLedger & SmartMoneyPanel", () => {
  it("suppresses USD values in helper formatters when poolIntegrity flags spoof/illiquid", () => {
    expect(shouldSuppressSpoofUsd(SPOOF_INTEGRITY)).toBe(true);
    expect(shouldSuppressSpoofUsd(ORGANIC_INTEGRITY)).toBe(false);

    expect(formatSpoofSafeCompactUsd(216_500_000, SPOOF_INTEGRITY)).toBe("Suppressed");
    expect(formatSpoofSafeSignedUsd(215_266_000, SPOOF_INTEGRITY)).toBe("Suppressed");
    expect(formatSpoofSafeUsdPrice(12.34, SPOOF_INTEGRITY)).toBe("Suppressed");

    expect(formatSpoofSafeCompactUsd(216_500_000, ORGANIC_INTEGRITY)).toBe("$216.5M");
    expect(formatSpoofSafeSignedUsd(1_250_000, ORGANIC_INTEGRITY)).toBe("+$1.25M");
    expect(formatSpoofSafeUsdPrice(12.34, ORGANIC_INTEGRITY)).toBe("$12.34");
  });

  it("never renders inflated USD valuations in HolderLedger for suspected spoof tokens while preserving supply % and token balances", () => {
    const spoofHtml = renderToStaticMarkup(
      React.createElement(HolderLedger, {
        tokenSymbol: "SPOOF",
        currentPriceUsd: 2165,
        whales: SAMPLE_WHALES,
        excludedAccounts: SAMPLE_EXCLUDED,
        poolIntegrity: SPOOF_INTEGRITY,
      })
    );

    expect(spoofHtml).toContain("Suppressed");
    expect(spoofHtml).toContain("USD Valuations &amp; PnL Suppressed");
    expect(spoofHtml).not.toContain("$216.5M");
    expect(spoofHtml).not.toContain("$215.3M");
    expect(spoofHtml).not.toContain("$1.23M");
    expect(spoofHtml).not.toContain("$987.7K");
    expect(spoofHtml).not.toContain("$12.34");
    // Onchain non-USD facts stay visible
    expect(spoofHtml).toContain("12.50%");
    expect(spoofHtml).toContain("100.0K SPOOF");

    // Organic token renders real USD values normally
    const organicHtml = renderToStaticMarkup(
      React.createElement(HolderLedger, {
        tokenSymbol: "REAL",
        currentPriceUsd: 2165,
        whales: SAMPLE_WHALES,
        excludedAccounts: SAMPLE_EXCLUDED,
        poolIntegrity: ORGANIC_INTEGRITY,
      })
    );
    expect(organicHtml).toContain("$216.5M");
    expect(organicHtml).toContain("+$215.3M");
    expect(organicHtml).toContain("$12.34");
    expect(organicHtml).toContain(
      "Whale unrealized PnL is recomputed as balance × (spot − avg buy price) from CoinGecko top_holders"
    );
  });

  it("never renders inflated trader USD totals or PnL in SmartMoneyPanel for suspected spoof tokens while keeping exit ratios & token balances", () => {
    const spoofHtml = renderToStaticMarkup(
      React.createElement(SmartMoneyPanel, {
        tokenSymbol: "SPOOF",
        holdersChart: {
          points: [],
          trajectory: {
            dataPoints: 0,
            startHolders: null,
            endHolders: null,
            holderDelta: null,
            holderChangePct: null,
            recent7dChangePct: null,
          },
        },
        topTraders: SAMPLE_TOP_TRADERS,
        topPool: null,
        poolIntegrity: SPOOF_INTEGRITY,
      })
    );

    expect(spoofHtml).toContain("Suppressed");
    expect(spoofHtml).toContain("Trader USD PnL &amp; Pricing Suppressed");
    expect(spoofHtml).not.toContain("$5.43M");
    expect(spoofHtml).not.toContain("$8.91M");
    expect(spoofHtml).not.toContain("$1.20M");
    expect(spoofHtml).not.toContain("$6.63M");
    expect(spoofHtml).not.toContain("$99.50");
    // Real non-USD metrics remain live
    expect(spoofHtml).toContain("85% exited");
    expect(spoofHtml).toContain("42.0K");

    const organicHtml = renderToStaticMarkup(
      React.createElement(SmartMoneyPanel, {
        tokenSymbol: "REAL",
        holdersChart: {
          points: [],
          trajectory: {
            dataPoints: 0,
            startHolders: null,
            endHolders: null,
            holderDelta: null,
            holderChangePct: null,
            recent7dChangePct: null,
          },
        },
        topTraders: SAMPLE_TOP_TRADERS,
        topPool: null,
        poolIntegrity: ORGANIC_INTEGRITY,
      })
    );
    expect(organicHtml).toContain("+$5.43M");
    expect(organicHtml).toContain("+$8.91M");
    expect(organicHtml).toContain("$1.20M");
    expect(organicHtml).toContain("$6.63M");
  });
});

describe("PNG card token logo & same-origin /api/logo proxy fallback (EmbedStudioModal)", () => {
  it("routes allowlisted token logo URLs through /api/logo and rejects non-allowlisted hosts", () => {
    expect(
      resolveCardLogoUrl(
        "https://coin-images.coingecko.com/coins/images/1/large/sol.png?1795766808"
      )
    ).toBe(
      "/api/logo?url=https%3A%2F%2Fcoin-images.coingecko.com%2Fcoins%2Fimages%2F1%2Flarge%2Fsol.png%3F1795766808"
    );
    expect(
      resolveCardLogoUrl(
        "https://assets.geckoterminal.com/2qs2ipbm2ofsuqg95spbpojx9lou"
      )
    ).toBe(
      "/api/logo?url=https%3A%2F%2Fassets.geckoterminal.com%2F2qs2ipbm2ofsuqg95spbpojx9lou"
    );
    expect(resolveCardLogoUrl("/coingecko-logo.svg")).toBe("/coingecko-logo.svg");
    // Non-allowlisted hosts, insecure schemes, credentials, and non-443 ports fall back to monogram
    expect(
      resolveCardLogoUrl("https://assets.coingecko.com/coins/images/1/large/sol.png")
    ).toBeNull();
    expect(
      resolveCardLogoUrl("http://coin-images.coingecko.com/coins/images/1/large/sol.png")
    ).toBeNull();
    expect(
      resolveCardLogoUrl("https://user:pass@coin-images.coingecko.com/sol.png")
    ).toBeNull();
    expect(
      resolveCardLogoUrl("https://coin-images.coingecko.com:8443/sol.png")
    ).toBeNull();
    expect(resolveCardLogoUrl("javascript:alert(1)")).toBeNull();
    expect(resolveCardLogoUrl("//evil.example/logo.png")).toBeNull();
    expect(resolveCardLogoUrl("   ")).toBeNull();
    expect(resolveCardLogoUrl(null)).toBeNull();
  });

  it("exports PNG with same-origin proxied logo (with includeQueryParams) first and falls back to monogram emblem on failure", async () => {
    const fakeNode = {} as HTMLElement;
    const baseOpts = {
      width: 1200,
      height: 675,
      pixelRatio: 1,
      backgroundColor: "#090B0E",
    };

    // Case 1: succeeds on first attempt with real token logo and includeQueryParams enabled
    const renderOk = vi.fn().mockResolvedValue("data:image/png;base64,REAL_LOGO");
    const okResult = await exportCardToPngWithFallback(fakeNode, renderOk, baseOpts);
    expect(okResult.dataUrl).toBe("data:image/png;base64,REAL_LOGO");
    expect(okResult.usedMonogramFallback).toBe(false);
    expect(renderOk).toHaveBeenCalledTimes(1);
    expect(renderOk.mock.calls[0]?.[1]?.includeQueryParams).toBe(true);

    // Case 2: first 3 attempts throw errors -> 4th attempt strips only token logo & succeeds
    const renderFallback = vi
      .fn()
      .mockRejectedValueOnce(new Error("Logo fetch failed"))
      .mockRejectedValueOnce(new Error("Cache-busted logo fetch failed"))
      .mockRejectedValueOnce(new Error("Font-skipped logo fetch failed"))
      .mockResolvedValueOnce("data:image/png;base64,MONOGRAM_FALLBACK");

    const fallbackResult = await exportCardToPngWithFallback(
      fakeNode,
      renderFallback,
      baseOpts
    );
    expect(fallbackResult.dataUrl).toBe("data:image/png;base64,MONOGRAM_FALLBACK");
    expect(fallbackResult.usedMonogramFallback).toBe(true);
    expect(renderFallback).toHaveBeenCalledTimes(4);

    const fourthCallOpts = renderFallback.mock.calls[3]?.[1];
    expect(fourthCallOpts?.filter).toBe(excludeExternalCardLogo);
    expect(fourthCallOpts?.includeQueryParams).toBe(true);

    const logoEl = {
      getAttribute: (name: string) =>
        name === CARD_TOKEN_LOGO_ATTR ? "true" : null,
    } as unknown as HTMLElement;
    const otherEl = {
      getAttribute: () => null,
    } as unknown as HTMLElement;
    expect(excludeExternalCardLogo(logoEl)).toBe(false);
    expect(excludeExternalCardLogo(otherEl)).toBe(true);
  });

  it("renders token logo img via same-origin /api/logo?url=... alongside monogram fallback in EmbedStudioModal", () => {
    const sampleData: TokenObservatoryResponse = {
      token: {
        address: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
        name: "Popcat",
        symbol: "POPCAT",
        decimals: 9,
        imageUrl: "https://coin-images.coingecko.com/coins/images/33760/large/image.jpg",
        bannerImageUrl: null,
        coingeckoCoinId: "popcat",
        description: null,
        websites: [],
        twitterHandle: null,
        telegramHandle: null,
        discordUrl: null,
        gtScore: 90,
        gtScoreDetails: null,
        gtVerified: true,
        categories: [],
        mintAuthority: null,
        freezeAuthority: null,
        developerHoldingPercentage: 0,
        holderStats: null,
        priceUsd: 1.0,
        priceChange24hPct: 5.2,
        fdvUsd: 980_000_000,
        marketCapUsd: 980_000_000,
        totalSupply: 980_000_000,
        normalizedTotalSupply: 980_000_000,
        totalReserveInUsd: 10_000_000,
        volume24hUsd: 25_000_000,
        solscanUrl: "https://solscan.io/token/7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
      },
      topPool: null,
      costWall: {
        hasValidPrice: true,
        currentPriceUsd: 1.0,
        buckets: [],
        inProfitBuckets: [],
        underwaterBuckets: [],
        strongestOverhangBucket: null,
        strongestResistanceBucket: null,
        profitOverhangUsd: 1_000_000,
        unrealizedProfitOverhangUsd: 400_000,
        profitOverhangSupplyPct: 12,
        inProfitWhaleCount: 5,
        underwaterResistanceUsd: 200_000,
        underwaterCostBasisUsd: 250_000,
        unrealizedUnderwaterLossUsd: -50_000,
        underwaterResistanceSupplyPct: 3,
        underwaterWhaleCount: 2,
        breakevenValueUsd: 0,
        breakevenSupplyPct: 0,
        breakevenWhaleCount: 0,
        weightedWhaleCostBasisUsd: 0.7,
        medianWhaleCostBasisUsd: 0.72,
        minWhaleCostBasisUsd: 0.2,
        maxWhaleCostBasisUsd: 1.4,
        currentPriceVsWeightedCostBasisPct: 42.8,
        overhangToLiquidityRatio: 0.1,
        resistanceToLiquidityRatio: 0.02,
        costBasisCoveragePct: 65,
        unpricedWhaleCount: 0,
        unpricedSupplyPct: 0,
        unpricedValueUsd: 0,
      },
      whales: SAMPLE_WHALES,
      excludedAccounts: SAMPLE_EXCLUDED,
      topTraders: SAMPLE_TOP_TRADERS,
      holdersChart: {
        points: [],
        trajectory: {
          dataPoints: 0,
          startHolders: null,
          endHolders: null,
          holderDelta: null,
          holderChangePct: null,
          recent7dChangePct: null,
        },
      },
      poolIntegrity: ORGANIC_INTEGRITY,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "HIGH",
        scores: { healthyAccumulation: 80, retailExitLiquidity: 10, whaleCapitulation: 0 },
        normalizedScores: { healthyAccumulation: 89, retailExitLiquidity: 11, whaleCapitulation: 0 },
        availableSignalCount: 5,
        totalSignalCount: 5,
        signals: [],
        traderMetrics: SAMPLE_TOP_TRADERS.metrics,
        holderTrajectory: {
          dataPoints: 0,
          startHolders: null,
          endHolders: null,
          holderDelta: null,
          holderChangePct: null,
          recent7dChangePct: null,
        },
        summary: "Healthy Accumulation (high confidence)",
        disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
      },
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
      provenance: {
        fetchedAt: "2026-12-08T12:00:00.000Z",
        attribution: { text: "Data powered by CoinGecko", url: "https://www.coingecko.com" },
        endpointsCalled: [],
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(EmbedStudioModal, {
        open: true,
        onClose: () => {},
        data: sampleData,
      })
    );

    expect(html).toContain('data-card-token-logo="true"');
    expect(html).toContain(
      "/api/logo?url=https%3A%2F%2Fcoin-images.coingecko.com%2Fcoins%2Fimages%2F33760%2Flarge%2Fimage.jpg"
    );
    expect(html).not.toContain(
      'src="https://coin-images.coingecko.com/coins/images/33760/large/image.jpg"'
    );
    // Guaranteed monogram fallback is always rendered underneath
    expect(html).toContain("POP");

    // When token has no imageUrl, monogram fallback renders without a broken img tag
    const noLogoHtml = renderToStaticMarkup(
      React.createElement(EmbedStudioModal, {
        open: true,
        onClose: () => {},
        data: {
          ...sampleData,
          token: { ...sampleData.token, imageUrl: null },
        },
      })
    );
    expect(noLogoHtml).not.toContain('data-card-token-logo="true"');
    expect(noLogoHtml).toContain("POP");
  });
});

describe("Documentation & leaner wallet dependency hygiene", () => {
  it("documents recomputed whale unrealized PnL formula in methodology constant and README.md", () => {
    expect(WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE).toMatch(
      /balance\s*×\s*\(spot\s*−\s*avg buy price\)/i
    );
    expect(WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE).toContain("top_holders");
    expect(WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE).toContain("unrealized_pnl_usd");

    const readme = fs.readFileSync(path.resolve(process.cwd(), "README.md"), "utf8");
    expect(readme).toMatch(/balance\s*×\s*\(spot\s*−\s*avg buy price\)/i);
    expect(readme).toContain("top_holders");
    expect(readme).toContain("unrealized_pnl_usd");
  });

  it("uses @solana/wallet-adapter-phantom and @solana/wallet-adapter-solflare instead of @solana/wallet-adapter-wallets", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")
    ) as { dependencies?: Record<string, string> };

    expect(pkg.dependencies?.["@solana/wallet-adapter-phantom"]).toBeDefined();
    expect(pkg.dependencies?.["@solana/wallet-adapter-solflare"]).toBeDefined();
    expect(pkg.dependencies?.["@solana/wallet-adapter-wallets"]).toBeUndefined();
    expect(pkg.dependencies?.["@upstash/ratelimit"]).toBeDefined();
    expect(pkg.dependencies?.["@upstash/redis"]).toBeDefined();
  });
});
