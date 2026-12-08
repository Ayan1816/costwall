import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE,
  type CostWallBucket,
  type CostZone,
  type HolderExclusionReason,
  type HolderTrajectoryMetrics,
  type MarketRegimeAnalysis,
  type MarketRegimeLabel,
  type PoolIntegrityAssessment,
  type RegimeConfidence,
  type RegimeSignalContribution,
  type TopTradersMetrics,
  type UserPositioningTier,
  type UserVsWhalesComparison,
  type WhalePosition,
} from "@/lib/costwall-math";
import type {
  HolderChartPoint,
  PoolDetailResult,
  PoolTransactionsBreakdown,
  PoolTransactionWindow,
  TimeframeMetrics,
  TokenHolderRecord,
  TokenInfoResult,
  TokenTraderRecord,
} from "@/lib/coingecko-types";

export {
  COSTWALL_HEURISTIC_DISCLAIMER,
  WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE,
  type CostWallBucket,
  type CostZone,
  type HolderExclusionReason,
  type HolderTrajectoryMetrics,
  type MarketRegimeAnalysis,
  type MarketRegimeLabel,
  type PoolIntegrityAssessment,
  type RegimeConfidence,
  type RegimeSignalContribution,
  type TopTradersMetrics,
  type UserPositioningTier,
  type UserVsWhalesComparison,
  type WhalePosition,
  type HolderChartPoint,
  type PoolDetailResult,
  type PoolTransactionsBreakdown,
  type PoolTransactionWindow,
  type TimeframeMetrics,
  type TokenHolderRecord,
  type TokenTraderRecord,
};

export interface ApiErrorResponse {
  error: string;
  message: string;
  retryAfterSeconds?: number | null;
}

export interface DataProvenance {
  fetchedAt: string;
  attribution: {
    text: string;
    url: string;
  };
  endpointsCalled: string[];
  partialWarnings?: string[];
}

export interface LeaderboardTokenRow {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  poolAddress: string;
  poolName: string | null;
  dexId: string | null;
  dexName: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  netBuyVolume24hUsd: number | null;
  lockedLiquidityPercentage: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  gtScore: number | null;
  profitOverhangUsd: number;
  profitOverhangSupplyPct: number;
  underwaterResistanceUsd: number;
  underwaterResistanceSupplyPct: number;
  weightedWhaleCostBasisUsd: number | null;
  overhangToLiquidityRatio: number | null;
  costBasisCoveragePct: number;
  pricedWhaleCount: number;
  excludedAccountCount: number;
  isIlliquidOrSuspectedSpoof: boolean;
  poolWarningLabel: string | null;
  poolWarningDetail: string | null;
  regime: {
    classification: MarketRegimeLabel;
    confidence: RegimeConfidence;
    normalizedScores: {
      healthyAccumulation: number;
      retailExitLiquidity: number;
      whaleCapitulation: number;
    };
    summary: string;
  };
  solscanUrl: string;
}

export interface SearchTokenRow {
  address: string;
  name: string;
  symbol: string;
  imageUrl: string | null;
  poolAddress: string | null;
  poolName: string | null;
  dexId: string | null;
  dexName: string | null;
  priceUsd: number | null;
  priceChange24hPct: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  gtScore: number | null;
  coingeckoCoinId: string | null;
  isIlliquidOrSuspectedSpoof: boolean;
  poolWarningLabel: string | null;
  poolWarningDetail: string | null;
  solscanUrl: string;
}

export interface LeaderboardResponse {
  mode: "leaderboard";
  tokens: LeaderboardTokenRow[];
  cached: boolean;
  disclaimer: string;
  provenance: DataProvenance;
}

export interface SearchLeaderboardResponse {
  mode: "search";
  query: string;
  matchType: "mint_address" | "query";
  results: SearchTokenRow[];
  message?: string;
  disclaimer: string;
  provenance: DataProvenance;
}

export type PricedWhaleItem = WhalePosition & {
  onchainKind: string | null;
};

export type UnpricedWhaleItem = TokenHolderRecord & {
  onchainKind: string | null;
};

export interface ExcludedAccountItem {
  address: string;
  rank: number;
  label: string | null;
  amount: number;
  percentage: number;
  valueUsd: number;
  reason: HolderExclusionReason;
  matchedRule: string;
  onchainKind: string | null;
  isOnCurve: boolean | null;
  ownerProgram: string | null;
  explorerUrl: string;
}

export interface TokenObservatoryResponse {
  token: {
    address: string;
    name: string;
    symbol: string;
    decimals: number | null;
    imageUrl: string | null;
    bannerImageUrl: string | null;
    coingeckoCoinId: string | null;
    description: string | null;
    websites: string[];
    twitterHandle: string | null;
    telegramHandle: string | null;
    discordUrl: string | null;
    gtScore: number | null;
    gtScoreDetails: TokenInfoResult["gtScoreDetails"];
    gtVerified: boolean | null;
    categories: string[];
    mintAuthority: string | null;
    freezeAuthority: string | null;
    developerHoldingPercentage: number | null;
    holderStats: TokenInfoResult["holders"];
    priceUsd: number | null;
    priceChange24hPct: number | null;
    fdvUsd: number | null;
    marketCapUsd: number | null;
    totalSupply: number | null;
    normalizedTotalSupply: number | null;
    totalReserveInUsd: number | null;
    volume24hUsd: number | null;
    solscanUrl: string;
  };
  topPool: (PoolDetailResult & { solscanUrl: string }) | null;
  costWall: {
    hasValidPrice: boolean;
    currentPriceUsd: number;
    buckets: CostWallBucket[];
    inProfitBuckets: CostWallBucket[];
    underwaterBuckets: CostWallBucket[];
    strongestOverhangBucket: CostWallBucket | null;
    strongestResistanceBucket: CostWallBucket | null;
    profitOverhangUsd: number;
    unrealizedProfitOverhangUsd: number;
    profitOverhangSupplyPct: number;
    inProfitWhaleCount: number;
    underwaterResistanceUsd: number;
    underwaterCostBasisUsd: number;
    unrealizedUnderwaterLossUsd: number;
    underwaterResistanceSupplyPct: number;
    underwaterWhaleCount: number;
    breakevenValueUsd: number;
    breakevenSupplyPct: number;
    breakevenWhaleCount: number;
    weightedWhaleCostBasisUsd: number | null;
    medianWhaleCostBasisUsd: number | null;
    minWhaleCostBasisUsd: number | null;
    maxWhaleCostBasisUsd: number | null;
    currentPriceVsWeightedCostBasisPct: number | null;
    overhangToLiquidityRatio: number | null;
    resistanceToLiquidityRatio: number | null;
    costBasisCoveragePct: number;
    unpricedWhaleCount: number;
    unpricedSupplyPct: number;
    unpricedValueUsd: number;
  };
  whales: {
    lastUpdatedAt: string | null;
    keptSupplyPct: number;
    priced: PricedWhaleItem[];
    unpriced: UnpricedWhaleItem[];
  };
  excludedAccounts: {
    accounts: ExcludedAccountItem[];
    counts: Record<HolderExclusionReason, number>;
    excludedSupplyPct: number;
    rpcVerification: {
      rpcEndpoint: string;
      rpcAttempted: boolean;
      rpcSucceeded: boolean;
      rpcError: string | null;
      checkedCount: number;
      offCurveCount: number;
      lpPoolCount: number;
      programVaultCount: number;
    };
  };
  topTraders: {
    traders: TokenTraderRecord[];
    metrics: TopTradersMetrics;
  };
  holdersChart: {
    points: HolderChartPoint[];
    trajectory: HolderTrajectoryMetrics;
  };
  poolIntegrity: PoolIntegrityAssessment;
  regime: MarketRegimeAnalysis;
  disclaimer: string;
  provenance: DataProvenance;
}

export interface WalletOverlayNotFoundResponse {
  found: false;
  walletAddress: string;
  tokenAddress: string;
  message: string;
  disclaimer: string;
  provenance: DataProvenance;
}

export interface WalletOverlayFoundResponse {
  found: true;
  hasCostBasis: boolean;
  walletAddress: string;
  tokenAddress: string;
  tokenSymbol: string | null;
  currentPriceUsd: number | null;
  position: {
    balance: number | null;
    balanceSource: "solana_rpc" | "coingecko_pnl_derived";
    estimatedValueUsd: number | null;
    averageBuyPriceUsd: number | null;
    averageSellPriceUsd: number | null;
    realizedPnlUsd: number | null;
    unrealizedPnlUsd: number | null;
    totalBuyCount: number;
    totalSellCount: number;
    totalBuyTokenAmount: number;
    totalSellTokenAmount: number;
    totalBuyUsd: number;
    totalSellUsd: number;
  };
  comparison: UserVsWhalesComparison | null;
  entryLine: {
    priceUsd: number;
    distanceFromCurrentPct: number | null;
    vsWeightedWhaleCostBasisPct: number | null;
    zone: "IN_PROFIT" | "UNDERWATER" | "AT_BREAKEVEN" | null;
  } | null;
  whaleContext?: {
    pricedWhaleCount: number;
    weightedWhaleCostBasisUsd: number | null;
    medianWhaleCostBasisUsd: number | null;
    minWhaleCostBasisUsd: number | null;
    maxWhaleCostBasisUsd: number | null;
  };
  insight: string;
  solscanWalletUrl: string;
  solscanTokenUrl: string;
  disclaimer: string;
  provenance: DataProvenance;
}

export type WalletOverlayResponse =
  | WalletOverlayFoundResponse
  | WalletOverlayNotFoundResponse;
