import { connection, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  CoinGeckoApiError,
  getTokenOverview,
  getTokenTopHolders,
  getWalletPnl,
  isCoinGeckoApiKeyConfigured,
} from "@/lib/coingecko";
import {
  analyzeCostWall,
  COSTWALL_HEURISTIC_DISCLAIMER,
  selectPrimaryPool,
  type UserVsWhalesComparison,
} from "@/lib/costwall-math";
import {
  classifyHolderAccountsOnchain,
  getWalletSplTokenBalance,
  parseSolanaPublicKey,
  solscanAccountUrl,
  solscanTokenUrl,
} from "@/lib/solana-rpc";
import {
  COINGECKO_ATTRIBUTION,
  coinGeckoErrorToResponse,
  stripSolanaPrefix,
} from "@/lib/api-utils";
import { enforceApiRateLimit } from "@/lib/rate-limit";

const solanaPubkeySchema = z
  .string()
  .trim()
  .min(32, "Solana address must be at least 32 characters")
  .max(44, "Solana address must be at most 44 characters")
  .refine((val) => parseSolanaPublicKey(val) !== null, {
    message: "Invalid Solana base58 public key",
  });

function formatUsdPrice(price: number): string {
  if (price >= 1) return `$${price.toFixed(4)}`;
  if (price >= 0.01) return `$${price.toFixed(5)}`;
  if (price >= 0.0001) return `$${price.toFixed(6)}`;
  return `$${price.toPrecision(4)}`;
}

function buildUserVsWhalesInsight(params: {
  comparison: UserVsWhalesComparison;
  weightedWhaleCostBasisUsd: number | null;
  tokenSymbol: string | null;
}): string {
  const { comparison, weightedWhaleCostBasisUsd, tokenSymbol } = params;
  const entryFormatted = formatUsdPrice(comparison.userEntryPriceUsd);
  const tokenLabel = tokenSymbol ? ` in ${tokenSymbol}` : "";

  if (comparison.cheaperThanWhaleSupplyPct === 100) {
    const vsMean =
      weightedWhaleCostBasisUsd !== null && comparison.vsWeightedWhaleCostBasisPct !== null
        ? ` — ${Math.abs(comparison.vsWeightedWhaleCostBasisPct).toFixed(1)}% below the weighted whale cost basis of ${formatUsdPrice(weightedWhaleCostBasisUsd)}`
        : "";
    return `Your ${entryFormatted} entry${tokenLabel} sits below 100% of tracked top-40 whale supply (Rank #1 of ${comparison.totalComparedWallets})${vsMean}.`;
  }

  if (comparison.cheaperThanWhaleSupplyPct === 0) {
    const vsMean =
      weightedWhaleCostBasisUsd !== null && comparison.vsWeightedWhaleCostBasisPct !== null
        ? ` (${Math.abs(comparison.vsWeightedWhaleCostBasisPct).toFixed(1)}% above the weighted whale cost basis of ${formatUsdPrice(weightedWhaleCostBasisUsd)})`
        : "";
    return `Your ${entryFormatted} entry${tokenLabel} sits above 100% of tracked top-40 whale supply (Rank #${comparison.rankAmongWhales} of ${comparison.totalComparedWallets})${vsMean} — all priced whales hold a cheaper cost basis below you.`;
  }

  const vsMeanText =
    weightedWhaleCostBasisUsd !== null && comparison.vsWeightedWhaleCostBasisPct !== null
      ? comparison.vsWeightedWhaleCostBasisPct <= 0
        ? `, placing you ${Math.abs(comparison.vsWeightedWhaleCostBasisPct).toFixed(1)}% below the weighted whale cost basis (${formatUsdPrice(weightedWhaleCostBasisUsd)})`
        : `, placing you ${comparison.vsWeightedWhaleCostBasisPct.toFixed(1)}% above the weighted whale cost basis (${formatUsdPrice(weightedWhaleCostBasisUsd)})`
      : "";

  return `Your ${entryFormatted} entry${tokenLabel} is cheaper than ${comparison.cheaperThanWhaleSupplyPct.toFixed(1)}% of tracked whale supply (Rank #${comparison.rankAmongWhales} of ${comparison.totalComparedWallets})${vsMeanText}.`;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ address: string }> }
): Promise<NextResponse> {
  await connection();

  const rateLimited = enforceApiRateLimit(request);
  if (rateLimited) return rateLimited;

  const { address: rawWallet } = await context.params;
  const rawToken = request.nextUrl.searchParams.get("token") ?? "";

  const parsedWallet = solanaPubkeySchema.safeParse(rawWallet);
  if (!parsedWallet.success) {
    return NextResponse.json(
      {
        error: "INVALID_ADDRESS",
        message: "Invalid Solana wallet address.",
      },
      { status: 400 }
    );
  }

  const parsedToken = solanaPubkeySchema.safeParse(rawToken);
  if (!parsedToken.success) {
    return NextResponse.json(
      {
        error: "INVALID_ADDRESS",
        message:
          "Missing or invalid `token` query parameter. Provide a valid Solana token mint address.",
      },
      { status: 400 }
    );
  }

  if (!isCoinGeckoApiKeyConfigured()) {
    return NextResponse.json(
      {
        error: "COINGECKO_API_KEY_MISSING",
        message:
          "CoinGecko Pro API key is not configured on the server. Set COINGECKO_API_KEY in .env.local to load live wallet PnL and whale overlay data.",
      },
      { status: 503 }
    );
  }

  const walletAddress = parsedWallet.data;
  const tokenAddress = parsedToken.data;
  const fetchedAt = new Date().toISOString();
  const endpointsCalled = [
    `/onchain/wallets/${walletAddress}/pnl?networks=solana`,
    `/onchain/networks/solana/tokens/${tokenAddress}?include=top_pools`,
    `/onchain/networks/solana/tokens/${tokenAddress}/top_holders?holders=40&include_pnl_details=true`,
  ];

  try {
    const [walletPnlRes, overviewRes, topHoldersRes, splBalanceRes] =
      await Promise.allSettled([
        getWalletPnl(walletAddress, { networks: "solana" }),
        getTokenOverview(tokenAddress),
        getTokenTopHolders(tokenAddress, { holders: 40, includePnlDetails: true }),
        getWalletSplTokenBalance(walletAddress, tokenAddress),
      ]);

    const liveSplBalance =
      splBalanceRes.status === "fulfilled" ? splBalanceRes.value : null;

    let walletPnlNotFound = false;
    if (walletPnlRes.status === "rejected") {
      if (
        walletPnlRes.reason instanceof CoinGeckoApiError &&
        walletPnlRes.reason.code === "NOT_FOUND"
      ) {
        walletPnlNotFound = true;
      } else {
        return coinGeckoErrorToResponse(walletPnlRes.reason);
      }
    }

    if (overviewRes.status === "rejected") {
      return coinGeckoErrorToResponse(overviewRes.reason);
    }
    if (topHoldersRes.status === "rejected") {
      return coinGeckoErrorToResponse(topHoldersRes.reason);
    }

    const walletPnl =
      walletPnlRes.status === "fulfilled" ? walletPnlRes.value : null;
    const overview = overviewRes.value;
    const topHolders = topHoldersRes.value;

    let tokenStat =
      walletPnl?.tokenStats.find((t) => t.address.trim() === tokenAddress) ??
      null;

    // CoinGecko /onchain/wallets/{addr}/pnl returns up to 100 tokens per page.
    // If an active Solana wallet trades >100 tokens, paginate up to 5 pages (500 tokens)
    // to locate this token's live PnL stats before falling back.
    if (
      !tokenStat &&
      walletPnl &&
      walletPnl.totalTokens > walletPnl.tokenStats.length &&
      walletPnl.tokenStats.length > 0
    ) {
      const pageSize = walletPnl.tokenStats.length;
      const totalPages = Math.min(5, Math.ceil(walletPnl.totalTokens / pageSize));
      for (let page = 2; page <= totalPages; page++) {
        try {
          endpointsCalled.push(
            `/onchain/wallets/${walletAddress}/pnl?networks=solana&page=${page}`
          );
          const nextPage = await getWalletPnl(walletAddress, {
            networks: "solana",
            page,
          });
          const match = nextPage.tokenStats.find(
            (t) => t.address.trim() === tokenAddress
          );
          if (match) {
            tokenStat = match;
            break;
          }
          if (nextPage.tokenStats.length < pageSize) {
            break;
          }
        } catch {
          break;
        }
      }
    }

    // Secondary CoinGecko source: if the wallet is a top-40 holder of this token and
    // wasn't in the first 500 wallet PnL records (or wallet PnL returned 404), use its
    // live CoinGecko top_holders PnL record directly.
    const matchedTopHolder =
      topHolders.holders.find((h) => h.address.trim() === walletAddress) ?? null;
    const matchedTopHolderAvgBuy =
      matchedTopHolder?.averageBuyPriceUsd !== null &&
      matchedTopHolder?.averageBuyPriceUsd !== undefined &&
      Number.isFinite(matchedTopHolder.averageBuyPriceUsd) &&
      matchedTopHolder.averageBuyPriceUsd > 0
        ? matchedTopHolder.averageBuyPriceUsd
        : null;

    if (
      !tokenStat &&
      matchedTopHolderAvgBuy === null &&
      (liveSplBalance === null || liveSplBalance <= 0)
    ) {
      return NextResponse.json({
        found: false,
        walletAddress,
        tokenAddress,
        message: walletPnlNotFound
          ? "No Solana DEX trading history was found for this wallet on CoinGecko."
          : "This wallet has no recorded position or trading history for this token on Solana.",
        disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
        provenance: {
          fetchedAt,
          attribution: COINGECKO_ATTRIBUTION,
          endpointsCalled,
        },
      });
    }

    const primaryPool = selectPrimaryPool(overview.topPools);
    const currentPriceUsd =
      overview.priceUsd ?? primaryPool?.baseTokenPriceUsd ?? 0;

    // Wallet holds tokens onchain via transfer/airdrop without DEX purchase history
    if (!tokenStat && matchedTopHolderAvgBuy === null) {
      return NextResponse.json({
        found: true,
        hasCostBasis: false,
        walletAddress,
        tokenAddress,
        tokenSymbol: overview.symbol,
        currentPriceUsd: currentPriceUsd > 0 ? currentPriceUsd : null,
        position: {
          balance: liveSplBalance,
          balanceSource: "solana_rpc" as const,
          estimatedValueUsd:
            liveSplBalance !== null && currentPriceUsd > 0
              ? liveSplBalance * currentPriceUsd
              : null,
          averageBuyPriceUsd: null,
          averageSellPriceUsd: null,
          realizedPnlUsd: null,
          unrealizedPnlUsd: null,
          totalBuyCount: 0,
          totalSellCount: 0,
          totalBuyTokenAmount: 0,
          totalSellTokenAmount: 0,
          totalBuyUsd: 0,
          totalSellUsd: 0,
        },
        comparison: null,
        entryLine: null,
        insight:
          "An onchain token balance was detected via Solana RPC, but no DEX buy history is indexed for this wallet (likely acquired via transfer or airdrop).",
        solscanWalletUrl: solscanAccountUrl(walletAddress),
        solscanTokenUrl: solscanTokenUrl(tokenAddress),
        disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
        provenance: {
          fetchedAt,
          attribution: COINGECKO_ATTRIBUTION,
          endpointsCalled,
        },
      });
    }

    const knownPoolSet = new Set<string>();
    for (const p of overview.topPools) {
      if (p.poolAddress) knownPoolSet.add(p.poolAddress);
    }
    for (const id of overview.topPoolIds) {
      const stripped = stripSolanaPrefix(id);
      if (stripped) knownPoolSet.add(stripped);
    }
    const knownPoolAddresses = Array.from(knownPoolSet);

    const onchainClass = await classifyHolderAccountsOnchain(
      topHolders.holders.map((h) => h.address),
      knownPoolAddresses
    );

    const tokenStatAvgBuy =
      tokenStat?.averageBuyPriceUsd !== null &&
      tokenStat?.averageBuyPriceUsd !== undefined &&
      Number.isFinite(tokenStat.averageBuyPriceUsd) &&
      tokenStat.averageBuyPriceUsd > 0
        ? tokenStat.averageBuyPriceUsd
        : null;

    const avgBuyPriceUsd = tokenStatAvgBuy ?? matchedTopHolderAvgBuy;

    const analysis = analyzeCostWall({
      currentPriceUsd,
      holders: topHolders.holders,
      knownPoolAddresses,
      onchainExclusions: onchainClass.exclusions,
      userEntryPriceUsd: avgBuyPriceUsd,
      userWalletAddress: walletAddress,
    });

    const derivedBalance = tokenStat
      ? Math.max(0, tokenStat.totalBuyTokenAmount - tokenStat.totalSellTokenAmount)
      : matchedTopHolder?.amount ?? 0;
    const balance = liveSplBalance !== null ? liveSplBalance : derivedBalance;
    const balanceSource =
      liveSplBalance !== null
        ? ("solana_rpc" as const)
        : ("coingecko_pnl_derived" as const);

    const comparison = analysis.userVsWhales;
    const entryLine =
      avgBuyPriceUsd !== null
        ? {
            priceUsd: avgBuyPriceUsd,
            distanceFromCurrentPct:
              currentPriceUsd > 0
                ? ((avgBuyPriceUsd - currentPriceUsd) / currentPriceUsd) * 100
                : null,
            vsWeightedWhaleCostBasisPct:
              comparison?.vsWeightedWhaleCostBasisPct ?? null,
            zone:
              currentPriceUsd <= 0
                ? null
                : avgBuyPriceUsd < currentPriceUsd
                ? ("IN_PROFIT" as const)
                : avgBuyPriceUsd > currentPriceUsd
                ? ("UNDERWATER" as const)
                : ("AT_BREAKEVEN" as const),
          }
        : null;

    const insight = comparison
      ? buildUserVsWhalesInsight({
          comparison,
          weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
          tokenSymbol: tokenStat?.symbol ?? overview.symbol,
        })
      : avgBuyPriceUsd === null
      ? "Token activity was found for this wallet, but no positive DEX average buy price is available to benchmark against top whales."
      : "No priced top-40 non-LP whales are currently available to benchmark your entry against.";

    return NextResponse.json({
      found: true,
      hasCostBasis: avgBuyPriceUsd !== null,
      walletAddress,
      tokenAddress,
      tokenSymbol: tokenStat?.symbol ?? overview.symbol,
      currentPriceUsd: currentPriceUsd > 0 ? currentPriceUsd : null,
      position: {
        balance,
        balanceSource,
        estimatedValueUsd:
          currentPriceUsd > 0 ? balance * currentPriceUsd : null,
        averageBuyPriceUsd: avgBuyPriceUsd,
        averageSellPriceUsd: tokenStat?.averageSellPriceUsd ?? null,
        realizedPnlUsd:
          tokenStat?.realizedPnlUsd ?? matchedTopHolder?.realizedPnlUsd ?? null,
        unrealizedPnlUsd:
          tokenStat?.unrealizedPnlUsd ??
          matchedTopHolder?.unrealizedPnlUsd ??
          null,
        totalBuyCount:
          tokenStat?.totalBuyCount ?? matchedTopHolder?.totalBuyCount ?? 0,
        totalSellCount:
          tokenStat?.totalSellCount ?? matchedTopHolder?.totalSellCount ?? 0,
        totalBuyTokenAmount: tokenStat?.totalBuyTokenAmount ?? 0,
        totalSellTokenAmount: tokenStat?.totalSellTokenAmount ?? 0,
        totalBuyUsd: tokenStat?.totalBuyUsd ?? 0,
        totalSellUsd: tokenStat?.totalSellUsd ?? 0,
      },
      comparison,
      entryLine,
      whaleContext: {
        pricedWhaleCount: analysis.pricedWhales.length,
        weightedWhaleCostBasisUsd: analysis.weightedWhaleCostBasisUsd,
        medianWhaleCostBasisUsd: analysis.medianWhaleCostBasisUsd,
        minWhaleCostBasisUsd: analysis.minWhaleCostBasisUsd,
        maxWhaleCostBasisUsd: analysis.maxWhaleCostBasisUsd,
      },
      insight,
      solscanWalletUrl: solscanAccountUrl(walletAddress),
      solscanTokenUrl: solscanTokenUrl(tokenAddress),
      disclaimer: COSTWALL_HEURISTIC_DISCLAIMER,
      provenance: {
        fetchedAt,
        attribution: COINGECKO_ATTRIBUTION,
        endpointsCalled,
      },
    });
  } catch (err) {
    return coinGeckoErrorToResponse(err);
  }
}
