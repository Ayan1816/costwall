"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  ExternalLink,
  Globe,
  RefreshCw,
  Send,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  type ApiErrorResponse,
  type CostWallBucket,
  type MarketRegimeLabel,
  type RegimeConfidence,
  type RegimeSignalContribution,
  type TokenObservatoryResponse,
  type WalletOverlayFoundResponse,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatTimestampUtc,
  formatUsdPrice,
  parseQuoteSymbolFromPoolName,
  shortenAddress,
} from "@/lib/format";
import { CostBasisWallChart } from "@/components/CostBasisWallChart";
import {
  WalletOverlayPanel,
  type QuickTestWallet,
} from "@/components/WalletOverlayPanel";
import { SmartMoneyPanel } from "@/components/SmartMoneyPanel";
import { HolderLedger } from "@/components/HolderLedger";
import { EmbedStudioModal } from "@/components/EmbedStudioModal";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

export interface TokenObservatoryClientProps {
  address: string;
}

interface ObservatoryFetchState {
  address: string;
  status: "loading" | "success" | "error";
  data: TokenObservatoryResponse | null;
  error: ApiErrorResponse | null;
  httpStatus: number | null;
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as { error: unknown }).error === "string" &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  );
}

const REGIME_THEME: Record<
  MarketRegimeLabel,
  {
    borderAccent: string;
    badge: string;
    dot: string;
    text: string;
  }
> = {
  "Healthy Accumulation": {
    borderAccent: "border-l-[#10B981]",
    badge: "border-[#10B981]/40 bg-[#10B981]/12 text-[#34D399]",
    dot: "bg-[#10B981]",
    text: "text-[#34D399]",
  },
  "Retail Exit-Liquidity": {
    borderAccent: "border-l-[#F59E0B]",
    badge: "border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#FBBF24]",
    dot: "bg-[#F59E0B]",
    text: "text-[#FBBF24]",
  },
  "Whale Capitulation": {
    borderAccent: "border-l-[#EF4444]",
    badge: "border-[#EF4444]/40 bg-[#EF4444]/12 text-[#F87171]",
    dot: "bg-[#EF4444]",
    text: "text-[#F87171]",
  },
  "Insufficient Data": {
    borderAccent: "border-l-[#8B95A5]",
    badge: "border-[#8B95A5]/35 bg-[#8B95A5]/12 text-[#A8B2C1]",
    dot: "bg-[#8B95A5]",
    text: "text-[#A8B2C1]",
  },
};

const CONFIDENCE_LABELS: Record<RegimeConfidence, string> = {
  HIGH: "High Confidence",
  MEDIUM: "Medium Confidence",
  LOW: "Low Confidence",
  INSUFFICIENT_DATA: "Insufficient Signals",
};

function getMonogram(symbol: string, name: string): string {
  const clean = (symbol || name || "CW").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 3) || "CW").toUpperCase();
}

function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol === "https:" || url.protocol === "http:") {
      return url.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function buildTwitterUrl(handle: string | null | undefined): string | null {
  if (!handle) return null;
  const trimmed = handle.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return sanitizeHttpUrl(trimmed);
  }
  const cleanHandle = trimmed.replace(/^@+/, "").replace(/^x\.com\//i, "").replace(/^twitter\.com\//i, "");
  if (!cleanHandle) return null;
  return `https://x.com/${encodeURIComponent(cleanHandle)}`;
}

function buildTelegramUrl(handle: string | null | undefined): string | null {
  if (!handle) return null;
  const trimmed = handle.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return sanitizeHttpUrl(trimmed);
  }
  const cleanHandle = trimmed.replace(/^@+/, "").replace(/^t\.me\//i, "");
  if (!cleanHandle) return null;
  return `https://t.me/${encodeURIComponent(cleanHandle)}`;
}

function getFavoredBadgeClass(favored: RegimeSignalContribution["favoredRegime"]): string {
  switch (favored) {
    case "Healthy Accumulation":
      return "border-[#10B981]/35 bg-[#10B981]/10 text-[#34D399]";
    case "Retail Exit-Liquidity":
      return "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]";
    case "Whale Capitulation":
      return "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#F87171]";
    default:
      return "border-[#28313E] bg-[#151B24] text-[#8B95A5]";
  }
}

function TokenObservatoryLoadingSkeleton() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Top breadcrumb + action bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="h-5 w-48 animate-pulse rounded bg-[#151B24]" />
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-24 animate-pulse rounded-lg bg-[#151B24]" />
          <div className="h-9 w-44 animate-pulse rounded-lg bg-[#151B24]" />
        </div>
      </div>

      {/* Masthead skeleton */}
      <div className="rounded-xl border border-[#1D232C] bg-[#10141B] p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 animate-pulse rounded-xl bg-[#151B24]" />
            <div className="space-y-2.5">
              <div className="h-8 w-56 animate-pulse rounded bg-[#151B24]" />
              <div className="h-4 w-72 animate-pulse rounded bg-[#151B24]" />
            </div>
          </div>
          <div className="space-y-2 text-left lg:text-right">
            <div className="h-9 w-40 animate-pulse rounded bg-[#151B24] lg:ml-auto" />
            <div className="h-4 w-28 animate-pulse rounded bg-[#151B24] lg:ml-auto" />
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#1D232C] pt-6 sm:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-3 w-20 animate-pulse rounded bg-[#151B24]" />
              <div className="h-6 w-28 animate-pulse rounded bg-[#151B24]" />
            </div>
          ))}
        </div>
      </div>

      {/* Regime banner skeleton */}
      <div className="rounded-xl border border-[#1D232C] bg-[#10141B] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-3 w-44 animate-pulse rounded bg-[#151B24]" />
            <div className="h-7 w-64 animate-pulse rounded bg-[#151B24]" />
          </div>
          <div className="h-7 w-36 animate-pulse rounded-full bg-[#151B24]" />
        </div>
        <div className="mt-4 h-3 w-full animate-pulse rounded-full bg-[#151B24]" />
        <div className="mt-4 h-4 w-3/4 animate-pulse rounded bg-[#151B24]" />
      </div>

      {/* Flagship Chart Skeleton */}
      <div className="rounded-xl border border-[#1D232C] bg-[#10141B] p-6">
        <div className="flex items-center justify-between">
          <div className="h-6 w-64 animate-pulse rounded bg-[#151B24]" />
          <div className="h-8 w-40 animate-pulse rounded-lg bg-[#151B24]" />
        </div>
        <div className="mt-6 h-[340px] w-full animate-pulse rounded-lg border border-[#1D232C] bg-[#0B0E13]" />
      </div>

      {/* Overlay + Ledger Skeleton */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="h-64 animate-pulse rounded-xl border border-[#1D232C] bg-[#10141B]" />
        <div className="h-64 animate-pulse rounded-xl border border-[#1D232C] bg-[#10141B]" />
      </div>
    </div>
  );
}

export function TokenObservatoryClient({
  address,
}: TokenObservatoryClientProps) {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [fetchState, setFetchState] = useState<ObservatoryFetchState>({
    address,
    status: "loading",
    data: null,
    error: null,
    httpStatus: null,
  });

  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const [copiedMint, setCopiedMint] = useState(false);
  const [signalsOpen, setSignalsOpen] = useState(false);
  const [provenanceOpen, setProvenanceOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  const [selectedBucket, setSelectedBucket] = useState<CostWallBucket | null>(
    null
  );
  const [activeOverlay, setActiveOverlay] =
    useState<WalletOverlayFoundResponse | null>(null);
  const [externalWalletAddress, setExternalWalletAddress] = useState<
    string | null
  >(null);

  const copyTimerRef = useRef<number | null>(null);
  const walletOverlaySectionRef = useRef<HTMLElement | null>(null);
  const ledgerSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadObservatory() {
      try {
        const res = await fetch(`/api/token/${encodeURIComponent(address)}`, {
          signal: controller.signal,
        });
        const payload: unknown = await res.json().catch(() => null);
        if (!active) return;

        if (!res.ok) {
          const apiErr: ApiErrorResponse = isApiErrorResponse(payload)
            ? payload
            : {
                error: "UPSTREAM_ERROR",
                message: `Unable to load token observatory data (HTTP ${res.status}).`,
              };
          setFetchState({
            address,
            status: "error",
            data: null,
            error: apiErr,
            httpStatus: res.status,
          });
          return;
        }

        setFetchState({
          address,
          status: "success",
          data: payload as TokenObservatoryResponse,
          error: null,
          httpStatus: res.status,
        });
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        setFetchState({
          address,
          status: "error",
          data: null,
          error: {
            error: "NETWORK_ERROR",
            message:
              err instanceof Error
                ? err.message
                : "Network error while fetching live CoinGecko token observatory data.",
          },
          httpStatus: null,
        });
      }
    }

    void loadObservatory();

    return () => {
      active = false;
      controller.abort();
    };
  }, [address, refreshNonce]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const data =
    fetchState.address === address && fetchState.status === "success"
      ? fetchState.data
      : null;

  // Build 100% live quickWallets strictly from current token's priced whales + top traders
  const quickWallets = useMemo<QuickTestWallet[]>(() => {
    if (!data) return [];

    const seen = new Set<string>();
    const wallets: QuickTestWallet[] = [];

    for (const whale of data.whales.priced) {
      if (wallets.length >= 3) break;
      const addr = whale.address.trim();
      if (!addr || seen.has(addr)) continue;
      seen.add(addr);
      wallets.push({
        address: addr,
        label: whale.label,
        role: "whale",
        rank: whale.rank,
        metricLabel: `${formatPct(whale.supplyPct, 2)} · ${formatUsdPrice(
          whale.averageBuyPriceUsd
        )}`,
      });
    }

    let addedTraders = 0;
    for (const trader of data.topTraders.traders) {
      if (addedTraders >= 2) break;
      const addr = trader.address.trim();
      if (!addr || seen.has(addr)) continue;
      seen.add(addr);
      addedTraders += 1;
      const metric =
        trader.realizedPnlUsd !== null
          ? formatSignedUsd(trader.realizedPnlUsd)
          : trader.totalBuyUsd > 0
          ? `Bought ${formatCompactUsd(trader.totalBuyUsd)}`
          : undefined;
      wallets.push({
        address: addr,
        label: trader.label ?? trader.name,
        role: "trader",
        metricLabel: metric,
      });
    }

    return wallets;
  }, [data]);

  const userEntryLine = useMemo(() => {
    if (
      !activeOverlay ||
      !activeOverlay.found ||
      !activeOverlay.hasCostBasis ||
      !activeOverlay.entryLine
    ) {
      return null;
    }

    return {
      priceUsd: activeOverlay.entryLine.priceUsd,
      walletAddress: activeOverlay.walletAddress,
      distanceFromCurrentPct: activeOverlay.entryLine.distanceFromCurrentPct,
      zone: activeOverlay.entryLine.zone,
    };
  }, [activeOverlay]);

  const highlightedAddresses = useMemo(() => {
    if (!selectedBucket) return undefined;
    return selectedBucket.holders.map((h) => h.address);
  }, [selectedBucket]);

  const handleRefresh = useCallback(() => {
    setFetchState({
      address,
      status: "loading",
      data: null,
      error: null,
      httpStatus: null,
    });
    setRefreshNonce((n) => n + 1);
  }, [address]);

  const handleCopyMint = useCallback(async (mint: string) => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopiedMint(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMint(false);
      }, 2000);
    } catch {
      setCopiedMint(false);
    }
  }, []);

  const handleSelectBucket = useCallback((bucket: CostWallBucket | null) => {
    setSelectedBucket(bucket);
  }, []);

  const handleInspectWallet = useCallback((walletAddr: string) => {
    setExternalWalletAddress(walletAddr);
    walletOverlaySectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, []);

  const handleOverlayChange = useCallback(
    (overlay: WalletOverlayFoundResponse | null) => {
      setActiveOverlay(overlay);
      if (overlay === null) {
        setExternalWalletAddress(null);
      }
    },
    []
  );

  const handleJumpToLedger = useCallback(() => {
    ledgerSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  const isLoading =
    fetchState.address !== address || fetchState.status === "loading";

  if (isLoading) {
    return <TokenObservatoryLoadingSkeleton />;
  }

  if (fetchState.status === "error" || !data) {
    const err = fetchState.error;
    const isMissingKey =
      fetchState.httpStatus === 503 ||
      err?.error === "COINGECKO_API_KEY_MISSING";
    const isRateLimited =
      fetchState.httpStatus === 429 || err?.error === "RATE_LIMITED";
    const isInvalidOrNotFound =
      fetchState.httpStatus === 400 ||
      fetchState.httpStatus === 404 ||
      err?.error === "INVALID_ADDRESS" ||
      err?.error === "NOT_FOUND";

    return (
      <div className="mx-auto w-full min-w-0 max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Observatory Leaderboard
        </Link>

        <div
          className={`mt-6 rounded-xl border p-6 sm:p-8 ${
            isMissingKey || isRateLimited
              ? "border-[#F59E0B]/40 bg-[#10141B]"
              : "border-[#EF4444]/40 bg-[#10141B]"
          }`}
        >
          <div className="flex items-start gap-4">
            <div
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border ${
                isMissingKey || isRateLimited
                  ? "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]"
                  : "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]"
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>

            <div className="min-w-0 flex-1">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-[#8B95A5]">
                {err?.error ?? "UPSTREAM_ERROR"}
                {fetchState.httpStatus ? ` · HTTP ${fetchState.httpStatus}` : ""}
              </p>
              <h1 className="mt-1.5 font-serif text-2xl font-semibold text-[#F4F1EA] sm:text-3xl">
                {isMissingKey
                  ? "CoinGecko Pro API Key Required on Server"
                  : isRateLimited
                  ? "CoinGecko Rate Limit Reached"
                  : isInvalidOrNotFound
                  ? "Solana Token Not Found or Invalid Mint"
                  : "Live Onchain Data Temporarily Unavailable"}
              </h1>

              <p className="mt-3 text-sm leading-relaxed text-[#CBD5E1]">
                {err?.message ??
                  "CostWall could not fetch live token observatory data from CoinGecko."}
              </p>

              <p className="mt-2 font-mono text-xs text-[#8B95A5] break-all">
                Requested mint: {address}
              </p>

              {isMissingKey && (
                <div className="mt-4 rounded-lg border border-[#28313E] bg-[#0B0E13] p-4 text-xs leading-relaxed text-[#8B95A5]">
                  CostWall never renders synthetic or fallback data. Configure{" "}
                  <code className="rounded bg-[#151B24] px-1.5 py-0.5 font-mono text-[#F4F1EA]">
                    COINGECKO_API_KEY
                  </code>{" "}
                  in server-side{" "}
                  <code className="rounded bg-[#151B24] px-1.5 py-0.5 font-mono text-[#F4F1EA]">
                    .env.local
                  </code>{" "}
                  and restart the server to load live Solana whale cost-basis data.
                </div>
              )}

              {isRateLimited && err?.retryAfterSeconds ? (
                <p className="mt-3 font-mono text-xs text-[#F59E0B]">
                  Suggested retry window: ~{err.retryAfterSeconds} seconds.
                </p>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#F4F1EA] px-4 py-2 text-sm font-semibold text-[#090B0E] transition-colors hover:bg-white"
                >
                  <RefreshCw className="h-4 w-4" />
                  Retry Live Fetch
                </button>
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#28313E] bg-[#151B24] px-4 py-2 text-sm font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Return to Leaderboard
                </Link>
              </div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] pt-4 text-xs text-[#8B95A5]">
            <CoinGeckoAttribution variant="compact" className="text-xs" />
            <span>Zero mock data policy · Live onchain endpoints only</span>
          </div>
        </div>
      </div>
    );
  }

  const {
    token,
    topPool,
    costWall,
    whales,
    excludedAccounts,
    topTraders,
    holdersChart,
    poolIntegrity,
    regime,
    provenance,
  } = data;

  const spotPriceUsd = costWall.hasValidPrice
    ? costWall.currentPriceUsd
    : token.priceUsd;
  const poolLiquidityUsd =
    topPool?.reserveInUsd ?? token.totalReserveInUsd ?? null;
  const volume24hUsd = token.volume24hUsd ?? topPool?.volumeUsd.h24 ?? null;
  const isSpoofOrIlliquid = Boolean(poolIntegrity?.isIlliquidOrSuspectedSpoof);
  const isSuspectedSpoof = Boolean(poolIntegrity?.isSuspectedSpoof);
  const quoteReserveUsd =
    topPool?.quoteTokenLiquidityUsd ?? poolIntegrity?.quoteReserveUsd ?? null;
  const quoteSymbol = parseQuoteSymbolFromPoolName(topPool?.name) ?? "Quote";
  const priceChange24h = token.priceChange24hPct;
  const regimeTheme = REGIME_THEME[regime.classification];
  const showLogo = Boolean(token.imageUrl && failedLogoUrl !== token.imageUrl);

  const primaryWebsiteUrl = sanitizeHttpUrl(token.websites[0]);
  const twitterUrl = buildTwitterUrl(token.twitterHandle);
  const telegramUrl = buildTelegramUrl(token.telegramHandle);
  const discordUrl = sanitizeHttpUrl(token.discordUrl);
  const partialWarnings = provenance.partialWarnings ?? [];

  const healthyPct = Math.max(0, Math.min(100, regime.normalizedScores.healthyAccumulation));
  const exitPct = Math.max(0, Math.min(100, regime.normalizedScores.retailExitLiquidity));
  const capPct = Math.max(0, Math.min(100, regime.normalizedScores.whaleCapitulation));
  const hasRegimeBar = healthyPct + exitPct + capPct > 0;

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* Top Breadcrumb & Editorial Utility Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Observatory Leaderboard
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="hidden font-mono text-[11px] text-[#8B95A5] md:inline">
            Snapshot {formatTimestampUtc(provenance.fetchedAt)}
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D232C] bg-[#10141B] px-3 py-2 font-mono text-xs text-[#CBD5E1] transition-colors hover:border-[#28313E] hover:bg-[#151B24] hover:text-[#F4F1EA]"
            title="Refresh live CoinGecko & Solana RPC data"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setStudioOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-[#F59E0B]/50 bg-[#F59E0B]/12 px-4 py-2 text-xs font-semibold text-[#FBBF24] transition-colors hover:border-[#F59E0B] hover:bg-[#F59E0B]/20 sm:text-sm"
          >
            <Share2 className="h-4 w-4" />
            Embed &amp; Export Card
          </button>
        </div>
      </div>

      {/* Spoof / Illiquid Pool Integrity Warning Banner */}
      {poolIntegrity?.isIlliquidOrSuspectedSpoof && (
        <div
          role="alert"
          className={`rounded-xl border p-4 sm:p-5 ${
            poolIntegrity.isSuspectedSpoof
              ? "border-[#EF4444]/45 bg-[#EF4444]/10"
              : "border-[#F59E0B]/45 bg-[#F59E0B]/10"
          }`}
        >
          <div className="flex items-start gap-3.5">
            <AlertTriangle
              className={`mt-0.5 h-5 w-5 shrink-0 ${
                poolIntegrity.isSuspectedSpoof
                  ? "text-[#F87171]"
                  : "text-[#FBBF24]"
              }`}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  className={`font-mono text-xs font-semibold uppercase tracking-[0.14em] ${
                    poolIntegrity.isSuspectedSpoof
                      ? "text-[#F87171]"
                      : "text-[#FBBF24]"
                  }`}
                >
                  {poolIntegrity.warningLabel ?? "Illiquid / Suspected Spoof Pool"}
                </h2>
                <span className="rounded border border-[#28313E] bg-[#090B0E]/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#CBD5E1]">
                  Regime Capped: Insufficient Data
                </span>
                <span className="rounded border border-[#28313E] bg-[#090B0E]/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#CBD5E1]">
                  FDV &amp; Wall Suppressed
                </span>
              </div>
              <p className="text-sm leading-relaxed text-[#F4F1EA]/90">
                {poolIntegrity.warningDetail
                  ? `${poolIntegrity.warningDetail}. `
                  : ""}
                Verify the exact Solana mint address on Solscan before relying on
                reported reserve figures—fake or illiquid copycat pools often
                display inflated liquidity with minimal real trading volume.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 1. Editorial Token Masthead */}
      <section className="rounded-xl border border-[#1D232C] bg-[#10141B] p-5 sm:p-7">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          {/* Token Identity */}
          <div className="flex min-w-0 items-start gap-4">
            {showLogo && token.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={token.imageUrl}
                alt={`${token.name} logo`}
                className="h-14 w-14 shrink-0 rounded-xl border border-[#28313E] bg-[#151B24] object-cover sm:h-16 sm:w-16"
                onError={() => setFailedLogoUrl(token.imageUrl)}
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[#28313E] bg-[#151B24] font-serif text-xl font-semibold text-[#F4F1EA] sm:h-16 sm:w-16">
                {getMonogram(token.symbol, token.name)}
              </div>
            )}

            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="break-words font-serif text-3xl font-semibold leading-none tracking-tight text-[#F4F1EA] sm:text-4xl">
                  {token.name}
                </h1>
                <span className="rounded-md border border-[#28313E] bg-[#151B24] px-2.5 py-0.5 font-mono text-xs font-medium uppercase tracking-wider text-[#A8B2C1]">
                  {token.symbol}
                </span>
                {token.gtVerified && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/35 bg-[#10B981]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#34D399]"
                    title="GeckoTerminal info verified"
                  >
                    <BadgeCheck className="h-3.5 w-3.5" />
                    GT Info Verified
                  </span>
                )}
                {token.gtScore !== null && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-[#28313E] bg-[#151B24] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[#CBD5E1]"
                    title="GeckoTerminal composite score from CoinGecko token info"
                  >
                    GT Score{" "}
                    <strong className="text-[#F4F1EA]">
                      {token.gtScore.toFixed(0)}
                    </strong>
                    /100
                  </span>
                )}
                {token.developerHoldingPercentage !== null && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                      token.developerHoldingPercentage === 0
                        ? "border-[#10B981]/35 bg-[#10B981]/10 text-[#34D399]"
                        : token.developerHoldingPercentage >= 5
                        ? "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#F87171]"
                        : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]"
                    }`}
                    title="Developer wallet holding percentage of total supply from CoinGecko token info"
                  >
                    {token.developerHoldingPercentage === 0
                      ? "Dev holds 0%"
                      : `Dev holds ${token.developerHoldingPercentage.toFixed(1)}%`}
                  </span>
                )}
              </div>

              {/* Copyable Mint + External Links Row */}
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => handleCopyMint(token.address)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs tabular-nums text-[#CBD5E1] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                  title={`Copy mint address: ${token.address}`}
                >
                  <span>{shortenAddress(token.address, 6, 6)}</span>
                  {copiedMint ? (
                    <Check className="h-3.5 w-3.5 text-[#10B981]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#8B95A5]" />
                  )}
                </button>

                <a
                  href={token.solscanUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                >
                  Solscan
                  <ExternalLink className="h-3 w-3" />
                </a>

                {primaryWebsiteUrl && (
                  <a
                    href={primaryWebsiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                  >
                    <Globe className="h-3 w-3" />
                    Website
                  </a>
                )}

                {twitterUrl && (
                  <a
                    href={twitterUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                  >
                    X / Twitter
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}

                {telegramUrl && (
                  <a
                    href={telegramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                  >
                    <Send className="h-3 w-3" />
                    Telegram
                  </a>
                )}

                {discordUrl && (
                  <a
                    href={discordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                  >
                    Discord
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Spot Price Hero Block */}
          <div className="flex flex-col items-start lg:items-end">
            <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-[#8B95A5]">
              Live Solana Spot Price
            </span>
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#F4F1EA] sm:text-4xl">
                {formatUsdPrice(spotPriceUsd)}
              </span>
              {priceChange24h !== null && (
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-sm font-semibold tabular-nums ${
                    priceChange24h >= 0
                      ? "border-[#10B981]/35 bg-[#10B981]/12 text-[#34D399]"
                      : "border-[#EF4444]/35 bg-[#EF4444]/12 text-[#F87171]"
                  }`}
                >
                  {formatSignedPct(priceChange24h, 2)} (24h)
                </span>
              )}
            </div>
            {topPool?.name && (
              <span className="mt-1.5 font-mono text-xs text-[#8B95A5]">
                Primary Pool: {topPool.name}
                {topPool.dexId ? ` · ${topPool.dexId}` : ""}
              </span>
            )}
          </div>
        </div>

        {/* Hairline 4-Metric Telemetry Bar */}
        <div className="mt-6 grid grid-cols-2 gap-4 border-t border-[#1D232C] pt-5 lg:grid-cols-4">
          <div
            className={`rounded-lg border px-4 py-3 ${
              isSpoofOrIlliquid
                ? isSuspectedSpoof
                  ? "border-[#EF4444]/40 bg-[#EF4444]/[0.05]"
                  : "border-[#F59E0B]/40 bg-[#F59E0B]/[0.05]"
                : "border-[#1D232C] bg-[#0B0E13]"
            }`}
          >
            <p
              className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "text-[#F87171]"
                    : "text-[#FBBF24]"
                  : "text-[#8B95A5]"
              }`}
            >
              Market Cap / FDV
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                isSpoofOrIlliquid ? "text-[#A8B2C1]" : "text-[#F4F1EA]"
              }`}
            >
              {isSpoofOrIlliquid
                ? "Suppressed"
                : formatCompactUsd(token.marketCapUsd ?? token.fdvUsd)}
            </p>
            <p
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "text-[#F87171]"
                    : "text-[#FBBF24]"
                  : "text-[#8B95A5]"
              }`}
            >
              {isSpoofOrIlliquid
                ? "Suspected spoof / low volume"
                : token.marketCapUsd !== null && token.fdvUsd !== null
                ? `FDV ${formatCompactUsd(token.fdvUsd)}`
                : token.marketCapUsd !== null
                ? "Circulating Market Cap"
                : token.fdvUsd !== null
                ? "Fully Diluted Valuation"
                : "Valuation unavailable"}
            </p>
          </div>

          <div
            className={`rounded-lg border px-4 py-3 ${
              isSpoofOrIlliquid
                ? isSuspectedSpoof
                  ? "border-[#EF4444]/50 bg-[#EF4444]/[0.06]"
                  : "border-[#F59E0B]/50 bg-[#F59E0B]/[0.06]"
                : "border-[#1D232C] bg-[#0B0E13]"
            }`}
          >
            <p
              className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "font-semibold text-[#F87171]"
                    : "font-semibold text-[#FBBF24]"
                  : "text-[#8B95A5]"
              }`}
            >
              {isSpoofOrIlliquid
                ? `Actual ${quoteSymbol} Depth`
                : "Pool Liquidity"}
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "text-[#FCA5A5]"
                    : "text-[#FDE68A]"
                  : "text-[#F4F1EA]"
              }`}
            >
              {isSpoofOrIlliquid
                ? quoteReserveUsd !== null
                  ? formatCompactUsd(quoteReserveUsd)
                  : "Unverified"
                : formatCompactUsd(poolLiquidityUsd)}
            </p>
            {isSpoofOrIlliquid ? (
              <p className="mt-0.5 font-mono text-xs tabular-nums text-[#8B95A5]">
                CoinGecko reported: {formatCompactUsd(poolLiquidityUsd)}
              </p>
            ) : (
              <p className="mt-0.5 font-mono text-xs tabular-nums text-[#8B95A5]">
                {topPool?.lockedLiquidityPercentage !== null &&
                topPool?.lockedLiquidityPercentage !== undefined
                  ? `Locked ${formatPct(topPool.lockedLiquidityPercentage, 1)}`
                  : token.totalReserveInUsd !== null
                  ? `Total Pools ${formatCompactUsd(token.totalReserveInUsd)}`
                  : "Lock % unreported"}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-[#1D232C] bg-[#0B0E13] px-4 py-3">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A5]">
              24h Volume
            </p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#F4F1EA]">
              {formatCompactUsd(volume24hUsd)}
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-[#8B95A5]">
              {topPool?.netBuyVolumeUsd.h24 !== null &&
              topPool?.netBuyVolumeUsd.h24 !== undefined ? (
                <span
                  className={
                    topPool.netBuyVolumeUsd.h24 >= 0
                      ? "text-[#34D399]"
                      : "text-[#F87171]"
                  }
                >
                  Net 24h {formatSignedUsd(topPool.netBuyVolumeUsd.h24)}
                </span>
              ) : (
                "DEX spot turnover"
              )}
            </p>
          </div>

          <div
            className={`rounded-lg border px-4 py-3 ${
              isSpoofOrIlliquid
                ? isSuspectedSpoof
                  ? "border-[#EF4444]/40 bg-[#EF4444]/[0.05]"
                  : "border-[#F59E0B]/40 bg-[#F59E0B]/[0.05]"
                : "border-[#1D232C] bg-[#0B0E13]"
            }`}
          >
            <p
              className={`font-mono text-[11px] uppercase tracking-[0.14em] ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "text-[#F87171]"
                    : "text-[#FBBF24]"
                  : "text-[#8B95A5]"
              }`}
            >
              Overhang / Liquidity
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                isSpoofOrIlliquid ? "text-[#A8B2C1]" : "text-[#F4F1EA]"
              }`}
            >
              {isSpoofOrIlliquid
                ? "N/A"
                : costWall.overhangToLiquidityRatio !== null
                ? `${costWall.overhangToLiquidityRatio.toFixed(2)}×`
                : "—"}
            </p>
            <p
              className={`mt-0.5 font-mono text-xs tabular-nums ${
                isSpoofOrIlliquid
                  ? isSuspectedSpoof
                    ? "text-[#F87171]"
                    : "text-[#FBBF24]"
                  : "text-[#8B95A5]"
              }`}
            >
              {isSpoofOrIlliquid
                ? "Suppressed — spoof reserve"
                : `${whales.priced.length} priced whales · ${formatPct(
                    costWall.costBasisCoveragePct,
                    0
                  )} coverage`}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Regime Classification Masthead Banner */}
      <section
        aria-label="Heuristic Market Regime Classification"
        className={`overflow-hidden rounded-xl border border-[#1D232C] border-l-4 ${regimeTheme.borderAccent} bg-[#10141B]`}
      >
        <div className="p-5 sm:p-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8B95A5]">
                  Heuristic Regime Classification
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#647082]">
                  · {regime.availableSignalCount}/{regime.totalSignalCount} live signals
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 font-serif text-lg font-semibold ${regimeTheme.badge}`}
                >
                  <span className={`h-2 w-2 rounded-full ${regimeTheme.dot}`} />
                  {regime.classification}
                </span>
                <span className="rounded-md border border-[#28313E] bg-[#151B24] px-2.5 py-1 font-mono text-xs uppercase tracking-wider text-[#CBD5E1]">
                  {CONFIDENCE_LABELS[regime.confidence]}
                </span>
              </div>
            </div>

            <button
              type="button"
              aria-expanded={signalsOpen}
              onClick={() => setSignalsOpen((prev) => !prev)}
              className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-[#28313E] bg-[#151B24] px-3.5 py-2 font-mono text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#8B95A5]" />
              {signalsOpen
                ? "Hide 5-Signal Breakdown"
                : "Inspect 5-Signal Breakdown"}
              {signalsOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#8B95A5]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#8B95A5]" />
              )}
            </button>
          </div>

          <p className="mt-4 max-w-4xl font-serif text-lg leading-relaxed text-[#F4F1EA]">
            {regime.summary}
          </p>

          {/* Normalized Score Distribution Bar */}
          <div className="mt-5 space-y-2.5">
            <div className="flex h-2.5 w-full overflow-hidden rounded-full border border-[#1D232C] bg-[#090B0E]">
              {hasRegimeBar ? (
                <>
                  {healthyPct > 0 && (
                    <div
                      style={{ width: `${healthyPct}%` }}
                      className="h-full bg-[#10B981] transition-all"
                      title={`Healthy Accumulation: ${healthyPct}% (${regime.scores.healthyAccumulation} pts)`}
                    />
                  )}
                  {exitPct > 0 && (
                    <div
                      style={{ width: `${exitPct}%` }}
                      className="h-full bg-[#F59E0B] transition-all"
                      title={`Retail Exit-Liquidity: ${exitPct}% (${regime.scores.retailExitLiquidity} pts)`}
                    />
                  )}
                  {capPct > 0 && (
                    <div
                      style={{ width: `${capPct}%` }}
                      className="h-full bg-[#EF4444] transition-all"
                      title={`Whale Capitulation: ${capPct}% (${regime.scores.whaleCapitulation} pts)`}
                    />
                  )}
                </>
              ) : (
                <div className="h-full w-full bg-[#1D232C]" />
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="flex items-center justify-between rounded-md border border-[#1D232C] bg-[#0B0E13] px-3 py-1.5 font-mono text-xs tabular-nums">
                <span className="flex items-center gap-2 text-[#CBD5E1]">
                  <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                  Healthy Accumulation
                </span>
                <span className="font-semibold text-[#34D399]">
                  {healthyPct}%{" "}
                  <span className="font-normal text-[#8B95A5]">
                    ({regime.scores.healthyAccumulation} pts)
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[#1D232C] bg-[#0B0E13] px-3 py-1.5 font-mono text-xs tabular-nums">
                <span className="flex items-center gap-2 text-[#CBD5E1]">
                  <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
                  Retail Exit-Liquidity
                </span>
                <span className="font-semibold text-[#FBBF24]">
                  {exitPct}%{" "}
                  <span className="font-normal text-[#8B95A5]">
                    ({regime.scores.retailExitLiquidity} pts)
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[#1D232C] bg-[#0B0E13] px-3 py-1.5 font-mono text-xs tabular-nums">
                <span className="flex items-center gap-2 text-[#CBD5E1]">
                  <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
                  Whale Capitulation
                </span>
                <span className="font-semibold text-[#F87171]">
                  {capPct}%{" "}
                  <span className="font-normal text-[#8B95A5]">
                    ({regime.scores.whaleCapitulation} pts)
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Expandable Signal-by-Signal Breakdown Accordion */}
        {signalsOpen && (
          <div className="border-t border-[#1D232C] bg-[#0B0E13] px-5 py-5 sm:px-6">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#8B95A5]">
                Transparent 5-Signal Scoring Ledger
              </h2>
              <span className="font-mono text-[11px] text-[#647082]">
                Deterministic weights · Zero black-box scores
              </span>
            </div>

            <div className="divide-y divide-[#1D232C] overflow-hidden rounded-lg border border-[#1D232C] bg-[#10141B]">
              {regime.signals.map((sig) => (
                <div
                  key={sig.id}
                  className="grid grid-cols-1 gap-3 p-4 lg:grid-cols-12 lg:items-center"
                >
                  <div className="lg:col-span-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F4F1EA]">
                        {sig.label}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                          sig.available
                            ? "border border-[#10B981]/30 bg-[#10B981]/10 text-[#34D399]"
                            : "border border-[#28313E] bg-[#151B24] text-[#8B95A5]"
                        }`}
                      >
                        {sig.available ? "Live" : "Unavailable"}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs tabular-nums text-[#CBD5E1]">
                      {sig.valueDisplay}
                    </p>
                  </div>

                  <div className="lg:col-span-4">
                    <p className="text-xs leading-relaxed text-[#8B95A5]">
                      {sig.rationale}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:col-span-4 lg:justify-end">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${getFavoredBadgeClass(
                        sig.favoredRegime
                      )}`}
                    >
                      {sig.favoredRegime}
                    </span>

                    <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums">
                      <span
                        className={`rounded border px-1.5 py-0.5 ${
                          sig.points.healthyAccumulation > 0
                            ? "border-[#10B981]/40 bg-[#10B981]/10 text-[#34D399]"
                            : "border-[#1D232C] bg-[#0B0E13] text-[#647082]"
                        }`}
                        title="Points toward Healthy Accumulation"
                      >
                        Acc +{sig.points.healthyAccumulation}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 ${
                          sig.points.retailExitLiquidity > 0
                            ? "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FBBF24]"
                            : "border-[#1D232C] bg-[#0B0E13] text-[#647082]"
                        }`}
                        title="Points toward Retail Exit-Liquidity"
                      >
                        Exit +{sig.points.retailExitLiquidity}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 ${
                          sig.points.whaleCapitulation > 0
                            ? "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#F87171]"
                            : "border-[#1D232C] bg-[#0B0E13] text-[#647082]"
                        }`}
                        title="Points toward Whale Capitulation"
                      >
                        Cap +{sig.points.whaleCapitulation}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Always-Visible Heuristic Compliance Disclaimer */}
        <div className="border-t border-[#1D232C] bg-[#090B0E]/60 px-5 py-3 sm:px-6">
          <p className="text-[11px] leading-relaxed text-[#8B95A5]">
            <strong className="font-mono uppercase tracking-wider text-[#CBD5E1]">
              Disclosure:
            </strong>{" "}
            {COSTWALL_HEURISTIC_DISCLAIMER}
          </p>
        </div>
      </section>

      {/* 3. Flagship Cost-Basis Wall Chart */}
      <section id="cost-basis-wall" className="space-y-3">
        <CostBasisWallChart
          tokenSymbol={token.symbol}
          currentPriceUsd={spotPriceUsd}
          buckets={costWall.buckets}
          weightedWhaleCostBasisUsd={costWall.weightedWhaleCostBasisUsd}
          profitOverhangUsd={costWall.profitOverhangUsd}
          profitOverhangSupplyPct={costWall.profitOverhangSupplyPct}
          underwaterResistanceUsd={costWall.underwaterResistanceUsd}
          underwaterResistanceSupplyPct={costWall.underwaterResistanceSupplyPct}
          costBasisCoveragePct={costWall.costBasisCoveragePct}
          isIlliquidOrSuspectedSpoof={isSpoofOrIlliquid}
          isSuspectedSpoof={isSuspectedSpoof}
          quoteReserveUsd={quoteReserveUsd}
          quoteSymbol={quoteSymbol}
          reportedReserveUsd={poolLiquidityUsd}
          volume24hUsd={volume24hUsd}
          warningDetail={poolIntegrity?.warningDetail ?? null}
          userEntryLine={userEntryLine}
          onSelectBucket={handleSelectBucket}
        />

        {!isSpoofOrIlliquid && selectedBucket && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#F4F1EA]">
              <span className="font-mono uppercase tracking-wider text-[#FBBF24]">
                Bucket Filter Active:
              </span>
              <span className="font-semibold">{selectedBucket.label}</span>
              <span className="font-mono tabular-nums text-[#CBD5E1]">
                ({selectedBucket.holderCount}{" "}
                {selectedBucket.holderCount === 1 ? "whale" : "whales"} ·{" "}
                {formatCompactUsd(selectedBucket.valueUsd)} ·{" "}
                {formatPct(selectedBucket.supplyPct, 2)} supply)
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleJumpToLedger}
                className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/50 bg-[#151B24] px-2.5 py-1 font-mono text-[11px] text-[#FBBF24] transition-colors hover:bg-[#1C2430]"
              >
                View in Whale Ledger
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedBucket(null)}
                className="inline-flex items-center gap-1 rounded-md border border-[#28313E] bg-[#10141B] px-2.5 py-1 font-mono text-[11px] text-[#CBD5E1] transition-colors hover:text-[#F4F1EA]"
              >
                <X className="h-3 w-3" />
                Clear
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 4. Where Do YOU Stand vs. the Whales? */}
      <section ref={walletOverlaySectionRef} id="wallet-overlay">
        <WalletOverlayPanel
          tokenAddress={token.address}
          tokenSymbol={token.symbol}
          currentPriceUsd={spotPriceUsd}
          quickWallets={quickWallets}
          externalWalletAddress={externalWalletAddress}
          onOverlayChange={handleOverlayChange}
        />
      </section>

      {/* 5. Smart-Money Exits & Holder Trajectory */}
      <section id="smart-money" className="border-t border-[#1D232C] pt-8">
        <SmartMoneyPanel
          tokenSymbol={token.symbol}
          holdersChart={holdersChart}
          topTraders={topTraders}
          topPool={topPool}
          poolIntegrity={poolIntegrity}
          onInspectWallet={handleInspectWallet}
        />
      </section>

      {/* 6. Whale & Excluded Account Ledger */}
      <section
        ref={ledgerSectionRef}
        id="holder-ledger"
        className="border-t border-[#1D232C] pt-8"
      >
        <HolderLedger
          tokenSymbol={token.symbol}
          currentPriceUsd={spotPriceUsd}
          whales={whales}
          excludedAccounts={excludedAccounts}
          poolIntegrity={poolIntegrity}
          highlightedAddresses={highlightedAddresses}
          onClearHighlight={() => setSelectedBucket(null)}
          onInspectWallet={handleInspectWallet}
        />
      </section>

      {/* 7. Collapsible CoinGecko Data Provenance Drawer */}
      <section
        aria-label="CoinGecko Data Provenance"
        className="overflow-hidden rounded-xl border border-[#1D232C] bg-[#10141B]"
      >
        <button
          type="button"
          aria-expanded={provenanceOpen}
          onClick={() => setProvenanceOpen((prev) => !prev)}
          className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[#151B24]/60 sm:px-6"
        >
          <div className="flex flex-wrap items-center gap-3">
            <Database className="h-4 w-4 shrink-0 text-[#8B95A5]" />
            <div>
              <h2 className="font-serif text-base font-semibold text-[#F4F1EA]">
                CoinGecko Data Provenance &amp; Audit Trail
              </h2>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                Fetched {formatTimestampUtc(provenance.fetchedAt)} ·{" "}
                {provenance.endpointsCalled.length} live endpoints queried
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {partialWarnings.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-0.5 font-mono text-[11px] text-[#FBBF24]">
                <AlertTriangle className="h-3 w-3" />
                {partialWarnings.length} Partial{" "}
                {partialWarnings.length === 1 ? "Warning" : "Warnings"}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-md border border-[#1D232C] bg-[#0B0E13] px-2.5 py-1 font-mono text-[11px] text-[#CBD5E1]">
              {provenanceOpen ? "Collapse" : "Inspect Endpoints"}
              {provenanceOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#8B95A5]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#8B95A5]" />
              )}
            </span>
          </div>
        </button>

        {provenanceOpen && (
          <div className="space-y-5 border-t border-[#1D232C] bg-[#0B0E13] px-5 py-5 sm:px-6">
            {/* Attribution + Timestamp + RPC Status */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-lg border border-[#1D232C] bg-[#10141B] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Market &amp; Onchain Attribution
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <CoinGeckoAttribution
                    variant="compact"
                    showExternalIcon
                    className="text-sm font-semibold"
                  />
                </div>
                <p className="mt-2 font-mono text-xs tabular-nums text-[#8B95A5]">
                  UTC Timestamp: {formatTimestampUtc(provenance.fetchedAt)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[#647082]">
                  ISO: {provenance.fetchedAt}
                </p>
              </div>

              <div className="rounded-lg border border-[#1D232C] bg-[#10141B] p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Solana RPC Account Verification
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {excludedAccounts.rpcVerification.rpcSucceeded ? (
                    <>
                      <ShieldCheck className="h-4 w-4 text-[#10B981]" />
                      <span className="text-sm font-medium text-[#34D399]">
                        Onchain RPC Verified
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="h-4 w-4 text-[#F59E0B]" />
                      <span className="text-sm font-medium text-[#FBBF24]">
                        {excludedAccounts.rpcVerification.rpcAttempted
                          ? "RPC Degraded — Heuristic/PDA Fallback Active"
                          : "Heuristic & PDA Curve Classification"}
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-2 font-mono text-xs tabular-nums text-[#8B95A5]">
                  Checked {excludedAccounts.rpcVerification.checkedCount} accounts ·{" "}
                  {excludedAccounts.rpcVerification.offCurveCount} off-curve PDAs ·{" "}
                  {excludedAccounts.rpcVerification.lpPoolCount} LP pools ·{" "}
                  {excludedAccounts.rpcVerification.programVaultCount} program vaults
                </p>
                {excludedAccounts.rpcVerification.rpcError && (
                  <p className="mt-1.5 font-mono text-[11px] text-[#FBBF24]">
                    RPC note: {excludedAccounts.rpcVerification.rpcError}
                  </p>
                )}
              </div>
            </div>

            {/* Exact Endpoints Queried */}
            <div className="rounded-lg border border-[#1D232C] bg-[#10141B] p-4">
              <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#8B95A5]">
                CoinGecko Pro Onchain API Endpoints Queried
              </p>
              <ul className="mt-2.5 space-y-1.5">
                {provenance.endpointsCalled.map((endpoint) => (
                  <li
                    key={endpoint}
                    className="overflow-x-auto rounded border border-[#1D232C] bg-[#090B0E] px-3 py-1.5 font-mono text-xs text-[#CBD5E1]"
                  >
                    GET {endpoint}
                  </li>
                ))}
              </ul>
            </div>

            {/* Partial Warnings (if any) */}
            {partialWarnings.length > 0 && (
              <div className="rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4">
                <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FBBF24]">
                  Partial Data Notices
                </p>
                <ul className="mt-2 space-y-1 text-xs leading-relaxed text-[#FDE68A]">
                  {partialWarnings.map((warning, idx) => (
                    <li key={`${idx}-${warning}`}>• {warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Always-Visible Compact Attribution Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] bg-[#0D1117] px-5 py-2.5 text-xs text-[#8B95A5] sm:px-6">
          <CoinGeckoAttribution variant="compact" className="text-xs" />
          <span className="font-mono text-[11px] tabular-nums">
            Live Mint: {shortenAddress(token.address, 6, 6)}
          </span>
        </div>
      </section>

      {/* Media & Embed Studio Modal */}
      <EmbedStudioModal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        data={data}
        activeOverlay={activeOverlay}
      />
    </div>
  );
}

export default TokenObservatoryClient;
