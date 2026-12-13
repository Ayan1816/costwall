import type {
  HolderChartPoint,
  TokenHolderRecord,
  TokenTraderRecord,
} from "./coingecko-types";

// ---------------------------------------------------------------------------
// Compliance disclaimer constant (docs/HACKATHON_RULES.md Rule 3)
// ---------------------------------------------------------------------------

export const COSTWALL_HEURISTIC_DISCLAIMER =
  "All CostWall scores, overhang metrics, resistance walls, percentile rankings, and regime classifications (Healthy Accumulation / Retail Exit-Liquidity / Whale Capitulation) are app-computed heuristics for informational purposes only — not financial advice and not official CoinGecko ratings.";

export const WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE =
  "Whale unrealized PnL is recomputed as balance × (spot − avg buy price) from CoinGecko top_holders rather than taken directly from CoinGecko's unrealized_pnl_usd field.";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type HolderExclusionReason =
  | "LP_POOL"
  | "BURN_ADDRESS"
  | "CEX_WALLET"
  | "VAULT_OR_PROGRAM"
  | "INVALID_BALANCE";

export interface ExcludedHolderRecord {
  holder: TokenHolderRecord;
  reason: HolderExclusionReason;
  matchedRule: string;
}

export interface HolderFilterResult {
  whales: TokenHolderRecord[];
  excluded: ExcludedHolderRecord[];
  excludedCounts: Record<HolderExclusionReason, number>;
  excludedSupplyPct: number;
  keptSupplyPct: number;
}

export type CostZone = "IN_PROFIT" | "UNDERWATER" | "AT_BREAKEVEN";

export interface WhalePosition {
  rank: number;
  address: string;
  label: string | null;
  amount: number;
  supplyPct: number;
  averageBuyPriceUsd: number;
  currentValueUsd: number;
  costBasisUsd: number;
  unrealizedPnlUsd: number;
  unrealizedPnlPct: number;
  /** Ratio = averageBuyPriceUsd / currentPriceUsd (<1 in profit, >1 underwater). */
  priceRatio: number;
  /** Signed percentage relative to current price: (avgBuy - current) / current * 100. */
  distanceFromCurrentPct: number;
  zone: CostZone;
  totalBuyCount: number | null;
  totalSellCount: number | null;
  realizedPnlUsd: number | null;
  explorerUrl: string | null;
}

export interface CostWallBucket {
  id: string;
  label: string;
  zone: "IN_PROFIT" | "UNDERWATER";
  color: "green" | "red";
  minMultiplier: number | null;
  maxMultiplier: number | null;
  priceMinUsd: number | null;
  priceMaxUsd: number | null;
  holderCount: number;
  tokenAmount: number;
  supplyPct: number;
  valueUsd: number;
  costBasisUsd: number;
  unrealizedPnlUsd: number;
  holders: WhalePosition[];
}

export type UserPositioningTier =
  | "EARLY_WHALE"
  | "MID_PACK"
  | "LATE_ENTRY"
  | "TOP_TICK";

export interface UserVsWhalesComparison {
  userEntryPriceUsd: number;
  currentPriceUsd: number;
  userUnrealizedPnlPct: number | null;
  vsWeightedWhaleCostBasisPct: number | null;
  /** % of priced whales whose average buy price is strictly higher than the user's (higher = better user entry). */
  cheaperThanWhaleCountPct: number;
  /** % of priced whale token supply acquired at a higher price than the user (higher = better user entry). */
  cheaperThanWhaleSupplyPct: number;
  /** % of priced whale token supply acquired strictly cheaper than the user (potential dump supply below user). */
  whaleSupplyBelowUserPct: number;
  /** % of priced whale token supply acquired at the exact same entry price as the user. */
  whaleSupplyAtUserPct: number;
  whaleValueBelowUserUsd: number;
  whaleValueAboveUserUsd: number;
  /** Sum of positive unrealizedPnlUsd across tracked peer whales whose averageBuyPriceUsd < userEntryPriceUsd. */
  whalesBelowUnrealizedProfitUsd: number;
  whalesWithHigherEntryCount: number;
  whalesWithLowerEntryCount: number;
  whalesAtSameEntryCount: number;
  /** 1 = lowest/best cost basis among all priced whales + user; N+1 = highest/worst. */
  rankAmongWhales: number;
  totalComparedWallets: number;
  positioningTier: UserPositioningTier;
  positioningLabel: string;
}

export type MarketRegimeLabel =
  | "Healthy Accumulation"
  | "Retail Exit-Liquidity"
  | "Whale Capitulation"
  | "Insufficient Data";

export type RegimeConfidence = "HIGH" | "MEDIUM" | "LOW" | "INSUFFICIENT_DATA";

export type RegimeScoreKey =
  | "healthyAccumulation"
  | "retailExitLiquidity"
  | "whaleCapitulation";

export interface PoolIntegrityAssessment {
  isIlliquidOrSuspectedSpoof: boolean;
  isSuspectedSpoof: boolean;
  isIlliquid: boolean;
  reasons: string[];
  warningLabel: string | null;
  warningDetail: string | null;
  liquidityToVolumeRatio: number | null;
  quoteReserveUsd: number | null;
}

export interface SearchRankableRow {
  symbol: string;
  name: string;
  volume24hUsd: number | null;
  liquidityUsd: number | null;
  coingeckoCoinId?: string | null;
  isIlliquidOrSuspectedSpoof?: boolean;
}

export const MIN_PRICED_WHALE_COUNT = 3;
export const MIN_COST_BASIS_COVERAGE_PCT = 15;
export const MEDIUM_CONFIDENCE_MIN_COVERAGE_PCT = 20;
export const HIGH_CONFIDENCE_MIN_COVERAGE_PCT = 35;

export const MIN_REGIME_PRICED_WHALE_COUNT = MIN_PRICED_WHALE_COUNT;
export const MIN_REGIME_COST_BASIS_COVERAGE_PCT = MIN_COST_BASIS_COVERAGE_PCT;
export const LEADERBOARD_MIN_PRICED_WHALES = MIN_PRICED_WHALE_COUNT;
export const LEADERBOARD_MIN_COVERAGE_PCT = MIN_COST_BASIS_COVERAGE_PCT;

export interface PrimaryPoolCandidate {
  poolAddress?: string | null;
  address?: string | null;
  reserveInUsd?: number | null;
  volume24hUsd?: number | null;
  volumeUsd?: { h24?: number | null } | null;
  quoteTokenLiquidityUsd?: number | null;
  name?: string | null;
}

/**
 * Major wrapped assets, stablecoins, and liquid staking SOL derivatives excluded
 * from the default Long-Tail Overhang Leaderboard so discovery highlights genuine
 * Solana long-tail tokens.
 */
export const EXCLUDED_LEADERBOARD_MAJOR_MINTS = new Set<string>([
  "So11111111111111111111111111111111111111112", // WSOL
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs", // WETH (Wormhole)
  "2FPyTwcZLUg1MDrwsyoP4D6s1tM7hAkHYRjkNb5w6Pxk", // WETH (Sollet)
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh", // WBTC (Wormhole)
  "9n4nbM75f5Ui33ZbPYXn59EwSgE8CGsHtAeTH5YFeJ9E", // WBTC (Sollet)
  "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij", // cbBTC
  "7dHbWXmci3dT8UFYWYZweBLXgycu7Y3iL6trKn1Y7ARj", // stSOL
  "J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn", // jitoSOL
  "mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So", // mSOL
  "bSo13r4TkiE4KumL71LsHTPpL2euBYLFx6h9HP3piy1", // bSOL
  "2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo", // PYUSD
  "USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA", // USDS
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
]);

export const EXCLUDED_LEADERBOARD_MAJOR_SYMBOLS = new Set<string>([
  "WETH",
  "WBTC",
  "WSOL",
  "SOL",
  "USDC",
  "USDT",
  "STSOL",
  "JITOSOL",
  "MSOL",
  "BSOL",
  "CBBTC",
  "PYUSD",
  "USDS",
  "USD1",
]);

export function isExcludedLeaderboardMajorToken(params: {
  address?: string | null;
  symbol?: string | null;
  poolName?: string | null;
}): boolean {
  const mint = params.address?.trim();
  if (mint && EXCLUDED_LEADERBOARD_MAJOR_MINTS.has(mint)) {
    return true;
  }

  const normalizedSymbol = params.symbol?.trim().toUpperCase();
  if (normalizedSymbol && EXCLUDED_LEADERBOARD_MAJOR_SYMBOLS.has(normalizedSymbol)) {
    return true;
  }

  if (params.poolName) {
    const slashIdx = params.poolName.indexOf("/");
    const rawBase = (
      slashIdx > 0 ? params.poolName.slice(0, slashIdx) : params.poolName
    )
      .trim()
      .toUpperCase();
    if (rawBase && EXCLUDED_LEADERBOARD_MAJOR_SYMBOLS.has(rawBase)) {
      return true;
    }
  }

  return false;
}

export interface RegimeSignalContribution {
  id:
    | "top_traders_exits"
    | "holder_trajectory_30d"
    | "net_buy_volume_24h"
    | "locked_liquidity"
    | "costwall_overhang";
  label: string;
  available: boolean;
  valueDisplay: string;
  favoredRegime: MarketRegimeLabel | "Neutral";
  points: {
    healthyAccumulation: number;
    retailExitLiquidity: number;
    whaleCapitulation: number;
  };
  rationale: string;
}

export interface TopTradersMetrics {
  analyzedTraderCount: number;
  avgExitRatio: number | null;
  profitableExitSharePct: number | null;
  lossExitSharePct: number | null;
  accumulatingTraderSharePct: number | null;
  netRealizedPnlUsd: number | null;
}

export interface HolderTrajectoryMetrics {
  dataPoints: number;
  startHolders: number | null;
  endHolders: number | null;
  holderDelta: number | null;
  holderChangePct: number | null;
  recent7dChangePct: number | null;
}

export interface MarketRegimeAnalysis {
  classification: MarketRegimeLabel;
  confidence: RegimeConfidence;
  scores: {
    healthyAccumulation: number;
    retailExitLiquidity: number;
    whaleCapitulation: number;
  };
  normalizedScores: {
    healthyAccumulation: number;
    retailExitLiquidity: number;
    whaleCapitulation: number;
  };
  availableSignalCount: number;
  totalSignalCount: number;
  signals: RegimeSignalContribution[];
  traderMetrics: TopTradersMetrics;
  holderTrajectory: HolderTrajectoryMetrics;
  summary: string;
  disclaimer: string;
}

export interface OnchainAccountExclusion {
  reason: HolderExclusionReason;
  matchedRule: string;
}

export interface CostWallAnalysisInput {
  currentPriceUsd: number;
  holders: TokenHolderRecord[];
  knownPoolAddresses?: Iterable<string>;
  /** Optional map of Solana address -> onchain RPC/PDA exclusion classification. */
  onchainExclusions?: ReadonlyMap<string, OnchainAccountExclusion>;
  topTraders?: TokenTraderRecord[];
  holdersChart?: HolderChartPoint[];
  netBuyVolume24hUsd?: number | null;
  volume24hUsd?: number | null;
  poolLiquidityUsd?: number | null;
  quoteTokenLiquidityUsd?: number | null;
  lockedLiquidityPercentage?: number | null;
  userEntryPriceUsd?: number | null;
  /** Optional wallet address being benchmarked; excluded from peer whales to prevent self-comparison double-counting. */
  userWalletAddress?: string | null;
}

export interface CostWallAnalysisResult {
  hasValidPrice: boolean;
  currentPriceUsd: number;
  filter: HolderFilterResult;
  pricedWhales: WhalePosition[];
  unpricedWhales: TokenHolderRecord[];
  unpricedWhaleCount: number;
  unpricedSupplyPct: number;
  unpricedValueUsd: number;
  /** % of kept whale token supply that has a valid average_buy_price_usd. */
  costBasisCoveragePct: number;
  buckets: CostWallBucket[];
  inProfitBuckets: CostWallBucket[];
  underwaterBuckets: CostWallBucket[];
  strongestOverhangBucket: CostWallBucket | null;
  strongestResistanceBucket: CostWallBucket | null;
  /** Total current USD value of priced whale holdings bought below current price. */
  profitOverhangUsd: number;
  /** Total pure unrealized profit ($) = sum(currentValue - costBasis) for in-profit whales. */
  unrealizedProfitOverhangUsd: number;
  /** % of total token supply held by priced whales currently in profit. */
  profitOverhangSupplyPct: number;
  inProfitWhaleCount: number;
  /** Total current USD value of priced whale holdings bought above current price. */
  underwaterResistanceUsd: number;
  /** Total original USD cost basis of underwater whales (breakeven wall size). */
  underwaterCostBasisUsd: number;
  /** Total unrealized loss ($) for underwater whales (<= 0). */
  unrealizedUnderwaterLossUsd: number;
  /** % of total token supply held by priced whales currently underwater. */
  underwaterResistanceSupplyPct: number;
  underwaterWhaleCount: number;
  breakevenValueUsd: number;
  breakevenSupplyPct: number;
  breakevenWhaleCount: number;
  /** Token-amount weighted average whale entry price (USD). */
  weightedWhaleCostBasisUsd: number | null;
  /** Token-amount weighted median whale entry price (USD). */
  medianWhaleCostBasisUsd: number | null;
  minWhaleCostBasisUsd: number | null;
  maxWhaleCostBasisUsd: number | null;
  currentPriceVsWeightedCostBasisPct: number | null;
  /** Profit overhang USD divided by pool liquidity USD (null when pool liquidity <= 0). */
  overhangToLiquidityRatio: number | null;
  /** Underwater resistance USD divided by pool liquidity USD (null when pool liquidity <= 0). */
  resistanceToLiquidityRatio: number | null;
  poolIntegrity: PoolIntegrityAssessment;
  userVsWhales: UserVsWhalesComparison | null;
  regime: MarketRegimeAnalysis;
}

// ---------------------------------------------------------------------------
// Known Solana Non-Whale Addresses & Label Classification Rules
// ---------------------------------------------------------------------------

export const KNOWN_SOLANA_BURN_ADDRESSES = new Set<string>([
  "11111111111111111111111111111111",
  "1111111111111111111111111111111111111111111",
  "1nc1nerator11111111111111111111111111111111",
  "dead111111111111111111111111111111111111111",
  "Dead111111111111111111111111111111111111111",
]);

export const KNOWN_SOLANA_LP_AUTHORITIES = new Set<string>([
  // Raydium Authority V4
  "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1",
  // Raydium CPMM Authority
  "GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL",
  // Raydium CLMM / Launchlab Authorities
  "WLHv2UAZm6z4KyaaELi5pjdbJh6RESMva1Rnn8pJVVh",
  // Pump.fun Migration / Fee / AMM Authorities
  "39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg",
  "CebN5WGQ4jvEPvsVU4EoHEpgzq1VV7AbicfhtW4xC9iM",
  // Meteora Pool Authority
  "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC",
  // Orca Whirlpool Program
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
]);

export const KNOWN_SOLANA_CEX_ADDRESSES = new Set<string>([
  // Binance
  "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9",
  "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM",
  "2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S",
  // Coinbase
  "H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS",
  "2AQdpHJ2JpcEgPiATUXjQxA8QmafFegfQwSLWSprPicm",
  "GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE",
  // OKX
  "5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD",
  // Bybit
  "AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2",
  // Kraken
  "FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5",
  // Gate.io
  "u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w",
  // KuCoin
  "BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6",
  // MEXC
  "ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ",
  // Bitget
  "A77HErqtfN1hLLpvZ9pCtu66FEtM8BveoaKbbMoZ4RiR",
]);

const BURN_LABEL_PATTERN =
  /\b(burn(ed|er)?|incinerator|dead(\s*address)?|null(\s*address)?|black\s*hole)\b/i;

const LP_LABEL_PATTERN =
  /\b(lp|liquidity(\s*pool)?|amm|raydium|orca|whirlpool|meteora|dlmm|pumpswap|pump\.?\s*fun|bonding\s*curve|lifinity|phoenix|openbook|serum|saber|aldrin|cropper|fluxbeam|dex(\s*pool)?|pool\s*(authority|vault|reserve)|jupiter\s*(perps|pool|lp)|pair\s*pool)\b/i;

const CEX_LABEL_PATTERN =
  /\b(binance|coinbase|okx|okex|bybit|kraken|kucoin|gate(\.io)?|mexc|bitget|htx|huobi|upbit|bithumb|bitfinex|bitstamp|crypto\.com|robinhood|gemini|backpack\s*exchange|bitmart|lbank|bingx|poloniex|coinone|korbit|cex|centralized\s*exchange|exchange\s*(hot|cold)?\s*(wallet)?|wintermute)\b/i;

const VAULT_OR_PROGRAM_LABEL_PATTERN =
  /\b(vault|escrow|vesting|streamflow|squads|multisig|treasury|team\s*(wallet|lock|allocation)?|foundation|bridge|wormhole|debridge|portal\s*bridge|staking(\s*(pool|vault|contract))?|locked?(\s*(vault|contract|tokens))?|mint\s*authority|program(\s*authority)?|deployer|fee\s*collector|router|aggregator|custod(y|ian))\b/i;

const POOL_PAIR_LABEL_PATTERN = /\b[A-Z0-9]{2,12}\s*\/\s*(SOL|WSOL|USDC|USDT|USD1|JLP)\b/i;

// ---------------------------------------------------------------------------
// 1. Holder Entity Filtering
// ---------------------------------------------------------------------------

export function classifyHolderExclusion(
  holder: TokenHolderRecord,
  knownPoolAddresses?: Set<string>,
  onchainExclusions?: ReadonlyMap<string, OnchainAccountExclusion>
): { reason: HolderExclusionReason; matchedRule: string } | null {
  const addr = holder.address.trim();
  const label = holder.label?.trim() ?? "";

  if (
    (!Number.isFinite(holder.amount) || holder.amount <= 0) &&
    (!Number.isFinite(holder.percentage) || holder.percentage <= 0)
  ) {
    return { reason: "INVALID_BALANCE", matchedRule: "zero_or_invalid_balance" };
  }

  if (KNOWN_SOLANA_BURN_ADDRESSES.has(addr)) {
    return { reason: "BURN_ADDRESS", matchedRule: "known_burn_address" };
  }
  if (label && BURN_LABEL_PATTERN.test(label)) {
    return { reason: "BURN_ADDRESS", matchedRule: `label:${label}` };
  }

  if (knownPoolAddresses?.has(addr)) {
    return { reason: "LP_POOL", matchedRule: "known_token_pool_address" };
  }
  if (KNOWN_SOLANA_LP_AUTHORITIES.has(addr)) {
    return { reason: "LP_POOL", matchedRule: "known_solana_lp_authority" };
  }
  if (label && (LP_LABEL_PATTERN.test(label) || POOL_PAIR_LABEL_PATTERN.test(label))) {
    return { reason: "LP_POOL", matchedRule: `label:${label}` };
  }

  if (KNOWN_SOLANA_CEX_ADDRESSES.has(addr)) {
    return { reason: "CEX_WALLET", matchedRule: "known_solana_cex_address" };
  }
  if (label && CEX_LABEL_PATTERN.test(label)) {
    return { reason: "CEX_WALLET", matchedRule: `label:${label}` };
  }

  if (label && VAULT_OR_PROGRAM_LABEL_PATTERN.test(label)) {
    return { reason: "VAULT_OR_PROGRAM", matchedRule: `label:${label}` };
  }

  const onchainMatch = onchainExclusions?.get(addr);
  if (onchainMatch) {
    return onchainMatch;
  }

  return null;
}

export function filterWhaleHolders(
  holders: TokenHolderRecord[],
  knownPoolAddresses?: Iterable<string>,
  onchainExclusions?: ReadonlyMap<string, OnchainAccountExclusion>
): HolderFilterResult {
  const poolSet = new Set<string>();
  if (knownPoolAddresses) {
    for (const addr of knownPoolAddresses) {
      const trimmed = addr?.trim();
      if (trimmed) poolSet.add(trimmed);
    }
  }

  const whales: TokenHolderRecord[] = [];
  const excluded: ExcludedHolderRecord[] = [];
  const excludedCounts: Record<HolderExclusionReason, number> = {
    LP_POOL: 0,
    BURN_ADDRESS: 0,
    CEX_WALLET: 0,
    VAULT_OR_PROGRAM: 0,
    INVALID_BALANCE: 0,
  };

  let excludedSupplyPct = 0;
  let keptSupplyPct = 0;
  const seenAddresses = new Set<string>();

  for (const holder of holders) {
    const addr = holder.address.trim();
    if (!addr || seenAddresses.has(addr)) continue;
    seenAddresses.add(addr);

    const safePct = Number.isFinite(holder.percentage) && holder.percentage > 0 ? holder.percentage : 0;
    const exclusion = classifyHolderExclusion(holder, poolSet, onchainExclusions);
    if (exclusion) {
      excluded.push({
        holder,
        reason: exclusion.reason,
        matchedRule: exclusion.matchedRule,
      });
      excludedCounts[exclusion.reason] += 1;
      excludedSupplyPct += safePct;
    } else {
      whales.push(holder);
      keptSupplyPct += safePct;
    }
  }

  return {
    whales,
    excluded,
    excludedCounts,
    excludedSupplyPct,
    keptSupplyPct,
  };
}

// ---------------------------------------------------------------------------
// 2. CostWall Bucket Definitions & Bucketing
// ---------------------------------------------------------------------------

interface BucketSpec {
  id: string;
  label: string;
  zone: "IN_PROFIT" | "UNDERWATER";
  color: "green" | "red";
  minMultiplier: number | null;
  maxMultiplier: number | null;
  matches: (priceRatio: number) => boolean;
}

const COSTWALL_BUCKET_SPECS: readonly BucketSpec[] = [
  // Green: In-Profit Dump Overhang (average_buy_price_usd < currentPriceUsd -> priceRatio < 1)
  {
    id: "in_profit_gt_75",
    label: "< -75% (4x+ Profit)",
    zone: "IN_PROFIT",
    color: "green",
    minMultiplier: 0,
    maxMultiplier: 0.25,
    matches: (r) => r < 0.25,
  },
  {
    id: "in_profit_50_75",
    label: "-75% to -50% (2x-4x)",
    zone: "IN_PROFIT",
    color: "green",
    minMultiplier: 0.25,
    maxMultiplier: 0.5,
    matches: (r) => r >= 0.25 && r < 0.5,
  },
  {
    id: "in_profit_25_50",
    label: "-50% to -25%",
    zone: "IN_PROFIT",
    color: "green",
    minMultiplier: 0.5,
    maxMultiplier: 0.75,
    matches: (r) => r >= 0.5 && r < 0.75,
  },
  {
    id: "in_profit_10_25",
    label: "-25% to -10%",
    zone: "IN_PROFIT",
    color: "green",
    minMultiplier: 0.75,
    maxMultiplier: 0.9,
    matches: (r) => r >= 0.75 && r < 0.9,
  },
  {
    id: "in_profit_0_10",
    label: "-10% to 0%",
    zone: "IN_PROFIT",
    color: "green",
    minMultiplier: 0.9,
    maxMultiplier: 1.0,
    matches: (r) => r >= 0.9 && r < 1.0,
  },
  // Red: Underwater Breakeven Resistance (average_buy_price_usd > currentPriceUsd -> priceRatio > 1)
  {
    id: "underwater_0_10",
    label: "0% to +10%",
    zone: "UNDERWATER",
    color: "red",
    minMultiplier: 1.0,
    maxMultiplier: 1.1,
    matches: (r) => r > 1.0 && r <= 1.1,
  },
  {
    id: "underwater_10_25",
    label: "+10% to +25%",
    zone: "UNDERWATER",
    color: "red",
    minMultiplier: 1.1,
    maxMultiplier: 1.25,
    matches: (r) => r > 1.1 && r <= 1.25,
  },
  {
    id: "underwater_25_50",
    label: "+25% to +50%",
    zone: "UNDERWATER",
    color: "red",
    minMultiplier: 1.25,
    maxMultiplier: 1.5,
    matches: (r) => r > 1.25 && r <= 1.5,
  },
  {
    id: "underwater_50_100",
    label: "+50% to +100%",
    zone: "UNDERWATER",
    color: "red",
    minMultiplier: 1.5,
    maxMultiplier: 2.0,
    matches: (r) => r > 1.5 && r <= 2.0,
  },
  {
    id: "underwater_gt_100",
    label: "> +100% (2x+ Underwater)",
    zone: "UNDERWATER",
    color: "red",
    minMultiplier: 2.0,
    maxMultiplier: null,
    matches: (r) => r > 2.0,
  },
];

export function buildCostWallBuckets(
  pricedWhales: WhalePosition[],
  currentPriceUsd: number
): CostWallBucket[] {
  if (!Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) {
    return [];
  }

  const buckets: CostWallBucket[] = COSTWALL_BUCKET_SPECS.map((spec) => ({
    id: spec.id,
    label: spec.label,
    zone: spec.zone,
    color: spec.color,
    minMultiplier: spec.minMultiplier,
    maxMultiplier: spec.maxMultiplier,
    priceMinUsd: spec.minMultiplier !== null ? spec.minMultiplier * currentPriceUsd : null,
    priceMaxUsd: spec.maxMultiplier !== null ? spec.maxMultiplier * currentPriceUsd : null,
    holderCount: 0,
    tokenAmount: 0,
    supplyPct: 0,
    valueUsd: 0,
    costBasisUsd: 0,
    unrealizedPnlUsd: 0,
    holders: [],
  }));

  for (const whale of pricedWhales) {
    if (whale.zone === "AT_BREAKEVEN") continue;
    const specIndex = COSTWALL_BUCKET_SPECS.findIndex((spec) =>
      spec.matches(whale.priceRatio)
    );
    if (specIndex === -1) continue;

    const bucket = buckets[specIndex];
    bucket.holderCount += 1;
    bucket.tokenAmount += whale.amount;
    bucket.supplyPct += whale.supplyPct;
    bucket.valueUsd += whale.currentValueUsd;
    bucket.costBasisUsd += whale.costBasisUsd;
    bucket.unrealizedPnlUsd += whale.unrealizedPnlUsd;
    bucket.holders.push(whale);
  }

  return buckets;
}

// ---------------------------------------------------------------------------
// 3. Weighted Whale Cost-Basis Stats
// ---------------------------------------------------------------------------

export function computeWeightedWhaleCostBasis(pricedWhales: WhalePosition[]): {
  weightedMeanUsd: number | null;
  weightedMedianUsd: number | null;
  minUsd: number | null;
  maxUsd: number | null;
} {
  if (pricedWhales.length === 0) {
    return {
      weightedMeanUsd: null,
      weightedMedianUsd: null,
      minUsd: null,
      maxUsd: null,
    };
  }

  const totalAmount = pricedWhales.reduce((acc, w) => acc + Math.max(0, w.amount), 0);
  const useAmountWeight = totalAmount > 0;

  const getWeight = (w: WhalePosition): number =>
    useAmountWeight ? Math.max(0, w.amount) : Math.max(0, w.supplyPct);

  let weightSum = 0;
  let weightedPriceSum = 0;
  let minUsd = Number.POSITIVE_INFINITY;
  let maxUsd = Number.NEGATIVE_INFINITY;

  for (const w of pricedWhales) {
    const weight = getWeight(w);
    weightSum += weight;
    weightedPriceSum += weight * w.averageBuyPriceUsd;
    if (w.averageBuyPriceUsd < minUsd) minUsd = w.averageBuyPriceUsd;
    if (w.averageBuyPriceUsd > maxUsd) maxUsd = w.averageBuyPriceUsd;
  }

  if (weightSum <= 0) {
    return {
      weightedMeanUsd: null,
      weightedMedianUsd: null,
      minUsd: Number.isFinite(minUsd) ? minUsd : null,
      maxUsd: Number.isFinite(maxUsd) ? maxUsd : null,
    };
  }

  const weightedMeanUsd = weightedPriceSum / weightSum;

  const sorted = [...pricedWhales].sort(
    (a, b) => a.averageBuyPriceUsd - b.averageBuyPriceUsd
  );
  const halfWeight = weightSum / 2;
  let cumulative = 0;
  let weightedMedianUsd = sorted[sorted.length - 1].averageBuyPriceUsd;
  for (const w of sorted) {
    cumulative += getWeight(w);
    if (cumulative >= halfWeight) {
      weightedMedianUsd = w.averageBuyPriceUsd;
      break;
    }
  }

  return {
    weightedMeanUsd,
    weightedMedianUsd,
    minUsd,
    maxUsd,
  };
}

// ---------------------------------------------------------------------------
// 4. "You vs. Whales" Percentile Comparison
// ---------------------------------------------------------------------------

export function computeUserVsWhales(params: {
  userEntryPriceUsd: number | null | undefined;
  pricedWhales: WhalePosition[];
  currentPriceUsd: number;
  weightedWhaleCostBasisUsd: number | null;
  userWalletAddress?: string | null;
}): UserVsWhalesComparison | null {
  const {
    userEntryPriceUsd,
    pricedWhales,
    currentPriceUsd,
    weightedWhaleCostBasisUsd,
    userWalletAddress,
  } = params;

  if (
    userEntryPriceUsd === null ||
    userEntryPriceUsd === undefined ||
    !Number.isFinite(userEntryPriceUsd) ||
    userEntryPriceUsd <= 0 ||
    pricedWhales.length === 0
  ) {
    return null;
  }

  const normalizedUserWallet = userWalletAddress?.trim() || null;
  const peerWhales = normalizedUserWallet
    ? pricedWhales.filter((w) => w.address.trim() !== normalizedUserWallet)
    : pricedWhales;

  const userUnrealizedPnlPct =
    Number.isFinite(currentPriceUsd) && currentPriceUsd > 0
      ? ((currentPriceUsd - userEntryPriceUsd) / userEntryPriceUsd) * 100
      : null;

  const vsWeightedWhaleCostBasisPct =
    weightedWhaleCostBasisUsd !== null && weightedWhaleCostBasisUsd > 0
      ? ((userEntryPriceUsd - weightedWhaleCostBasisUsd) / weightedWhaleCostBasisUsd) * 100
      : null;

  if (normalizedUserWallet && peerWhales.length === 0) {
    return {
      userEntryPriceUsd,
      currentPriceUsd,
      userUnrealizedPnlPct,
      vsWeightedWhaleCostBasisPct,
      cheaperThanWhaleCountPct: 0,
      cheaperThanWhaleSupplyPct: 0,
      whaleSupplyBelowUserPct: 0,
      whaleSupplyAtUserPct: 100,
      whaleValueBelowUserUsd: 0,
      whaleValueAboveUserUsd: 0,
      whalesBelowUnrealizedProfitUsd: 0,
      whalesWithHigherEntryCount: 0,
      whalesWithLowerEntryCount: 0,
      whalesAtSameEntryCount: 0,
      rankAmongWhales: 1,
      totalComparedWallets: 1,
      positioningTier: "MID_PACK",
      positioningLabel: "Sole Priced Whale",
    };
  }

  const totalAmount = peerWhales.reduce((acc, w) => acc + Math.max(0, w.amount), 0);
  const useAmountWeight = totalAmount > 0;
  const getWeight = (w: WhalePosition): number =>
    useAmountWeight ? Math.max(0, w.amount) : Math.max(0, w.supplyPct);

  let totalWeight = 0;
  let weightAboveUser = 0;
  let weightBelowUser = 0;
  let weightAtUser = 0;

  let valueAboveUserUsd = 0;
  let valueBelowUserUsd = 0;
  let whalesBelowUnrealizedProfitUsd = 0;

  let whalesWithHigherEntryCount = 0;
  let whalesWithLowerEntryCount = 0;
  let whalesAtSameEntryCount = 0;

  for (const w of peerWhales) {
    const weight = getWeight(w);
    totalWeight += weight;

    if (w.averageBuyPriceUsd > userEntryPriceUsd) {
      whalesWithHigherEntryCount += 1;
      weightAboveUser += weight;
      valueAboveUserUsd += w.currentValueUsd;
    } else if (w.averageBuyPriceUsd < userEntryPriceUsd) {
      whalesWithLowerEntryCount += 1;
      weightBelowUser += weight;
      valueBelowUserUsd += w.currentValueUsd;
      if (Number.isFinite(w.unrealizedPnlUsd) && w.unrealizedPnlUsd > 0) {
        whalesBelowUnrealizedProfitUsd += w.unrealizedPnlUsd;
      }
    } else {
      whalesAtSameEntryCount += 1;
      weightAtUser += weight;
    }
  }

  const cheaperThanWhaleCountPct =
    (whalesWithHigherEntryCount / peerWhales.length) * 100;

  const cheaperThanWhaleSupplyPct =
    totalWeight > 0 ? (weightAboveUser / totalWeight) * 100 : cheaperThanWhaleCountPct;
  const whaleSupplyBelowUserPct =
    totalWeight > 0
      ? (weightBelowUser / totalWeight) * 100
      : (whalesWithLowerEntryCount / peerWhales.length) * 100;
  const whaleSupplyAtUserPct =
    totalWeight > 0
      ? (weightAtUser / totalWeight) * 100
      : (whalesAtSameEntryCount / peerWhales.length) * 100;

  let positioningTier: UserPositioningTier;
  let positioningLabel: string;
  if (cheaperThanWhaleSupplyPct >= 75) {
    positioningTier = "EARLY_WHALE";
    positioningLabel = "Early Whale Positioning";
  } else if (cheaperThanWhaleSupplyPct >= 40) {
    positioningTier = "MID_PACK";
    positioningLabel = "Mid-Pack Entry";
  } else if (cheaperThanWhaleSupplyPct > 0) {
    positioningTier = "LATE_ENTRY";
    positioningLabel = "Late Entry — Heavy Supply Below";
  } else {
    positioningTier = "TOP_TICK";
    positioningLabel = "Top-Tick Entry — 100% Whale Supply Below";
  }

  return {
    userEntryPriceUsd,
    currentPriceUsd,
    userUnrealizedPnlPct,
    vsWeightedWhaleCostBasisPct,
    cheaperThanWhaleCountPct,
    cheaperThanWhaleSupplyPct,
    whaleSupplyBelowUserPct,
    whaleSupplyAtUserPct,
    whaleValueBelowUserUsd: valueBelowUserUsd,
    whaleValueAboveUserUsd: valueAboveUserUsd,
    whalesBelowUnrealizedProfitUsd,
    whalesWithHigherEntryCount,
    whalesWithLowerEntryCount,
    whalesAtSameEntryCount,
    rankAmongWhales: whalesWithLowerEntryCount + 1,
    totalComparedWallets: peerWhales.length + 1,
    positioningTier,
    positioningLabel,
  };
}

// ---------------------------------------------------------------------------
// 5. Transparent Regime Classification Engine
// ---------------------------------------------------------------------------

export function computeTopTradersMetrics(
  traders: TokenTraderRecord[] | undefined
): TopTradersMetrics {
  if (!traders || traders.length === 0) {
    return {
      analyzedTraderCount: 0,
      avgExitRatio: null,
      profitableExitSharePct: null,
      lossExitSharePct: null,
      accumulatingTraderSharePct: null,
      netRealizedPnlUsd: null,
    };
  }

  let analyzed = 0;
  let exitRatioSum = 0;
  let profitableExitCount = 0;
  let lossExitCount = 0;
  let accumulatingCount = 0;
  let netRealizedPnlUsd = 0;
  let hasRealizedPnl = false;

  for (const t of traders) {
    const boughtTokens = Number.isFinite(t.totalBuyTokenAmount)
      ? Math.max(0, t.totalBuyTokenAmount)
      : 0;
    const soldTokens = Number.isFinite(t.totalSellTokenAmount)
      ? Math.max(0, t.totalSellTokenAmount)
      : 0;
    const boughtUsd = Number.isFinite(t.totalBuyUsd) ? Math.max(0, t.totalBuyUsd) : 0;
    const soldUsd = Number.isFinite(t.totalSellUsd) ? Math.max(0, t.totalSellUsd) : 0;

    if (boughtTokens <= 0 && boughtUsd <= 0 && soldTokens <= 0 && soldUsd <= 0) {
      continue;
    }

    analyzed += 1;

    let exitRatio: number;
    if (boughtTokens > 0) {
      exitRatio = Math.min(1, Math.max(0, soldTokens / boughtTokens));
    } else if (boughtUsd > 0) {
      exitRatio = Math.min(1, Math.max(0, soldUsd / boughtUsd));
    } else {
      exitRatio = soldTokens > 0 || soldUsd > 0 ? 1 : 0;
    }

    exitRatioSum += exitRatio;

    const realized =
      t.realizedPnlUsd !== null && Number.isFinite(t.realizedPnlUsd)
        ? t.realizedPnlUsd
        : null;
    if (realized !== null) {
      netRealizedPnlUsd += realized;
      hasRealizedPnl = true;
    }

    const remainingBalance =
      t.tokenBalance !== null && Number.isFinite(t.tokenBalance) ? t.tokenBalance : null;

    if (exitRatio >= 0.65 && (realized !== null ? realized > 0 : soldUsd > boughtUsd)) {
      profitableExitCount += 1;
    } else if (
      exitRatio >= 0.45 &&
      (realized !== null ? realized < 0 : boughtUsd > 0 && soldUsd < boughtUsd * 0.9)
    ) {
      lossExitCount += 1;
    } else if (
      exitRatio <= 0.35 &&
      (remainingBalance === null || remainingBalance > 0)
    ) {
      accumulatingCount += 1;
    }
  }

  if (analyzed === 0) {
    return {
      analyzedTraderCount: 0,
      avgExitRatio: null,
      profitableExitSharePct: null,
      lossExitSharePct: null,
      accumulatingTraderSharePct: null,
      netRealizedPnlUsd: null,
    };
  }

  return {
    analyzedTraderCount: analyzed,
    avgExitRatio: exitRatioSum / analyzed,
    profitableExitSharePct: (profitableExitCount / analyzed) * 100,
    lossExitSharePct: (lossExitCount / analyzed) * 100,
    accumulatingTraderSharePct: (accumulatingCount / analyzed) * 100,
    netRealizedPnlUsd: hasRealizedPnl ? netRealizedPnlUsd : null,
  };
}

export function computeHolderTrajectoryMetrics(
  points: HolderChartPoint[] | undefined
): HolderTrajectoryMetrics {
  if (!points || points.length === 0) {
    return {
      dataPoints: 0,
      startHolders: null,
      endHolders: null,
      holderDelta: null,
      holderChangePct: null,
      recent7dChangePct: null,
    };
  }

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.timestampMs) && Number.isFinite(p.holders))
    .sort((a, b) => a.timestampMs - b.timestampMs);

  if (sorted.length < 2) {
    const only = sorted[0];
    return {
      dataPoints: sorted.length,
      startHolders: only ? only.holders : null,
      endHolders: only ? only.holders : null,
      holderDelta: null,
      holderChangePct: null,
      recent7dChangePct: null,
    };
  }

  const startHolders = sorted[0].holders;
  const endHolders = sorted[sorted.length - 1].holders;
  const holderDelta = endHolders - startHolders;
  const holderChangePct =
    startHolders > 0 ? ((endHolders - startHolders) / startHolders) * 100 : null;

  const SEVEN_DAYS_MS = 7 * 86_400_000;
  const SEVEN_DAY_MAX_DRIFT_MS = 3.5 * 86_400_000;

  let recent7dChangePct: number | null = null;
  const latestPoint = sorted[sorted.length - 1];
  const target7dMs = latestPoint.timestampMs - SEVEN_DAYS_MS;

  let closestRefPoint: HolderChartPoint | null = null;
  let closestDiffMs = Number.POSITIVE_INFINITY;

  for (let i = 0; i < sorted.length - 1; i++) {
    const candidate = sorted[i];
    if (candidate.timestampMs >= latestPoint.timestampMs) continue;
    const diffMs = Math.abs(candidate.timestampMs - target7dMs);
    if (
      diffMs < closestDiffMs ||
      (diffMs === closestDiffMs &&
        closestRefPoint !== null &&
        candidate.timestampMs < closestRefPoint.timestampMs)
    ) {
      closestDiffMs = diffMs;
      closestRefPoint = candidate;
    }
  }

  if (
    closestRefPoint !== null &&
    closestDiffMs <= SEVEN_DAY_MAX_DRIFT_MS &&
    closestRefPoint.holders > 0
  ) {
    recent7dChangePct =
      ((endHolders - closestRefPoint.holders) / closestRefPoint.holders) * 100;
  }

  return {
    dataPoints: sorted.length,
    startHolders,
    endHolders,
    holderDelta,
    holderChangePct,
    recent7dChangePct,
  };
}

function formatSignedPct(val: number): string {
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(1)}%`;
}

function formatCompactUsd(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : val > 0 ? "+" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

function formatUnsignedCompactUsd(val: number): string {
  const abs = Math.max(0, val);
  if (abs >= 1_000_000_000) return `$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(abs / 1_000).toFixed(1)}K`;
  if (abs > 0 && abs < 100) return `$${abs.toFixed(2)}`;
  return `$${abs.toFixed(0)}`;
}

function formatVerdictUsdPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "$0.00";
  if (price >= 1_000) {
    return `$${price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (price >= 10) return `$${price.toFixed(2)}`;
  if (price >= 1) return `$${price.toFixed(4)}`;
  if (price >= 0.01) return `$${price.toFixed(4)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  if (price >= 0.000001) return `$${price.toFixed(8)}`;
  return `$${price.toPrecision(4)}`;
}

/**
 * Formats the plain-English wallet overlay verdict sentence, incorporating
 * `whalesBelowUnrealizedProfitUsd` directly into the positioning statement.
 */
export function buildWalletOverlayVerdict(
  comparison: UserVsWhalesComparison
): string {
  const entryFormatted = formatVerdictUsdPrice(comparison.userEntryPriceUsd);

  if (
    comparison.totalComparedWallets === 1 &&
    comparison.whalesWithLowerEntryCount === 0 &&
    comparison.whalesWithHigherEntryCount === 0
  ) {
    return `Your entry is ${entryFormatted} — you are the sole priced top-40 whale tracked on this token (Rank #1 of 1).`;
  }

  if (comparison.whalesWithLowerEntryCount === 0) {
    return `Your entry is ${entryFormatted} — 0% of tracked top-40 whales bought below you (Rank #1 of ${comparison.totalComparedWallets}, cheaper than ${comparison.cheaperThanWhaleSupplyPct.toFixed(1)}% of tracked whale supply).`;
  }

  const belowPctFormatted = `${comparison.whaleSupplyBelowUserPct.toFixed(1)}%`;
  if (comparison.whalesBelowUnrealizedProfitUsd > 0) {
    const profitFormatted = `+${formatUnsignedCompactUsd(
      comparison.whalesBelowUnrealizedProfitUsd
    )}`;
    return `Your entry is ${entryFormatted} — ${belowPctFormatted} of tracked top-40 whale supply bought below you and sits on ${profitFormatted} unrealized profit.`;
  }

  return `Your entry is ${entryFormatted} — ${belowPctFormatted} of tracked top-40 whale supply bought below you, with $0 unrealized profit at spot (cheaper whales are currently underwater).`;
}

/**
 * Deterministic liquidity & volume integrity guard that flags illiquid or
 * suspected spoof pools (e.g., artificially inflated reserves paired with tiny
 * 24h DEX volume).
 */
export function assessPoolIntegrity(params: {
  liquidityUsd?: number | null;
  volume24hUsd?: number | null;
  quoteTokenLiquidityUsd?: number | null;
}): PoolIntegrityAssessment {
  const liq =
    params.liquidityUsd !== null &&
    params.liquidityUsd !== undefined &&
    Number.isFinite(params.liquidityUsd) &&
    params.liquidityUsd >= 0
      ? params.liquidityUsd
      : null;
  const vol =
    params.volume24hUsd !== null &&
    params.volume24hUsd !== undefined &&
    Number.isFinite(params.volume24hUsd) &&
    params.volume24hUsd >= 0
      ? params.volume24hUsd
      : null;
  const quoteReserveUsd =
    params.quoteTokenLiquidityUsd !== null &&
    params.quoteTokenLiquidityUsd !== undefined &&
    Number.isFinite(params.quoteTokenLiquidityUsd) &&
    params.quoteTokenLiquidityUsd >= 0
      ? params.quoteTokenLiquidityUsd
      : null;

  const liquidityToVolumeRatio =
    liq !== null && vol !== null ? liq / Math.max(vol, 1) : null;

  const reasons: string[] = [];
  let isSuspectedSpoof = false;
  let isIlliquid = false;

  if (vol !== null && vol < 1_000) {
    isIlliquid = true;
    reasons.push(`24h DEX volume (${formatUnsignedCompactUsd(vol)}) is below $1,000`);
  }

  if (liq !== null && liq < 1_000) {
    isIlliquid = true;
    reasons.push(
      `Reported pool liquidity (${formatUnsignedCompactUsd(liq)}) is below $1,000`
    );
  }

  if (liq !== null && vol !== null && liq > 1_000_000 && vol < 5_000) {
    isSuspectedSpoof = true;
    reasons.push(
      `Reported reserve (${formatUnsignedCompactUsd(liq)}) is severely inflated vs. 24h volume (${formatUnsignedCompactUsd(vol)})`
    );
  } else if (
    liq !== null &&
    vol !== null &&
    liq >= 50_000 &&
    vol < 50_000 &&
    liq / Math.max(vol, 1) > 1_000
  ) {
    isSuspectedSpoof = true;
    reasons.push(
      `Reserve-to-volume ratio (${Math.round(liq / Math.max(vol, 1)).toLocaleString("en-US")}×) exceeds 1,000× on low 24h volume (${formatUnsignedCompactUsd(vol)})`
    );
  }

  if (
    liq !== null &&
    quoteReserveUsd !== null &&
    liq >= 50_000 &&
    quoteReserveUsd < 1_000 &&
    (vol === null || vol < 50_000)
  ) {
    isSuspectedSpoof = true;
    reasons.push(
      `Actual quote-side reserve (${formatUnsignedCompactUsd(quoteReserveUsd)}) is severely imbalanced against reported reserve (${formatUnsignedCompactUsd(liq)})`
    );
  }

  const isIlliquidOrSuspectedSpoof = isSuspectedSpoof || isIlliquid;
  const warningLabel = isSuspectedSpoof
    ? "Suspected Spoof Pool"
    : isIlliquid
    ? "Illiquid Pool"
    : null;
  const warningDetail = reasons.length > 0 ? reasons.join("; ") : null;

  return {
    isIlliquidOrSuspectedSpoof,
    isSuspectedSpoof,
    isIlliquid,
    reasons,
    warningLabel,
    warningDetail,
    liquidityToVolumeRatio,
    quoteReserveUsd,
  };
}

function normalizeCandidateNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function extractPoolVolume24hUsd(pool: PrimaryPoolCandidate): number | null {
  const direct = normalizeCandidateNumber(pool.volume24hUsd);
  if (direct !== null) return direct;
  return normalizeCandidateNumber(pool.volumeUsd?.h24);
}

function extractPoolAddress(pool: PrimaryPoolCandidate): string {
  return (pool.poolAddress ?? pool.address ?? "").trim();
}

/**
 * Strict, order-independent comparator used by `selectPrimaryPool` across both
 * `/api/leaderboard` and `/api/token/[address]` so both surfaces always pick
 * the exact same primary liquidity pool for any Solana token.
 *
 * Ordering:
 *  1. Integrity tier: organic pools (0) > illiquid non-spoof (1) > suspected spoof (2)
 *  2. Within suspected spoof pools: higher real 24h volume first, then reserve
 *  3. Within organic / illiquid pools: deeper pool liquidity (reserveInUsd) first,
 *     then higher 24h volume
 *  4. Deterministic ASCII poolAddress tie-breaker
 */
export function comparePrimaryPoolCandidates(
  a: PrimaryPoolCandidate,
  b: PrimaryPoolCandidate
): number {
  const liqA = normalizeCandidateNumber(a.reserveInUsd);
  const liqB = normalizeCandidateNumber(b.reserveInUsd);
  const volA = extractPoolVolume24hUsd(a);
  const volB = extractPoolVolume24hUsd(b);

  const intA = assessPoolIntegrity({
    liquidityUsd: liqA,
    volume24hUsd: volA,
    quoteTokenLiquidityUsd: a.quoteTokenLiquidityUsd,
  });
  const intB = assessPoolIntegrity({
    liquidityUsd: liqB,
    volume24hUsd: volB,
    quoteTokenLiquidityUsd: b.quoteTokenLiquidityUsd,
  });

  const tierA = intA.isSuspectedSpoof ? 2 : intA.isIlliquid ? 1 : 0;
  const tierB = intB.isSuspectedSpoof ? 2 : intB.isIlliquid ? 1 : 0;
  if (tierA !== tierB) return tierA - tierB;

  const sortLiqA = liqA ?? -1;
  const sortLiqB = liqB ?? -1;
  const sortVolA = volA ?? -1;
  const sortVolB = volB ?? -1;

  if (tierA === 2) {
    if (sortVolB !== sortVolA) return sortVolB - sortVolA;
    if (sortLiqB !== sortLiqA) return sortLiqB - sortLiqA;
  } else {
    if (sortLiqB !== sortLiqA) return sortLiqB - sortLiqA;
    if (sortVolB !== sortVolA) return sortVolB - sortVolA;
  }

  const addrA = extractPoolAddress(a);
  const addrB = extractPoolAddress(b);
  if (addrA !== addrB) return addrA < addrB ? -1 : 1;
  return 0;
}

/**
 * Deterministically selects a single primary Solana liquidity pool from a list
 * of candidate pools. Independent of input ordering.
 */
export function selectPrimaryPool<T extends PrimaryPoolCandidate>(
  pools: readonly T[]
): T | null {
  if (!pools || pools.length === 0) return null;
  let best = pools[0];
  for (let i = 1; i < pools.length; i++) {
    const candidate = pools[i];
    if (comparePrimaryPoolCandidates(candidate, best) < 0) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Shared CostWall coverage quality gate used across both the default Long-Tail
 * Overhang Leaderboard and `/token/[address]`: requires an organic
 * (non-spoof/non-illiquid) pool, at least `MIN_PRICED_WHALE_COUNT` (3) priced
 * non-LP whales, and at least `MIN_COST_BASIS_COVERAGE_PCT` (15%) cost-basis
 * supply coverage.
 */
export function meetsLeaderboardCoverageGate(params: {
  pricedWhaleCount: number;
  costBasisCoveragePct: number;
  isIlliquidOrSuspectedSpoof?: boolean;
  regimeClassification?: MarketRegimeLabel;
}): boolean {
  if (params.isIlliquidOrSuspectedSpoof) return false;
  if (params.regimeClassification === "Insufficient Data") return false;
  if (
    !Number.isFinite(params.pricedWhaleCount) ||
    params.pricedWhaleCount < MIN_PRICED_WHALE_COUNT
  ) {
    return false;
  }
  if (
    !Number.isFinite(params.costBasisCoveragePct) ||
    params.costBasisCoveragePct < MIN_COST_BASIS_COVERAGE_PCT
  ) {
    return false;
  }
  return true;
}

/**
 * Returns the set of normalized (trimmed, uppercase) ticker symbols that appear
 * more than once in `rows`, so UI tables can disambiguate duplicate symbols with
 * each token's short Solana mint address right beside the ticker.
 */
export function findDuplicateSymbols(
  rows: ReadonlyArray<{ symbol: string }>
): Set<string> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const normalized = row.symbol.trim().toUpperCase();
    if (!normalized) continue;
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  const duplicates = new Set<string>();
  for (const [symbol, count] of counts.entries()) {
    if (count > 1) {
      duplicates.add(symbol);
    }
  }
  return duplicates;
}

export interface SafestStructureRankableRow {
  isIlliquidOrSuspectedSpoof: boolean;
  pricedWhaleCount: number;
  costBasisCoveragePct: number;
  profitOverhangSupplyPct: number;
  overhangToLiquidityRatio: number | null;
  gtScore: number | null;
  lockedLiquidityPercentage: number | null;
  liquidityUsd: number | null;
  regime: {
    classification: MarketRegimeLabel;
    confidence: RegimeConfidence;
    normalizedScores: {
      healthyAccumulation: number;
    };
  };
}

/**
 * Assigns a reliability tier for the "Safest Structure" leaderboard sort:
 *  - Tier 0 (eligible for #1): organic pool, meets shared coverage gate
 *    (>= 3 priced whales & >= 15% coverage), and HIGH or MEDIUM regime confidence.
 *  - Tier 1 (ranked down): LOW regime confidence (cannot outrank HIGH/MEDIUM rows).
 *  - Tier 2 (lowest): spoof/illiquid, Insufficient Data, or below-gate coverage.
 */
export function getSafestStructureTier(row: SafestStructureRankableRow): number {
  const belowGate =
    !Number.isFinite(row.costBasisCoveragePct) ||
    row.costBasisCoveragePct < MIN_COST_BASIS_COVERAGE_PCT ||
    !Number.isFinite(row.pricedWhaleCount) ||
    row.pricedWhaleCount < MIN_PRICED_WHALE_COUNT;

  if (
    row.isIlliquidOrSuspectedSpoof ||
    row.regime.classification === "Insufficient Data" ||
    row.regime.confidence === "INSUFFICIENT_DATA" ||
    belowGate
  ) {
    return 2;
  }

  if (row.regime.confidence === "LOW") {
    return 1;
  }

  return 0;
}

export function computeSafestStructureScore(
  row: SafestStructureRankableRow
): number {
  const healthyScore = Number.isFinite(
    row.regime.normalizedScores.healthyAccumulation
  )
    ? row.regime.normalizedScores.healthyAccumulation
    : 0;
  const gtComponent =
    row.gtScore !== null && Number.isFinite(row.gtScore)
      ? row.gtScore * 0.5
      : 25;
  const lockedComponent =
    row.lockedLiquidityPercentage !== null &&
    Number.isFinite(row.lockedLiquidityPercentage)
      ? row.lockedLiquidityPercentage * 0.2
      : 0;
  const confidenceBonus = row.regime.confidence === "HIGH" ? 10 : 0;
  const overhangPenalty = Number.isFinite(row.profitOverhangSupplyPct)
    ? Math.max(0, row.profitOverhangSupplyPct)
    : 0;
  const ratioPenalty =
    row.overhangToLiquidityRatio !== null &&
    Number.isFinite(row.overhangToLiquidityRatio)
      ? Math.min(10, Math.max(0, row.overhangToLiquidityRatio)) * 6
      : 0;
  return (
    healthyScore +
    gtComponent +
    lockedComponent +
    confidenceBonus -
    overhangPenalty -
    ratioPenalty
  );
}

function compareNullableDesc(
  a: number | null | undefined,
  b: number | null | undefined
): number {
  const aValid = typeof a === "number" && Number.isFinite(a);
  const bValid = typeof b === "number" && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return b - a;
}

/**
 * Deterministic comparator for the "Safest Structure" leaderboard quick view.
 * Ranks down `LOW` confidence tokens (Tier 1) and below-gate / `Insufficient Data`
 * / spoof tokens (Tier 2) so a low-confidence or under-covered token is never
 * ranked #1 ahead of a HIGH or MEDIUM confidence qualifying token.
 */
export function compareSafestStructureRows(
  a: SafestStructureRankableRow,
  b: SafestStructureRankableRow
): number {
  const tierDiff = getSafestStructureTier(a) - getSafestStructureTier(b);
  if (tierDiff !== 0) return tierDiff;

  const aHealthy = a.regime.classification === "Healthy Accumulation" ? 0 : 1;
  const bHealthy = b.regime.classification === "Healthy Accumulation" ? 0 : 1;
  if (aHealthy !== bHealthy) return aHealthy - bHealthy;

  const safetyDiff =
    computeSafestStructureScore(b) - computeSafestStructureScore(a);
  if (Math.abs(safetyDiff) > 1e-6) return safetyDiff;

  const gtCmp = compareNullableDesc(a.gtScore, b.gtScore);
  if (gtCmp !== 0) return gtCmp;

  return compareNullableDesc(a.liquidityUsd, b.liquidityUsd);
}

export function rankSafestStructureRows<T extends SafestStructureRankableRow>(
  rows: readonly T[]
): T[] {
  return [...rows].sort(compareSafestStructureRows);
}

/**
 * Ranks Solana token search results primarily by real 24h DEX volume
 * (boosting canonical tokens indexed with a CoinGecko coin ID and exact
 * symbol matches) while strictly demoting illiquid or suspected spoof pools.
 */
export function rankSearchTokenRows<T extends SearchRankableRow>(
  rows: readonly T[],
  query?: string
): T[] {
  const normalizedQuery = query?.trim().toLowerCase() ?? "";

  const scoreRow = (
    row: T
  ): { tier: number; score: number; rawVol: number; hasCg: number } => {
    const isSpoofOrIlliquid =
      row.isIlliquidOrSuspectedSpoof !== undefined
        ? row.isIlliquidOrSuspectedSpoof
        : assessPoolIntegrity({
            liquidityUsd: row.liquidityUsd,
            volume24hUsd: row.volume24hUsd,
          }).isIlliquidOrSuspectedSpoof;

    const rawVol =
      row.volume24hUsd !== null &&
      Number.isFinite(row.volume24hUsd) &&
      row.volume24hUsd > 0
        ? row.volume24hUsd
        : 0;
    const hasCg =
      row.coingeckoCoinId && row.coingeckoCoinId.trim().length > 0 ? 1 : 0;
    const exactSymbol =
      normalizedQuery.length > 0 &&
      row.symbol.trim().toLowerCase() === normalizedQuery
        ? 1
        : 0;

    const tier = isSpoofOrIlliquid ? 1 : 0;
    let multiplier = 1;
    if (hasCg) multiplier *= 3;
    if (exactSymbol) multiplier *= 1.5;

    const cgBaseline = hasCg && !isSpoofOrIlliquid ? 5_000 : 0;
    const score = rawVol * multiplier + cgBaseline;

    return { tier, score, rawVol, hasCg };
  };

  return [...rows].sort((a, b) => {
    const sa = scoreRow(a);
    const sb = scoreRow(b);
    if (sa.tier !== sb.tier) return sa.tier - sb.tier;
    if (sa.score !== sb.score) return sb.score - sa.score;
    if (sa.rawVol !== sb.rawVol) return sb.rawVol - sa.rawVol;
    if (sa.hasCg !== sb.hasCg) return sb.hasCg - sa.hasCg;
    return (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
  });
}

export function classifyMarketRegime(params: {
  topTraders?: TokenTraderRecord[];
  holdersChart?: HolderChartPoint[];
  netBuyVolume24hUsd?: number | null;
  volume24hUsd?: number | null;
  poolLiquidityUsd?: number | null;
  quoteTokenLiquidityUsd?: number | null;
  lockedLiquidityPercentage?: number | null;
  profitOverhangSupplyPct: number;
  underwaterResistanceSupplyPct: number;
  overhangToLiquidityRatio: number | null;
  pricedWhaleCount: number;
  costBasisCoveragePct?: number;
  poolIntegrity?: PoolIntegrityAssessment;
}): MarketRegimeAnalysis {
  const traderMetrics = computeTopTradersMetrics(params.topTraders);
  const holderTrajectory = computeHolderTrajectoryMetrics(params.holdersChart);
  const poolIntegrity =
    params.poolIntegrity ??
    assessPoolIntegrity({
      liquidityUsd: params.poolLiquidityUsd,
      volume24hUsd: params.volume24hUsd,
      quoteTokenLiquidityUsd: params.quoteTokenLiquidityUsd,
    });

  const scores = {
    healthyAccumulation: 0,
    retailExitLiquidity: 0,
    whaleCapitulation: 0,
  };
  const signals: RegimeSignalContribution[] = [];
  let availableSignalCount = 0;

  const isProfitableTraderDistribution =
    traderMetrics.analyzedTraderCount > 0 &&
    ((traderMetrics.profitableExitSharePct ?? 0) >= 35 ||
      ((traderMetrics.avgExitRatio ?? 0) >= 0.6 &&
        (traderMetrics.netRealizedPnlUsd ?? 0) > 0));

  const isLossTraderCapitulation =
    traderMetrics.analyzedTraderCount > 0 &&
    ((traderMetrics.lossExitSharePct ?? 0) >= 35 ||
      ((traderMetrics.avgExitRatio ?? 0) >= 0.45 &&
        (traderMetrics.netRealizedPnlUsd ?? 0) < 0));

  // --- Signal 1: Top Traders Exits ---
  if (traderMetrics.analyzedTraderCount > 0 && traderMetrics.avgExitRatio !== null) {
    availableSignalCount += 1;
    const pts = { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };
    let favored: MarketRegimeLabel | "Neutral" = "Neutral";
    let rationale = "";

    const exitPct = traderMetrics.avgExitRatio * 100;
    const profPct = traderMetrics.profitableExitSharePct ?? 0;
    const lossPct = traderMetrics.lossExitSharePct ?? 0;
    const accPct = traderMetrics.accumulatingTraderSharePct ?? 0;

    if (isProfitableTraderDistribution) {
      pts.retailExitLiquidity = 35;
      favored = "Retail Exit-Liquidity";
      rationale = `${profPct.toFixed(0)}% of top traders have sold ≥65% at realized profit (avg exit ${exitPct.toFixed(0)}%).`;
    } else if (isLossTraderCapitulation) {
      pts.whaleCapitulation = 35;
      favored = "Whale Capitulation";
      rationale = `${lossPct.toFixed(0)}% of top traders are realizing losses on exits (avg exit ${exitPct.toFixed(0)}%).`;
    } else if (traderMetrics.avgExitRatio <= 0.35 && accPct >= 45) {
      pts.healthyAccumulation = 30;
      favored = "Healthy Accumulation";
      rationale = `${accPct.toFixed(0)}% of top traders are still holding ≥65% of acquired tokens (avg exit ${exitPct.toFixed(0)}%).`;
    } else {
      pts.healthyAccumulation = 10;
      pts.retailExitLiquidity = 10;
      favored = "Neutral";
      rationale = `Mixed top-trader behavior with ${exitPct.toFixed(0)}% average sell-through.`;
    }

    scores.healthyAccumulation += pts.healthyAccumulation;
    scores.retailExitLiquidity += pts.retailExitLiquidity;
    scores.whaleCapitulation += pts.whaleCapitulation;

    signals.push({
      id: "top_traders_exits",
      label: "Top Traders Exit Behavior",
      available: true,
      valueDisplay: `${exitPct.toFixed(0)}% avg sold (${traderMetrics.analyzedTraderCount} wallets)`,
      favoredRegime: favored,
      points: pts,
      rationale,
    });
  } else {
    signals.push({
      id: "top_traders_exits",
      label: "Top Traders Exit Behavior",
      available: false,
      valueDisplay: "Unavailable",
      favoredRegime: "Neutral",
      points: { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 },
      rationale: "No top trader activity records available.",
    });
  }

  // --- Signal 2: 30d Holder Trajectory ---
  if (holderTrajectory.holderChangePct !== null) {
    availableSignalCount += 1;
    const pts = { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };
    let favored: MarketRegimeLabel | "Neutral" = "Neutral";
    let rationale = "";
    const chg = holderTrajectory.holderChangePct;

    if (chg <= -5) {
      pts.whaleCapitulation = 25;
      favored = "Whale Capitulation";
      rationale = `Holder count contracted ${formatSignedPct(chg)} over the tracked window, signaling broad exodus.`;
    } else if (chg >= 5 && isProfitableTraderDistribution) {
      pts.retailExitLiquidity = 20;
      favored = "Retail Exit-Liquidity";
      rationale = `Holder count grew ${formatSignedPct(chg)} while top traders exited profitably — classic retail exit-liquidity divergence.`;
    } else if (chg >= 5) {
      pts.healthyAccumulation = 20;
      favored = "Healthy Accumulation";
      rationale = `Holder count expanded ${formatSignedPct(chg)} without widespread profitable smart-money dumping.`;
    } else {
      pts.healthyAccumulation = 8;
      favored = "Neutral";
      rationale = `Holder count is relatively stable (${formatSignedPct(chg)}) over the window.`;
    }

    scores.healthyAccumulation += pts.healthyAccumulation;
    scores.retailExitLiquidity += pts.retailExitLiquidity;
    scores.whaleCapitulation += pts.whaleCapitulation;

    signals.push({
      id: "holder_trajectory_30d",
      label: "30-Day Holder Trajectory",
      available: true,
      valueDisplay: `${formatSignedPct(chg)} (${holderTrajectory.startHolders?.toLocaleString() ?? "?"} -> ${holderTrajectory.endHolders?.toLocaleString() ?? "?"})`,
      favoredRegime: favored,
      points: pts,
      rationale,
    });
  } else {
    signals.push({
      id: "holder_trajectory_30d",
      label: "30-Day Holder Trajectory",
      available: false,
      valueDisplay: "Unavailable",
      favoredRegime: "Neutral",
      points: { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 },
      rationale: "Insufficient historical holder snapshots to compute a 30-day trend.",
    });
  }

  // --- Signal 3: Pool Net Buy Volume (24h) ---
  const netBuy24h =
    params.netBuyVolume24hUsd !== null &&
    params.netBuyVolume24hUsd !== undefined &&
    Number.isFinite(params.netBuyVolume24hUsd)
      ? params.netBuyVolume24hUsd
      : null;
  const vol24h =
    params.volume24hUsd !== null &&
    params.volume24hUsd !== undefined &&
    Number.isFinite(params.volume24hUsd) &&
    params.volume24hUsd > 0
      ? params.volume24hUsd
      : null;

  if (netBuy24h !== null) {
    availableSignalCount += 1;
    const pts = { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };
    let favored: MarketRegimeLabel | "Neutral" = "Neutral";
    let rationale = "";

    const netBuyRatio = vol24h !== null ? netBuy24h / vol24h : null;

    if (netBuy24h > 0 && (netBuyRatio === null || netBuyRatio >= 0.02)) {
      pts.healthyAccumulation = 25;
      favored = "Healthy Accumulation";
      rationale = `Positive 24h net buy flow (${formatCompactUsd(netBuy24h)}) indicates active spot demand absorption.`;
    } else if (netBuy24h < 0) {
      const heavySell = netBuyRatio !== null ? netBuyRatio <= -0.06 : true;
      if (isProfitableTraderDistribution && !isLossTraderCapitulation) {
        pts.retailExitLiquidity = heavySell ? 20 : 15;
        favored = "Retail Exit-Liquidity";
        rationale = `Negative 24h net buy flow (${formatCompactUsd(netBuy24h)}) alongside profitable trader exits signals active distribution.`;
      } else if (
        isLossTraderCapitulation ||
        params.underwaterResistanceSupplyPct > params.profitOverhangSupplyPct
      ) {
        pts.whaleCapitulation = heavySell ? 25 : 15;
        favored = "Whale Capitulation";
        rationale = `Sustained net sell pressure (${formatCompactUsd(netBuy24h)}) into underwater supply indicates capitulation.`;
      } else {
        pts.retailExitLiquidity = 12;
        pts.whaleCapitulation = 12;
        favored = "Neutral";
        rationale = `Net sell volume (${formatCompactUsd(netBuy24h)}) outweighs buying over the last 24h.`;
      }
    } else {
      pts.healthyAccumulation = 8;
      favored = "Neutral";
      rationale = `Balanced 24h order flow (${formatCompactUsd(netBuy24h)}).`;
    }

    scores.healthyAccumulation += pts.healthyAccumulation;
    scores.retailExitLiquidity += pts.retailExitLiquidity;
    scores.whaleCapitulation += pts.whaleCapitulation;

    signals.push({
      id: "net_buy_volume_24h",
      label: "24h Pool Net Buy Volume",
      available: true,
      valueDisplay:
        netBuyRatio !== null
          ? `${formatCompactUsd(netBuy24h)} (${formatSignedPct(netBuyRatio * 100)} of vol)`
          : formatCompactUsd(netBuy24h),
      favoredRegime: favored,
      points: pts,
      rationale,
    });
  } else {
    signals.push({
      id: "net_buy_volume_24h",
      label: "24h Pool Net Buy Volume",
      available: false,
      valueDisplay: "Unavailable",
      favoredRegime: "Neutral",
      points: { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 },
      rationale: "Pool 24h net buy volume breakdown was not provided.",
    });
  }

  // --- Signal 4: Locked Liquidity & Pool Depth ---
  const lockedPct =
    params.lockedLiquidityPercentage !== null &&
    params.lockedLiquidityPercentage !== undefined &&
    Number.isFinite(params.lockedLiquidityPercentage)
      ? Math.min(100, Math.max(0, params.lockedLiquidityPercentage))
      : null;
  const poolLiq =
    params.poolLiquidityUsd !== null &&
    params.poolLiquidityUsd !== undefined &&
    Number.isFinite(params.poolLiquidityUsd)
      ? Math.max(0, params.poolLiquidityUsd)
      : null;

  if (lockedPct !== null || poolLiq !== null) {
    availableSignalCount += 1;
    const pts = { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };
    let favored: MarketRegimeLabel | "Neutral" = "Neutral";
    let rationale = "";

    const underwaterDominates =
      params.underwaterResistanceSupplyPct > params.profitOverhangSupplyPct;

    if (poolLiq !== null && poolLiq === 0) {
      if (underwaterDominates || isLossTraderCapitulation) {
        pts.whaleCapitulation = 15;
        favored = "Whale Capitulation";
      } else {
        pts.retailExitLiquidity = 15;
        favored = "Retail Exit-Liquidity";
      }
      rationale = "Primary pool reports $0 active liquidity — severe exit fragility.";
    } else if (lockedPct !== null && lockedPct >= 70) {
      pts.healthyAccumulation = 15;
      favored = "Healthy Accumulation";
      rationale = `${lockedPct.toFixed(1)}% of pool liquidity is locked, reducing sudden LP pull risk.`;
    } else if (lockedPct !== null && lockedPct < 30) {
      if (underwaterDominates || isLossTraderCapitulation) {
        pts.whaleCapitulation = 12;
        favored = "Whale Capitulation";
      } else {
        pts.retailExitLiquidity = 12;
        favored = "Retail Exit-Liquidity";
      }
      rationale = `Only ${lockedPct.toFixed(1)}% of pool liquidity is locked, elevating rug/exit-liquidity fragility.`;
    } else if (lockedPct !== null) {
      pts.healthyAccumulation = 6;
      favored = "Neutral";
      rationale = `Moderate locked liquidity (${lockedPct.toFixed(1)}%).`;
    } else {
      pts.healthyAccumulation = 5;
      favored = "Neutral";
      rationale = `Active pool liquidity present (${formatCompactUsd(poolLiq ?? 0)}); lock % unreported.`;
    }

    scores.healthyAccumulation += pts.healthyAccumulation;
    scores.retailExitLiquidity += pts.retailExitLiquidity;
    scores.whaleCapitulation += pts.whaleCapitulation;

    signals.push({
      id: "locked_liquidity",
      label: "Locked Liquidity & Pool Depth",
      available: true,
      valueDisplay:
        poolLiq === 0
          ? "$0 liquidity"
          : lockedPct !== null
          ? `${lockedPct.toFixed(1)}% locked`
          : `${formatCompactUsd(poolLiq ?? 0)} depth (lock % N/A)`,
      favoredRegime: favored,
      points: pts,
      rationale,
    });
  } else {
    signals.push({
      id: "locked_liquidity",
      label: "Locked Liquidity & Pool Depth",
      available: false,
      valueDisplay: "Unavailable",
      favoredRegime: "Neutral",
      points: { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 },
      rationale: "Pool liquidity and lock percentage are unavailable.",
    });
  }

  // --- Signal 5: CostWall Overhang vs Underwater Structure ---
  if (params.pricedWhaleCount > 0) {
    availableSignalCount += 1;
    const pts = { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };
    let favored: MarketRegimeLabel | "Neutral" = "Neutral";
    let rationale = "";

    const profitPct = params.profitOverhangSupplyPct;
    const underwaterPct = params.underwaterResistanceSupplyPct;
    const ratio = params.overhangToLiquidityRatio;

    if (
      underwaterPct > profitPct * 1.4 &&
      underwaterPct >= 10
    ) {
      pts.whaleCapitulation = 20;
      favored = "Whale Capitulation";
      rationale = `${underwaterPct.toFixed(1)}% of supply sits underwater vs ${profitPct.toFixed(1)}% in profit — heavy trapped overhead supply.`;
    } else if (
      profitPct > underwaterPct * 1.4 &&
      (profitPct >= 15 || (ratio !== null && ratio >= 2.5))
    ) {
      pts.retailExitLiquidity = 20;
      favored = "Retail Exit-Liquidity";
      rationale = `${profitPct.toFixed(1)}% of supply sits in profit${
        ratio !== null ? ` (${ratio.toFixed(1)}x pool liquidity)` : ""
      }, creating concentrated dump overhang.`;
    } else {
      pts.healthyAccumulation = 12;
      favored = "Healthy Accumulation";
      rationale = `Balanced CostWall structure (${profitPct.toFixed(1)}% in-profit vs ${underwaterPct.toFixed(1)}% underwater).`;
    }

    scores.healthyAccumulation += pts.healthyAccumulation;
    scores.retailExitLiquidity += pts.retailExitLiquidity;
    scores.whaleCapitulation += pts.whaleCapitulation;

    signals.push({
      id: "costwall_overhang",
      label: "CostWall Overhang Balance",
      available: true,
      valueDisplay: `${profitPct.toFixed(1)}% in profit / ${underwaterPct.toFixed(1)}% underwater`,
      favoredRegime: favored,
      points: pts,
      rationale,
    });
  } else {
    signals.push({
      id: "costwall_overhang",
      label: "CostWall Overhang Balance",
      available: false,
      valueDisplay: "Unavailable",
      favoredRegime: "Neutral",
      points: { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 },
      rationale: "No non-LP whale wallets had verifiable cost-basis pricing.",
    });
  }

  const totalSignalCount = signals.length;
  const zeroNormalizedScores = {
    healthyAccumulation: 0,
    retailExitLiquidity: 0,
    whaleCapitulation: 0,
  };

  // Integrity gate: illiquid or suspected spoof pools are capped at Insufficient Data
  if (poolIntegrity.isIlliquidOrSuspectedSpoof) {
    return {
      classification: "Insufficient Data",
      confidence: "INSUFFICIENT_DATA",
      scores,
      normalizedScores: zeroNormalizedScores,
      availableSignalCount,
      totalSignalCount,
      signals,
      traderMetrics,
      holderTrajectory,
      summary: `Insufficient Data — ${poolIntegrity.warningLabel ?? "Illiquid or suspected spoof pool"}${
        poolIntegrity.warningDetail ? ` (${poolIntegrity.warningDetail})` : ""
      }. Regime classification is suppressed until organic liquidity and volume exist.`,
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
    };
  }

  // Strict unified cost-basis coverage gate: require at least 3 priced whales and 15% coverage
  const coveragePct =
    params.costBasisCoveragePct !== undefined &&
    Number.isFinite(params.costBasisCoveragePct)
      ? Math.max(0, params.costBasisCoveragePct)
      : 0;

  if (
    params.pricedWhaleCount < MIN_PRICED_WHALE_COUNT ||
    coveragePct < MIN_COST_BASIS_COVERAGE_PCT
  ) {
    return {
      classification: "Insufficient Data",
      confidence: "INSUFFICIENT_DATA",
      scores,
      normalizedScores: zeroNormalizedScores,
      availableSignalCount,
      totalSignalCount,
      signals,
      traderMetrics,
      holderTrajectory,
      summary: `Insufficient Data — only ${params.pricedWhaleCount} priced whale${
        params.pricedWhaleCount === 1 ? "" : "s"
      } (${coveragePct.toFixed(1)}% cost-basis coverage; minimum ${MIN_PRICED_WHALE_COUNT} priced whales and ${MIN_COST_BASIS_COVERAGE_PCT}% coverage required for regime classification).`,
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
    };
  }

  if (availableSignalCount === 0) {
    return {
      classification: "Insufficient Data",
      confidence: "INSUFFICIENT_DATA",
      scores,
      normalizedScores: zeroNormalizedScores,
      availableSignalCount: 0,
      totalSignalCount,
      signals,
      traderMetrics,
      holderTrajectory,
      summary: "Insufficient live onchain signals to classify a market regime.",
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
    };
  }

  const totalScore =
    scores.healthyAccumulation + scores.retailExitLiquidity + scores.whaleCapitulation;
  const normalizedScores =
    totalScore > 0
      ? {
          healthyAccumulation: Math.round((scores.healthyAccumulation / totalScore) * 100),
          retailExitLiquidity: Math.round((scores.retailExitLiquidity / totalScore) * 100),
          whaleCapitulation: Math.round((scores.whaleCapitulation / totalScore) * 100),
        }
      : { healthyAccumulation: 0, retailExitLiquidity: 0, whaleCapitulation: 0 };

  const ranked: Array<{ key: RegimeScoreKey; label: MarketRegimeLabel; score: number }> = [
    {
      key: "healthyAccumulation",
      label: "Healthy Accumulation",
      score: scores.healthyAccumulation,
    },
    {
      key: "retailExitLiquidity",
      label: "Retail Exit-Liquidity",
      score: scores.retailExitLiquidity,
    },
    {
      key: "whaleCapitulation",
      label: "Whale Capitulation",
      score: scores.whaleCapitulation,
    },
  ];
  ranked.sort((a, b) => b.score - a.score);

  const winner = ranked[0];
  const runnerUp = ranked[1];
  const margin = winner.score - runnerUp.score;

  let confidence: RegimeConfidence;
  if (availableSignalCount >= 4 && margin >= 20) {
    confidence = "HIGH";
  } else if (availableSignalCount >= 2 && margin >= 10) {
    confidence = "MEDIUM";
  } else {
    confidence = "LOW";
  }

  // Coverage-gated confidence caps:
  // - 15% <= coverage < 20%  -> capped at LOW
  // - 20% <= coverage < 35%  -> capped at MEDIUM
  // - HIGH allowed ONLY when coverage >= 35% AND availableSignalCount >= 4
  if (coveragePct < MEDIUM_CONFIDENCE_MIN_COVERAGE_PCT) {
    confidence = "LOW";
  } else if (coveragePct < HIGH_CONFIDENCE_MIN_COVERAGE_PCT) {
    if (confidence === "HIGH") {
      confidence = "MEDIUM";
    }
  } else if (availableSignalCount < 4 && confidence === "HIGH") {
    confidence = "MEDIUM";
  }

  const summary = `${winner.label} (${confidence.toLowerCase()} confidence across ${availableSignalCount}/${totalSignalCount} live signals · ${coveragePct.toFixed(1)}% cost-basis coverage).`;

  return {
    classification: winner.label,
    confidence,
    scores,
    normalizedScores,
    availableSignalCount,
    totalSignalCount,
    signals,
    traderMetrics,
    holderTrajectory,
    summary,
    disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
  };
}

// ---------------------------------------------------------------------------
// 6. Main Entry Point: Full CostWall Analysis
// ---------------------------------------------------------------------------

export function analyzeCostWall(input: CostWallAnalysisInput): CostWallAnalysisResult {
  const hasValidPrice =
    Number.isFinite(input.currentPriceUsd) && input.currentPriceUsd > 0;
  const currentPriceUsd = hasValidPrice ? input.currentPriceUsd : 0;

  const filter = filterWhaleHolders(
    input.holders,
    input.knownPoolAddresses,
    input.onchainExclusions
  );

  const pricedWhales: WhalePosition[] = [];
  const unpricedWhales: TokenHolderRecord[] = [];

  let unpricedSupplyPct = 0;
  let unpricedValueUsd = 0;
  let totalWhaleTokens = 0;
  let pricedWhaleTokens = 0;

  for (const h of filter.whales) {
    const safeAmount = Number.isFinite(h.amount) && h.amount > 0 ? h.amount : 0;
    const safePct = Number.isFinite(h.percentage) && h.percentage > 0 ? h.percentage : 0;
    const safeValueUsd =
      hasValidPrice && safeAmount > 0
        ? safeAmount * currentPriceUsd
        : Number.isFinite(h.valueUsd) && h.valueUsd > 0
        ? h.valueUsd
        : 0;

    totalWhaleTokens += safeAmount;

    const avgBuy = h.averageBuyPriceUsd;
    const hasValidAvgBuy =
      avgBuy !== null &&
      avgBuy !== undefined &&
      Number.isFinite(avgBuy) &&
      avgBuy > 0;

    if (!hasValidAvgBuy || !hasValidPrice) {
      unpricedWhales.push(h);
      unpricedSupplyPct += safePct;
      unpricedValueUsd += safeValueUsd;
      continue;
    }

    pricedWhaleTokens += safeAmount;

    const effectiveTokens =
      safeAmount > 0 ? safeAmount : safeValueUsd > 0 ? safeValueUsd / currentPriceUsd : 0;
    const costBasisUsd = effectiveTokens * avgBuy;
    const unrealizedPnlUsd = safeValueUsd - costBasisUsd;
    const unrealizedPnlPct = ((currentPriceUsd - avgBuy) / avgBuy) * 100;
    const priceRatio = avgBuy / currentPriceUsd;
    const distanceFromCurrentPct = (priceRatio - 1) * 100;

    let zone: CostZone;
    if (avgBuy < currentPriceUsd) {
      zone = "IN_PROFIT";
    } else if (avgBuy > currentPriceUsd) {
      zone = "UNDERWATER";
    } else {
      zone = "AT_BREAKEVEN";
    }

    pricedWhales.push({
      rank: h.rank,
      address: h.address,
      label: h.label,
      amount: safeAmount,
      supplyPct: safePct,
      averageBuyPriceUsd: avgBuy,
      currentValueUsd: safeValueUsd,
      costBasisUsd,
      unrealizedPnlUsd,
      unrealizedPnlPct,
      priceRatio,
      distanceFromCurrentPct,
      zone,
      totalBuyCount: h.totalBuyCount,
      totalSellCount: h.totalSellCount,
      realizedPnlUsd: h.realizedPnlUsd,
      explorerUrl: h.explorerUrl,
    });
  }

  let costBasisCoveragePct = 0;
  if (totalWhaleTokens > 0) {
    costBasisCoveragePct = (pricedWhaleTokens / totalWhaleTokens) * 100;
  } else if (filter.keptSupplyPct > 0) {
    const pricedPct = pricedWhales.reduce((acc, w) => acc + w.supplyPct, 0);
    costBasisCoveragePct = (pricedPct / filter.keptSupplyPct) * 100;
  }

  const buckets = buildCostWallBuckets(pricedWhales, currentPriceUsd);
  const inProfitBuckets = buckets.filter((b) => b.zone === "IN_PROFIT");
  const underwaterBuckets = buckets.filter((b) => b.zone === "UNDERWATER");

  let profitOverhangUsd = 0;
  let unrealizedProfitOverhangUsd = 0;
  let profitOverhangSupplyPct = 0;
  let inProfitWhaleCount = 0;

  let underwaterResistanceUsd = 0;
  let underwaterCostBasisUsd = 0;
  let unrealizedUnderwaterLossUsd = 0;
  let underwaterResistanceSupplyPct = 0;
  let underwaterWhaleCount = 0;

  let breakevenValueUsd = 0;
  let breakevenSupplyPct = 0;
  let breakevenWhaleCount = 0;

  for (const w of pricedWhales) {
    if (w.zone === "IN_PROFIT") {
      profitOverhangUsd += w.currentValueUsd;
      unrealizedProfitOverhangUsd += w.unrealizedPnlUsd;
      profitOverhangSupplyPct += w.supplyPct;
      inProfitWhaleCount += 1;
    } else if (w.zone === "UNDERWATER") {
      underwaterResistanceUsd += w.currentValueUsd;
      underwaterCostBasisUsd += w.costBasisUsd;
      unrealizedUnderwaterLossUsd += w.unrealizedPnlUsd;
      underwaterResistanceSupplyPct += w.supplyPct;
      underwaterWhaleCount += 1;
    } else {
      breakevenValueUsd += w.currentValueUsd;
      breakevenSupplyPct += w.supplyPct;
      breakevenWhaleCount += 1;
    }
  }

  const strongestOverhangBucket =
    inProfitBuckets
      .filter((b) => b.holderCount > 0)
      .sort((a, b) => b.valueUsd - a.valueUsd)[0] ?? null;

  const strongestResistanceBucket =
    underwaterBuckets
      .filter((b) => b.holderCount > 0)
      .sort((a, b) => b.valueUsd - a.valueUsd)[0] ?? null;

  const costBasisStats = computeWeightedWhaleCostBasis(pricedWhales);
  const weightedWhaleCostBasisUsd = costBasisStats.weightedMeanUsd;
  const currentPriceVsWeightedCostBasisPct =
    hasValidPrice && weightedWhaleCostBasisUsd !== null && weightedWhaleCostBasisUsd > 0
      ? ((currentPriceUsd - weightedWhaleCostBasisUsd) / weightedWhaleCostBasisUsd) * 100
      : null;

  const validPoolLiquidityUsd =
    input.poolLiquidityUsd !== null &&
    input.poolLiquidityUsd !== undefined &&
    Number.isFinite(input.poolLiquidityUsd) &&
    input.poolLiquidityUsd > 0
      ? input.poolLiquidityUsd
      : null;

  const overhangToLiquidityRatio =
    validPoolLiquidityUsd !== null ? profitOverhangUsd / validPoolLiquidityUsd : null;
  const resistanceToLiquidityRatio =
    validPoolLiquidityUsd !== null
      ? underwaterResistanceUsd / validPoolLiquidityUsd
      : null;

  const userVsWhales = computeUserVsWhales({
    userEntryPriceUsd: input.userEntryPriceUsd,
    pricedWhales,
    currentPriceUsd,
    weightedWhaleCostBasisUsd,
    userWalletAddress: input.userWalletAddress,
  });

  const poolIntegrity = assessPoolIntegrity({
    liquidityUsd: input.poolLiquidityUsd,
    volume24hUsd: input.volume24hUsd,
    quoteTokenLiquidityUsd: input.quoteTokenLiquidityUsd,
  });

  const regime = classifyMarketRegime({
    topTraders: input.topTraders,
    holdersChart: input.holdersChart,
    netBuyVolume24hUsd: input.netBuyVolume24hUsd,
    volume24hUsd: input.volume24hUsd,
    poolLiquidityUsd: input.poolLiquidityUsd,
    lockedLiquidityPercentage: input.lockedLiquidityPercentage,
    profitOverhangSupplyPct,
    underwaterResistanceSupplyPct,
    overhangToLiquidityRatio,
    pricedWhaleCount: pricedWhales.length,
    costBasisCoveragePct,
    poolIntegrity,
  });

  return {
    hasValidPrice,
    currentPriceUsd,
    filter,
    pricedWhales,
    unpricedWhales,
    unpricedWhaleCount: unpricedWhales.length,
    unpricedSupplyPct,
    unpricedValueUsd,
    costBasisCoveragePct,
    buckets,
    inProfitBuckets,
    underwaterBuckets,
    strongestOverhangBucket,
    strongestResistanceBucket,
    profitOverhangUsd,
    unrealizedProfitOverhangUsd,
    profitOverhangSupplyPct,
    inProfitWhaleCount,
    underwaterResistanceUsd,
    underwaterCostBasisUsd,
    unrealizedUnderwaterLossUsd,
    underwaterResistanceSupplyPct,
    underwaterWhaleCount,
    breakevenValueUsd,
    breakevenSupplyPct,
    breakevenWhaleCount,
    weightedWhaleCostBasisUsd,
    medianWhaleCostBasisUsd: costBasisStats.weightedMedianUsd,
    minWhaleCostBasisUsd: costBasisStats.minUsd,
    maxWhaleCostBasisUsd: costBasisStats.maxUsd,
    currentPriceVsWeightedCostBasisPct,
    overhangToLiquidityRatio,
    resistanceToLiquidityRatio,
    poolIntegrity,
    userVsWhales,
    regime,
  };
}
