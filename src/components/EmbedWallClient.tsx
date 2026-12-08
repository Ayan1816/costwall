"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ExternalLink, RefreshCw } from "lucide-react";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  type ApiErrorResponse,
  type MarketRegimeLabel,
  type TokenObservatoryResponse,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatUsdPrice,
  parseQuoteSymbolFromPoolName,
} from "@/lib/format";
import { CostBasisWallChart } from "@/components/CostBasisWallChart";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

export interface EmbedWallClientProps {
  address: string;
}

interface EmbedFetchState {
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

const REGIME_BADGE_CLASSES: Record<MarketRegimeLabel, string> = {
  "Healthy Accumulation":
    "border-[#10B981]/40 bg-[#10B981]/10 text-[#34D399]",
  "Retail Exit-Liquidity":
    "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#FBBF24]",
  "Whale Capitulation":
    "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#F87171]",
  "Insufficient Data":
    "border-[#8B95A5]/30 bg-[#8B95A5]/10 text-[#A8B2C1]",
};

function getMonogram(symbol: string, name: string): string {
  const clean = (symbol || name || "CW").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 2) || "CW").toUpperCase();
}

export function EmbedWallClient({ address }: EmbedWallClientProps) {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const [fetchState, setFetchState] = useState<EmbedFetchState>({
    address,
    status: "loading",
    data: null,
    error: null,
    httpStatus: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadToken() {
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
                message: `Unable to load live token data (HTTP ${res.status}).`,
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
                : "Network error while contacting CostWall API.",
          },
          httpStatus: null,
        });
      }
    }

    void loadToken();

    return () => {
      active = false;
      controller.abort();
    };
  }, [address, refreshNonce]);

  const handleRetry = () => {
    setFetchState({
      address,
      status: "loading",
      data: null,
      error: null,
      httpStatus: null,
    });
    setRefreshNonce((n) => n + 1);
  };

  const isLoading =
    fetchState.address !== address || fetchState.status === "loading";

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col justify-between bg-[#090B0E] p-3 text-[#F4F1EA] sm:p-4">
        <div className="flex flex-1 flex-col rounded-xl border border-[#1D232C] bg-[#10141B] p-4">
          <div className="flex items-center justify-between border-b border-[#1D232C] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 animate-pulse rounded-full bg-[#151B24]" />
              <div className="space-y-1.5">
                <div className="h-4 w-28 animate-pulse rounded bg-[#151B24]" />
                <div className="h-3 w-20 animate-pulse rounded bg-[#151B24]" />
              </div>
            </div>
            <div className="h-6 w-32 animate-pulse rounded-full bg-[#151B24]" />
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-12 animate-pulse rounded-lg border border-[#1D232C] bg-[#151B24]"
              />
            ))}
          </div>

          <div className="mt-3 flex-1 min-h-[180px] animate-pulse rounded-lg border border-[#1D232C] bg-[#0B0E13]" />

          <div className="mt-3 flex items-center justify-between border-t border-[#1D232C] pt-2.5">
            <div className="h-3 w-40 animate-pulse rounded bg-[#151B24]" />
            <div className="h-3 w-48 animate-pulse rounded bg-[#151B24]" />
          </div>
        </div>
      </div>
    );
  }

  if (fetchState.status === "error" || !fetchState.data) {
    const err = fetchState.error;
    return (
      <div className="flex min-h-screen flex-col bg-[#090B0E] p-3 text-[#F4F1EA] sm:p-4">
        <div className="flex flex-1 flex-col justify-between rounded-xl border border-[#EF4444]/35 bg-[#10141B] p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-[#F87171]">
                {err?.error ?? "UNAVAILABLE"}
                {fetchState.httpStatus ? ` · HTTP ${fetchState.httpStatus}` : ""}
              </p>
              <h1 className="mt-1 font-serif text-lg font-semibold text-[#F4F1EA]">
                Unable to load CostWall embed
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-[#8B95A5]">
                {err?.message ??
                  "Live CoinGecko onchain data could not be retrieved for this Solana token."}
              </p>
              {err?.retryAfterSeconds ? (
                <p className="mt-1.5 font-mono text-[11px] text-[#F59E0B]">
                  Rate limit active — retry after ~{err.retryAfterSeconds}s.
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#28313E] bg-[#151B24] px-3 py-1.5 font-mono text-xs text-[#F4F1EA] hover:border-[#F4F1EA]/40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </button>
                <Link
                  href={`/token/${encodeURIComponent(address)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#1D232C] px-3 py-1.5 font-mono text-xs text-[#8B95A5] hover:text-[#F4F1EA]"
                >
                  Open in CostWall
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] pt-2.5 text-[10px] text-[#8B95A5]">
            <CoinGeckoAttribution variant="compact" className="text-[10px]" />
            <span>{COSTWALL_HEURISTIC_DISCLAIMER}</span>
          </div>
        </div>
      </div>
    );
  }

  const data = fetchState.data;
  const spotPriceUsd = data.costWall.hasValidPrice
    ? data.costWall.currentPriceUsd
    : data.token.priceUsd;
  const priceChange = data.token.priceChange24hPct;
  const isSpoofOrIlliquid = Boolean(
    data.poolIntegrity?.isIlliquidOrSuspectedSpoof
  );
  const isSuspectedSpoof = Boolean(data.poolIntegrity?.isSuspectedSpoof);
  const poolLiquidityUsd =
    data.topPool?.reserveInUsd ?? data.token.totalReserveInUsd ?? null;
  const volume24hUsd =
    data.token.volume24hUsd ?? data.topPool?.volumeUsd.h24 ?? null;
  const quoteReserveUsd =
    data.topPool?.quoteTokenLiquidityUsd ??
    data.poolIntegrity?.quoteReserveUsd ??
    null;
  const quoteSymbol =
    parseQuoteSymbolFromPoolName(data.topPool?.name) ?? "Quote";
  const showLogo = Boolean(
    data.token.imageUrl && failedLogoUrl !== data.token.imageUrl
  );

  return (
    <div className="flex min-h-screen flex-col bg-[#090B0E] p-2.5 text-[#F4F1EA] sm:p-3.5">
      <div className="flex flex-1 flex-col justify-between overflow-hidden rounded-xl border border-[#1D232C] bg-[#10141B]">
        {/* Compact Widget Header */}
        <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#1D232C] bg-[#0D1117] px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {showLogo && data.token.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.token.imageUrl}
                alt={`${data.token.name} logo`}
                className="h-7 w-7 shrink-0 rounded-full border border-[#28313E] bg-[#151B24] object-cover"
                onError={() => setFailedLogoUrl(data.token.imageUrl)}
              />
            ) : (
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#28313E] bg-[#151B24] font-serif text-xs font-semibold text-[#F4F1EA]">
                {getMonogram(data.token.symbol, data.token.name)}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="truncate font-serif text-base font-semibold text-[#F4F1EA]">
                  {data.token.symbol}
                </span>
                <span className="hidden truncate text-xs text-[#8B95A5] sm:inline">
                  {data.token.name}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                  {formatUsdPrice(spotPriceUsd)}
                </span>
                {priceChange !== null && (
                  <span
                    className={`font-mono text-[11px] font-medium tabular-nums ${
                      priceChange >= 0 ? "text-[#10B981]" : "text-[#EF4444]"
                    }`}
                  >
                    {formatSignedPct(priceChange, 2)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSpoofOrIlliquid && (
              <span
                role="status"
                title={
                  data.poolIntegrity?.warningDetail ??
                  "Reported pool reserve appears inflated or illiquid relative to 24h DEX volume."
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
                  isSuspectedSpoof
                    ? "border-[#EF4444]/60 bg-[#EF4444]/15 text-[#F87171]"
                    : "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#FBBF24]"
                }`}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                SUSPECTED SPOOF / ILLIQUID
              </span>
            )}
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                REGIME_BADGE_CLASSES[data.regime.classification]
              }`}
            >
              {data.regime.classification}
            </span>
            <Link
              href={`/token/${encodeURIComponent(data.token.address)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-[#28313E] bg-[#151B24] px-2.5 py-1 font-mono text-[11px] font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40"
            >
              Open in CostWall
              <ExternalLink className="h-3 w-3 text-[#8B95A5]" />
            </Link>
          </div>
        </header>

        {isSpoofOrIlliquid && (
          <div
            role="alert"
            className={`flex items-center gap-2 border-b px-3.5 py-1.5 font-mono text-[10px] ${
              isSuspectedSpoof
                ? "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#FCA5A5]"
                : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FDE68A]"
            }`}
          >
            <AlertTriangle className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {data.poolIntegrity?.warningDetail
                ? `SUSPECTED SPOOF / ILLIQUID: ${data.poolIntegrity.warningDetail}`
                : "SUSPECTED SPOOF / ILLIQUID POOL — verify mint address and actual DEX depth before relying on figures."}
            </span>
          </div>
        )}

        {/* Key Summary Strip: Spoof-Safe Telemetry vs. Overhang / Resistance */}
        {isSpoofOrIlliquid ? (
          <div className="grid grid-cols-3 divide-x divide-[#1D232C] border-b border-[#1D232C] bg-[#0B0E13]">
            <div className="px-3 py-2">
              <p
                className={`font-mono text-[10px] uppercase tracking-wider ${
                  isSuspectedSpoof ? "text-[#F87171]" : "text-[#FBBF24]"
                }`}
              >
                FDV
              </p>
              <div className="mt-0.5 flex flex-col">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#A8B2C1]">
                  Suppressed
                </span>
                <span className="truncate font-mono text-[9.5px] text-[#8B95A5]">
                  Suspected spoof / low volume
                </span>
              </div>
            </div>

            <div className="px-3 py-2">
              <p
                className={`font-mono text-[10px] uppercase tracking-wider ${
                  isSuspectedSpoof ? "text-[#F87171]" : "text-[#FBBF24]"
                }`}
              >
                Actual {quoteSymbol} Depth
              </p>
              <div className="mt-0.5 flex flex-col">
                <span
                  className={`font-mono text-sm font-semibold tabular-nums ${
                    isSuspectedSpoof ? "text-[#FCA5A5]" : "text-[#FDE68A]"
                  }`}
                >
                  {quoteReserveUsd !== null
                    ? formatCompactUsd(quoteReserveUsd)
                    : "Unverified"}
                </span>
                <span className="truncate font-mono text-[9.5px] tabular-nums text-[#8B95A5]">
                  CG reported: {formatCompactUsd(poolLiquidityUsd)}
                </span>
              </div>
            </div>

            <div className="px-3 py-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                24h Volume
              </p>
              <div className="mt-0.5 flex flex-col">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                  {formatCompactUsd(volume24hUsd)}
                </span>
                <span className="truncate font-mono text-[9.5px] text-[#8B95A5]">
                  Real DEX turnover
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 divide-x divide-[#1D232C] border-b border-[#1D232C] bg-[#0B0E13]">
            <div className="px-3 py-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                In-Profit Overhang
              </p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#10B981]">
                  {formatCompactUsd(data.costWall.profitOverhangUsd)}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#8B95A5]">
                  {formatPct(data.costWall.profitOverhangSupplyPct, 1)}
                </span>
              </div>
            </div>

            <div className="px-3 py-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                Underwater Wall
              </p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#EF4444]">
                  {formatCompactUsd(data.costWall.underwaterResistanceUsd)}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#8B95A5]">
                  {formatPct(data.costWall.underwaterResistanceSupplyPct, 1)}
                </span>
              </div>
            </div>

            <div className="px-3 py-2">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                Whale Cost Basis
              </p>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                <span className="font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                  {formatUsdPrice(data.costWall.weightedWhaleCostBasisUsd)}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-[#8B95A5]">
                  {formatPct(data.costWall.costBasisCoveragePct, 0)} cov
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Live Compact Cost-Basis Wall Chart */}
        <div className="flex-1 px-2.5 py-2 sm:px-3.5 sm:py-2.5">
          <CostBasisWallChart
            tokenSymbol={data.token.symbol}
            currentPriceUsd={spotPriceUsd}
            buckets={data.costWall.buckets}
            weightedWhaleCostBasisUsd={data.costWall.weightedWhaleCostBasisUsd}
            profitOverhangUsd={data.costWall.profitOverhangUsd}
            profitOverhangSupplyPct={data.costWall.profitOverhangSupplyPct}
            underwaterResistanceUsd={data.costWall.underwaterResistanceUsd}
            underwaterResistanceSupplyPct={
              data.costWall.underwaterResistanceSupplyPct
            }
            costBasisCoveragePct={data.costWall.costBasisCoveragePct}
            isIlliquidOrSuspectedSpoof={isSpoofOrIlliquid}
            isSuspectedSpoof={isSuspectedSpoof}
            quoteReserveUsd={quoteReserveUsd}
            quoteSymbol={quoteSymbol}
            reportedReserveUsd={poolLiquidityUsd}
            volume24hUsd={volume24hUsd}
            warningDetail={data.poolIntegrity?.warningDetail ?? null}
            compact
          />
        </div>

        {/* Compliant Embed Footer */}
        <footer className="flex flex-col gap-1 border-t border-[#1D232C] bg-[#0B0E13] px-3.5 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <CoinGeckoAttribution
            variant="compact"
            className="shrink-0 font-semibold"
          />
          <p className="text-[10px] leading-snug text-[#8B95A5] sm:text-right">
            {COSTWALL_HEURISTIC_DISCLAIMER}
          </p>
        </footer>
      </div>
    </div>
  );
}

export default EmbedWallClient;
