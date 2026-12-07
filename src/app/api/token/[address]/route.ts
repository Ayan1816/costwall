import { connection, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  CoinGeckoApiError,
  getPoolDetail,
  getTokenHoldersChart,
  getTokenInfo,
  getTokenOverview,
  getTokenTopHolders,
  getTokenTopTraders,
  isCoinGeckoApiKeyConfigured,
  type PoolDetailResult,
} from "@/lib/coingecko";
import {
  analyzeCostWall,
  assessPoolIntegrity,
  COSTWALL_HEURISTIC_DISCLAIMER,
} from "@/lib/costwall-math";
import {
  classifyHolderAccountsOnchain,
  getSolanaRpcUrl,
  isValidSolanaPublicKey,
  parseSolanaPublicKey,
  sanitizeSolanaRpcUrlForDisplay,
  solscanAccountUrl,
  solscanTokenUrl,
} from "@/lib/solana-rpc";
import {
  COINGECKO_ATTRIBUTION,
  coinGeckoErrorToResponse,
  PUBLIC_EDGE_CACHE_HEADERS,
} from "@/lib/api-utils";

const tokenAddressSchema = z
  .string()
  .trim()
  .min(32, "Solana mint address must be at least 32 characters")
  .max(44, "Solana mint address must be at most 44 characters")
  .refine((val) => parseSolanaPublicKey(val) !== null, {
    message: "Invalid Solana base58 mint address",
  });

function stripSolanaPrefix(id: string | undefined): string | null {
  if (!id) return null;
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) : id;
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ address: string }> }
): Promise<NextResponse> {
  await connection();

  const { address: rawAddress } = await context.params;
  const parsedAddr = tokenAddressSchema.safeParse(rawAddress);

  if (!parsedAddr.success) {
    return NextResponse.json(
      {
        error: "INVALID_ADDRESS",
        message:
          parsedAddr.error.issues[0]?.message ??
          "Invalid Solana token mint address.",
      },
      { status: 400 }
    );
  }

  if (!isCoinGeckoApiKeyConfigured()) {
    return NextResponse.json(
      {
        error: "COINGECKO_API_KEY_MISSING",
        message:
          "CoinGecko Pro API key is not configured on the server. Set COINGECKO_API_KEY in .env.local to load live onchain token data.",
      },
      { status: 503 }
    );
  }

  const address = parsedAddr.data;
  const fetchedAt = new Date().toISOString();
  const endpointsCalled: string[] = [
    `/onchain/networks/solana/tokens/${address}?include=top_pools`,
    `/onchain/networks/solana/tokens/${address}/info`,
    `/onchain/networks/solana/tokens/${address}/top_holders?holders=40&include_pnl_details=true`,
    `/onchain/networks/solana/tokens/${address}/top_traders?traders=50&include_address_label=true`,
    `/onchain/networks/solana/tokens/${address}/holders_chart?days=30`,
  ];
  const partialWarnings: string[] = [];

  try {
    const [overviewRes, infoRes, topHoldersRes, topTradersRes, holdersChartRes] =
      await Promise.allSettled([
        getTokenOverview(address),
        getTokenInfo(address),
        getTokenTopHolders(address, { holders: 40, includePnlDetails: true }),
        getTokenTopTraders(address, { traders: 50, includeAddressLabel: true }),
        getTokenHoldersChart(address, { days: 30 }),
      ]);

    if (overviewRes.status === "rejected") {
      return coinGeckoErrorToResponse(overviewRes.reason);
    }

    const overview = overviewRes.value;

    const info =
      infoRes.status === "fulfilled"
        ? infoRes.value
        : (partialWarnings.push(
            `Token metadata endpoint unavailable: ${
              infoRes.reason instanceof CoinGeckoApiError
                ? infoRes.reason.userMessage
                : "request failed"
            }`
          ),
          null);

    const topHoldersData =
      topHoldersRes.status === "fulfilled"
        ? topHoldersRes.value
        : (partialWarnings.push(
            `Top holders endpoint unavailable: ${
              topHoldersRes.reason instanceof CoinGeckoApiError
                ? topHoldersRes.reason.userMessage
                : "request failed"
            }`
          ),
          null);

    const topTradersData =
      topTradersRes.status === "fulfilled"
        ? topTradersRes.value
        : (partialWarnings.push(
            `Top traders endpoint unavailable: ${
              topTradersRes.reason instanceof CoinGeckoApiError
                ? topTradersRes.reason.userMessage
                : "request failed"
            }`
          ),
          null);

    const holdersChartData =
      holdersChartRes.status === "fulfilled"
        ? holdersChartRes.value
        : (partialWarnings.push(
            `30d holders chart unavailable: ${
              holdersChartRes.reason instanceof CoinGeckoApiError
                ? holdersChartRes.reason.userMessage
                : "request failed"
            }`
          ),
          null);

    // Select top liquidity pool for deep volume/composition/lock inspection,
    // preferring organic non-spoof pools over inflated-reserve/low-volume pools
    const sortedIncludedPools = [...overview.topPools].sort((a, b) => {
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
      return (b.reserveInUsd ?? 0) - (a.reserveInUsd ?? 0);
    });
    const topPoolCandidate =
      sortedIncludedPools[0]?.poolAddress ??
      stripSolanaPrefix(overview.topPoolIds[0]);

    let topPool: PoolDetailResult | null = null;
    if (topPoolCandidate && isValidSolanaPublicKey(topPoolCandidate)) {
      endpointsCalled.push(
        `/onchain/networks/solana/pools/${topPoolCandidate}?include_volume_breakdown=true&include_composition=true`
      );
      try {
        topPool = await getPoolDetail(topPoolCandidate);
      } catch (err) {
        partialWarnings.push(
          `Top pool detail unavailable: ${
            err instanceof CoinGeckoApiError ? err.userMessage : "request failed"
          }`
        );
      }
    }

    // Collect every known pool address associated with this token
    const knownPoolSet = new Set<string>();
    for (const p of overview.topPools) {
      if (p.poolAddress) knownPoolSet.add(p.poolAddress);
    }
    for (const id of overview.topPoolIds) {
      const stripped = stripSolanaPrefix(id);
      if (stripped) knownPoolSet.add(stripped);
    }
    if (topPool?.address) knownPoolSet.add(topPool.address);
    const knownPoolAddresses = Array.from(knownPoolSet);

    const rawHolders = topHoldersData?.holders ?? [];

    // Real Solana RPC + off-curve PDA + known-pool classification (short timeout safe)
    const onchainClassification = await classifyHolderAccountsOnchain(
      rawHolders.map((h) => h.address),
      knownPoolAddresses
    );

    const poolDerivedPrice =
      topPool && topPool.baseTokenAddress === address
        ? topPool.baseTokenPriceUsd
        : null;
    const currentPriceUsd =
      overview.priceUsd ??
      poolDerivedPrice ??
      sortedIncludedPools[0]?.baseTokenPriceUsd ??
      0;

    const poolLiquidityUsd =
      topPool?.reserveInUsd ??
      sortedIncludedPools[0]?.reserveInUsd ??
      overview.totalReserveInUsd ??
      null;
    const volume24hUsd =
      topPool?.volumeUsd.h24 ??
      overview.volume24hUsd ??
      sortedIncludedPools[0]?.volume24hUsd ??
      null;

    const analysis = analyzeCostWall({
      currentPriceUsd,
      holders: rawHolders,
      knownPoolAddresses,
      onchainExclusions: onchainClassification.exclusions,
      topTraders: topTradersData?.traders ?? [],
      holdersChart: holdersChartData?.points ?? [],
      netBuyVolume24hUsd: topPool?.netBuyVolumeUsd.h24 ?? null,
      volume24hUsd,
      poolLiquidityUsd,
      quoteTokenLiquidityUsd: topPool?.quoteTokenLiquidityUsd ?? null,
      lockedLiquidityPercentage: topPool?.lockedLiquidityPercentage ?? null,
    });

    const priceChange24hPct =
      topPool?.priceChangePercentage.h24 ??
      sortedIncludedPools[0]?.priceChangePercentage24h ??
      null;

    const pricedWhalesWithLinks = analysis.pricedWhales.map((w) => ({
      ...w,
      explorerUrl: w.explorerUrl ?? solscanAccountUrl(w.address),
      onchainKind: onchainClassification.accounts[w.address]?.kind ?? null,
    }));

    const unpricedWhalesWithLinks = analysis.unpricedWhales.map((w) => ({
      ...w,
      explorerUrl: w.explorerUrl ?? solscanAccountUrl(w.address),
      onchainKind: onchainClassification.accounts[w.address]?.kind ?? null,
    }));

    const excludedAccountsWithLinks = analysis.filter.excluded.map((ex) => ({
      address: ex.holder.address,
      rank: ex.holder.rank,
      label: ex.holder.label,
      amount: ex.holder.amount,
      percentage: ex.holder.percentage,
      valueUsd: ex.holder.valueUsd,
      reason: ex.reason,
      matchedRule: ex.matchedRule,
      onchainKind: onchainClassification.accounts[ex.holder.address]?.kind ?? null,
      isOnCurve: onchainClassification.accounts[ex.holder.address]?.isOnCurve ?? null,
      ownerProgram:
        onchainClassification.accounts[ex.holder.address]?.ownerProgram ?? null,
      explorerUrl: ex.holder.explorerUrl ?? solscanAccountUrl(ex.holder.address),
    }));

    const tradersWithLinks = (topTradersData?.traders ?? []).map((t) => ({
      ...t,
      explorerUrl: t.explorerUrl ?? solscanAccountUrl(t.address),
    }));

    return NextResponse.json({
      token: {
        address: overview.address,
        name: info?.name ?? overview.name ?? overview.symbol ?? address.slice(0, 6),
        symbol: info?.symbol ?? overview.symbol ?? address.slice(0, 6),
        decimals: info?.decimals ?? overview.decimals ?? null,
        imageUrl: info?.imageUrl ?? overview.imageUrl ?? null,
        bannerImageUrl: info?.bannerImageUrl ?? null,
        coingeckoCoinId: info?.coingeckoCoinId ?? overview.coingeckoCoinId ?? null,
        description: info?.description ?? null,
        websites: info?.websites ?? [],
        twitterHandle: info?.twitterHandle ?? null,
        telegramHandle: info?.telegramHandle ?? null,
        discordUrl: info?.discordUrl ?? null,
        gtScore: info?.gtScore ?? null,
        gtScoreDetails: info?.gtScoreDetails ?? null,
        gtVerified: info?.gtVerified ?? null,
        categories: info?.categories ?? [],
        mintAuthority: info?.mintAuthority ?? null,
        freezeAuthority: info?.freezeAuthority ?? null,
        holderStats: info?.holders ?? null,
        priceUsd: currentPriceUsd > 0 ? currentPriceUsd : null,
        priceChange24hPct,
        fdvUsd: overview.fdvUsd ?? topPool?.fdvUsd ?? null,
        marketCapUsd: overview.marketCapUsd ?? topPool?.marketCapUsd ?? null,
        totalSupply: overview.totalSupply,
        normalizedTotalSupply: overview.normalizedTotalSupply,
        totalReserveInUsd: overview.totalReserveInUsd,
        volume24hUsd,
        solscanUrl: solscanTokenUrl(overview.address),
      },
      topPool: topPool
        ? {
            ...topPool,
            solscanUrl: solscanAccountUrl(topPool.address),
          }
        : null,
      costWall: {
        hasValidPrice: analysis.hasValidPrice,
        currentPriceUsd: analysis.currentPriceUsd,
        buckets: analysis.buckets.map((b) => ({
          ...b,
          holders: b.holders.map((h) => ({
            ...h,
            explorerUrl: h.explorerUrl ?? solscanAccountUrl(h.address),
          })),
        })),
        inProfitBuckets: analysis.inProfitBuckets,
        underwaterBuckets: analysis.underwaterBuckets,
        strongestOverhangBucket: analysis.strongestOverhangBucket,
        strongestResistanceBucket: analysis.strongestResistanceBucket,
        profitOverhangUsd: analysis.profitOverhangUsd,
        unrealizedProfitOverhangUsd: analysis.unrealizedProfitOverhangUsd,
        profitOverhangSupplyPct: analysis.profitOverhangSupplyPct,
        inProfitWhaleCount: analysis.inProfitWhaleCount,
        underwaterResistanceUsd: analysis.underwaterResistanceUsd,
        underwaterCostBasisUsd: analysis.underwaterCostBasisUsd,
        unrealizedUnderwaterLossUsd: analysis.unrealizedUnderwaterLossUsd,
        underwaterResistanceSupplyPct: analysis.underwaterResistanceSupplyPct,
        underwaterWhaleCount: analysis.underwaterWhaleCount,
        breakevenValueUsd: analysis.breakevenValueUsd,
        breakevenSupplyPct: analysis.breakevenSupplyPct,
        breakevenWhaleCount: analysis.breakevenWhaleCount,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
        medianWhaleCostBasisUsd: analysis.medianWhaleCostBasisUsd,
        minWhaleCostBasisUsd: analysis.minWhaleCostBasisUsd,
        maxWhaleCostBasisUsd: analysis.maxWhaleCostBasisUsd,
        currentPriceVsWeightedCostBasisPct:
          analysis.currentPriceVsWeightedCostBasisPct,
        overhangToLiquidityRatio: analysis.overhangToLiquidityRatio,
        resistanceToLiquidityRatio: analysis.resistanceToLiquidityRatio,
        costBasisCoveragePct: analysis.costBasisCoveragePct,
        unpricedWhaleCount: analysis.unpricedWhaleCount,
        unpricedSupplyPct: analysis.unpricedSupplyPct,
        unpricedValueUsd: analysis.unpricedValueUsd,
      },
      whales: {
        lastUpdatedAt: topHoldersData?.lastUpdatedAt ?? null,
        keptSupplyPct: analysis.filter.keptSupplyPct,
        priced: pricedWhalesWithLinks,
        unpriced: unpricedWhalesWithLinks,
      },
      excludedAccounts: {
        accounts: excludedAccountsWithLinks,
        counts: analysis.filter.excludedCounts,
        excludedSupplyPct: analysis.filter.excludedSupplyPct,
        rpcVerification: {
          rpcEndpoint: sanitizeSolanaRpcUrlForDisplay(getSolanaRpcUrl()),
          rpcAttempted: onchainClassification.rpcAttempted,
          rpcSucceeded: onchainClassification.rpcSucceeded,
          rpcError: onchainClassification.rpcError,
          checkedCount: onchainClassification.checkedCount,
          offCurveCount: onchainClassification.offCurveCount,
          lpPoolCount: onchainClassification.lpPoolCount,
          programVaultCount: onchainClassification.programVaultCount,
        },
      },
      topTraders: {
        traders: tradersWithLinks,
        metrics: analysis.regime.traderMetrics,
      },
      holdersChart: {
        points: holdersChartData?.points ?? [],
        trajectory: analysis.regime.holderTrajectory,
      },
      poolIntegrity: analysis.poolIntegrity,
      regime: analysis.regime,
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
      provenance: {
        fetchedAt,
        attribution: COINGECKO_ATTRIBUTION,
        endpointsCalled,
        partialWarnings,
      },
    },
    { headers: PUBLIC_EDGE_CACHE_HEADERS }
    );
  } catch (err) {
    return coinGeckoErrorToResponse(err);
  }
}
