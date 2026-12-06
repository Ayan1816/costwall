import { describe, expect, it } from "vitest";
import type {
  HolderChartPoint,
  TokenHolderRecord,
  TokenTraderRecord,
} from "./coingecko-types";
import {
  analyzeCostWall,
  buildCostWallBuckets,
  classifyMarketRegime,
  computeUserVsWhales,
  computeWeightedWhaleCostBasis,
  COSTWALL_HEURISTIC_DISCLAIMER,
  filterWhaleHolders,
  KNOWN_SOLANA_BURN_ADDRESSES,
  KNOWN_SOLANA_CEX_ADDRESSES,
  KNOWN_SOLANA_LP_AUTHORITIES,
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
    expect(analysis.underwaterResistanceSupplyPct).toBeCloseTo(18.0, 6);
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
});
