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
  type MegafilterPoolsResult,
  type PoolDetailResult,
  type PoolSearchRecord,
  type TokenHolderRecord,
  type TokenInfoResult,
  type TokenOverviewResult,
} from "@/lib/coingecko";
import {
  analyzeCostWall,
  assessPoolIntegrity,
  COSTWALL_HEURISTIC_DISCLAIMER,
  filterWhaleHolders,
  isExcludedLeaderboardMajorToken,
  meetsLeaderboardCoverageGate,
  MIN_PRICED_WHALE_COUNT,
  rankSearchTokenRows,
  selectPrimaryPool,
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
  stripSolanaPrefix,
} from "@/lib/api-utils";
import { enforceApiRateLimit } from "@/lib/rate-limit";

const LEADERBOARD_CACHE_TTL_MS = 120_000;
const LEADERBOARD_TOKEN_LIMIT = 10;
const LEADERBOARD_MAX_MEGAFILTER_PAGES = 3;
const LEADERBOARD_ENRICH_CONCURRENCY = 4;
const MAX_LEADERBOARD_SEARCH_QUERY_LENGTH = 100;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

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

interface CachedLeaderboardPayload {
  tokens: LeaderboardTokenRow[];
  fetchedAt: string;
  endpointsCalled: string[];
  expiresAt: number;
}

let cachedLeaderboard: CachedLeaderboardPayload | null = null;
let inFlightLeaderboard: Promise<CachedLeaderboardPayload> | null = null;

function selectUniqueMegafilterPools(
  pools: MegafilterPoolRecord[],
  seenMints: Set<string>
): MegafilterPoolRecord[] {
  const byMint = new Map<string, MegafilterPoolRecord[]>();

  for (const pool of pools) {
    const mint = pool.baseTokenAddress?.trim();
    if (!mint || seenMints.has(mint)) continue;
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

    const group = byMint.get(mint);
    if (group) {
      group.push(pool);
    } else {
      byMint.set(mint, [pool]);
    }
  }

  const selected: MegafilterPoolRecord[] = [];
  for (const [mint, mintPools] of byMint.entries()) {
    seenMints.add(mint);
    const bestPool = selectPrimaryPool(mintPools);
    if (bestPool) {
      selected.push(bestPool);
    }
  }
  return selected;
}

interface CandidateEnrichmentOutcome {
  status: "enriched" | "deferred_low_whales" | "failed";
  pool: MegafilterPoolRecord;
  row?: LeaderboardTokenRow;
  holders?: TokenHolderRecord[];
}

async function enrichLeaderboardCandidate(
  pool: MegafilterPoolRecord,
  options: {
    dexNameById: ReadonlyMap<string, string>;
    endpointsCalled: Set<string>;
    allowDeferLowWhales: boolean;
    preloadedHolders?: TokenHolderRecord[];
  }
): Promise<CandidateEnrichmentOutcome> {
  const mint = pool.baseTokenAddress?.trim();
  if (!mint) {
    return { status: "failed", pool };
  }

  let holders: TokenHolderRecord[];
  if (options.preloadedHolders) {
    holders = options.preloadedHolders;
  } else {
    options.endpointsCalled.add(
      `/onchain/networks/solana/tokens/${mint}/top_holders?holders=40&include_pnl_details=true`
    );
    try {
      const holdersRes = await getTokenTopHolders(mint, {
        holders: 40,
        includePnlDetails: true,
      });
      holders = holdersRes.holders;
    } catch {
      return { status: "failed", pool };
    }
  }

  // Fast coverage pre-screen: additional LP/RPC exclusions can only reduce the
  // kept holder set, so if fewer than 3 non-excluded holders have a positive
  // average buy price right now, this token cannot pass the coverage gate.
  if (options.allowDeferLowWhales) {
    const quickFilter = filterWhaleHolders(holders, [pool.poolAddress]);
    let pricedCandidateCount = 0;
    for (const h of quickFilter.whales) {
      if (
        h.averageBuyPriceUsd !== null &&
        h.averageBuyPriceUsd !== undefined &&
        Number.isFinite(h.averageBuyPriceUsd) &&
        h.averageBuyPriceUsd > 0
      ) {
        pricedCandidateCount += 1;
      }
    }
    if (pricedCandidateCount < MIN_PRICED_WHALE_COUNT) {
      return { status: "deferred_low_whales", pool, holders };
    }
  }

  options.endpointsCalled.add(
    `/onchain/networks/solana/tokens/${mint}?include=top_pools`
  );
  options.endpointsCalled.add(
    `/onchain/networks/solana/tokens/${mint}/info`
  );
  options.endpointsCalled.add(
    `/onchain/networks/solana/tokens/${mint}/top_traders?traders=50&include_address_label=true`
  );
  options.endpointsCalled.add(
    `/onchain/networks/solana/tokens/${mint}/holders_chart?days=30`
  );

  const [overviewRes, infoRes, tradersRes, holdersChartRes] =
    await Promise.allSettled([
      getTokenOverview(mint),
      getTokenInfo(mint),
      getTokenTopTraders(mint, { traders: 50, includeAddressLabel: true }),
      getTokenHoldersChart(mint, { days: 30 }),
    ]);

  const overview: TokenOverviewResult | null =
    overviewRes.status === "fulfilled" ? overviewRes.value : null;
  const info: TokenInfoResult | null =
    infoRes.status === "fulfilled" ? infoRes.value : null;
  const topTraders =
    tradersRes.status === "fulfilled" ? tradersRes.value.traders : [];
  const holdersChart =
    holdersChartRes.status === "fulfilled" ? holdersChartRes.value.points : [];

  // Share the exact same deterministic primary pool selection as /api/token/[address]
  const selectedOverviewPool = overview
    ? selectPrimaryPool(overview.topPools)
    : null;
  const primaryPoolAddress =
    selectedOverviewPool?.poolAddress ??
    stripSolanaPrefix(overview?.topPoolIds[0]) ??
    pool.poolAddress;

  const knownPoolSet = new Set<string>();
  for (const p of overview?.topPools ?? []) {
    if (p.poolAddress) knownPoolSet.add(p.poolAddress);
  }
  for (const id of overview?.topPoolIds ?? []) {
    const stripped = stripSolanaPrefix(id);
    if (stripped) knownPoolSet.add(stripped);
  }
  if (pool.poolAddress) knownPoolSet.add(pool.poolAddress);
  if (primaryPoolAddress) knownPoolSet.add(primaryPoolAddress);
  const knownPoolAddresses = Array.from(knownPoolSet);

  const canFetchPoolDetail = Boolean(
    primaryPoolAddress && isValidSolanaPublicKey(primaryPoolAddress)
  );
  if (canFetchPoolDetail) {
    options.endpointsCalled.add(
      `/onchain/networks/solana/pools/${primaryPoolAddress}?include_volume_breakdown=true&include_composition=true`
    );
  }

  const [poolDetailRes, onchainClass] = await Promise.all([
    canFetchPoolDetail
      ? getPoolDetail(primaryPoolAddress).then(
          (val) => ({ ok: true as const, value: val }),
          () => ({ ok: false as const, value: null })
        )
      : Promise.resolve({ ok: false as const, value: null }),
    classifyHolderAccountsOnchain(
      holders.map((h) => h.address),
      knownPoolAddresses,
      { timeoutMs: 2_000 }
    ),
  ]);

  const poolDetail: PoolDetailResult | null = poolDetailRes.ok
    ? poolDetailRes.value
    : null;
  if (poolDetail?.address) {
    knownPoolSet.add(poolDetail.address);
  }

  const sameAsMegafilterPool = primaryPoolAddress === pool.poolAddress;
  const poolDerivedPrice =
    poolDetail && poolDetail.baseTokenAddress === mint
      ? poolDetail.baseTokenPriceUsd
      : null;
  const priceUsd =
    overview?.priceUsd ??
    poolDerivedPrice ??
    selectedOverviewPool?.baseTokenPriceUsd ??
    pool.baseTokenPriceUsd ??
    null;
  const liquidityUsd =
    poolDetail?.reserveInUsd ??
    selectedOverviewPool?.reserveInUsd ??
    overview?.totalReserveInUsd ??
    pool.reserveInUsd ??
    null;
  const volume24hUsd =
    poolDetail?.volumeUsd.h24 ??
    overview?.volume24hUsd ??
    selectedOverviewPool?.volume24hUsd ??
    pool.volumeUsd.h24 ??
    null;
  const netBuyVolume24hUsd = poolDetail?.netBuyVolumeUsd.h24 ?? null;
  const lockedLiquidityPercentage =
    poolDetail?.lockedLiquidityPercentage ??
    (sameAsMegafilterPool ? pool.lockedLiquidityPercentage : null) ??
    null;

  const analysis = analyzeCostWall({
    currentPriceUsd: priceUsd ?? 0,
    holders,
    knownPoolAddresses: Array.from(knownPoolSet),
    onchainExclusions: onchainClass.exclusions,
    topTraders,
    holdersChart,
    netBuyVolume24hUsd,
    volume24hUsd,
    poolLiquidityUsd: liquidityUsd,
    quoteTokenLiquidityUsd: poolDetail?.quoteTokenLiquidityUsd ?? null,
    lockedLiquidityPercentage,
  });

  const resolvedPoolName =
    poolDetail?.name ?? selectedOverviewPool?.name ?? pool.name;
  const resolvedDexId =
    poolDetail?.dexId ?? selectedOverviewPool?.dexId ?? pool.dexId;
  const resolvedDexName =
    resolvedDexId === pool.dexId
      ? pool.dexName
      : resolvedDexId
      ? options.dexNameById.get(resolvedDexId) ?? null
      : null;

  const fallbackSymbol =
    parseBaseSymbolFromPoolName(resolvedPoolName) ?? mint.slice(0, 6);
  const symbol =
    info?.symbol ?? overview?.symbol ?? pool.baseToken?.symbol ?? fallbackSymbol;
  const name = info?.name ?? overview?.name ?? pool.baseToken?.name ?? symbol;

  const row: LeaderboardTokenRow = {
    address: mint,
    name,
    symbol,
    imageUrl:
      info?.imageUrl ?? overview?.imageUrl ?? pool.baseToken?.imageUrl ?? null,
    poolAddress: primaryPoolAddress,
    poolName: resolvedPoolName,
    dexId: resolvedDexId,
    dexName: resolvedDexName,
    priceUsd,
    priceChange24hPct:
      poolDetail?.priceChangePercentage.h24 ??
      selectedOverviewPool?.priceChangePercentage24h ??
      (sameAsMegafilterPool ? pool.priceChangePercentage.h24 : null) ??
      null,
    liquidityUsd,
    volume24hUsd,
    netBuyVolume24hUsd,
    lockedLiquidityPercentage,
    fdvUsd:
      overview?.fdvUsd ??
      poolDetail?.fdvUsd ??
      selectedOverviewPool?.fdvUsd ??
      pool.fdvUsd ??
      null,
    marketCapUsd:
      overview?.marketCapUsd ??
      poolDetail?.marketCapUsd ??
      selectedOverviewPool?.marketCapUsd ??
      pool.marketCapUsd ??
      null,
    gtScore: info?.gtScore ?? pool.baseToken?.gtScore ?? pool.gtScore ?? null,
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

  return { status: "enriched", pool, row };
}

async function computeFreshLeaderboard(): Promise<CachedLeaderboardPayload> {
  const seenMints = new Set<string>();
  const dexNameById = new Map<string, string>();
  const endpointsCalled = new Set<string>();

  const qualifiedRows: LeaderboardTokenRow[] = [];
  const fallbackRows: LeaderboardTokenRow[] = [];
  const deferredLowWhales: Array<{
    pool: MegafilterPoolRecord;
    holders: TokenHolderRecord[];
  }> = [];

  for (let page = 1; page <= LEADERBOARD_MAX_MEGAFILTER_PAGES; page++) {
    if (qualifiedRows.length >= LEADERBOARD_TOKEN_LIMIT) {
      break;
    }

    let pageResult: MegafilterPoolsResult;
    try {
      pageResult = await getMegafilterPools({
        networks: "solana",
        checks: "good_gt_score",
        page: page === 1 ? undefined : page,
      });
    } catch (err) {
      if (page === 1) throw err;
      break;
    }

    endpointsCalled.add(
      page === 1
        ? "/onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex"
        : `/onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex&page=${page}`
    );

    for (const p of pageResult.pools) {
      if (p.dexId && p.dexName && !dexNameById.has(p.dexId)) {
        dexNameById.set(p.dexId, p.dexName);
      }
    }

    const pageCandidates = selectUniqueMegafilterPools(
      pageResult.pools,
      seenMints
    );
    if (pageCandidates.length === 0) {
      continue;
    }

    for (
      let offset = 0;
      offset < pageCandidates.length &&
      qualifiedRows.length < LEADERBOARD_TOKEN_LIMIT;
      offset += LEADERBOARD_ENRICH_CONCURRENCY
    ) {
      const batch = pageCandidates.slice(
        offset,
        offset + LEADERBOARD_ENRICH_CONCURRENCY
      );
      const outcomes = await mapWithConcurrency(
        batch,
        LEADERBOARD_ENRICH_CONCURRENCY,
        (candidate) =>
          enrichLeaderboardCandidate(candidate, {
            dexNameById,
            endpointsCalled,
            allowDeferLowWhales: true,
          })
      );

      for (const outcome of outcomes) {
        if (outcome.status === "enriched" && outcome.row) {
          if (
            meetsLeaderboardCoverageGate({
              pricedWhaleCount: outcome.row.pricedWhaleCount,
              costBasisCoveragePct: outcome.row.costBasisCoveragePct,
              isIlliquidOrSuspectedSpoof:
                outcome.row.isIlliquidOrSuspectedSpoof,
              regimeClassification: outcome.row.regime.classification,
            })
          ) {
            qualifiedRows.push(outcome.row);
          } else {
            fallbackRows.push(outcome.row);
          }
        } else if (outcome.status === "deferred_low_whales") {
          deferredLowWhales.push({
            pool: outcome.pool,
            holders: outcome.holders ?? [],
          });
        }
      }
    }
  }

  // Prioritize tokens that pass the coverage gate (>= 3 priced whales & >= 15% coverage);
  // backfill with remaining evaluated/deferred rows only if fewer than 10 passed across 3 pages.
  const combined: LeaderboardTokenRow[] = qualifiedRows.slice(
    0,
    LEADERBOARD_TOKEN_LIMIT
  );

  if (combined.length < LEADERBOARD_TOKEN_LIMIT && fallbackRows.length > 0) {
    const remainingSlots = LEADERBOARD_TOKEN_LIMIT - combined.length;
    const sortedFallbacks = [...fallbackRows].sort((a, b) => {
      const aSpoof = a.isIlliquidOrSuspectedSpoof ? 1 : 0;
      const bSpoof = b.isIlliquidOrSuspectedSpoof ? 1 : 0;
      if (aSpoof !== bSpoof) return aSpoof - bSpoof;
      if (b.costBasisCoveragePct !== a.costBasisCoveragePct) {
        return b.costBasisCoveragePct - a.costBasisCoveragePct;
      }
      return (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
    });
    combined.push(...sortedFallbacks.slice(0, remainingSlots));
  }

  if (
    combined.length < LEADERBOARD_TOKEN_LIMIT &&
    deferredLowWhales.length > 0
  ) {
    const needed = LEADERBOARD_TOKEN_LIMIT - combined.length;
    const backfilled = await mapWithConcurrency(
      deferredLowWhales.slice(0, needed),
      LEADERBOARD_ENRICH_CONCURRENCY,
      (item) =>
        enrichLeaderboardCandidate(item.pool, {
          dexNameById,
          endpointsCalled,
          allowDeferLowWhales: false,
          preloadedHolders: item.holders,
        })
    );
    for (const outcome of backfilled) {
      if (outcome.status === "enriched" && outcome.row) {
        combined.push(outcome.row);
      }
    }
  }

  // Rank qualified tokens with real priced whale coverage & non-spoof pools above Insufficient Data
  const tokens = combined.sort((a, b) => {
    const aQualified = meetsLeaderboardCoverageGate({
      pricedWhaleCount: a.pricedWhaleCount,
      costBasisCoveragePct: a.costBasisCoveragePct,
      isIlliquidOrSuspectedSpoof: a.isIlliquidOrSuspectedSpoof,
      regimeClassification: a.regime.classification,
    })
      ? 0
      : 1;
    const bQualified = meetsLeaderboardCoverageGate({
      pricedWhaleCount: b.pricedWhaleCount,
      costBasisCoveragePct: b.costBasisCoveragePct,
      isIlliquidOrSuspectedSpoof: b.isIlliquidOrSuspectedSpoof,
      regimeClassification: b.regime.classification,
    })
      ? 0
      : 1;
    if (aQualified !== bQualified) return aQualified - bQualified;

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
    const primaryPool = selectPrimaryPool(overview.topPools);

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
  const poolsByMint = new Map<string, PoolSearchRecord[]>();

  for (const pool of searchRes.pools) {
    const mint = pool.baseTokenAddress?.trim();
    if (!mint || !isValidSolanaPublicKey(mint)) continue;

    const existing = poolsByMint.get(mint);
    if (existing) {
      existing.push(pool);
    } else {
      poolsByMint.set(mint, [pool]);
    }
  }

  const candidateRows: SearchTokenRow[] = [];
  for (const [mint, mintPools] of poolsByMint.entries()) {
    const pool = selectPrimaryPool(mintPools);
    if (!pool) continue;

    const integrity = assessPoolIntegrity({
      liquidityUsd: pool.reserveInUsd,
      volume24hUsd: pool.volume24hUsd,
    });

    const fallbackSymbol =
      parseBaseSymbolFromPoolName(pool.name) ?? mint.slice(0, 6);
    const symbol = pool.baseToken?.symbol ?? fallbackSymbol;
    const name = pool.baseToken?.name ?? symbol;

    candidateRows.push({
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

  const results = rankSearchTokenRows(candidateRows, query).slice(0, 15);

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

  const rateLimited = await enforceApiRateLimit(request);
  if (rateLimited) return rateLimited;

  const rawQuery = request.nextUrl.searchParams.get("q");
  if (rawQuery !== null && CONTROL_CHAR_REGEX.test(rawQuery)) {
    return NextResponse.json(
      {
        error: "INVALID_QUERY",
        message: "Search query `q` must not contain control characters.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (rawQuery !== null && rawQuery.length > MAX_LEADERBOARD_SEARCH_QUERY_LENGTH) {
    return NextResponse.json(
      {
        error: "INVALID_QUERY",
        message: `Search query \`q\` must be at most ${MAX_LEADERBOARD_SEARCH_QUERY_LENGTH} characters.`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const query = rawQuery?.trim() ?? "";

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
