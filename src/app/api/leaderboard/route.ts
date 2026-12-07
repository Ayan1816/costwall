import { connection, NextRequest, NextResponse } from "next/server";
import {
  getMegafilterPools,
  getPoolDetail,
  getTokenHoldersChart,
  getTokenInfo,
  getTokenOverview,
  getTokenTopHolders,
  getTokenTopTraders,
  isCoinGeckoApiKeyConfigured,
  searchSolanaPools,
  CoinGeckoApiError,
  type MegafilterPoolRecord,
  type PoolDetailResult,
} from "@/lib/coingecko";
import {
  analyzeCostWall,
  assessPoolIntegrity,
  COSTWALL_HEURISTIC_DISCLAIMER,
  isExcludedLeaderboardMajorToken,
  rankSearchTokenRows,
  type MarketRegimeLabel,
  type RegimeConfidence,
} from "@/lib/costwall-math";
import {
  classifyHolderAccountsOnchain,
  isValidSolanaPublicKey,
  solscanTokenUrl,
} from "@/lib/solana-rpc";
import {
  COINGECKO_ATTRIBUTION,
  coinGeckoErrorToResponse,
  mapWithConcurrency,
  parseBaseSymbolFromPoolName,
  PUBLIC_EDGE_CACHE_HEADERS,
} from "@/lib/api-utils";

const LEADERBOARD_CACHE_TTL_MS = 120_000;
const LEADERBOARD_TOKEN_LIMIT = 10;
const LEADERBOARD_ENRICH_CONCURRENCY = 3;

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

interface CachedLeaderboardPayload {
  tokens: LeaderboardTokenRow[];
  fetchedAt: string;
  endpointsCalled: string[];
  expiresAt: number;
}

let cachedLeaderboard: CachedLeaderboardPayload | null = null;
let inFlightLeaderboard: Promise<CachedLeaderboardPayload> | null = null;

function selectTopUniqueSolanaPools(
  pools: MegafilterPoolRecord[],
  limit: number
): MegafilterPoolRecord[] {
  const bestByMint = new Map<string, MegafilterPoolRecord>();

  for (const pool of pools) {
    const mint = pool.baseTokenAddress?.trim();
    if (!mint) continue;
    if (
      isExcludedLeaderboardMajorToken({
        address: mint,
        symbol: pool.baseToken?.symbol,
        poolName: pool.name,
      })
    ) {
      continue;
    }
    if (!isValidSolanaPublicKey(mint)) continue;

    const existing = bestByMint.get(mint);
    if (!existing) {
      bestByMint.set(mint, pool);
      continue;
    }

    const candSpoof = assessPoolIntegrity({
      liquidityUsd: pool.reserveInUsd,
      volume24hUsd: pool.volumeUsd.h24,
    }).isIlliquidOrSuspectedSpoof;
    const existingSpoof = assessPoolIntegrity({
      liquidityUsd: existing.reserveInUsd,
      volume24hUsd: existing.volumeUsd.h24,
    }).isIlliquidOrSuspectedSpoof;

    if (!candSpoof && existingSpoof) {
      bestByMint.set(mint, pool);
      continue;
    }
    if (candSpoof && !existingSpoof) {
      continue;
    }

    const currentLiq = pool.reserveInUsd ?? 0;
    const existingLiq = existing.reserveInUsd ?? -1;
    if (currentLiq > existingLiq) {
      bestByMint.set(mint, pool);
    }
  }

  return Array.from(bestByMint.values()).slice(0, limit);
}

async function computeFreshLeaderboard(): Promise<CachedLeaderboardPayload> {
  const megafilter = await getMegafilterPools({
    networks: "solana",
    checks: "good_gt_score",
  });

  let candidatePools = megafilter.pools;
  let selectedPools = selectTopUniqueSolanaPools(
    candidatePools,
    LEADERBOARD_TOKEN_LIMIT
  );

  const endpointsCalled = new Set<string>([
    "/onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex",
  ]);

  if (selectedPools.length < LEADERBOARD_TOKEN_LIMIT) {
    try {
      const page2 = await getMegafilterPools({
        networks: "solana",
        checks: "good_gt_score",
        page: 2,
      });
      endpointsCalled.add(
        "/onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex&page=2"
      );
      candidatePools = [...candidatePools, ...page2.pools];
      selectedPools = selectTopUniqueSolanaPools(
        candidatePools,
        LEADERBOARD_TOKEN_LIMIT
      );
    } catch {
      // Keep page 1 long-tail candidates if page 2 is unavailable
    }
  }

  const enrichedRows = await mapWithConcurrency(
    selectedPools,
    LEADERBOARD_ENRICH_CONCURRENCY,
    async (pool): Promise<LeaderboardTokenRow | null> => {
      const mint = pool.baseTokenAddress;
      if (!mint) return null;

      endpointsCalled.add(
        `/onchain/networks/solana/tokens/${mint}/top_holders?holders=40&include_pnl_details=true`
      );
      endpointsCalled.add(
        `/onchain/networks/solana/tokens/${mint}/top_traders?traders=50&include_address_label=true`
      );
      endpointsCalled.add(
        `/onchain/networks/solana/tokens/${mint}/holders_chart?days=30`
      );
      endpointsCalled.add(
        `/onchain/networks/solana/pools/${pool.poolAddress}?include_volume_breakdown=true&include_composition=true`
      );

      const [holdersRes, tradersRes, holdersChartRes, poolDetailRes] =
        await Promise.allSettled([
          getTokenTopHolders(mint, { holders: 40, includePnlDetails: true }),
          getTokenTopTraders(mint, { traders: 50, includeAddressLabel: true }),
          getTokenHoldersChart(mint, { days: 30 }),
          getPoolDetail(pool.poolAddress),
        ]);

      const holders = holdersRes.status === "fulfilled" ? holdersRes.value.holders : [];
      const topTraders =
        tradersRes.status === "fulfilled" ? tradersRes.value.traders : [];
      const holdersChart =
        holdersChartRes.status === "fulfilled" ? holdersChartRes.value.points : [];
      const poolDetail: PoolDetailResult | null =
        poolDetailRes.status === "fulfilled" ? poolDetailRes.value : null;

      const onchainClass = await classifyHolderAccountsOnchain(
        holders.map((h) => h.address),
        [pool.poolAddress],
        { timeoutMs: 2_000 }
      );

      const priceUsd =
        poolDetail?.baseTokenPriceUsd ?? pool.baseTokenPriceUsd ?? null;
      const liquidityUsd = poolDetail?.reserveInUsd ?? pool.reserveInUsd ?? null;
      const volume24hUsd = poolDetail?.volumeUsd.h24 ?? pool.volumeUsd.h24 ?? null;
      const netBuyVolume24hUsd = poolDetail?.netBuyVolumeUsd.h24 ?? null;
      const lockedLiquidityPercentage =
        poolDetail?.lockedLiquidityPercentage ??
        pool.lockedLiquidityPercentage ??
        null;

      const analysis = analyzeCostWall({
        currentPriceUsd: priceUsd ?? 0,
        holders,
        knownPoolAddresses: [pool.poolAddress],
        onchainExclusions: onchainClass.exclusions,
        topTraders,
        holdersChart,
        netBuyVolume24hUsd,
        volume24hUsd,
        poolLiquidityUsd: liquidityUsd,
        quoteTokenLiquidityUsd: poolDetail?.quoteTokenLiquidityUsd ?? null,
        lockedLiquidityPercentage,
      });

      const fallbackSymbol = parseBaseSymbolFromPoolName(pool.name) ?? mint.slice(0, 6);
      const symbol = pool.baseToken?.symbol ?? fallbackSymbol;
      const name = pool.baseToken?.name ?? symbol;

      return {
        address: mint,
        name,
        symbol,
        imageUrl: pool.baseToken?.imageUrl ?? null,
        poolAddress: pool.poolAddress,
        poolName: pool.name,
        dexId: pool.dexId,
        dexName: pool.dexName,
        priceUsd,
        priceChange24hPct:
          poolDetail?.priceChangePercentage.h24 ??
          pool.priceChangePercentage.h24 ??
          null,
        liquidityUsd,
        volume24hUsd,
        netBuyVolume24hUsd,
        lockedLiquidityPercentage,
        fdvUsd: poolDetail?.fdvUsd ?? pool.fdvUsd ?? null,
        marketCapUsd: poolDetail?.marketCapUsd ?? pool.marketCapUsd ?? null,
        profitOverhangUsd: analysis.profitOverhangUsd,
        profitOverhangSupplyPct: analysis.profitOverhangSupplyPct,
        underwaterResistanceUsd: analysis.underwaterResistanceUsd,
        underwaterResistanceSupplyPct: analysis.underwaterResistanceSupplyPct,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
        overhangToLiquidityRatio: analysis.overhangToLiquidityRatio,
        costBasisCoveragePct: analysis.costBasisCoveragePct,
        pricedWhaleCount: analysis.pricedWhales.length,
        excludedAccountCount: analysis.filter.excluded.length,
        isIlliquidOrSuspectedSpoof: analysis.poolIntegrity.isIlliquidOrSuspectedSpoof,
        poolWarningLabel: analysis.poolIntegrity.warningLabel,
        poolWarningDetail: analysis.poolIntegrity.warningDetail,
        regime: {
          classification: analysis.regime.classification,
          confidence: analysis.regime.confidence,
          normalizedScores: analysis.regime.normalizedScores,
          summary: analysis.regime.summary,
        },
        solscanUrl: solscanTokenUrl(mint),
      };
    }
  );

  // Rank tokens with real priced whale coverage & non-spoof pools above Insufficient Data
  const tokens = enrichedRows
    .filter((row): row is LeaderboardTokenRow => row !== null)
    .sort((a, b) => {
      const aInsufficient =
        a.regime.classification === "Insufficient Data" ||
        a.isIlliquidOrSuspectedSpoof
          ? 1
          : 0;
      const bInsufficient =
        b.regime.classification === "Insufficient Data" ||
        b.isIlliquidOrSuspectedSpoof
          ? 1
          : 0;
      if (aInsufficient !== bInsufficient) return aInsufficient - bInsufficient;
      if (b.profitOverhangSupplyPct !== a.profitOverhangSupplyPct) {
        return b.profitOverhangSupplyPct - a.profitOverhangSupplyPct;
      }
      return (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
    });

  return {
    tokens,
    fetchedAt: new Date().toISOString(),
    endpointsCalled: Array.from(endpointsCalled),
    expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS,
  };
}

async function handleSearchQuery(query: string): Promise<NextResponse> {
  const fetchedAt = new Date().toISOString();

  // Direct Solana mint address lookup
  if (isValidSolanaPublicKey(query)) {
    const endpointsCalled = [
      `/onchain/networks/solana/tokens/${query}?include=top_pools`,
      `/onchain/networks/solana/tokens/${query}/info`,
    ];

    const [overviewRes, infoRes] = await Promise.allSettled([
      getTokenOverview(query),
      getTokenInfo(query),
    ]);

    if (overviewRes.status === "rejected") {
      if (
        overviewRes.reason instanceof CoinGeckoApiError &&
        overviewRes.reason.code === "NOT_FOUND"
      ) {
        return NextResponse.json(
          {
            mode: "search",
            query,
            matchType: "mint_address",
            results: [] as SearchTokenRow[],
            message: "No indexed Solana pools were found for this token mint address.",
            disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
            provenance: {
              fetchedAt,
              attribution: COINGECKO_ATTRIBUTION,
              endpointsCalled,
            },
          },
          { headers: PUBLIC_EDGE_CACHE_HEADERS }
        );
      }
      return coinGeckoErrorToResponse(overviewRes.reason);
    }

    const overview = overviewRes.value;
    const info = infoRes.status === "fulfilled" ? infoRes.value : null;
    const primaryPool =
      [...overview.topPools].sort((a, b) => {
        const aSpoof = assessPoolIntegrity({
          liquidityUsd: a.reserveInUsd,
          volume24hUsd: a.volume24hUsd,
        }).isIlliquidOrSuspectedSpoof
          ? 1
          : 0;
        const bSpoof = assessPoolIntegrity({
          liquidityUsd: b.reserveInUsd,
          volume24hUsd: b.volume24hUsd,
        }).isIlliquidOrSuspectedSpoof
          ? 1
          : 0;
        if (aSpoof !== bSpoof) return aSpoof - bSpoof;
        const volDiff = (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0);
        if (volDiff !== 0) return volDiff;
        return (b.reserveInUsd ?? 0) - (a.reserveInUsd ?? 0);
      })[0] ?? null;

    const liquidityUsd =
      primaryPool?.reserveInUsd ?? overview.totalReserveInUsd ?? null;
    const volume24hUsd =
      primaryPool?.volume24hUsd ?? overview.volume24hUsd ?? null;
    const integrity = assessPoolIntegrity({ liquidityUsd, volume24hUsd });

    const row: SearchTokenRow = {
      address: overview.address,
      name: info?.name ?? overview.name ?? overview.symbol ?? query.slice(0, 6),
      symbol: info?.symbol ?? overview.symbol ?? query.slice(0, 6),
      imageUrl: info?.imageUrl ?? overview.imageUrl ?? null,
      poolAddress: primaryPool?.poolAddress ?? null,
      poolName: primaryPool?.name ?? null,
      dexId: primaryPool?.dexId ?? null,
      dexName: null,
      priceUsd: overview.priceUsd ?? primaryPool?.baseTokenPriceUsd ?? null,
      priceChange24hPct: primaryPool?.priceChangePercentage24h ?? null,
      liquidityUsd,
      volume24hUsd,
      fdvUsd: overview.fdvUsd ?? primaryPool?.fdvUsd ?? null,
      marketCapUsd: overview.marketCapUsd ?? primaryPool?.marketCapUsd ?? null,
      gtScore: info?.gtScore ?? null,
      coingeckoCoinId: info?.coingeckoCoinId ?? overview.coingeckoCoinId ?? null,
      isIlliquidOrSuspectedSpoof: integrity.isIlliquidOrSuspectedSpoof,
      poolWarningLabel: integrity.warningLabel,
      poolWarningDetail: integrity.warningDetail,
      solscanUrl: solscanTokenUrl(overview.address),
    };

    return NextResponse.json(
      {
        mode: "search",
        query,
        matchType: "mint_address",
        results: [row],
        disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
        provenance: {
          fetchedAt,
          attribution: COINGECKO_ATTRIBUTION,
          endpointsCalled,
        },
      },
      { headers: PUBLIC_EDGE_CACHE_HEADERS }
    );
  }

  // Name or symbol search via CoinGecko /onchain/search/pools
  const searchRes = await searchSolanaPools(query);
  const byMint = new Map<string, SearchTokenRow>();

  for (const pool of searchRes.pools) {
    const mint = pool.baseTokenAddress?.trim();
    if (!mint || !isValidSolanaPublicKey(mint)) continue;

    const integrity = assessPoolIntegrity({
      liquidityUsd: pool.reserveInUsd,
      volume24hUsd: pool.volume24hUsd,
    });

    const existing = byMint.get(mint);
    if (existing) {
      // For the same mint, prefer non-spoof pools, then higher 24h volume, then higher liquidity
      if (existing.isIlliquidOrSuspectedSpoof && !integrity.isIlliquidOrSuspectedSpoof) {
        // Candidate replaces spoof/illiquid existing pool
      } else if (
        !existing.isIlliquidOrSuspectedSpoof &&
        integrity.isIlliquidOrSuspectedSpoof
      ) {
        continue;
      } else {
        const candVol = pool.volume24hUsd ?? 0;
        const existingVol = existing.volume24hUsd ?? 0;
        if (existingVol > candVol) continue;
        if (existingVol === candVol && (existing.liquidityUsd ?? 0) >= (pool.reserveInUsd ?? 0)) {
          continue;
        }
      }
    }

    const fallbackSymbol = parseBaseSymbolFromPoolName(pool.name) ?? mint.slice(0, 6);
    const symbol = pool.baseToken?.symbol ?? fallbackSymbol;
    const name = pool.baseToken?.name ?? symbol;

    byMint.set(mint, {
      address: mint,
      name,
      symbol,
      imageUrl: pool.baseToken?.imageUrl ?? null,
      poolAddress: pool.poolAddress,
      poolName: pool.name,
      dexId: pool.dexId,
      dexName: pool.dexName,
      priceUsd: pool.baseTokenPriceUsd,
      priceChange24hPct: pool.priceChangePercentage24h,
      liquidityUsd: pool.reserveInUsd,
      volume24hUsd: pool.volume24hUsd,
      fdvUsd: pool.fdvUsd,
      marketCapUsd: pool.marketCapUsd,
      gtScore: null,
      coingeckoCoinId: pool.baseToken?.coingeckoCoinId ?? null,
      isIlliquidOrSuspectedSpoof: integrity.isIlliquidOrSuspectedSpoof,
      poolWarningLabel: integrity.warningLabel,
      poolWarningDetail: integrity.warningDetail,
      solscanUrl: solscanTokenUrl(mint),
    });
  }

  const results = rankSearchTokenRows(Array.from(byMint.values()), query).slice(
    0,
    15
  );

  return NextResponse.json(
    {
      mode: "search",
      query,
      matchType: "query",
      results,
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
      provenance: {
        fetchedAt,
        attribution: COINGECKO_ATTRIBUTION,
        endpointsCalled: [
          `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&include=base_token,dex`,
        ],
      },
    },
    { headers: PUBLIC_EDGE_CACHE_HEADERS }
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  await connection();

  if (!isCoinGeckoApiKeyConfigured()) {
    return NextResponse.json(
      {
        error: "COINGECKO_API_KEY_MISSING",
        message:
          "CoinGecko Pro API key is not configured on the server. Set COINGECKO_API_KEY in .env.local to load live Solana market data.",
      },
      { status: 503 }
    );
  }

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";

  try {
    if (query.length > 0) {
      return await handleSearchQuery(query);
    }

    const now = Date.now();
    if (cachedLeaderboard && now < cachedLeaderboard.expiresAt) {
      return NextResponse.json(
        {
          mode: "leaderboard",
          tokens: cachedLeaderboard.tokens,
          cached: true,
          disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
          provenance: {
            fetchedAt: cachedLeaderboard.fetchedAt,
            attribution: COINGECKO_ATTRIBUTION,
            endpointsCalled: cachedLeaderboard.endpointsCalled,
          },
        },
        { headers: PUBLIC_EDGE_CACHE_HEADERS }
      );
    }

    if (!inFlightLeaderboard) {
      inFlightLeaderboard = computeFreshLeaderboard()
        .then((payload) => {
          cachedLeaderboard = payload;
          return payload;
        })
        .finally(() => {
          inFlightLeaderboard = null;
        });
    }

    const fresh = await inFlightLeaderboard;
    return NextResponse.json(
      {
        mode: "leaderboard",
        tokens: fresh.tokens,
        cached: false,
        disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
        provenance: {
          fetchedAt: fresh.fetchedAt,
          attribution: COINGECKO_ATTRIBUTION,
          endpointsCalled: fresh.endpointsCalled,
        },
      },
      { headers: PUBLIC_EDGE_CACHE_HEADERS }
    );
  } catch (err) {
    return coinGeckoErrorToResponse(err);
  }
}
