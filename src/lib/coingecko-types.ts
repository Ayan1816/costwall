export interface TimeframeMetrics {
  m5: number | null;
  m15: number | null;
  m30: number | null;
  h1: number | null;
  h6: number | null;
  h24: number | null;
}

export interface PoolTransactionWindow {
  buys: number;
  sells: number;
  buyers: number | null;
  sellers: number | null;
}

export interface PoolTransactionsBreakdown {
  m5: PoolTransactionWindow | null;
  m15: PoolTransactionWindow | null;
  m30: PoolTransactionWindow | null;
  h1: PoolTransactionWindow | null;
  h6: PoolTransactionWindow | null;
  h24: PoolTransactionWindow | null;
}

export interface TokenHolderRecord {
  rank: number;
  address: string;
  label: string | null;
  amount: number;
  /** Percentage of total token supply (0-100). */
  percentage: number;
  valueUsd: number;
  averageBuyPriceUsd: number | null;
  totalBuyCount: number | null;
  totalSellCount: number | null;
  unrealizedPnlUsd: number | null;
  unrealizedPnlPercentage: number | null;
  realizedPnlUsd: number | null;
  realizedPnlPercentage: number | null;
  explorerUrl: string | null;
}

export interface TokenTopHoldersResult {
  tokenId: string;
  lastUpdatedAt: string | null;
  holders: TokenHolderRecord[];
}

export interface TokenTraderRecord {
  address: string;
  name: string | null;
  label: string | null;
  type: string | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  tokenBalance: number | null;
  averageBuyPriceUsd: number | null;
  averageSellPriceUsd: number | null;
  totalBuyCount: number;
  totalSellCount: number;
  totalBuyTokenAmount: number;
  totalSellTokenAmount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  explorerUrl: string | null;
}

export interface TokenTopTradersResult {
  tokenId: string;
  traders: TokenTraderRecord[];
}

export interface HolderChartPoint {
  timestamp: string;
  timestampMs: number;
  holders: number;
}

export interface TokenHoldersChartResult {
  points: HolderChartPoint[];
  metaToken: {
    name: string | null;
    symbol: string | null;
    coingeckoCoinId: string | null;
    address: string | null;
  } | null;
}

export interface TokenInfoResult {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  bannerImageUrl: string | null;
  coingeckoCoinId: string | null;
  websites: string[];
  discordUrl: string | null;
  telegramHandle: string | null;
  twitterHandle: string | null;
  description: string | null;
  gtScore: number | null;
  gtScoreDetails: {
    pool: number | null;
    transaction: number | null;
    creation: number | null;
    info: number | null;
    holders: number | null;
  } | null;
  gtVerified: boolean | null;
  categories: string[];
  gtCategoryIds: string[];
  holders: {
    count: number | null;
    distributionPercentage: {
      top10: number | null;
      rank11To20: number | null;
      rank21To40: number | null;
      rest: number | null;
    } | null;
    lastUpdated: string | null;
  } | null;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  developerHoldingPercentage: number | null;
}

export interface IncludedPoolSummary {
  id: string;
  poolAddress: string;
  name: string | null;
  dexId: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  poolCreatedAt: string | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveInUsd: number | null;
  volume24hUsd: number | null;
  priceChangePercentage24h: number | null;
}

export interface TokenOverviewResult {
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  totalSupply: number | null;
  normalizedTotalSupply: number | null;
  priceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  totalReserveInUsd: number | null;
  volume24hUsd: number | null;
  topPoolIds: string[];
  topPools: IncludedPoolSummary[];
}

export interface PoolDetailResult {
  id: string;
  address: string;
  name: string | null;
  dexId: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  poolCreatedAt: string | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  baseTokenBalance: number | null;
  quoteTokenBalance: number | null;
  baseTokenLiquidityUsd: number | null;
  quoteTokenLiquidityUsd: number | null;
  reserveInUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  lockedLiquidityPercentage: number | null;
  volumeUsd: TimeframeMetrics;
  buyVolumeUsd: TimeframeMetrics;
  sellVolumeUsd: TimeframeMetrics;
  netBuyVolumeUsd: TimeframeMetrics;
  priceChangePercentage: TimeframeMetrics;
  transactions: PoolTransactionsBreakdown;
}

export interface WalletNetworkPnlStat {
  network: string;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  tokens: number | null;
}

export interface WalletTokenPnlStat {
  network: string;
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  averageBuyPriceUsd: number | null;
  averageSellPriceUsd: number | null;
  totalBuyCount: number;
  totalSellCount: number;
  totalBuyTokenAmount: number;
  totalSellTokenAmount: number;
  totalBuyUsd: number;
  totalSellUsd: number;
}

export interface WalletPnlResult {
  walletAddress: string;
  totalRealizedPnlUsd: number | null;
  totalUnrealizedPnlUsd: number | null;
  totalTokens: number;
  networks: WalletNetworkPnlStat[];
  tokenStats: WalletTokenPnlStat[];
}

export interface IncludedTokenMetadata {
  id: string;
  address: string;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  imageUrl: string | null;
  coingeckoCoinId: string | null;
  gtScore?: number | null;
}

export interface MegafilterPoolRecord {
  id: string;
  poolAddress: string;
  name: string | null;
  dexId: string | null;
  dexName: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  baseToken: IncludedTokenMetadata | null;
  poolCreatedAt: string | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveInUsd: number | null;
  lockedLiquidityPercentage: number | null;
  volumeUsd: TimeframeMetrics;
  priceChangePercentage: TimeframeMetrics;
  lastTradeTimestamp: number | null;
  gtScore?: number | null;
}

export interface MegafilterPoolsResult {
  pools: MegafilterPoolRecord[];
}

export interface PoolSearchRecord {
  id: string;
  poolAddress: string;
  name: string | null;
  dexId: string | null;
  dexName: string | null;
  baseTokenAddress: string | null;
  quoteTokenAddress: string | null;
  baseToken: IncludedTokenMetadata | null;
  poolCreatedAt: string | null;
  baseTokenPriceUsd: number | null;
  quoteTokenPriceUsd: number | null;
  fdvUsd: number | null;
  marketCapUsd: number | null;
  reserveInUsd: number | null;
  volume24hUsd: number | null;
  priceChangePercentage24h: number | null;
}

export interface PoolSearchResult {
  query: string;
  pools: PoolSearchRecord[];
}

export type CoinGeckoErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_ARGUMENT"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "UPSTREAM_ERROR"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "INVALID_RESPONSE";
