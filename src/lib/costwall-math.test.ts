import { describe, expect, it } from "vitest";
import type {
  HolderChartPoint,
  TokenHolderRecord,
  TokenTraderRecord,
} from "./coingecko-types";
import {
  analyzeCostWall,
  assessPoolIntegrity,
  buildCostWallBuckets,
  buildWalletOverlayVerdict,
  classifyMarketRegime,
  compareSafestStructureRows,
  computeHolderTrajectoryMetrics,
  computeUserVsWhales,
  computeWeightedWhaleCostBasis,
  COSTWALL_HEURISTIC_DISCLAIMER,
  EXCLUDED_LEADERBOARD_MAJOR_MINTS,
  filterWhaleHolders,
  findDuplicateSymbols,
  getSafestStructureTier,
  isExcludedLeaderboardMajorToken,
  KNOWN_SOLANA_BURN_ADDRESSES,
  KNOWN_SOLANA_CEX_ADDRESSES,
  KNOWN_SOLANA_LP_AUTHORITIES,
  LEADERBOARD_MIN_COVERAGE_PCT,
  LEADERBOARD_MIN_PRICED_WHALES,
  meetsLeaderboardCoverageGate,
  MIN_COST_BASIS_COVERAGE_PCT,
  MIN_PRICED_WHALE_COUNT,
  MIN_REGIME_COST_BASIS_COVERAGE_PCT,
  MIN_REGIME_PRICED_WHALE_COUNT,
  rankSafestStructureRows,
  rankSearchTokenRows,
  selectPrimaryPool,
  type SafestStructureRankableRow,
} from "./costwall-math";

function makeHolder(overrides: Partial<TokenHolderRecord> & { address: string }): TokenHolderRecord {
  return {
    rank: 1,
    label: null,
    amount: 100_000,
    percentage: 1.0,
    valueUsd: 100_000,
    averageBuyPriceUsd: 0.8,
    totalBuyCount: 5,
    totalSellCount: 1,
    unrealizedPnlUsd: null,
    unrealizedPnlPercentage: null,
    realizedPnlUsd: null,
    realizedPnlPercentage: null,
    explorerUrl: null,
    ...overrides,
  };
}

function makeTrader(overrides: Partial<TokenTraderRecord> & { address: string }): TokenTraderRecord {
  return {
    name: null,
    label: null,
    type: null,
    realizedPnlUsd: 0,
    unrealizedPnlUsd: 0,
    tokenBalance: 0,
    averageBuyPriceUsd: 1.0,
    averageSellPriceUsd: 1.0,
    totalBuyCount: 4,
    totalSellCount: 2,
    totalBuyTokenAmount: 100_000,
    totalSellTokenAmount: 0,
    totalBuyUsd: 100_000,
    totalSellUsd: 0,
    explorerUrl: null,
    ...overrides,
  };
}

function makeHolderChart(counts: number[]): HolderChartPoint[] {
  const startMs = Date.parse("2026-11-01T00:00:00.000Z");
  return counts.map((holders, idx) => {
    const timestampMs = startMs + idx * 86_400_000;
    return {
      timestamp: new Date(timestampMs).toISOString(),
      timestampMs,
      holders,
    };
  });
}

describe("filterWhaleHolders — LP, burn, CEX, and vault exclusion", () => {
  it("filters out known pools, LP authorities/labels, burns, CEX wallets, and vaults while keeping real whales", () => {
    const knownPool = "PoolAddr11111111111111111111111111111111111";
    const burnAddr = Array.from(KNOWN_SOLANA_BURN_ADDRESSES)[0];
    const lpAuthAddr = Array.from(KNOWN_SOLANA_LP_AUTHORITIES)[0];
    const cexAddr = Array.from(KNOWN_SOLANA_CEX_ADDRESSES)[0];

    const holders: TokenHolderRecord[] = [
      makeHolder({ rank: 1, address: knownPool, percentage: 18.0 }),
      makeHolder({ rank: 2, address: lpAuthAddr, percentage: 9.5 }),
      makeHolder({
        rank: 3,
        address: "LpLabelAddr11111111111111111111111111111111",
        label: "Raydium CLMM Pool",
        percentage: 6.0,
      }),
      makeHolder({
        rank: 4,
        address: "PairLabelAddr111111111111111111111111111111",
        label: "BONK / SOL",
        percentage: 3.0,
      }),
      makeHolder({ rank: 5, address: burnAddr, percentage: 5.0 }),
      makeHolder({
        rank: 6,
        address: "BurnLabelAddr111111111111111111111111111111",
        label: "Sol Incinerator Burn",
        percentage: 2.0,
      }),
      makeHolder({ rank: 7, address: cexAddr, percentage: 10.0 }),
      makeHolder({
        rank: 8,
        address: "CexLabelAddr1111111111111111111111111111111",
        label: "Binance Hot Wallet 2",
        percentage: 4.5,
      }),
      makeHolder({
        rank: 9,
        address: "VaultLabelAddr11111111111111111111111111111",
        label: "Streamflow Vesting Vault",
        percentage: 4.0,
      }),
      makeHolder({
        rank: 10,
        address: "ZeroBalAddr11111111111111111111111111111111",
        amount: 0,
        percentage: 0,
      }),
      // Real whales that MUST be kept
      makeHolder({
        rank: 11,
        address: "WhaleAlpha111111111111111111111111111111111",
        label: null,
        percentage: 3.2,
      }),
      makeHolder({
        rank: 12,
        address: "WhaleBeta1111111111111111111111111111111111",
        label: "Wallet 12",
        percentage: 2.8,
      }),
      makeHolder({
        rank: 13,
        address: "WhaleGamma111111111111111111111111111111111",
        label: "Smart Money",
        percentage: 1.5,
      }),
    ];

    const result = filterWhaleHolders(holders, [knownPool]);

    expect(result.whales.map((w) => w.address)).toEqual([
      "WhaleAlpha111111111111111111111111111111111",
      "WhaleBeta1111111111111111111111111111111111",
      "WhaleGamma111111111111111111111111111111111",
    ]);
    expect(result.excluded).toHaveLength(10);
    expect(result.excludedCounts).toEqual({
      LP_POOL: 4,
      BURN_ADDRESS: 2,
      CEX_WALLET: 2,
      VAULT_OR_PROGRAM: 1,
      INVALID_BALANCE: 1,
    });
    expect(result.excludedSupplyPct).toBeCloseTo(62.0, 6);
    expect(result.keptSupplyPct).toBeCloseTo(7.5, 6);
  });

  it("deduplicates repeated holder addresses deterministically", () => {
    const dupAddr = "WhaleDup11111111111111111111111111111111111";
    const result = filterWhaleHolders([
      makeHolder({ rank: 1, address: dupAddr, percentage: 2.5 }),
      makeHolder({ rank: 2, address: dupAddr, percentage: 2.5 }),
    ]);

    expect(result.whales).toHaveLength(1);
    expect(result.keptSupplyPct).toBeCloseTo(2.5, 6);
  });
});

describe("CostWall bucketing, weighted cost-basis, and missing avg buy price handling", () => {
  it("buckets in-profit and underwater whales accurately and reconciles totals 100%", () => {
    const currentPriceUsd = 1.0;
    const holders: TokenHolderRecord[] = [
      // Green (IN_PROFIT)
      makeHolder({
        rank: 1,
        address: "W1_deep_profit",
        amount: 100_000,
        percentage: 1.0,
        averageBuyPriceUsd: 0.2, // ratio 0.20 (<0.25)
      }),
      makeHolder({
        rank: 2,
        address: "W2_mid_profit",
        amount: 200_000,
        percentage: 2.0,
        averageBuyPriceUsd: 0.4, // ratio 0.40 ([0.25, 0.50))
      }),
      makeHolder({
        rank: 3,
        address: "W3_near_profit",
        amount: 300_000,
        percentage: 3.0,
        averageBuyPriceUsd: 0.95, // ratio 0.95 ([0.90, 1.00))
      }),
      // Exact breakeven
      makeHolder({
        rank: 4,
        address: "W4_breakeven",
        amount: 50_000,
        percentage: 0.5,
        averageBuyPriceUsd: 1.0, // ratio 1.00
      }),
      // Red (UNDERWATER)
      makeHolder({
        rank: 5,
        address: "W5_near_underwater",
        amount: 150_000,
        percentage: 1.5,
        averageBuyPriceUsd: 1.08, // ratio 1.08 ((1.00, 1.10])
      }),
      makeHolder({
        rank: 6,
        address: "W6_deep_underwater",
        amount: 250_000,
        percentage: 2.5,
        averageBuyPriceUsd: 2.5, // ratio 2.50 (>2.00)
      }),
    ];

    const analysis = analyzeCostWall({
      currentPriceUsd,
      holders,
      poolLiquidityUsd: 200_000,
    });

    expect(analysis.hasValidPrice).toBe(true);
    expect(analysis.inProfitWhaleCount).toBe(3);
    expect(analysis.underwaterWhaleCount).toBe(2);
    expect(analysis.breakevenWhaleCount).toBe(1);
    expect(analysis.unpricedWhaleCount).toBe(0);
    expect(analysis.costBasisCoveragePct).toBeCloseTo(100, 6);

    // Profit overhang totals
    expect(analysis.profitOverhangUsd).toBeCloseTo(600_000, 6);
    expect(analysis.profitOverhangSupplyPct).toBeCloseTo(6.0, 6);
    // Pure unrealized profit = 100k*(1-0.2) + 200k*(1-0.4) + 300k*(1-0.95) = 80k + 120k + 15k = 215k
    expect(analysis.unrealizedProfitOverhangUsd).toBeCloseTo(215_000, 6);

    // Underwater resistance totals
    expect(analysis.underwaterResistanceUsd).toBeCloseTo(400_000, 6);
    expect(analysis.underwaterResistanceSupplyPct).toBeCloseTo(4.0, 6);
    // Underwater cost basis = 150k*1.08 + 250k*2.5 = 162k + 625k = 787k
    expect(analysis.underwaterCostBasisUsd).toBeCloseTo(787_000, 6);
    // Unrealized loss = 400k - 787k = -387k
    expect(analysis.unrealizedUnderwaterLossUsd).toBeCloseTo(-387_000, 6);

    // Exact bucket reconciliation invariant
    const greenSumUsd = analysis.inProfitBuckets.reduce((s, b) => s + b.valueUsd, 0);
    const greenSumPct = analysis.inProfitBuckets.reduce((s, b) => s + b.supplyPct, 0);
    const redSumUsd = analysis.underwaterBuckets.reduce((s, b) => s + b.valueUsd, 0);
    const redSumPct = analysis.underwaterBuckets.reduce((s, b) => s + b.supplyPct, 0);

    expect(greenSumUsd).toBeCloseTo(analysis.profitOverhangUsd, 6);
    expect(greenSumPct).toBeCloseTo(analysis.profitOverhangSupplyPct, 6);
    expect(redSumUsd).toBeCloseTo(analysis.underwaterResistanceUsd, 6);
    expect(redSumPct).toBeCloseTo(analysis.underwaterResistanceSupplyPct, 6);

    // Strongest walls
    expect(analysis.strongestOverhangBucket?.id).toBe("in_profit_0_10");
    expect(analysis.strongestOverhangBucket?.color).toBe("green");
    expect(analysis.strongestResistanceBucket?.id).toBe("underwater_gt_100");
    expect(analysis.strongestResistanceBucket?.color).toBe("red");

    // Liquidity ratios
    expect(analysis.overhangToLiquidityRatio).toBeCloseTo(3.0, 6);
    expect(analysis.resistanceToLiquidityRatio).toBeCloseTo(2.0, 6);

    // Token-weighted whale cost basis:
    // (100k*0.2 + 200k*0.4 + 300k*0.95 + 50k*1.0 + 150k*1.08 + 250k*2.5) / 1,050,000
    // = (20k + 80k + 285k + 50k + 162k + 625k) / 1,050,000 = 1,222,000 / 1,050,000
    expect(analysis.weightedWhaleCostBasisUsd).toBeCloseTo(1_222_000 / 1_050_000, 6);
    // Weighted median: total 1,050,000 -> half = 525,000; cumulative: 100k(0.2), 300k(0.4), 600k(0.95) -> 0.95
    expect(analysis.medianWhaleCostBasisUsd).toBeCloseTo(0.95, 6);
  });

  it("excludes whales with missing, zero, negative, or NaN average_buy_price_usd without fabricating numbers", () => {
    const holders: TokenHolderRecord[] = [
      makeHolder({
        rank: 1,
        address: "WhaleMissingNull",
        amount: 300_000,
        percentage: 3.0,
        averageBuyPriceUsd: null,
      }),
      makeHolder({
        rank: 2,
        address: "WhaleMissingZero",
        amount: 100_000,
        percentage: 1.0,
        averageBuyPriceUsd: 0,
      }),
      makeHolder({
        rank: 3,
        address: "WhaleMissingNeg",
        amount: 100_000,
        percentage: 1.0,
        averageBuyPriceUsd: -0.5,
      }),
      makeHolder({
        rank: 4,
        address: "WhaleMissingNaN",
        amount: 100_000,
        percentage: 1.0,
        averageBuyPriceUsd: Number.NaN,
      }),
      makeHolder({
        rank: 5,
        address: "WhaleValid",
        amount: 400_000,
        percentage: 4.0,
        averageBuyPriceUsd: 0.5,
      }),
    ];

    const analysis = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders,
    });

    expect(analysis.pricedWhales).toHaveLength(1);
    expect(analysis.unpricedWhaleCount).toBe(4);
    expect(analysis.unpricedSupplyPct).toBeCloseTo(6.0, 6);
    expect(analysis.costBasisCoveragePct).toBeCloseTo(40.0, 6);
    expect(analysis.weightedWhaleCostBasisUsd).toBeCloseTo(0.5, 6);
    expect(analysis.profitOverhangUsd).toBeCloseTo(400_000, 6);
  });

  it("handles ALL whales missing average_buy_price_usd cleanly with null cost-basis stats", () => {
    const holders: TokenHolderRecord[] = [
      makeHolder({ rank: 1, address: "NoCost1", amount: 50_000, percentage: 5, averageBuyPriceUsd: null }),
      makeHolder({ rank: 2, address: "NoCost2", amount: 50_000, percentage: 5, averageBuyPriceUsd: null }),
    ];

    const analysis = analyzeCostWall({
      currentPriceUsd: 2.0,
      holders,
      userEntryPriceUsd: 1.5,
    });

    expect(analysis.pricedWhales).toHaveLength(0);
    expect(analysis.unpricedWhaleCount).toBe(2);
    expect(analysis.costBasisCoveragePct).toBe(0);
    expect(analysis.weightedWhaleCostBasisUsd).toBeNull();
    expect(analysis.medianWhaleCostBasisUsd).toBeNull();
    expect(analysis.strongestOverhangBucket).toBeNull();
    expect(analysis.strongestResistanceBucket).toBeNull();
    expect(analysis.userVsWhales).toBeNull();
    expect(analysis.profitOverhangUsd).toBe(0);
    expect(analysis.underwaterResistanceUsd).toBe(0);
  });

  it("handles zero or invalid currentPriceUsd safely with zero NaN/Infinity", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 0,
      holders: [makeHolder({ address: "W1", averageBuyPriceUsd: 0.5 })],
    });

    expect(analysis.hasValidPrice).toBe(false);
    expect(analysis.buckets).toEqual([]);
    expect(analysis.pricedWhales).toHaveLength(0);
    expect(analysis.weightedWhaleCostBasisUsd).toBeNull();
    expect(buildCostWallBuckets([], -1)).toEqual([]);
  });

  it("handles 0 pool liquidity cleanly without division by zero or Infinity", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({
          rank: 1,
          address: "WhaleA",
          amount: 500_000,
          percentage: 5.0,
          averageBuyPriceUsd: 0.25,
        }),
      ],
      poolLiquidityUsd: 0,
      lockedLiquidityPercentage: 0,
    });

    expect(analysis.overhangToLiquidityRatio).toBeNull();
    expect(analysis.resistanceToLiquidityRatio).toBeNull();
    expect(Number.isNaN(analysis.profitOverhangUsd)).toBe(false);

    const liqSignal = analysis.regime.signals.find((s) => s.id === "locked_liquidity");
    expect(liqSignal?.available).toBe(true);
    expect(liqSignal?.valueDisplay).toBe("$0 liquidity");
    expect(liqSignal?.favoredRegime).toBe("Retail Exit-Liquidity");
  });

  it("falls back to supplyPct weighting when token amounts are zero", () => {
    const stats = computeWeightedWhaleCostBasis([
      {
        rank: 1,
        address: "A",
        label: null,
        amount: 0,
        supplyPct: 2,
        averageBuyPriceUsd: 1.0,
        currentValueUsd: 20,
        costBasisUsd: 20,
        unrealizedPnlUsd: 0,
        unrealizedPnlPct: 0,
        priceRatio: 1,
        distanceFromCurrentPct: 0,
        zone: "AT_BREAKEVEN",
        totalBuyCount: null,
        totalSellCount: null,
        realizedPnlUsd: null,
        explorerUrl: null,
      },
      {
        rank: 2,
        address: "B",
        label: null,
        amount: 0,
        supplyPct: 6,
        averageBuyPriceUsd: 3.0,
        currentValueUsd: 60,
        costBasisUsd: 60,
        unrealizedPnlUsd: 0,
        unrealizedPnlPct: 0,
        priceRatio: 1,
        distanceFromCurrentPct: 0,
        zone: "AT_BREAKEVEN",
        totalBuyCount: null,
        totalSellCount: null,
        realizedPnlUsd: null,
        explorerUrl: null,
      },
    ]);

    // (2*1 + 6*3) / 8 = 20 / 8 = 2.5
    expect(stats.weightedMeanUsd).toBeCloseTo(2.5, 6);
    expect(stats.weightedMedianUsd).toBeCloseTo(3.0, 6);
  });
});

describe("computeUserVsWhales — You vs. Whales percentile edge cases", () => {
  const sampleHolders: TokenHolderRecord[] = [
    makeHolder({ rank: 1, address: "W1", amount: 100_000, percentage: 1.0, averageBuyPriceUsd: 0.5 }),
    makeHolder({ rank: 2, address: "W2", amount: 300_000, percentage: 3.0, averageBuyPriceUsd: 1.0 }),
    makeHolder({ rank: 3, address: "W3", amount: 600_000, percentage: 6.0, averageBuyPriceUsd: 2.0 }),
  ];

  it("handles user entry BELOW all whales (100th percentile / Rank #1)", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.5,
      holders: sampleHolders,
      userEntryPriceUsd: 0.25,
    });

    const uvw = analysis.userVsWhales;
    expect(uvw).not.toBeNull();
    expect(uvw!.cheaperThanWhaleCountPct).toBeCloseTo(100, 6);
    expect(uvw!.cheaperThanWhaleSupplyPct).toBeCloseTo(100, 6);
    expect(uvw!.whaleSupplyBelowUserPct).toBeCloseTo(0, 6);
    expect(uvw!.whalesWithHigherEntryCount).toBe(3);
    expect(uvw!.whalesWithLowerEntryCount).toBe(0);
    expect(uvw!.rankAmongWhales).toBe(1);
    expect(uvw!.totalComparedWallets).toBe(4);
    expect(uvw!.positioningTier).toBe("EARLY_WHALE");
    expect(uvw!.userUnrealizedPnlPct).toBeCloseTo(500, 6); // (1.5 - 0.25)/0.25 * 100
    expect(uvw!.whalesBelowUnrealizedProfitUsd).toBe(0);
    expect(buildWalletOverlayVerdict(uvw!)).toContain("0% of tracked top-40 whales bought below you");
  });

  it("handles user entry ABOVE all whales (0th percentile / Rank N+1 / Top-Tick)", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.5,
      holders: sampleHolders,
      userEntryPriceUsd: 3.0,
    });

    const uvw = analysis.userVsWhales;
    expect(uvw).not.toBeNull();
    expect(uvw!.cheaperThanWhaleCountPct).toBeCloseTo(0, 6);
    expect(uvw!.cheaperThanWhaleSupplyPct).toBeCloseTo(0, 6);
    expect(uvw!.whaleSupplyBelowUserPct).toBeCloseTo(100, 6);
    expect(uvw!.whalesWithHigherEntryCount).toBe(0);
    expect(uvw!.whalesWithLowerEntryCount).toBe(3);
    expect(uvw!.rankAmongWhales).toBe(4);
    expect(uvw!.totalComparedWallets).toBe(4);
    expect(uvw!.positioningTier).toBe("TOP_TICK");
    expect(uvw!.userUnrealizedPnlPct).toBeCloseTo(-50, 6); // (1.5 - 3.0)/3.0 * 100
    // W1 (+$100k) + W2 (+$150k) are in profit below user; W3 (-$300k) is underwater and must NOT offset positive profit
    expect(uvw!.whalesBelowUnrealizedProfitUsd).toBeCloseTo(250_000, 6);
    const verdict = buildWalletOverlayVerdict(uvw!);
    expect(verdict).toContain("$3.0000");
    expect(verdict).toContain("100.0%");
    expect(verdict).toContain("+$250.0K unrealized profit");
  });

  it("distinguishes supply-weighted vs count-weighted percentiles in the middle", () => {
    // User enters at $1.20 -> cheaper than W3 (600k / 1,000k = 60% supply, 1/3 = 33.33% count)
    // Higher than W1 (100k) + W2 (300k) = 40% supply, 2/3 = 66.67% count
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.5,
      holders: sampleHolders,
      userEntryPriceUsd: 1.2,
    });

    const uvw = analysis.userVsWhales!;
    expect(uvw.cheaperThanWhaleCountPct).toBeCloseTo((1 / 3) * 100, 6);
    expect(uvw.cheaperThanWhaleSupplyPct).toBeCloseTo(60, 6);
    expect(uvw.whaleSupplyBelowUserPct).toBeCloseTo(40, 6);
    expect(uvw.rankAmongWhales).toBe(3);
    expect(uvw.positioningTier).toBe("MID_PACK");
    // W1 (100k * (1.5 - 0.5) = +$100k) + W2 (300k * (1.5 - 1.0) = +$150k) = +$250k
    expect(uvw.whalesBelowUnrealizedProfitUsd).toBeCloseTo(250_000, 6);
    const verdict = buildWalletOverlayVerdict(uvw);
    expect(verdict).toBe(
      "Your entry is $1.2000 — 40.0% of tracked top-40 whale supply bought below you and sits on +$250.0K unrealized profit."
    );
  });

  it("computes whalesBelowUnrealizedProfitUsd as 0 when all whales below user entry are underwater at spot", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 0.4,
      holders: sampleHolders,
      userEntryPriceUsd: 1.2,
    });

    const uvw = analysis.userVsWhales!;
    expect(uvw.whalesWithLowerEntryCount).toBe(2);
    expect(uvw.whaleSupplyBelowUserPct).toBeCloseTo(40, 6);
    expect(uvw.whalesBelowUnrealizedProfitUsd).toBe(0);
    const verdict = buildWalletOverlayVerdict(uvw);
    expect(verdict).toContain("$0 unrealized profit");
  });

  it("accounts for exact ties cleanly so supply shares sum to 100%", () => {
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.5,
      holders: sampleHolders,
      userEntryPriceUsd: 1.0, // exact tie with W2 (30% of whale supply)
    });

    const uvw = analysis.userVsWhales!;
    expect(uvw.whalesAtSameEntryCount).toBe(1);
    expect(uvw.whaleSupplyBelowUserPct).toBeCloseTo(10, 6);
    expect(uvw.whaleSupplyAtUserPct).toBeCloseTo(30, 6);
    expect(uvw.cheaperThanWhaleSupplyPct).toBeCloseTo(60, 6);
    expect(
      uvw.whaleSupplyBelowUserPct + uvw.whaleSupplyAtUserPct + uvw.cheaperThanWhaleSupplyPct
    ).toBeCloseTo(100, 6);
  });

  it("excludes userWalletAddress from peer whales to prevent self-comparison precision drift", () => {
    // W2 has averageBuyPriceUsd=1.0 in top_holders, while wallet/pnl returns slightly higher float precision
    const analysis = analyzeCostWall({
      currentPriceUsd: 1.5,
      holders: sampleHolders,
      userEntryPriceUsd: 1.0000000000004,
      userWalletAddress: "W2",
    });

    const uvw = analysis.userVsWhales!;
    // Peers are only W1 (100k @ 0.5) and W3 (600k @ 2.0) -> total compared = 2 peers + 1 user = 3
    expect(uvw.totalComparedWallets).toBe(3);
    expect(uvw.whalesWithLowerEntryCount).toBe(1);
    expect(uvw.whalesWithHigherEntryCount).toBe(1);
    expect(uvw.rankAmongWhales).toBe(2);
    expect(uvw.cheaperThanWhaleSupplyPct).toBeCloseTo((600_000 / 700_000) * 100, 6);
    // Only peer W1 (100k * (1.5 - 0.5) = +$100k) is below W2; W2 itself is excluded
    expect(uvw.whalesBelowUnrealizedProfitUsd).toBeCloseTo(100_000, 6);
  });

  it("returns null for missing, zero, or negative user entry price", () => {
    const analysis = analyzeCostWall({ currentPriceUsd: 1.5, holders: sampleHolders });
    expect(
      computeUserVsWhales({
        userEntryPriceUsd: null,
        pricedWhales: analysis.pricedWhales,
        currentPriceUsd: 1.5,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
      })
    ).toBeNull();
    expect(
      computeUserVsWhales({
        userEntryPriceUsd: 0,
        pricedWhales: analysis.pricedWhales,
        currentPriceUsd: 1.5,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
      })
    ).toBeNull();
    expect(
      computeUserVsWhales({
        userEntryPriceUsd: -1,
        pricedWhales: analysis.pricedWhales,
        currentPriceUsd: 1.5,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
      })
    ).toBeNull();
  });
});

describe("classifyMarketRegime — transparent regime classification", () => {
  it("classifies Healthy Accumulation when top traders hold, holders grow, net buys are positive, and LP is locked", () => {
    const traders: TokenTraderRecord[] = [
      makeTrader({
        address: "T1",
        totalBuyTokenAmount: 100_000,
        totalSellTokenAmount: 10_000,
        tokenBalance: 90_000,
        realizedPnlUsd: 2_000,
      }),
      makeTrader({
        address: "T2",
        totalBuyTokenAmount: 80_000,
        totalSellTokenAmount: 5_000,
        tokenBalance: 75_000,
        realizedPnlUsd: 1_000,
      }),
      makeTrader({
        address: "T3",
        totalBuyTokenAmount: 50_000,
        totalSellTokenAmount: 0,
        tokenBalance: 50_000,
        realizedPnlUsd: 0,
      }),
    ];

    const holdersChart = makeHolderChart([10_000, 10_500, 11_200, 12_400]);

    const analysis = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 50_000, percentage: 5.0, averageBuyPriceUsd: 0.92 }),
        makeHolder({ rank: 2, address: "W2", amount: 45_000, percentage: 4.5, averageBuyPriceUsd: 1.05 }),
        makeHolder({ rank: 3, address: "W3", amount: 40_000, percentage: 4.0, averageBuyPriceUsd: 0.97 }),
      ],
      topTraders: traders,
      holdersChart,
      netBuyVolume24hUsd: 85_000,
      volume24hUsd: 500_000,
      poolLiquidityUsd: 400_000,
      lockedLiquidityPercentage: 92.5,
    });

    expect(analysis.regime.classification).toBe("Healthy Accumulation");
    expect(analysis.regime.confidence).toBe("HIGH");
    expect(analysis.regime.availableSignalCount).toBe(5);
    expect(analysis.regime.scores.healthyAccumulation).toBeGreaterThan(
      analysis.regime.scores.retailExitLiquidity
    );
    expect(analysis.regime.scores.healthyAccumulation).toBeGreaterThan(
      analysis.regime.scores.whaleCapitulation
    );
    expect(analysis.regime.disclaimer).toBe(COSTWALL_HEURISTIC_DISCLAIMER);
  });

  it("classifies Retail Exit-Liquidity when top traders exit profitably into rising retail holders with heavy profit overhang", () => {
    const traders: TokenTraderRecord[] = [
      makeTrader({
        address: "T1",
        totalBuyTokenAmount: 200_000,
        totalSellTokenAmount: 190_000,
        tokenBalance: 10_000,
        realizedPnlUsd: 140_000,
        totalBuyUsd: 40_000,
        totalSellUsd: 180_000,
      }),
      makeTrader({
        address: "T2",
        totalBuyTokenAmount: 150_000,
        totalSellTokenAmount: 145_000,
        tokenBalance: 5_000,
        realizedPnlUsd: 95_000,
        totalBuyUsd: 30_000,
        totalSellUsd: 125_000,
      }),
      makeTrader({
        address: "T3",
        totalBuyTokenAmount: 100_000,
        totalSellTokenAmount: 85_000,
        tokenBalance: 15_000,
        realizedPnlUsd: 50_000,
        totalBuyUsd: 25_000,
        totalSellUsd: 75_000,
      }),
    ];

    // Retail holder count climbing rapidly while smart traders cash out
    const holdersChart = makeHolderChart([8_000, 9_500, 11_000, 14_000]);

    const analysis = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 1_200_000, percentage: 12.0, averageBuyPriceUsd: 0.15 }),
        makeHolder({ rank: 2, address: "W2", amount: 900_000, percentage: 9.0, averageBuyPriceUsd: 0.22 }),
        makeHolder({ rank: 3, address: "W3", amount: 500_000, percentage: 5.0, averageBuyPriceUsd: 0.30 }),
      ],
      topTraders: traders,
      holdersChart,
      netBuyVolume24hUsd: -90_000,
      volume24hUsd: 800_000,
      poolLiquidityUsd: 300_000,
      lockedLiquidityPercentage: 18.0,
    });

    expect(analysis.regime.classification).toBe("Retail Exit-Liquidity");
    expect(analysis.regime.confidence).toBe("HIGH");

    const holderSignal = analysis.regime.signals.find((s) => s.id === "holder_trajectory_30d");
    expect(holderSignal?.favoredRegime).toBe("Retail Exit-Liquidity");
  });

  it("classifies Whale Capitulation when traders realize losses, holders shrink, net buys are negative, and supply is underwater", () => {
    const traders: TokenTraderRecord[] = [
      makeTrader({
        address: "T1",
        totalBuyTokenAmount: 200_000,
        totalSellTokenAmount: 160_000,
        tokenBalance: 40_000,
        realizedPnlUsd: -85_000,
        totalBuyUsd: 160_000,
        totalSellUsd: 75_000,
      }),
      makeTrader({
        address: "T2",
        totalBuyTokenAmount: 150_000,
        totalSellTokenAmount: 130_000,
        tokenBalance: 20_000,
        realizedPnlUsd: -60_000,
        totalBuyUsd: 110_000,
        totalSellUsd: 50_000,
      }),
    ];

    const holdersChart = makeHolderChart([20_000, 18_500, 17_000, 15_200]);

    const analysis = analyzeCostWall({
      currentPriceUsd: 0.4,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 1_000_000, percentage: 10.0, averageBuyPriceUsd: 1.2 }),
        makeHolder({ rank: 2, address: "W2", amount: 800_000, percentage: 8.0, averageBuyPriceUsd: 0.95 }),
        makeHolder({ rank: 3, address: "W3", amount: 600_000, percentage: 6.0, averageBuyPriceUsd: 0.85 }),
      ],
      topTraders: traders,
      holdersChart,
      netBuyVolume24hUsd: -120_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 250_000,
      lockedLiquidityPercentage: 12.0,
    });

    expect(analysis.regime.classification).toBe("Whale Capitulation");
    expect(analysis.regime.confidence).toBe("HIGH");
    expect(analysis.underwaterResistanceSupplyPct).toBeCloseTo(24.0, 6);
  });

  it("returns Insufficient Data when no live signals are available", () => {
    const regime = classifyMarketRegime({
      profitOverhangSupplyPct: 0,
      underwaterResistanceSupplyPct: 0,
      overhangToLiquidityRatio: null,
      pricedWhaleCount: 0,
    });

    expect(regime.classification).toBe("Insufficient Data");
    expect(regime.confidence).toBe("INSUFFICIENT_DATA");
    expect(regime.availableSignalCount).toBe(0);
  });

  it("is 100% deterministic for identical inputs", () => {
    const input = {
      currentPriceUsd: 0.75,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 250_000, percentage: 2.5, averageBuyPriceUsd: 0.4 }),
        makeHolder({ rank: 2, address: "W2", amount: 300_000, percentage: 3.0, averageBuyPriceUsd: 1.1 }),
      ],
      topTraders: [
        makeTrader({
          address: "T1",
          totalBuyTokenAmount: 100_000,
          totalSellTokenAmount: 20_000,
          tokenBalance: 80_000,
          realizedPnlUsd: 5_000,
        }),
      ],
      holdersChart: makeHolderChart([5_000, 5_400, 5_900]),
      netBuyVolume24hUsd: 24_000,
      volume24hUsd: 300_000,
      poolLiquidityUsd: 180_000,
      lockedLiquidityPercentage: 85,
      userEntryPriceUsd: 0.6,
    };

    const run1 = analyzeCostWall(input);
    const run2 = analyzeCostWall(input);
    expect(run1).toEqual(run2);
  });

  it("enforces strict coverage gate: returns Insufficient Data when pricedWhaleCount < 3 (including 0% coverage)", () => {
    const bullishTraders: TokenTraderRecord[] = [
      makeTrader({ address: "T1", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 0, tokenBalance: 100_000 }),
      makeTrader({ address: "T2", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 10_000, tokenBalance: 90_000 }),
    ];
    const growingHolders = makeHolderChart([10_000, 11_000, 12_500, 14_000]);

    // 0% priced-whale coverage (e.g., TRUMP / RAY unpriced holders)
    const zeroCoverage = analyzeCostWall({
      currentPriceUsd: 5.0,
      holders: [
        makeHolder({ rank: 1, address: "U1", amount: 500_000, percentage: 10, averageBuyPriceUsd: null }),
        makeHolder({ rank: 2, address: "U2", amount: 400_000, percentage: 8, averageBuyPriceUsd: null }),
        makeHolder({ rank: 3, address: "U3", amount: 300_000, percentage: 6, averageBuyPriceUsd: null }),
      ],
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 250_000,
      volume24hUsd: 2_000_000,
      poolLiquidityUsd: 5_000_000,
      lockedLiquidityPercentage: 95,
    });

    expect(zeroCoverage.pricedWhales).toHaveLength(0);
    expect(zeroCoverage.costBasisCoveragePct).toBe(0);
    expect(zeroCoverage.regime.classification).toBe("Insufficient Data");
    expect(zeroCoverage.regime.confidence).toBe("INSUFFICIENT_DATA");

    // 2 priced whales (< 3 threshold) even with 100% coverage -> still Insufficient Data
    const twoWhales = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 100_000, percentage: 5, averageBuyPriceUsd: 0.95 }),
        makeHolder({ rank: 2, address: "W2", amount: 100_000, percentage: 5, averageBuyPriceUsd: 1.02 }),
      ],
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 120_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 400_000,
      lockedLiquidityPercentage: 90,
    });

    expect(twoWhales.pricedWhales).toHaveLength(2);
    expect(twoWhales.regime.classification).toBe("Insufficient Data");
    expect(twoWhales.regime.confidence).toBe("INSUFFICIENT_DATA");

    // 3 priced whales but < 10% cost-basis supply coverage (e.g. 5.4% like Fartcoin) -> ALWAYS Insufficient Data
    const lowCoverage = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({ rank: 1, address: "GiantUnpriced", amount: 946_000, percentage: 30, averageBuyPriceUsd: null }),
        makeHolder({ rank: 2, address: "Tiny1", amount: 18_000, percentage: 0.6, averageBuyPriceUsd: 0.9 }),
        makeHolder({ rank: 3, address: "Tiny2", amount: 18_000, percentage: 0.6, averageBuyPriceUsd: 0.95 }),
        makeHolder({ rank: 4, address: "Tiny3", amount: 18_000, percentage: 0.6, averageBuyPriceUsd: 1.05 }),
      ],
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 100_000,
      volume24hUsd: 500_000,
      poolLiquidityUsd: 400_000,
      lockedLiquidityPercentage: 90,
    });

    expect(lowCoverage.pricedWhales).toHaveLength(3);
    expect(lowCoverage.costBasisCoveragePct).toBeCloseTo(5.4, 4);
    expect(lowCoverage.regime.classification).toBe("Insufficient Data");
    expect(lowCoverage.regime.confidence).toBe("INSUFFICIENT_DATA");
  });

  it("caps confidence at LOW for 10% <= coverage < 20% even with 5 strong bullish signals", () => {
    const bullishTraders: TokenTraderRecord[] = [
      makeTrader({ address: "T1", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 0, tokenBalance: 100_000 }),
      makeTrader({ address: "T2", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 10_000, tokenBalance: 90_000 }),
    ];
    const growingHolders = makeHolderChart([10_000, 11_000, 12_500, 14_000]);

    // 15% coverage (150k priced / 1,000k total) across 3 whales + 5 available signals
    const coverage15 = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders: [
        makeHolder({ rank: 1, address: "UnpricedBig", amount: 850_000, percentage: 25, averageBuyPriceUsd: null }),
        makeHolder({ rank: 2, address: "Priced1", amount: 50_000, percentage: 2.0, averageBuyPriceUsd: 0.92 }),
        makeHolder({ rank: 3, address: "Priced2", amount: 50_000, percentage: 2.0, averageBuyPriceUsd: 1.05 }),
        makeHolder({ rank: 4, address: "Priced3", amount: 50_000, percentage: 2.0, averageBuyPriceUsd: 0.98 }),
      ],
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 500_000,
      lockedLiquidityPercentage: 92,
    });

    expect(coverage15.costBasisCoveragePct).toBeCloseTo(15.0, 4);
    expect(coverage15.regime.availableSignalCount).toBe(5);
    expect(coverage15.regime.classification).toBe("Healthy Accumulation");
    expect(coverage15.regime.confidence).toBe("LOW");

    // 19.9% coverage is still strictly capped at LOW
    const coverage199 = classifyMarketRegime({
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 500_000,
      lockedLiquidityPercentage: 92,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.3,
      pricedWhaleCount: 5,
      costBasisCoveragePct: 19.9,
    });
    expect(coverage199.classification).toBe("Healthy Accumulation");
    expect(coverage199.confidence).toBe("LOW");
  });

  it("caps confidence at MEDIUM for 20% <= coverage < 35% and allows HIGH only at >= 35% with >= 4 signals", () => {
    const bullishTraders: TokenTraderRecord[] = [
      makeTrader({ address: "T1", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 0, tokenBalance: 100_000 }),
      makeTrader({ address: "T2", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 10_000, tokenBalance: 90_000 }),
    ];
    const growingHolders = makeHolderChart([10_000, 11_000, 12_500, 14_000]);

    // 20% coverage with 5 strong signals -> capped at MEDIUM (cannot be HIGH)
    const coverage20 = classifyMarketRegime({
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 500_000,
      lockedLiquidityPercentage: 92,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.3,
      pricedWhaleCount: 5,
      costBasisCoveragePct: 20,
    });
    expect(coverage20.classification).toBe("Healthy Accumulation");
    expect(coverage20.confidence).toBe("MEDIUM");

    // 34.9% coverage with 5 strong signals -> still capped at MEDIUM
    const coverage349 = classifyMarketRegime({
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 500_000,
      lockedLiquidityPercentage: 92,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.3,
      pricedWhaleCount: 5,
      costBasisCoveragePct: 34.9,
    });
    expect(coverage349.classification).toBe("Healthy Accumulation");
    expect(coverage349.confidence).toBe("MEDIUM");

    // 35% coverage with only 3 signals -> MEDIUM (requires >= 4 signals for HIGH)
    const coverage35ThreeSignals = classifyMarketRegime({
      topTraders: bullishTraders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: null,
      pricedWhaleCount: 5,
      costBasisCoveragePct: 35,
    });
    expect(coverage35ThreeSignals.availableSignalCount).toBe(3);
    expect(coverage35ThreeSignals.classification).toBe("Healthy Accumulation");
    expect(coverage35ThreeSignals.confidence).toBe("MEDIUM");

    // 35% coverage with 4+ signals and wide margin -> HIGH
    const coverage35FourSignals = classifyMarketRegime({
      topTraders: bullishTraders,
      holdersChart: growingHolders,
      netBuyVolume24hUsd: 150_000,
      volume24hUsd: 600_000,
      poolLiquidityUsd: 500_000,
      lockedLiquidityPercentage: 92,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.3,
      pricedWhaleCount: 5,
      costBasisCoveragePct: 35,
    });
    expect(coverage35FourSignals.availableSignalCount).toBe(5);
    expect(coverage35FourSignals.classification).toBe("Healthy Accumulation");
    expect(coverage35FourSignals.confidence).toBe("HIGH");
  });

  it("returns Insufficient Data below the unified 15% coverage gate (14.99% boundary) even with 10 priced whales", () => {
    expect(MIN_REGIME_COST_BASIS_COVERAGE_PCT).toBe(MIN_COST_BASIS_COVERAGE_PCT);
    expect(LEADERBOARD_MIN_COVERAGE_PCT).toBe(MIN_COST_BASIS_COVERAGE_PCT);
    expect(MIN_COST_BASIS_COVERAGE_PCT).toBe(15);
    expect(MIN_REGIME_PRICED_WHALE_COUNT).toBe(MIN_PRICED_WHALE_COUNT);
    expect(LEADERBOARD_MIN_PRICED_WHALES).toBe(MIN_PRICED_WHALE_COUNT);

    const belowGate = classifyMarketRegime({
      topTraders: [
        makeTrader({ address: "T1", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 0, tokenBalance: 100_000 }),
      ],
      holdersChart: makeHolderChart([1_000, 1_200, 1_500]),
      netBuyVolume24hUsd: 50_000,
      volume24hUsd: 250_000,
      poolLiquidityUsd: 200_000,
      lockedLiquidityPercentage: 90,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.2,
      pricedWhaleCount: 10,
      costBasisCoveragePct: 14.99,
    });
    expect(belowGate.classification).toBe("Insufficient Data");
    expect(belowGate.confidence).toBe("INSUFFICIENT_DATA");
    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 10,
        costBasisCoveragePct: 14.99,
        isIlliquidOrSuspectedSpoof: false,
      })
    ).toBe(false);

    // Exactly at 15% passes BOTH regime gate and leaderboard gate identically
    const atGate = classifyMarketRegime({
      topTraders: [
        makeTrader({ address: "T1", totalBuyTokenAmount: 100_000, totalSellTokenAmount: 0, tokenBalance: 100_000 }),
      ],
      holdersChart: makeHolderChart([1_000, 1_200, 1_500]),
      netBuyVolume24hUsd: 50_000,
      volume24hUsd: 250_000,
      poolLiquidityUsd: 200_000,
      lockedLiquidityPercentage: 90,
      profitOverhangSupplyPct: 4,
      underwaterResistanceSupplyPct: 4,
      overhangToLiquidityRatio: 0.2,
      pricedWhaleCount: 10,
      costBasisCoveragePct: 15,
    });
    expect(atGate.classification).toBe("Healthy Accumulation");
    expect(atGate.confidence).toBe("LOW");
    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 10,
        costBasisCoveragePct: 15,
        isIlliquidOrSuspectedSpoof: false,
        regimeClassification: atGate.classification,
      })
    ).toBe(true);
  });
});

describe("assessPoolIntegrity & rankSearchTokenRows — spoof/illiquid guard and search ranking", () => {
  it("flags low-volume spoof pools (e.g. $216.5M reserve / $59.86 vol fake POPCAT) and caps regime at Insufficient Data", () => {
    const fakePopcat = assessPoolIntegrity({
      liquidityUsd: 216_500_000,
      volume24hUsd: 59.86,
    });
    expect(fakePopcat.isIlliquidOrSuspectedSpoof).toBe(true);
    expect(fakePopcat.isSuspectedSpoof).toBe(true);
    expect(fakePopcat.warningLabel).toBe("Suspected Spoof Pool");

    const illiquidPool = assessPoolIntegrity({
      liquidityUsd: 18_000,
      volume24hUsd: 420,
    });
    expect(illiquidPool.isIlliquidOrSuspectedSpoof).toBe(true);
    expect(illiquidPool.isIlliquid).toBe(true);
    expect(illiquidPool.warningLabel).toBe("Illiquid Pool");

    const distortedRatioPool = assessPoolIntegrity({
      liquidityUsd: 5_000_000,
      volume24hUsd: 3_200,
    });
    expect(distortedRatioPool.isIlliquidOrSuspectedSpoof).toBe(true);
    expect(distortedRatioPool.isSuspectedSpoof).toBe(true);

    const realPopcat = assessPoolIntegrity({
      liquidityUsd: 14_200_000,
      volume24hUsd: 28_500_000,
    });
    expect(realPopcat.isIlliquidOrSuspectedSpoof).toBe(false);
    expect(realPopcat.warningLabel).toBeNull();

    // Even with 3+ priced whales and bullish signals, suspected spoof pool is capped at Insufficient Data
    const spoofAnalysis = analyzeCostWall({
      currentPriceUsd: 0.5,
      holders: [
        makeHolder({ rank: 1, address: "W1", amount: 100_000, percentage: 5, averageBuyPriceUsd: 0.48 }),
        makeHolder({ rank: 2, address: "W2", amount: 100_000, percentage: 5, averageBuyPriceUsd: 0.51 }),
        makeHolder({ rank: 3, address: "W3", amount: 100_000, percentage: 5, averageBuyPriceUsd: 0.49 }),
      ],
      netBuyVolume24hUsd: 59.86,
      volume24hUsd: 59.86,
      poolLiquidityUsd: 216_500_000,
      lockedLiquidityPercentage: 99,
    });

    expect(spoofAnalysis.poolIntegrity.isIlliquidOrSuspectedSpoof).toBe(true);
    expect(spoofAnalysis.regime.classification).toBe("Insufficient Data");
    expect(spoofAnalysis.regime.confidence).toBe("INSUFFICIENT_DATA");
  });

  it("ranks high-volume CoinGecko-indexed tokens above spoof pools and copycats", () => {
    const ranked = rankSearchTokenRows(
      [
        {
          symbol: "POPCAT",
          name: "Fake POPCAT Spoof",
          liquidityUsd: 216_500_000,
          volume24hUsd: 59.86,
          coingeckoCoinId: null,
        },
        {
          symbol: "POPCAT",
          name: "Popcat Copycat",
          liquidityUsd: 250_000,
          volume24hUsd: 180_000,
          coingeckoCoinId: null,
        },
        {
          symbol: "POPCAT",
          name: "Popcat",
          liquidityUsd: 12_400_000,
          volume24hUsd: 18_900_000,
          coingeckoCoinId: "popcat",
        },
      ],
      "POPCAT"
    );

    expect(ranked[0].name).toBe("Popcat");
    expect(ranked[1].name).toBe("Popcat Copycat");
    expect(ranked[2].name).toBe("Fake POPCAT Spoof");
  });

  it("flags one-sided spoofed reserves when quote-side depth is tiny vs reported reserve", () => {
    const oneSidedSpoof = assessPoolIntegrity({
      liquidityUsd: 450_000,
      volume24hUsd: 3_500,
      quoteTokenLiquidityUsd: 120,
    });
    expect(oneSidedSpoof.isIlliquidOrSuspectedSpoof).toBe(true);
    expect(oneSidedSpoof.isSuspectedSpoof).toBe(true);
    expect(oneSidedSpoof.quoteReserveUsd).toBe(120);
    expect(oneSidedSpoof.warningDetail).toMatch(/quote-side reserve/i);
  });
});

describe("isExcludedLeaderboardMajorToken — true Solana long-tail filter", () => {
  it("excludes WETH, WBTC, WSOL, USDC, USDT, stSOL, jitoSOL, and mSOL by mint or symbol while keeping long-tail tokens", () => {
    // Canonical Solana mint addresses for wrapped majors, stablecoins & LSTs
    const excludedMints = [
      "So11111111111111111111111111111111111111112", // WSOL
      "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
      "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
      "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // WETH
      "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // WBTC
      "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj", // stSOL
      "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // jitoSOL
      "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
    ];

    for (const mint of excludedMints) {
      expect(EXCLUDED_LEADERBOARD_MAJOR_MINTS.has(mint)).toBe(true);
      expect(isExcludedLeaderboardMajorToken({ address: mint })).toBe(true);
    }

    // Symbol-based & pool-name fallback exclusions (case-insensitive)
    for (const sym of ["WETH", "wbtc", "WSOL", "USDC", "USDT", "stSOL", "jitoSOL", "mSOL"]) {
      expect(isExcludedLeaderboardMajorToken({ symbol: sym })).toBe(true);
      expect(
        isExcludedLeaderboardMajorToken({ poolName: `${sym} / USDC 0.05%` })
      ).toBe(true);
    }

    // Genuine Solana long-tail tokens MUST be kept
    const longTailTokens = [
      { address: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", symbol: "POPCAT", poolName: "POPCAT / SOL" },
      { address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", symbol: "BONK", poolName: "BONK / SOL" },
      { address: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", symbol: "WIF", poolName: "WIF / USDC" },
      { address: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump", symbol: "FARTCOIN", poolName: "FARTCOIN / SOL" },
    ];

    for (const token of longTailTokens) {
      expect(isExcludedLeaderboardMajorToken(token)).toBe(false);
    }
  });
});

describe("computeHolderTrajectoryMetrics — timestamp-based 7D delta", () => {
  it("finds the closest snapshot to latestTimestamp - 7 days across gaps and sub-daily intervals", () => {
    const dayMs = 86_400_000;
    const baseMs = Date.parse("2026-11-01T00:00:00.000Z");

    // Gapped series: day 0 (1000), day 2 (1200), day 5 (1500), day 9 (1700), day 10 (1800)
    // Latest is day 10; target 7D timestamp is day 3.
    // Closest point to day 3 is day 2 (1d diff) vs day 5 (2d diff) -> delta = (1800 - 1200) / 1200 = +50%
    const gappedPoints: HolderChartPoint[] = [
      { timestamp: new Date(baseMs + 0 * dayMs).toISOString(), timestampMs: baseMs + 0 * dayMs, holders: 1_000 },
      { timestamp: new Date(baseMs + 2 * dayMs).toISOString(), timestampMs: baseMs + 2 * dayMs, holders: 1_200 },
      { timestamp: new Date(baseMs + 5 * dayMs).toISOString(), timestampMs: baseMs + 5 * dayMs, holders: 1_500 },
      { timestamp: new Date(baseMs + 9 * dayMs).toISOString(), timestampMs: baseMs + 9 * dayMs, holders: 1_700 },
      { timestamp: new Date(baseMs + 10 * dayMs).toISOString(), timestampMs: baseMs + 10 * dayMs, holders: 1_800 },
    ];

    const gappedMetrics = computeHolderTrajectoryMetrics(gappedPoints);
    expect(gappedMetrics.recent7dChangePct).toBeCloseTo(50.0, 6);

    // Sub-daily (6-hour) snapshots over 10 days (41 points):
    // Array index -7 would be only 36 hours ago, while timestamp lookup finds exact 168h (7d) ago!
    const sixHourMs = 6 * 3_600_000;
    const subDailyPoints: HolderChartPoint[] = Array.from({ length: 41 }, (_, i) => {
      const ts = baseMs + i * sixHourMs;
      // Day 3 (index 12) = 1000 holders; Day 10 (index 40) = 1250 holders (+25% over 7d)
      // Index 34 (6 points before end) = 1240 holders (would falsely show +0.8% under array indexing)
      const holders = i === 12 ? 1_000 : i === 40 ? 1_250 : 1_240;
      return {
        timestamp: new Date(ts).toISOString(),
        timestampMs: ts,
        holders,
      };
    });

    const subDailyMetrics = computeHolderTrajectoryMetrics(subDailyPoints);
    expect(subDailyMetrics.recent7dChangePct).toBeCloseTo(25.0, 6);

    // Short 3-day span should return null rather than mislabeling a 3-day delta as 7D
    const shortMetrics = computeHolderTrajectoryMetrics(
      makeHolderChart([1_000, 1_100, 1_200, 1_300])
    );
    expect(shortMetrics.recent7dChangePct).toBeNull();
  });
});

describe("selectPrimaryPool — deterministic primary pool selection", () => {
  it("picks the exact same deepest organic pool regardless of input order and rejects spoof/illiquid pools", () => {
    const spoofPool = {
      poolAddress: "SpoofPool1111111111111111111111111111111111",
      reserveInUsd: 216_500_000,
      volume24hUsd: 59.86,
    };
    const illiquidPool = {
      poolAddress: "IlliqPool1111111111111111111111111111111111",
      reserveInUsd: 1_200_000,
      volume24hUsd: 400,
    };
    const smallerOrganicPool = {
      poolAddress: "SmallOrgPool1111111111111111111111111111111",
      reserveInUsd: 180_000,
      volume24hUsd: 950_000,
    };
    const primaryOrganicPool = {
      poolAddress: "MainOrgPool11111111111111111111111111111111",
      reserveInUsd: 640_000,
      volume24hUsd: 520_000,
    };

    const orderA = [spoofPool, illiquidPool, smallerOrganicPool, primaryOrganicPool];
    const orderB = [primaryOrganicPool, smallerOrganicPool, illiquidPool, spoofPool];
    const orderC = [smallerOrganicPool, spoofPool, primaryOrganicPool, illiquidPool];

    expect(selectPrimaryPool(orderA)?.poolAddress).toBe(primaryOrganicPool.poolAddress);
    expect(selectPrimaryPool(orderB)?.poolAddress).toBe(primaryOrganicPool.poolAddress);
    expect(selectPrimaryPool(orderC)?.poolAddress).toBe(primaryOrganicPool.poolAddress);
    expect(selectPrimaryPool([])).toBeNull();
  });

  it("supports megafilter volumeUsd.h24 shape, breaks liquidity ties by 24h volume, and breaks exact ties deterministically by address", () => {
    const poolHighVol = {
      poolAddress: "PoolZ11111111111111111111111111111111111111",
      reserveInUsd: 500_000,
      volumeUsd: { h24: 800_000 },
    };
    const poolLowVol = {
      poolAddress: "PoolA11111111111111111111111111111111111111",
      reserveInUsd: 500_000,
      volumeUsd: { h24: 150_000 },
    };
    expect(selectPrimaryPool([poolLowVol, poolHighVol])?.poolAddress).toBe(
      poolHighVol.poolAddress
    );

    const tieB = {
      poolAddress: "PoolB11111111111111111111111111111111111111",
      reserveInUsd: 300_000,
      volume24hUsd: 100_000,
    };
    const tieA = {
      poolAddress: "PoolA11111111111111111111111111111111111111",
      reserveInUsd: 300_000,
      volume24hUsd: 100_000,
    };
    expect(selectPrimaryPool([tieB, tieA])?.poolAddress).toBe(tieA.poolAddress);
    expect(selectPrimaryPool([tieA, tieB])?.poolAddress).toBe(tieA.poolAddress);
  });

  it("prefers illiquid real pools over suspected spoof pools, and higher real volume when all pools are suspected spoof", () => {
    const spoofZeroVol = {
      poolAddress: "SpoofZero1111111111111111111111111111111111",
      reserveInUsd: 500_000_000,
      volume24hUsd: 0,
    };
    const spoofSomeVol = {
      poolAddress: "SpoofVol11111111111111111111111111111111111",
      reserveInUsd: 5_000_000,
      volume24hUsd: 2_500,
    };
    const illiquidOnly = {
      poolAddress: "IlliqOnly1111111111111111111111111111111111",
      reserveInUsd: 25_000,
      volume24hUsd: 400,
    };

    expect(selectPrimaryPool([spoofZeroVol, spoofSomeVol, illiquidOnly])?.poolAddress).toBe(
      illiquidOnly.poolAddress
    );
    expect(selectPrimaryPool([spoofZeroVol, spoofSomeVol])?.poolAddress).toBe(
      spoofSomeVol.poolAddress
    );
  });
});

describe("meetsLeaderboardCoverageGate — default top-10 leaderboard quality filter", () => {
  it("requires >= 3 priced whales, >= 15% cost-basis coverage, and non-spoof/non-Insufficient Data status", () => {
    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 3,
        costBasisCoveragePct: 15,
        isIlliquidOrSuspectedSpoof: false,
        regimeClassification: "Healthy Accumulation",
      })
    ).toBe(true);

    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 2,
        costBasisCoveragePct: 45,
        isIlliquidOrSuspectedSpoof: false,
      })
    ).toBe(false);

    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 8,
        costBasisCoveragePct: 14.9,
        isIlliquidOrSuspectedSpoof: false,
      })
    ).toBe(false);

    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 10,
        costBasisCoveragePct: 80,
        isIlliquidOrSuspectedSpoof: true,
      })
    ).toBe(false);

    expect(
      meetsLeaderboardCoverageGate({
        pricedWhaleCount: 10,
        costBasisCoveragePct: 80,
        isIlliquidOrSuspectedSpoof: false,
        regimeClassification: "Insufficient Data",
      })
    ).toBe(false);
  });
});

describe("findDuplicateSymbols & Safest Structure ranking", () => {
  it("identifies duplicate ticker symbols case-insensitively while leaving unique tickers unflagged", () => {
    const duplicates = findDuplicateSymbols([
      { symbol: "UBF" },
      { symbol: "POPCAT" },
      { symbol: "ubf" },
      { symbol: "BONK" },
      { symbol: " UBF " },
    ]);

    expect(duplicates.has("UBF")).toBe(true);
    expect(duplicates.has("POPCAT")).toBe(false);
    expect(duplicates.has("BONK")).toBe(false);
    expect(duplicates.size).toBe(1);
  });

  it("ranks down LOW confidence and below-gate tokens so a low-confidence token is never ranked #1 in Safest Structure", () => {
    const makeRow = (
      name: string,
      overrides: Partial<SafestStructureRankableRow>
    ): SafestStructureRankableRow & { name: string } => ({
      name,
      isIlliquidOrSuspectedSpoof: false,
      pricedWhaleCount: 12,
      costBasisCoveragePct: 60,
      profitOverhangSupplyPct: 8,
      overhangToLiquidityRatio: 0.4,
      gtScore: 80,
      lockedLiquidityPercentage: 85,
      liquidityUsd: 500_000,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "HIGH",
        normalizedScores: { healthyAccumulation: 75 },
      },
      ...overrides,
    });

    const lowConfSuperficial = makeRow("LowConfZeroOverhang", {
      costBasisCoveragePct: 16,
      profitOverhangSupplyPct: 0,
      overhangToLiquidityRatio: 0,
      gtScore: 99,
      lockedLiquidityPercentage: 100,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "LOW",
        normalizedScores: { healthyAccumulation: 100 },
      },
    });

    const belowGateToken = makeRow("BelowGate", {
      costBasisCoveragePct: 12, // below 15% unified gate
      pricedWhaleCount: 5,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "MEDIUM",
        normalizedScores: { healthyAccumulation: 100 },
      },
    });

    const highConfHealthy = makeRow("HighConfHealthy", {
      costBasisCoveragePct: 55,
      profitOverhangSupplyPct: 12,
      overhangToLiquidityRatio: 0.6,
      gtScore: 84,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "HIGH",
        normalizedScores: { healthyAccumulation: 72 },
      },
    });

    const medConfHealthy = makeRow("MedConfHealthy", {
      costBasisCoveragePct: 28,
      profitOverhangSupplyPct: 15,
      overhangToLiquidityRatio: 0.7,
      gtScore: 78,
      regime: {
        classification: "Healthy Accumulation",
        confidence: "MEDIUM",
        normalizedScores: { healthyAccumulation: 68 },
      },
    });

    const spoofToken = makeRow("SpoofToken", {
      isIlliquidOrSuspectedSpoof: true,
      regime: {
        classification: "Insufficient Data",
        confidence: "INSUFFICIENT_DATA",
        normalizedScores: { healthyAccumulation: 0 },
      },
    });

    expect(getSafestStructureTier(highConfHealthy)).toBe(0);
    expect(getSafestStructureTier(medConfHealthy)).toBe(0);
    expect(getSafestStructureTier(lowConfSuperficial)).toBe(1);
    expect(getSafestStructureTier(belowGateToken)).toBe(2);
    expect(getSafestStructureTier(spoofToken)).toBe(2);

    const ranked = rankSafestStructureRows([
      spoofToken,
      lowConfSuperficial,
      belowGateToken,
      medConfHealthy,
      highConfHealthy,
    ]);

    expect(ranked[0].name).toBe("HighConfHealthy");
    expect(ranked[1].name).toBe("MedConfHealthy");
    expect(ranked[2].name).toBe("LowConfZeroOverhang");
    expect(ranked[0].regime.confidence).not.toBe("LOW");
    expect(compareSafestStructureRows(highConfHealthy, lowConfSuperficial)).toBeLessThan(0);
    expect(compareSafestStructureRows(medConfHealthy, lowConfSuperficial)).toBeLessThan(0);
    expect(compareSafestStructureRows(lowConfSuperficial, belowGateToken)).toBeLessThan(0);
  });
});
