"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Flame,
  Info,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  type ApiErrorResponse,
  type LeaderboardResponse,
  type LeaderboardTokenRow,
  type MarketRegimeLabel,
  type SearchLeaderboardResponse,
  type SearchTokenRow,
} from "@/lib/api-types";
import {
  compareSafestStructureRows,
  findDuplicateSymbols,
} from "@/lib/costwall-math";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatTimestampUtc,
  formatUsdPrice,
  shortenAddress,
} from "@/lib/format";

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

type RegimeFilter = "ALL" | MarketRegimeLabel;

type QuickViewPreset = "DEFAULT" | "RISKIEST_OVERHANG" | "SAFEST_STRUCTURE";

type SortColumn =
  | "symbol"
  | "priceUsd"
  | "liquidityUsd"
  | "volume24hUsd"
  | "profitOverhangSupplyPct"
  | "underwaterResistanceSupplyPct"
  | "regime";

type SortDirection = "asc" | "desc";

interface RequestErrorInfo {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number | null;
}

interface LeaderboardLoadState {
  status: "loading" | "ready" | "error";
  tokens: LeaderboardTokenRow[];
  fetchedAt: string | null;
  cached: boolean;
  endpointsCalled: string[];
  error: RequestErrorInfo | null;
}

interface SearchLoadState {
  status: "idle" | "loading" | "ready" | "error";
  query: string;
  matchType: "mint_address" | "query" | null;
  results: SearchTokenRow[];
  message: string | null;
  fetchedAt: string | null;
  error: RequestErrorInfo | null;
}

const SOLANA_BASE58_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SEARCH_DEBOUNCE_MS = 320;

const REGIME_ORDER: Record<MarketRegimeLabel, number> = {
  "Healthy Accumulation": 0,
  "Retail Exit-Liquidity": 1,
  "Whale Capitulation": 2,
  "Insufficient Data": 3,
};

const CORE_REGIME_FILTERS: readonly MarketRegimeLabel[] = [
  "Healthy Accumulation",
  "Retail Exit-Liquidity",
  "Whale Capitulation",
];

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

function isLikelySolanaMint(value: string): boolean {
  return SOLANA_BASE58_MINT_REGEX.test(value.trim());
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

async function parseJsonBody<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function buildErrorInfo(
  status: number,
  body: ApiErrorResponse | null,
  fallbackMessage: string
): RequestErrorInfo {
  return {
    status,
    code: body?.error ?? `HTTP_${status}`,
    message: body?.message ?? fallbackMessage,
    retryAfterSeconds: body?.retryAfterSeconds ?? null,
  };
}

function compareNullableNumbers(
  a: number | null | undefined,
  b: number | null | undefined,
  direction: SortDirection
): number {
  const aValid = typeof a === "number" && Number.isFinite(a);
  const bValid = typeof b === "number" && Number.isFinite(b);

  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;

  return direction === "asc" ? a - b : b - a;
}

function getRegimeBadgeStyle(regime: MarketRegimeLabel): {
  container: string;
  dot: string;
  shortLabel: string;
} {
  switch (regime) {
    case "Healthy Accumulation":
      return {
        container:
          "border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]",
        dot: "bg-[#10B981]",
        shortLabel: "Healthy",
      };
    case "Retail Exit-Liquidity":
      return {
        container:
          "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]",
        dot: "bg-[#F59E0B]",
        shortLabel: "Exit-Liquidity",
      };
    case "Whale Capitulation":
      return {
        container:
          "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#EF4444]",
        dot: "bg-[#EF4444]",
        shortLabel: "Capitulation",
      };
    default:
      return {
        container:
          "border-[#28313E] bg-[#151B24] text-[#8B95A5]",
        dot: "bg-[#8B95A5]",
        shortLabel: "Insufficient",
      };
  }
}

function getPctToneClass(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) {
    return "text-[#8B95A5]";
  }
  return value > 0 ? "text-[#10B981]" : "text-[#EF4444]";
}

function computeBarWidthPct(supplyPct: number, maxScale: number): number {
  if (!Number.isFinite(supplyPct) || supplyPct <= 0) return 0;
  const safeScale = maxScale > 0 ? maxScale : 100;
  const raw = (supplyPct / safeScale) * 100;
  return Math.min(100, Math.max(3, raw));
}

function getMonogram(symbol: string): string {
  const cleaned = symbol.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (cleaned.length >= 2) return cleaned.slice(0, 2);
  if (cleaned.length === 1) return cleaned;
  return symbol.slice(0, 2).toUpperCase() || "?";
}

function formatDexBadge(dexName: string | null, dexId: string | null): string | null {
  const raw = (dexName || dexId)?.trim();
  if (!raw) return null;
  return raw.replace(/[-_]+/g, " ");
}

function getGtScoreBadgeTone(gtScore: number): string {
  if (gtScore >= 80) {
    return "border-[#10B981]/35 bg-[#10B981]/10 text-[#34D399]";
  }
  if (gtScore >= 60) {
    return "border-[#28313E] bg-[#151B24] text-[#CBD5E1]";
  }
  return "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#FBBF24]";
}

function computeRiskiestOverhangScore(row: LeaderboardTokenRow): number {
  const overhangPct = Number.isFinite(row.profitOverhangSupplyPct)
    ? Math.max(0, row.profitOverhangSupplyPct)
    : 0;
  const ratio =
    row.overhangToLiquidityRatio !== null &&
    Number.isFinite(row.overhangToLiquidityRatio)
      ? Math.min(10, Math.max(0, row.overhangToLiquidityRatio))
      : 0;
  const exitRegimeBonus =
    row.regime.classification === "Retail Exit-Liquidity" ? 15 : 0;
  return overhangPct * (1 + ratio) + exitRegimeBonus;
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function TokenAvatar({
  imageUrl,
  symbol,
  size = "md",
}: {
  imageUrl: string | null;
  symbol: string;
  size?: "sm" | "md";
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl && failedUrl !== imageUrl);
  const dimClass = size === "sm" ? "h-8 w-8 text-[10px]" : "h-9 w-9 text-[11px]";

  if (!showImage) {
    return (
      <span
        aria-hidden="true"
        className={`${dimClass} inline-flex shrink-0 items-center justify-center rounded-sm border border-[#28313E] bg-[#151B24] font-mono font-semibold tracking-wider text-[#F4F1EA] select-none`}
      >
        {getMonogram(symbol)}
      </span>
    );
  }

  return (
    <span
      className={`${dimClass} relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-sm border border-[#1D232C] bg-[#151B24]`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={imageUrl ?? undefined}
        alt={`${symbol} icon`}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(imageUrl)}
        className="h-full w-full object-cover"
      />
    </span>
  );
}

function RegimeBadge({
  classification,
  compact = false,
}: {
  classification: MarketRegimeLabel;
  compact?: boolean;
}) {
  const style = getRegimeBadgeStyle(classification);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-sans text-[11px] font-medium tracking-tight whitespace-nowrap ${style.container}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.dot}`} />
      <span>{compact ? style.shortLabel : classification}</span>
    </span>
  );
}

function HonestErrorBanner({
  error,
  context,
  onRetry,
  isRetrying,
}: {
  error: RequestErrorInfo;
  context: "leaderboard" | "search";
  onRetry: () => void;
  isRetrying: boolean;
}) {
  const isMissingKey =
    error.code === "COINGECKO_API_KEY_MISSING" || error.status === 503;
  const isRateLimited =
    error.code === "RATE_LIMITED" || error.status === 429;

  const isAmberTone = isMissingKey || isRateLimited;
  const borderClass = isAmberTone
    ? "border-[#F59E0B]/40 bg-[#F59E0B]/[0.06]"
    : "border-[#EF4444]/40 bg-[#EF4444]/[0.06]";
  const accentTextClass = isAmberTone ? "text-[#F59E0B]" : "text-[#EF4444]";

  const title = isMissingKey
    ? "CoinGecko Pro API Key Not Configured on Server"
    : isRateLimited
      ? "CoinGecko API Rate Limit Reached"
      : error.code === "COINGECKO_AUTH_ERROR"
        ? "CoinGecko API Authorization Failed"
        : context === "search"
          ? "Live Token Search Unavailable"
          : "Live Solana Leaderboard Unavailable";

  return (
    <div
      role="alert"
      className={`border ${borderClass} px-5 py-5 sm:px-6 sm:py-6`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className={`mt-0.5 shrink-0 ${accentTextClass}`}>
            {isMissingKey ? (
              <ShieldAlert className="h-5 w-5" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-medium text-[#F4F1EA]">
                {title}
              </h3>
              <span
                className={`border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                  isAmberTone
                    ? "border-[#F59E0B]/35 text-[#F59E0B]"
                    : "border-[#EF4444]/35 text-[#EF4444]"
                }`}
              >
                HTTP {error.status || "ERR"} · {error.code}
              </span>
            </div>

            <p className="max-w-2xl text-sm leading-relaxed text-[#F4F1EA]/85">
              {error.message}
            </p>

            {isMissingKey ? (
              <div className="mt-2 border border-[#1D232C] bg-[#090B0E]/80 px-3.5 py-2.5 text-xs leading-relaxed text-[#8B95A5]">
                <p>
                  CostWall operates strictly on live CoinGecko Pro onchain data
                  and never displays synthetic or fallback rows. To enable live
                  data, set{" "}
                  <code className="rounded-sm bg-[#151B24] px-1.5 py-0.5 font-mono text-[#F4F1EA]">
                    COINGECKO_API_KEY
                  </code>{" "}
                  in{" "}
                  <code className="rounded-sm bg-[#151B24] px-1.5 py-0.5 font-mono text-[#F4F1EA]">
                    .env.local
                  </code>{" "}
                  on the server (kept strictly server-side) and restart the
                  Next.js process.
                </p>
              </div>
            ) : null}

            {isRateLimited && error.retryAfterSeconds ? (
              <p className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-[#F59E0B]">
                <Clock className="h-3.5 w-3.5" />
                <span>
                  Suggested cooldown before retry: {error.retryAfterSeconds}s
                </span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="inline-flex items-center gap-2 border border-[#28313E] bg-[#10141B] px-3.5 py-2 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40 hover:bg-[#151B24] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRetrying ? "animate-spin" : ""}`}
            />
            <span>{isRetrying ? "Retrying…" : "Retry Live Fetch"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

function SortIcon({
  column,
  activeColumn,
  direction,
}: {
  column: SortColumn;
  activeColumn: SortColumn | null;
  direction: SortDirection;
}) {
  if (activeColumn !== column) {
    return <ArrowUpDown className="h-3 w-3 text-[#8B95A5]/50" />;
  }
  return direction === "asc" ? (
    <ArrowUp className="h-3 w-3 text-[#F4F1EA]" />
  ) : (
    <ArrowDown className="h-3 w-3 text-[#F4F1EA]" />
  );
}

function SummaryStripSkeleton() {
  return (
    <div
      aria-label="Loading live observatory summary"
      className="mt-7 grid grid-cols-1 gap-px border border-[#1D232C] bg-[#1D232C] sm:grid-cols-2 lg:grid-cols-4"
    >
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="bg-[#10141B] px-5 py-4">
          <div className="h-2.5 w-28 animate-pulse rounded-sm bg-[#1D232C]" />
          <div className="mt-3 h-7 w-24 animate-pulse rounded-sm bg-[#151B24]" />
          <div className="mt-2.5 h-3 w-40 animate-pulse rounded-sm bg-[#151B24]" />
        </div>
      ))}
    </div>
  );
}

function LeaderboardSkeleton() {
  return (
    <div aria-label="Loading live Solana overhang leaderboard">
      <div className="flex items-center justify-between border-b border-[#1D232C] bg-[#0D1117] px-4 py-2.5 sm:px-5">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] text-[#8B95A5]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#F59E0B]" />
          Screening top Solana pools &amp; reconstructing top-40 whale cost-basis
          walls…
        </span>
      </div>

      {/* Desktop Skeleton Table */}
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#1D232C] bg-[#0C0F14] font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
              <th className="py-3 pl-5 pr-3 font-medium">Token</th>
              <th className="px-3 py-3 text-right font-medium">Spot Price</th>
              <th className="px-3 py-3 text-right font-medium">Liquidity</th>
              <th className="px-3 py-3 text-right font-medium">24h Volume</th>
              <th className="px-3 py-3 font-medium">In-Profit Overhang %</th>
              <th className="px-3 py-3 font-medium">Underwater Wall %</th>
              <th className="py-3 pl-3 pr-5 text-right font-medium">Regime</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1D232C]">
            {Array.from({ length: 8 }).map((_, idx) => (
              <tr key={idx} className="bg-[#10141B]">
                <td className="py-4 pl-5 pr-3">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 animate-pulse rounded-sm bg-[#151B24]" />
                    <div className="space-y-1.5">
                      <div className="h-3.5 w-20 animate-pulse rounded-sm bg-[#1D232C]" />
                      <div className="h-2.5 w-28 animate-pulse rounded-sm bg-[#151B24]" />
                    </div>
                  </div>
                </td>
                <td className="px-3 py-4">
                  <div className="ml-auto flex flex-col items-end gap-1.5">
                    <div className="h-3.5 w-20 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-2.5 w-12 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
                <td className="px-3 py-4">
                  <div className="ml-auto flex flex-col items-end gap-1.5">
                    <div className="h-3.5 w-16 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-2.5 w-20 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
                <td className="px-3 py-4">
                  <div className="ml-auto flex flex-col items-end gap-1.5">
                    <div className="h-3.5 w-16 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-2.5 w-20 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
                <td className="px-3 py-4">
                  <div className="space-y-1.5">
                    <div className="h-3 w-24 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-1.5 w-32 animate-pulse rounded-sm bg-[#151B24]" />
                    <div className="h-2.5 w-20 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
                <td className="px-3 py-4">
                  <div className="space-y-1.5">
                    <div className="h-3 w-24 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-1.5 w-32 animate-pulse rounded-sm bg-[#151B24]" />
                    <div className="h-2.5 w-20 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
                <td className="py-4 pl-3 pr-5">
                  <div className="ml-auto flex flex-col items-end gap-1.5">
                    <div className="h-5 w-28 animate-pulse rounded-sm bg-[#1D232C]" />
                    <div className="h-2.5 w-24 animate-pulse rounded-sm bg-[#151B24]" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Skeleton Cards */}
      <div className="divide-y divide-[#1D232C] lg:hidden">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="space-y-4 bg-[#10141B] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 animate-pulse rounded-sm bg-[#151B24]" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-24 animate-pulse rounded-sm bg-[#1D232C]" />
                  <div className="h-2.5 w-32 animate-pulse rounded-sm bg-[#151B24]" />
                </div>
              </div>
              <div className="h-5 w-24 animate-pulse rounded-sm bg-[#1D232C]" />
            </div>
            <div className="grid grid-cols-3 gap-3 border-y border-[#1D232C] py-3">
              <div className="h-8 animate-pulse rounded-sm bg-[#151B24]" />
              <div className="h-8 animate-pulse rounded-sm bg-[#151B24]" />
              <div className="h-8 animate-pulse rounded-sm bg-[#151B24]" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="h-10 animate-pulse rounded-sm bg-[#151B24]" />
              <div className="h-10 animate-pulse rounded-sm bg-[#151B24]" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Observatory Client Component
// ---------------------------------------------------------------------------

export function LeaderboardObservatory() {
  const router = useRouter();

  // Live Leaderboard State
  const [leaderboard, setLeaderboard] = useState<LeaderboardLoadState>({
    status: "loading",
    tokens: [],
    fetchedAt: null,
    cached: false,
    endpointsCalled: [],
    error: null,
  });
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  // Filter & Sort State
  const [quickView, setQuickView] = useState<QuickViewPreset>("DEFAULT");
  const [regimeFilter, setRegimeFilter] = useState<RegimeFilter>("ALL");
  const [sortColumn, setSortColumn] = useState<SortColumn>(
    "profitOverhangSupplyPct"
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  // Instant Live Search State
  const [searchInput, setSearchInput] = useState("");
  const [searchState, setSearchState] = useState<SearchLoadState>({
    status: "idle",
    query: "",
    matchType: null,
    results: [],
    message: null,
    fetchedAt: null,
    error: null,
  });

  const refreshAbortRef = useRef<AbortController | null>(null);
  const searchDebounceRef = useRef<number | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // -------------------------------------------------------------------------
  // Initial Live Leaderboard Fetch (React 19 strict-effect compliant)
  // -------------------------------------------------------------------------

  useEffect(() => {
    const controller = new AbortController();

    async function loadInitialLeaderboard() {
      try {
        const res = await fetch("/api/leaderboard", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (!res.ok) {
          const errBody = await parseJsonBody<ApiErrorResponse>(res);
          if (controller.signal.aborted) return;
          setLeaderboard((prev) => ({
            ...prev,
            status: prev.tokens.length > 0 ? "ready" : "error",
            error: buildErrorInfo(
              res.status,
              errBody,
              "Unable to fetch live Solana overhang leaderboard from CoinGecko."
            ),
          }));
          return;
        }

        const payload = await parseJsonBody<LeaderboardResponse>(res);
        if (controller.signal.aborted) return;

        if (!payload || payload.mode !== "leaderboard" || !Array.isArray(payload.tokens)) {
          setLeaderboard((prev) => ({
            ...prev,
            status: prev.tokens.length > 0 ? "ready" : "error",
            error: {
              status: res.status,
              code: "INVALID_PAYLOAD",
              message:
                "Received an unexpected response format from the live leaderboard endpoint.",
            },
          }));
          return;
        }

        setLeaderboard({
          status: "ready",
          tokens: payload.tokens,
          fetchedAt: payload.provenance?.fetchedAt ?? null,
          cached: Boolean(payload.cached),
          endpointsCalled: payload.provenance?.endpointsCalled ?? [],
          error: null,
        });
      } catch (err) {
        if (controller.signal.aborted || isAbortError(err)) return;
        setLeaderboard((prev) => ({
          ...prev,
          status: prev.tokens.length > 0 ? "ready" : "error",
          error: {
            status: 0,
            code: "NETWORK_ERROR",
            message:
              "Network request to /api/leaderboard failed. Verify the server is reachable and try again.",
          },
        }));
      }
    }

    void loadInitialLeaderboard();

    return () => {
      controller.abort();
    };
  }, []);

  // Cleanup any imperative search/refresh handles on unmount or Activity hide
  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      searchAbortRef.current?.abort();
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
      }
    };
  }, []);

  // Manual Refresh Handler (event-driven, safe synchronous loading state)
  const handleRefreshLeaderboard = useCallback(async () => {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;

    setIsManualRefreshing(true);

    try {
      const res = await fetch("/api/leaderboard", {
        signal: controller.signal,
        cache: "no-store",
      });
      if (controller.signal.aborted) return;

      if (!res.ok) {
        const errBody = await parseJsonBody<ApiErrorResponse>(res);
        if (controller.signal.aborted) return;
        setLeaderboard((prev) => ({
          ...prev,
          status: prev.tokens.length > 0 ? "ready" : "error",
          error: buildErrorInfo(
            res.status,
            errBody,
            "Unable to refresh live Solana overhang leaderboard."
          ),
        }));
        return;
      }

      const payload = await parseJsonBody<LeaderboardResponse>(res);
      if (controller.signal.aborted) return;

      if (!payload || payload.mode !== "leaderboard" || !Array.isArray(payload.tokens)) {
        setLeaderboard((prev) => ({
          ...prev,
          status: prev.tokens.length > 0 ? "ready" : "error",
          error: {
            status: res.status,
            code: "INVALID_PAYLOAD",
            message:
              "Received an unexpected response format from the live leaderboard endpoint.",
          },
        }));
        return;
      }

      setLeaderboard({
        status: "ready",
        tokens: payload.tokens,
        fetchedAt: payload.provenance?.fetchedAt ?? null,
        cached: Boolean(payload.cached),
        endpointsCalled: payload.provenance?.endpointsCalled ?? [],
        error: null,
      });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setLeaderboard((prev) => ({
        ...prev,
        status: prev.tokens.length > 0 ? "ready" : "error",
        error: {
          status: 0,
          code: "NETWORK_ERROR",
          message:
            "Network request to /api/leaderboard failed. Verify the server is reachable and try again.",
        },
      }));
    } finally {
      if (refreshAbortRef.current === controller) {
        setIsManualRefreshing(false);
      }
    }
  }, []);

  // -------------------------------------------------------------------------
  // Live Token Search Execution (event-driven debounce + Enter-to-search)
  // -------------------------------------------------------------------------

  const executeLiveSearch = useCallback(async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) {
      setSearchState({
        status: "idle",
        query: "",
        matchType: null,
        results: [],
        message: null,
        fetchedAt: null,
        error: null,
      });
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setSearchState((prev) => ({
      ...prev,
      status: "loading",
      query: trimmed,
      error: null,
      message: null,
    }));

    try {
      const res = await fetch(
        `/api/leaderboard?q=${encodeURIComponent(trimmed)}`,
        {
          signal: controller.signal,
          cache: "no-store",
        }
      );
      if (controller.signal.aborted) return;

      if (!res.ok) {
        const errBody = await parseJsonBody<ApiErrorResponse>(res);
        if (controller.signal.aborted) return;
        setSearchState({
          status: "error",
          query: trimmed,
          matchType: null,
          results: [],
          message: null,
          fetchedAt: null,
          error: buildErrorInfo(
            res.status,
            errBody,
            "Unable to query CoinGecko Solana pools right now."
          ),
        });
        return;
      }

      const payload = await parseJsonBody<SearchLeaderboardResponse>(res);
      if (controller.signal.aborted) return;

      if (!payload || payload.mode !== "search" || !Array.isArray(payload.results)) {
        setSearchState({
          status: "error",
          query: trimmed,
          matchType: null,
          results: [],
          message: null,
          fetchedAt: null,
          error: {
            status: res.status,
            code: "INVALID_PAYLOAD",
            message:
              "Received an unexpected response format from live token search.",
          },
        });
        return;
      }

      setSearchState({
        status: "ready",
        query: payload.query || trimmed,
        matchType: payload.matchType,
        results: payload.results,
        message: payload.message ?? null,
        fetchedAt: payload.provenance?.fetchedAt ?? null,
        error: null,
      });
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err)) return;
      setSearchState({
        status: "error",
        query: trimmed,
        matchType: null,
        results: [],
        message: null,
        fetchedAt: null,
        error: {
          status: 0,
          code: "NETWORK_ERROR",
          message:
            "Search request failed due to a network error. Please try again.",
        },
      });
    }
  }, []);

  const handleSearchInputChange = useCallback(
    (nextValue: string) => {
      setSearchInput(nextValue);

      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      searchAbortRef.current?.abort();

      const trimmed = nextValue.trim();
      if (trimmed.length < 2) {
        setSearchState({
          status: "idle",
          query: "",
          matchType: null,
          results: [],
          message: null,
          fetchedAt: null,
          error: null,
        });
        return;
      }

      setSearchState((prev) => ({
        ...prev,
        status: "loading",
        query: trimmed,
        error: null,
      }));

      searchDebounceRef.current = window.setTimeout(() => {
        searchDebounceRef.current = null;
        void executeLiveSearch(trimmed);
      }, SEARCH_DEBOUNCE_MS);
    },
    [executeLiveSearch]
  );

  const handleSearchSubmit = useCallback(
    (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (searchDebounceRef.current !== null) {
        window.clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = null;
      }
      const trimmed = searchInput.trim();
      if (!trimmed) {
        setSearchState({
          status: "idle",
          query: "",
          matchType: null,
          results: [],
          message: null,
          fetchedAt: null,
          error: null,
        });
        return;
      }
      void executeLiveSearch(trimmed);
    },
    [executeLiveSearch, searchInput]
  );

  const handleClearSearch = useCallback(() => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
    searchAbortRef.current?.abort();
    setSearchInput("");
    setSearchState({
      status: "idle",
      query: "",
      matchType: null,
      results: [],
      message: null,
      fetchedAt: null,
      error: null,
    });
    searchInputRef.current?.focus();
  }, []);

  // -------------------------------------------------------------------------
  // Derived Live Summary Metrics, Filtering & Sorting
  // -------------------------------------------------------------------------

  const liveSummary = useMemo(() => {
    const tokens = leaderboard.tokens;
    if (tokens.length === 0) return null;

    let totalOverhangUsd = 0;
    let totalResistanceUsd = 0;
    let sumOverhangSupplyPct = 0;
    let sumResistanceSupplyPct = 0;
    let totalPricedWhales = 0;
    let totalExcluded = 0;

    const regimeCounts: Record<MarketRegimeLabel, number> = {
      "Healthy Accumulation": 0,
      "Retail Exit-Liquidity": 0,
      "Whale Capitulation": 0,
      "Insufficient Data": 0,
    };

    for (const row of tokens) {
      totalOverhangUsd += Number.isFinite(row.profitOverhangUsd)
        ? row.profitOverhangUsd
        : 0;
      totalResistanceUsd += Number.isFinite(row.underwaterResistanceUsd)
        ? row.underwaterResistanceUsd
        : 0;
      sumOverhangSupplyPct += Number.isFinite(row.profitOverhangSupplyPct)
        ? row.profitOverhangSupplyPct
        : 0;
      sumResistanceSupplyPct += Number.isFinite(row.underwaterResistanceSupplyPct)
        ? row.underwaterResistanceSupplyPct
        : 0;
      totalPricedWhales += row.pricedWhaleCount;
      totalExcluded += row.excludedAccountCount;
      regimeCounts[row.regime.classification] =
        (regimeCounts[row.regime.classification] ?? 0) + 1;
    }

    return {
      tokenCount: tokens.length,
      totalOverhangUsd,
      totalResistanceUsd,
      avgOverhangSupplyPct: sumOverhangSupplyPct / tokens.length,
      avgResistanceSupplyPct: sumResistanceSupplyPct / tokens.length,
      totalPricedWhales,
      totalExcluded,
      regimeCounts,
    };
  }, [leaderboard.tokens]);

  const wallScaleMax = useMemo(() => {
    let peak = 0;
    for (const row of leaderboard.tokens) {
      if (Number.isFinite(row.profitOverhangSupplyPct)) {
        peak = Math.max(peak, row.profitOverhangSupplyPct);
      }
      if (Number.isFinite(row.underwaterResistanceSupplyPct)) {
        peak = Math.max(peak, row.underwaterResistanceSupplyPct);
      }
    }
    return Math.max(20, Math.min(100, Math.ceil(peak / 5) * 5));
  }, [leaderboard.tokens]);

  const visibleTokens = useMemo(() => {
    const filtered =
      regimeFilter === "ALL"
        ? leaderboard.tokens
        : leaderboard.tokens.filter(
            (row) => row.regime.classification === regimeFilter
          );

    const sorted = [...filtered].sort((a, b) => {
      if (quickView === "RISKIEST_OVERHANG") {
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
        if (aInsufficient !== bInsufficient) {
          return aInsufficient - bInsufficient;
        }
        const riskDiff =
          computeRiskiestOverhangScore(b) - computeRiskiestOverhangScore(a);
        if (Math.abs(riskDiff) > 1e-6) return riskDiff;
        const ratioCmp = compareNullableNumbers(
          a.overhangToLiquidityRatio,
          b.overhangToLiquidityRatio,
          "desc"
        );
        if (ratioCmp !== 0) return ratioCmp;
        return compareNullableNumbers(
          a.profitOverhangSupplyPct,
          b.profitOverhangSupplyPct,
          "desc"
        );
      }

      if (quickView === "SAFEST_STRUCTURE") {
        return compareSafestStructureRows(a, b);
      }

      // Keep tokens with real priced-whale coverage ranked above Insufficient Data / spoof rows
      if (
        sortColumn === "profitOverhangSupplyPct" ||
        sortColumn === "underwaterResistanceSupplyPct" ||
        sortColumn === "regime"
      ) {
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
        if (aInsufficient !== bInsufficient) {
          return aInsufficient - bInsufficient;
        }
      }

      let cmp = 0;
      switch (sortColumn) {
        case "symbol":
          cmp = a.symbol.localeCompare(b.symbol, "en", { sensitivity: "base" });
          if (cmp === 0) {
            cmp = a.name.localeCompare(b.name, "en", { sensitivity: "base" });
          }
          return sortDirection === "asc" ? cmp : -cmp;

        case "priceUsd":
          return compareNullableNumbers(a.priceUsd, b.priceUsd, sortDirection);

        case "liquidityUsd":
          return compareNullableNumbers(
            a.liquidityUsd,
            b.liquidityUsd,
            sortDirection
          );

        case "volume24hUsd":
          return compareNullableNumbers(
            a.volume24hUsd,
            b.volume24hUsd,
            sortDirection
          );

        case "profitOverhangSupplyPct":
          cmp = compareNullableNumbers(
            a.profitOverhangSupplyPct,
            b.profitOverhangSupplyPct,
            sortDirection
          );
          if (cmp !== 0) return cmp;
          return compareNullableNumbers(
            a.profitOverhangUsd,
            b.profitOverhangUsd,
            sortDirection
          );

        case "underwaterResistanceSupplyPct":
          cmp = compareNullableNumbers(
            a.underwaterResistanceSupplyPct,
            b.underwaterResistanceSupplyPct,
            sortDirection
          );
          if (cmp !== 0) return cmp;
          return compareNullableNumbers(
            a.underwaterResistanceUsd,
            b.underwaterResistanceUsd,
            sortDirection
          );

        case "regime": {
          const rankA = REGIME_ORDER[a.regime.classification] ?? 99;
          const rankB = REGIME_ORDER[b.regime.classification] ?? 99;
          cmp = sortDirection === "asc" ? rankA - rankB : rankB - rankA;
          if (cmp !== 0) return cmp;
          return compareNullableNumbers(
            a.profitOverhangSupplyPct,
            b.profitOverhangSupplyPct,
            "desc"
          );
        }
      }
    });

    return sorted;
  }, [leaderboard.tokens, quickView, regimeFilter, sortColumn, sortDirection]);

  const duplicateLeaderboardSymbols = useMemo(
    () => findDuplicateSymbols(leaderboard.tokens),
    [leaderboard.tokens]
  );

  const duplicateSearchSymbols = useMemo(
    () => findDuplicateSymbols(searchState.results),
    [searchState.results]
  );

  const availableRegimeFilters = useMemo<RegimeFilter[]>(() => {
    const base: RegimeFilter[] = ["ALL", ...CORE_REGIME_FILTERS];
    const hasInsufficient =
      (liveSummary?.regimeCounts["Insufficient Data"] ?? 0) > 0;
    if (hasInsufficient || regimeFilter === "Insufficient Data") {
      base.push("Insufficient Data");
    }
    return base;
  }, [liveSummary, regimeFilter]);

  const handleQuickViewToggle = useCallback((preset: Exclude<QuickViewPreset, "DEFAULT">) => {
    setQuickView((prev) => {
      if (prev === preset) return "DEFAULT";
      setRegimeFilter("ALL");
      return preset;
    });
  }, []);

  const handleSortClick = useCallback(
    (column: SortColumn) => {
      setQuickView("DEFAULT");
      if (sortColumn === column) {
        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSortColumn(column);
        setSortDirection(
          column === "symbol" || column === "regime" ? "asc" : "desc"
        );
      }
    },
    [sortColumn]
  );

  const handleRowNavigate = useCallback(
    (address: string, e: MouseEvent<HTMLTableRowElement>) => {
      // Preserve native anchor/button clicks and text selection
      const target = e.target as HTMLElement | null;
      if (target?.closest("a, button")) return;
      const selection = window.getSelection();
      if (selection && selection.toString().trim().length > 0) return;

      const href = `/token/${address}`;
      if (e.metaKey || e.ctrlKey) {
        window.open(href, "_blank", "noopener,noreferrer");
        return;
      }
      router.push(href);
    },
    [router]
  );

  const handleRowKeyDown = useCallback(
    (address: string, e: KeyboardEvent<HTMLTableRowElement>) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("a, button")) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        router.push(`/token/${address}`);
      }
    },
    [router]
  );

  const trimmedSearch = searchInput.trim();
  const isMintQuery = isLikelySolanaMint(trimmedSearch);
  const isSearchActive = searchState.status !== "idle";
  const activeSortColumn: SortColumn | null =
    quickView === "DEFAULT" ? sortColumn : null;

  return (
    <div className="w-full min-w-0 bg-[#090B0E] text-[#F4F1EA]">
      <div className="mx-auto w-full min-w-0 max-w-[1440px] px-4 py-7 sm:px-6 sm:py-9 lg:px-8 lg:py-11">
        {/* ----------------------------------------------------------------- */}
        {/* 1. EDITORIAL HERO MASTHEAD                                        */}
        {/* ----------------------------------------------------------------- */}
        <section aria-label="CostWall Observatory Masthead">
          {/* Editorial Dateline Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-y border-[#1D232C] py-2.5 text-[11px] font-mono tracking-[0.12em] uppercase text-[#8B95A5]">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full ${
                  leaderboard.status === "ready" && !leaderboard.error
                    ? "bg-[#10B981]"
                    : leaderboard.status === "loading"
                      ? "animate-pulse bg-[#F59E0B]"
                      : "bg-[#EF4444]"
                }`}
              />
              <span>SOLANA WHALE COST-BASIS OBSERVATORY</span>
              <span className="hidden text-[#28313E] sm:inline">|</span>
              <span className="hidden text-[#8B95A5]/80 sm:inline">
                TOP-40 HOLDER OVERHANG &amp; RESISTANCE TERMINAL
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 normal-case tracking-normal">
              {leaderboard.fetchedAt ? (
                <span className="tabular-nums text-[#8B95A5]">
                  Updated {formatTimestampUtc(leaderboard.fetchedAt)}
                </span>
              ) : (
                <span className="text-[#8B95A5]">
                  {leaderboard.status === "loading"
                    ? "Syncing live Solana feed…"
                    : "Live feed unavailable"}
                </span>
              )}
              <span className="text-[#28313E]" aria-hidden="true">
                ·
              </span>
              <CoinGeckoAttribution variant="inline" showExternalIcon />
            </div>
          </div>

          {/* Masthead Headline + Live Search Box */}
          <div className="grid grid-cols-1 gap-8 border-b border-[#1D232C] py-8 lg:grid-cols-12 lg:items-end lg:gap-10 lg:py-10">
            <div className="lg:col-span-7">
              <h1 className="font-serif text-[2rem] font-normal leading-[1.08] tracking-[-0.02em] text-[#F4F1EA] sm:text-[2.6rem] lg:text-[3rem]">
                Where Solana’s top-40 whales{" "}
                <em className="italic text-[#F4F1EA]">actually bought</em>—before
                you become exit liquidity.
              </h1>
              <p className="mt-3 font-mono text-xs tracking-[0.02em] text-[#CBD5E1] sm:text-[13px]">
                Solana Top-40 Holder Cost-Basis, Whale Profit Overhang &amp; Breakeven Resistance Observatory
              </p>
              <p className="mt-2.5 max-w-2xl font-sans text-[15px] leading-relaxed text-[#8B95A5]">
                CostWall maps live Solana whale average entry prices against
                spot—stripping LP vaults, burn addresses, and CEX wallets to
                expose{" "}
                <span className="font-medium text-[#10B981]">
                  in-profit dump overhang
                </span>{" "}
                versus{" "}
                <span className="font-medium text-[#EF4444]">
                  underwater breakeven resistance walls
                </span>
                .
              </p>
            </div>

            {/* Instant Live Search Panel inside Masthead */}
            <div className="lg:col-span-5">
              <div className="border border-[#1D232C] bg-[#10141B] p-4 sm:p-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="observatory-token-search"
                    className="font-mono text-[11px] uppercase tracking-[0.14em] text-[#F4F1EA]"
                  >
                    Inspect Any Solana Token
                  </label>
                  <span className="font-mono text-[10px] tracking-wider text-[#8B95A5]">
                    SYMBOL · NAME · MINT
                  </span>
                </div>

                <form onSubmit={handleSearchSubmit} className="relative flex gap-2">
                  <div className="relative flex-1">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B95A5]"
                    />
                    <input
                      ref={searchInputRef}
                      id="observatory-token-search"
                      type="text"
                      value={searchInput}
                      onChange={(e) => handleSearchInputChange(e.target.value)}
                      placeholder="Search symbol, token name, or base58 mint…"
                      maxLength={100}
                      autoComplete="off"
                      spellCheck={false}
                      className="h-10 w-full border border-[#28313E] bg-[#090B0E] pl-9 pr-9 font-mono text-xs text-[#F4F1EA] placeholder:font-sans placeholder:text-[#8B95A5]/70 focus:border-[#F4F1EA]/60 focus:outline-none"
                    />
                    {searchInput.length > 0 ? (
                      <button
                        type="button"
                        onClick={handleClearSearch}
                        aria-label="Clear token search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <button
                    type="submit"
                    className="h-10 shrink-0 border border-[#F4F1EA]/85 bg-[#F4F1EA] px-4 font-sans text-xs font-semibold tracking-wide text-[#090B0E] transition-colors hover:bg-[#F4F1EA]/90"
                  >
                    Search
                  </button>
                </form>

                {/* Direct Mint Jump Bar when user enters a valid Solana base58 mint */}
                {isMintQuery ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-[#F59E0B]/35 bg-[#F59E0B]/[0.07] px-3 py-2">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#F59E0B]">
                        Solana Mint Detected
                      </span>
                      <span className="font-mono text-xs text-[#F4F1EA]">
                        {shortenAddress(trimmedSearch, 6, 6)}
                      </span>
                    </div>
                    <Link
                      href={`/token/${trimmedSearch}`}
                      className="inline-flex items-center gap-1 font-mono text-xs font-medium text-[#F59E0B] underline decoration-[#F59E0B]/50 underline-offset-4 transition-colors hover:text-[#F4F1EA]"
                    >
                      <span>Open Cost-Basis Wall</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                ) : (
                  <p className="mt-2.5 text-[11px] leading-relaxed text-[#8B95A5]">
                    {trimmedSearch.length === 1 && !isSearchActive
                      ? "Type at least 2 characters or press Enter to search live Solana pools."
                      : "Queries live CoinGecko Solana pools in real time. Paste any base58 mint address to jump straight to its full holder wall."}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Compact Live Market Summary Strip (strictly from live leaderboard payload) */}
          {leaderboard.status === "loading" && leaderboard.tokens.length === 0 ? (
            <SummaryStripSkeleton />
          ) : liveSummary ? (
            <div
              aria-label="Live Observatory Market Summary"
              className="mt-7 grid grid-cols-1 gap-px border border-[#1D232C] bg-[#1D232C] sm:grid-cols-2 lg:grid-cols-4"
            >
              {/* Metric 1: Tracked Tokens */}
              <div className="bg-[#10141B] px-5 py-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Live Tracked Pools
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#F4F1EA]">
                    {liveSummary.tokenCount}
                  </span>
                  <span className="font-sans text-xs text-[#8B95A5]">
                    Solana long-tail tokens
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                  {liveSummary.totalPricedWhales.toLocaleString("en-US")} priced
                  whales · {liveSummary.totalExcluded.toLocaleString("en-US")}{" "}
                  LP/CEX filtered
                </p>
              </div>

              {/* Metric 2: Aggregate Overhang */}
              <div className="bg-[#10141B] px-5 py-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Aggregate In-Profit Overhang
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#10B981]">
                    {formatCompactUsd(liveSummary.totalOverhangUsd)}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                  Avg{" "}
                  <span className="text-[#10B981]">
                    {formatPct(liveSummary.avgOverhangSupplyPct, 1)}
                  </span>{" "}
                  whale supply in profit
                </p>
              </div>

              {/* Metric 3: Aggregate Resistance */}
              <div className="bg-[#10141B] px-5 py-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Aggregate Underwater Wall
                </p>
                <div className="mt-2 flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold tabular-nums text-[#EF4444]">
                    {formatCompactUsd(liveSummary.totalResistanceUsd)}
                  </span>
                </div>
                <p className="mt-1.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                  Avg{" "}
                  <span className="text-[#EF4444]">
                    {formatPct(liveSummary.avgResistanceSupplyPct, 1)}
                  </span>{" "}
                  whale supply underwater
                </p>
              </div>

              {/* Metric 4: Live Regime Split */}
              <div className="bg-[#10141B] px-5 py-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                  Live Regime Split
                </p>

                {/* Proportional Segmented Bar */}
                <div
                  aria-hidden="true"
                  className="mt-3 flex h-1.5 w-full overflow-hidden bg-[#151B24]"
                >
                  {liveSummary.regimeCounts["Healthy Accumulation"] > 0 ? (
                    <div
                      className="h-full bg-[#10B981]"
                      style={{
                        width: `${
                          (liveSummary.regimeCounts["Healthy Accumulation"] /
                            liveSummary.tokenCount) *
                          100
                        }%`,
                      }}
                    />
                  ) : null}
                  {liveSummary.regimeCounts["Retail Exit-Liquidity"] > 0 ? (
                    <div
                      className="h-full bg-[#F59E0B]"
                      style={{
                        width: `${
                          (liveSummary.regimeCounts["Retail Exit-Liquidity"] /
                            liveSummary.tokenCount) *
                          100
                        }%`,
                      }}
                    />
                  ) : null}
                  {liveSummary.regimeCounts["Whale Capitulation"] > 0 ? (
                    <div
                      className="h-full bg-[#EF4444]"
                      style={{
                        width: `${
                          (liveSummary.regimeCounts["Whale Capitulation"] /
                            liveSummary.tokenCount) *
                          100
                        }%`,
                      }}
                    />
                  ) : null}
                  {liveSummary.regimeCounts["Insufficient Data"] > 0 ? (
                    <div
                      className="h-full bg-[#8B95A5]/60"
                      style={{
                        width: `${
                          (liveSummary.regimeCounts["Insufficient Data"] /
                            liveSummary.tokenCount) *
                          100
                        }%`,
                      }}
                    />
                  ) : null}
                </div>

                {/* Clickable Regime Count Breakdown */}
                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
                  <button
                    type="button"
                    onClick={() =>
                      setRegimeFilter((prev) =>
                        prev === "Healthy Accumulation"
                          ? "ALL"
                          : "Healthy Accumulation"
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[#10B981] transition-opacity hover:opacity-80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                    <span>
                      {liveSummary.regimeCounts["Healthy Accumulation"]} Healthy
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setRegimeFilter((prev) =>
                        prev === "Retail Exit-Liquidity"
                          ? "ALL"
                          : "Retail Exit-Liquidity"
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[#F59E0B] transition-opacity hover:opacity-80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                    <span>
                      {liveSummary.regimeCounts["Retail Exit-Liquidity"]} Exit-Liq
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setRegimeFilter((prev) =>
                        prev === "Whale Capitulation"
                          ? "ALL"
                          : "Whale Capitulation"
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[#EF4444] transition-opacity hover:opacity-80"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    <span>
                      {liveSummary.regimeCounts["Whale Capitulation"]} Capit.
                    </span>
                  </button>

                  {liveSummary.regimeCounts["Insufficient Data"] > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRegimeFilter((prev) =>
                          prev === "Insufficient Data"
                            ? "ALL"
                            : "Insufficient Data"
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-[#8B95A5] transition-opacity hover:opacity-80"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-[#8B95A5]" />
                      <span>
                        {liveSummary.regimeCounts["Insufficient Data"]} Insuff.
                      </span>
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </section>

        {/* ----------------------------------------------------------------- */}
        {/* 1B. LIVE SEARCH RESULTS PANEL (active when user searches)         */}
        {/* ----------------------------------------------------------------- */}
        {isSearchActive ? (
          <section
            aria-label="Live Token Search Results"
            className="mt-8 border border-[#28313E] bg-[#10141B]"
          >
            {/* Search Panel Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D232C] bg-[#151B24] px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-serif text-lg font-normal text-[#F4F1EA]">
                  Live Search Results for “{searchState.query || trimmedSearch}”
                </h2>
                {searchState.status === "ready" ? (
                  <span className="border border-[#28313E] bg-[#090B0E] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                    {searchState.results.length}{" "}
                    {searchState.results.length === 1 ? "token" : "tokens"}
                    {searchState.matchType === "mint_address"
                      ? " · Direct Mint"
                      : " · Solana Pools"}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-3">
                {searchState.fetchedAt ? (
                  <span className="hidden font-mono text-[11px] tabular-nums text-[#8B95A5] md:inline">
                    {formatTimestampUtc(searchState.fetchedAt)}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="inline-flex items-center gap-1.5 border border-[#28313E] bg-[#090B0E] px-3 py-1.5 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/50 hover:bg-[#10141B]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Clear · Return to Leaderboard</span>
                </button>
              </div>
            </div>

            {/* Search Panel Body */}
            {searchState.status === "loading" ? (
              <div className="divide-y divide-[#1D232C]">
                <div className="px-5 py-2.5 font-mono text-[11px] text-[#8B95A5]">
                  Querying live CoinGecko Solana pools…
                </div>
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 animate-pulse rounded-sm bg-[#151B24]" />
                      <div className="space-y-1.5">
                        <div className="h-3.5 w-24 animate-pulse rounded-sm bg-[#1D232C]" />
                        <div className="h-2.5 w-36 animate-pulse rounded-sm bg-[#151B24]" />
                      </div>
                    </div>
                    <div className="hidden gap-8 sm:flex">
                      <div className="h-4 w-20 animate-pulse rounded-sm bg-[#1D232C]" />
                      <div className="h-4 w-16 animate-pulse rounded-sm bg-[#151B24]" />
                      <div className="h-4 w-16 animate-pulse rounded-sm bg-[#151B24]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : searchState.status === "error" && searchState.error ? (
              <HonestErrorBanner
                error={searchState.error}
                context="search"
                onRetry={() =>
                  void executeLiveSearch(trimmedSearch || searchState.query)
                }
                isRetrying={false}
              />
            ) : searchState.results.length === 0 ? (
              <div className="px-5 py-8 text-center sm:px-6">
                <p className="font-serif text-lg text-[#F4F1EA]">
                  No live Solana pool matches found
                </p>
                <p className="mx-auto mt-1.5 max-w-lg text-sm text-[#8B95A5]">
                  {searchState.message ??
                    `CoinGecko returned zero Solana pools matching “${searchState.query || trimmedSearch}”. Check the token symbol or paste its exact Solana base58 mint address.`}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {isMintQuery ? (
                    <Link
                      href={`/token/${trimmedSearch}`}
                      className="inline-flex items-center gap-1.5 border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3.5 py-2 font-mono text-xs text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/15"
                    >
                      <span>Try /token/{shortenAddress(trimmedSearch, 6, 4)}</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="border border-[#28313E] bg-[#090B0E] px-3.5 py-2 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40"
                  >
                    Return to Leaderboard
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Desktop Search Results Table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#1D232C] bg-[#0C0F14] font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                        <th className="py-2.5 pl-5 pr-3 font-medium">Token</th>
                        <th className="px-3 py-2.5 font-medium">DEX / Pool</th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Spot Price
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          Liquidity
                        </th>
                        <th className="px-3 py-2.5 text-right font-medium">
                          24h Volume
                        </th>
                        <th className="py-2.5 pl-3 pr-5 text-right font-medium">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D232C]">
                      {searchState.results.map((item) => {
                        const dexLabel = formatDexBadge(item.dexName, item.dexId);
                        return (
                          <tr
                            key={item.address}
                            tabIndex={0}
                            onClick={(e) => handleRowNavigate(item.address, e)}
                            onKeyDown={(e) => handleRowKeyDown(item.address, e)}
                            className="group cursor-pointer bg-[#10141B] transition-colors hover:bg-[#151B24] focus-visible:bg-[#151B24] focus-visible:outline-none"
                          >
                            <td className="py-3.5 pl-5 pr-3">
                              <Link
                                href={`/token/${item.address}`}
                                className="flex items-center gap-3 focus:outline-none"
                              >
                                <TokenAvatar
                                  imageUrl={item.imageUrl}
                                  symbol={item.symbol}
                                  size="sm"
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-sans text-sm font-semibold text-[#F4F1EA] group-hover:underline group-hover:decoration-[#8B95A5] group-hover:underline-offset-4">
                                      {item.symbol}
                                    </span>
                                    <span className="font-mono text-[10px] text-[#8B95A5]">
                                      {shortenAddress(item.address, 4, 4)}
                                    </span>
                                    {item.gtScore !== null ? (
                                      <span
                                        title={`CoinGecko / GeckoTerminal composite GT Score: ${item.gtScore.toFixed(1)} / 100`}
                                        className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${getGtScoreBadgeTone(
                                          item.gtScore
                                        )}`}
                                      >
                                        <span className="opacity-80">GT Score</span>
                                        <strong className="font-semibold">
                                          {Math.round(item.gtScore)}
                                        </strong>
                                      </span>
                                    ) : null}
                                    {item.isIlliquidOrSuspectedSpoof ? (
                                      <span
                                        title={
                                          item.poolWarningDetail ??
                                          "Illiquid or suspected spoofed pool reserve"
                                        }
                                        className={`inline-flex items-center gap-1 rounded-xs border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                                          item.poolWarningLabel ===
                                          "Suspected Spoof Pool"
                                            ? "border-[#EF4444]/45 bg-[#EF4444]/12 text-[#F87171]"
                                            : "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#FBBF24]"
                                        }`}
                                      >
                                        <AlertTriangle className="h-3 w-3 shrink-0" />
                                        <span>
                                          {item.poolWarningLabel ?? "Illiquid Pool"}
                                        </span>
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="max-w-[260px] truncate text-xs text-[#8B95A5]">
                                    {item.name}
                                  </p>
                                  {item.isIlliquidOrSuspectedSpoof &&
                                  item.poolWarningDetail ? (
                                    <p className="mt-0.5 max-w-[320px] truncate font-mono text-[10px] text-[#F59E0B]/90">
                                      {item.poolWarningDetail}
                                    </p>
                                  ) : null}
                                </div>
                              </Link>
                            </td>

                            <td className="px-3 py-3.5">
                              <div className="flex flex-col gap-0.5">
                                {dexLabel ? (
                                  <span className="w-fit border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#F4F1EA]/85">
                                    {dexLabel}
                                  </span>
                                ) : (
                                  <span className="font-mono text-xs text-[#8B95A5]">
                                    —
                                  </span>
                                )}
                                {item.poolName ? (
                                  <span className="max-w-[190px] truncate font-mono text-[11px] text-[#8B95A5]">
                                    {item.poolName}
                                  </span>
                                ) : null}
                              </div>
                            </td>

                            <td className="px-3 py-3.5 text-right font-mono tabular-nums">
                              <div className="text-sm text-[#F4F1EA]">
                                {formatUsdPrice(item.priceUsd)}
                              </div>
                              <div
                                className={`text-[11px] ${getPctToneClass(
                                  item.priceChange24hPct
                                )}`}
                              >
                                {formatSignedPct(item.priceChange24hPct, 2)}
                              </div>
                            </td>

                            <td className="px-3 py-3.5 text-right font-mono text-sm tabular-nums text-[#F4F1EA]">
                              {formatCompactUsd(item.liquidityUsd)}
                            </td>

                            <td className="px-3 py-3.5 text-right font-mono text-sm tabular-nums text-[#F4F1EA]">
                              {formatCompactUsd(item.volume24hUsd)}
                            </td>

                            <td className="py-3.5 pl-3 pr-5 text-right">
                              <Link
                                href={`/token/${item.address}`}
                                className="inline-flex items-center gap-1 border border-[#28313E] bg-[#090B0E] px-2.5 py-1.5 font-mono text-[11px] text-[#F4F1EA] transition-colors group-hover:border-[#F4F1EA]/60 group-hover:bg-[#10141B]"
                              >
                                <span>Inspect Wall</span>
                                <ChevronRight className="h-3.5 w-3.5" />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Search Results Cards */}
                <div className="divide-y divide-[#1D232C] md:hidden">
                  {searchState.results.map((item) => {
                    const dexLabel = formatDexBadge(item.dexName, item.dexId);
                    return (
                      <Link
                        key={item.address}
                        href={`/token/${item.address}`}
                        className="block bg-[#10141B] p-4 transition-colors hover:bg-[#151B24]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <TokenAvatar
                              imageUrl={item.imageUrl}
                              symbol={item.symbol}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-sans text-sm font-semibold text-[#F4F1EA]">
                                  {item.symbol}
                                </span>
                                {duplicateSearchSymbols.has(
                                  item.symbol.trim().toUpperCase()
                                ) ? (
                                  <span
                                    title={`Duplicate ticker — Solana mint: ${item.address}`}
                                    className="rounded-xs border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#FBBF24]"
                                  >
                                    {shortenAddress(item.address, 4, 4)}
                                  </span>
                                ) : null}
                                {dexLabel ? (
                                  <span className="border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#8B95A5]">
                                    {dexLabel}
                                  </span>
                                ) : null}
                                {item.gtScore !== null ? (
                                  <span
                                    title={`CoinGecko / GeckoTerminal composite GT Score: ${item.gtScore.toFixed(1)} / 100`}
                                    className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${getGtScoreBadgeTone(
                                      item.gtScore
                                    )}`}
                                  >
                                    <span className="opacity-80">GT Score</span>
                                    <strong className="font-semibold">
                                      {Math.round(item.gtScore)}
                                    </strong>
                                  </span>
                                ) : null}
                                {item.isIlliquidOrSuspectedSpoof ? (
                                  <span
                                    title={
                                      item.poolWarningDetail ??
                                      "Illiquid or suspected spoofed pool reserve"
                                    }
                                    className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                                      item.poolWarningLabel ===
                                      "Suspected Spoof Pool"
                                        ? "border-[#EF4444]/45 bg-[#EF4444]/12 text-[#F87171]"
                                        : "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#FBBF24]"
                                    }`}
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                    <span>
                                      {item.poolWarningLabel ===
                                      "Suspected Spoof Pool"
                                        ? "Spoof Risk"
                                        : "Illiquid"}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <p className="truncate text-xs text-[#8B95A5]">
                                {item.name} · {shortenAddress(item.address, 4, 4)}
                              </p>
                            </div>
                          </div>

                          <div className="text-right font-mono tabular-nums">
                            <div className="text-sm text-[#F4F1EA]">
                              {formatUsdPrice(item.priceUsd)}
                            </div>
                            <div
                              className={`text-[11px] ${getPctToneClass(
                                item.priceChange24hPct
                              )}`}
                            >
                              {formatSignedPct(item.priceChange24hPct, 2)}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center justify-between border-t border-[#1D232C] pt-2.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                          <span>
                            Liq{" "}
                            <strong className="font-medium text-[#F4F1EA]">
                              {formatCompactUsd(item.liquidityUsd)}
                            </strong>
                          </span>
                          <span>
                            Vol 24h{" "}
                            <strong className="font-medium text-[#F4F1EA]">
                              {formatCompactUsd(item.volume24hUsd)}
                            </strong>
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[#F4F1EA]">
                            Wall <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </>
            )}
          </section>
        ) : null}

        {/* ----------------------------------------------------------------- */}
        {/* 2. INTERACTIVE LONG-TAIL OVERHANG LEADERBOARD                     */}
        {/* ----------------------------------------------------------------- */}
        <section
          aria-label="Long-Tail Overhang Leaderboard"
          className="mt-9 sm:mt-11"
        >
          {/* Section Header + Refresh + Provenance */}
          <div className="flex flex-col gap-4 pb-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="font-serif text-2xl font-normal tracking-[-0.015em] text-[#F4F1EA] sm:text-[1.75rem]">
                  Long-Tail Overhang Leaderboard
                </h2>
                {leaderboard.status === "ready" && leaderboard.tokens.length > 0 ? (
                  <span className="border border-[#1D232C] bg-[#10141B] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                    {visibleTokens.length} / {leaderboard.tokens.length}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 text-sm text-[#8B95A5]">
                Ranked by real top-40 Solana holder cost-basis supply walls.
                Select any token to inspect its full 10-bucket wall &amp; overlay
                your wallet.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {leaderboard.fetchedAt ? (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                  <span>Updated {formatTimestampUtc(leaderboard.fetchedAt)}</span>
                  <span className="text-[#28313E]" aria-hidden="true">
                    ·
                  </span>
                  <CoinGeckoAttribution variant="inline" />
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => void handleRefreshLeaderboard()}
                disabled={isManualRefreshing || leaderboard.status === "loading"}
                className="inline-flex items-center gap-1.5 border border-[#28313E] bg-[#10141B] px-3 py-1.5 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/45 hover:bg-[#151B24] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    isManualRefreshing ? "animate-spin" : ""
                  }`}
                />
                <span>{isManualRefreshing ? "Refreshing…" : "Refresh"}</span>
              </button>
            </div>
          </div>

          {/* Quick View Toggles + Regime Filter Pills + Mobile Sort Controls */}
          <div className="flex flex-col gap-3 border-x border-t border-[#1D232C] bg-[#0D1117] px-4 py-3 sm:px-5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                {/* 1-Click Quick View Toggle Pills */}
                <div
                  role="group"
                  aria-label="Quick leaderboard views"
                  className="flex flex-wrap items-center gap-2"
                >
                  <button
                    type="button"
                    aria-pressed={quickView === "RISKIEST_OVERHANG"}
                    onClick={() => handleQuickViewToggle("RISKIEST_OVERHANG")}
                    title="Rank tokens by heaviest in-profit whale overhang relative to pool liquidity and exit-liquidity pressure"
                    className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs font-medium transition-colors ${
                      quickView === "RISKIEST_OVERHANG"
                        ? "border-[#EF4444]/65 bg-[#EF4444]/15 text-[#F87171]"
                        : "border-[#28313E] bg-[#10141B] text-[#CBD5E1] hover:border-[#EF4444]/45 hover:text-[#F87171]"
                    }`}
                  >
                    <Flame className="h-3.5 w-3.5 shrink-0" />
                    <span>Riskiest Overhang</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={quickView === "SAFEST_STRUCTURE"}
                    onClick={() => handleQuickViewToggle("SAFEST_STRUCTURE")}
                    title="Rank tokens by healthiest HIGH/MEDIUM-confidence accumulation structure, highest GT Score, and lowest overhang pressure (LOW confidence and below-gate tokens are ranked down)"
                    className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs font-medium transition-colors ${
                      quickView === "SAFEST_STRUCTURE"
                        ? "border-[#10B981]/65 bg-[#10B981]/15 text-[#34D399]"
                        : "border-[#28313E] bg-[#10141B] text-[#CBD5E1] hover:border-[#10B981]/45 hover:text-[#34D399]"
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>Safest Structure</span>
                  </button>
                </div>

                <span
                  aria-hidden="true"
                  className="hidden h-4 w-px bg-[#28313E] sm:inline-block"
                />

                {/* Regime Filter Pills */}
                <div
                  role="group"
                  aria-label="Filter leaderboard by market regime"
                  className="flex flex-wrap items-center gap-2"
                >
                  {availableRegimeFilters.map((filter) => {
                    const isActive = regimeFilter === filter;
                    const count =
                      filter === "ALL"
                        ? leaderboard.tokens.length
                        : liveSummary?.regimeCounts[filter] ?? 0;

                    let activeClass =
                      "border-[#F4F1EA]/70 bg-[#F4F1EA] text-[#090B0E]";
                    if (filter === "Healthy Accumulation") {
                      activeClass =
                        "border-[#10B981]/60 bg-[#10B981]/15 text-[#10B981]";
                    } else if (filter === "Retail Exit-Liquidity") {
                      activeClass =
                        "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]";
                    } else if (filter === "Whale Capitulation") {
                      activeClass =
                        "border-[#EF4444]/60 bg-[#EF4444]/15 text-[#EF4444]";
                    } else if (filter === "Insufficient Data") {
                      activeClass =
                        "border-[#8B95A5]/60 bg-[#151B24] text-[#F4F1EA]";
                    }

                    return (
                      <button
                        key={filter}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => setRegimeFilter(filter)}
                        className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs font-medium transition-colors ${
                          isActive
                            ? activeClass
                            : "border-[#1D232C] bg-[#10141B] text-[#8B95A5] hover:border-[#28313E] hover:text-[#F4F1EA]"
                        }`}
                      >
                        <span>{filter === "ALL" ? "All Regimes" : filter}</span>
                        {leaderboard.status === "ready" ? (
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              isActive && filter === "ALL"
                                ? "text-[#090B0E]/75"
                                : "opacity-75"
                            }`}
                          >
                            {count}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Mobile Sort Selector (desktop sorts directly via column headers) */}
              <div className="flex items-center gap-2 lg:hidden">
                <label
                  htmlFor="mobile-leaderboard-sort"
                  className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]"
                >
                  Sort
                </label>
                <select
                  id="mobile-leaderboard-sort"
                  value={sortColumn}
                  onChange={(e) => {
                    const nextCol = e.target.value as SortColumn;
                    setQuickView("DEFAULT");
                    setSortColumn(nextCol);
                    setSortDirection(
                      nextCol === "symbol" || nextCol === "regime"
                        ? "asc"
                        : "desc"
                    );
                  }}
                  className="border border-[#28313E] bg-[#10141B] px-2.5 py-1 font-sans text-xs text-[#F4F1EA] focus:border-[#F4F1EA]/50 focus:outline-none"
                >
                  <option value="profitOverhangSupplyPct">
                    In-Profit Overhang %
                  </option>
                  <option value="underwaterResistanceSupplyPct">
                    Underwater Wall %
                  </option>
                  <option value="liquidityUsd">Liquidity</option>
                  <option value="volume24hUsd">24h Volume</option>
                  <option value="priceUsd">Spot Price</option>
                  <option value="regime">Regime</option>
                  <option value="symbol">Token (A–Z)</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setQuickView("DEFAULT");
                    setSortDirection((prev) =>
                      prev === "asc" ? "desc" : "asc"
                    );
                  }}
                  aria-label={`Sort direction: ${
                    sortDirection === "asc" ? "ascending" : "descending"
                  }`}
                  className="inline-flex h-[28px] w-[28px] items-center justify-center border border-[#28313E] bg-[#10141B] text-[#F4F1EA] hover:border-[#F4F1EA]/40"
                >
                  {sortDirection === "asc" ? (
                    <ArrowUp className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {quickView !== "DEFAULT" ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] pt-2 font-mono text-[11px] text-[#8B95A5]">
                <span>
                  {quickView === "RISKIEST_OVERHANG"
                    ? "Quick view active: ranked by heaviest in-profit whale overhang × overhang-to-liquidity pressure."
                    : "Quick view active: ranked by HIGH/MEDIUM-confidence accumulation structure, GT Score, and low overhang pressure (LOW confidence & below-gate tokens ranked down)."}
                </span>
                <button
                  type="button"
                  onClick={() => setQuickView("DEFAULT")}
                  className="text-[#CBD5E1] underline underline-offset-4 hover:text-[#F4F1EA]"
                >
                  Reset view
                </button>
              </div>
            ) : null}
          </div>

          {/* Non-blocking Refresh Warning if we have live rows but a subsequent refresh failed */}
          {leaderboard.status === "ready" &&
          leaderboard.tokens.length > 0 &&
          leaderboard.error ? (
            <div className="border-x border-t border-[#F59E0B]/40 bg-[#F59E0B]/[0.07] px-4 py-2.5 text-xs text-[#F59E0B] sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Refresh notice ({leaderboard.error.code}):{" "}
                  {leaderboard.error.message} Showing last verified live snapshot.
                </span>
                <button
                  type="button"
                  onClick={() => void handleRefreshLeaderboard()}
                  className="underline underline-offset-4 hover:text-[#F4F1EA]"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : null}

          {/* Main Leaderboard Frame */}
          <div className="border border-[#1D232C] bg-[#10141B]">
            {leaderboard.status === "loading" && leaderboard.tokens.length === 0 ? (
              <LeaderboardSkeleton />
            ) : leaderboard.status === "error" && leaderboard.error ? (
              <HonestErrorBanner
                error={leaderboard.error}
                context="leaderboard"
                onRetry={() => void handleRefreshLeaderboard()}
                isRetrying={isManualRefreshing}
              />
            ) : leaderboard.tokens.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="font-serif text-xl text-[#F4F1EA]">
                  No qualifying Solana pools returned
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#8B95A5]">
                  CoinGecko returned an empty pool set for the current filter.
                  Use the search bar above to inspect any Solana token mint
                  directly, or refresh to check again.
                </p>
                <button
                  type="button"
                  onClick={() => void handleRefreshLeaderboard()}
                  disabled={isManualRefreshing}
                  className="mt-5 inline-flex items-center gap-2 border border-[#28313E] bg-[#090B0E] px-4 py-2 font-sans text-xs font-medium text-[#F4F1EA] hover:border-[#F4F1EA]/40"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      isManualRefreshing ? "animate-spin" : ""
                    }`}
                  />
                  <span>Refresh Live Feed</span>
                </button>
              </div>
            ) : visibleTokens.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="font-serif text-xl text-[#F4F1EA]">
                  No tracked tokens currently classify as “{regimeFilter}”
                </p>
                <p className="mx-auto mt-2 max-w-md text-sm text-[#8B95A5]">
                  Live regime classifications shift continuously with top-40
                  whale positioning and 24h DEX order flow.
                </p>
                <button
                  type="button"
                  onClick={() => setRegimeFilter("ALL")}
                  className="mt-5 border border-[#28313E] bg-[#090B0E] px-4 py-2 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/50"
                >
                  Show All {leaderboard.tokens.length} Tracked Tokens
                </button>
              </div>
            ) : (
              <>
                {/* DESKTOP PRECISION HAIRLINE TABLE (lg+) */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#1D232C] bg-[#0C0F14] font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "symbol"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="py-3 pl-5 pr-3 font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => handleSortClick("symbol")}
                            className="inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#F4F1EA]"
                          >
                            <span>Token</span>
                            <SortIcon
                              column="symbol"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "priceUsd"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-3 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => handleSortClick("priceUsd")}
                            className="ml-auto inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#F4F1EA]"
                          >
                            <span>Spot Price</span>
                            <SortIcon
                              column="priceUsd"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "liquidityUsd"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-3 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => handleSortClick("liquidityUsd")}
                            className="ml-auto inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#F4F1EA]"
                          >
                            <span>Liquidity</span>
                            <SortIcon
                              column="liquidityUsd"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "volume24hUsd"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-3 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => handleSortClick("volume24hUsd")}
                            className="ml-auto inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#F4F1EA]"
                          >
                            <span>24h Volume</span>
                            <SortIcon
                              column="volume24hUsd"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "profitOverhangSupplyPct"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-3 font-medium"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSortClick("profitOverhangSupplyPct")
                            }
                            className="inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#10B981]"
                          >
                            <span>In-Profit Overhang %</span>
                            <SortIcon
                              column="profitOverhangSupplyPct"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "underwaterResistanceSupplyPct"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="px-3 py-3 font-medium"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              handleSortClick("underwaterResistanceSupplyPct")
                            }
                            className="inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#EF4444]"
                          >
                            <span>Underwater Wall %</span>
                            <SortIcon
                              column="underwaterResistanceSupplyPct"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>

                        <th
                          scope="col"
                          aria-sort={
                            sortColumn === "regime"
                              ? sortDirection === "asc"
                                ? "ascending"
                                : "descending"
                              : "none"
                          }
                          className="py-3 pl-3 pr-5 text-right font-medium"
                        >
                          <button
                            type="button"
                            onClick={() => handleSortClick("regime")}
                            className="ml-auto inline-flex items-center gap-1.5 uppercase tracking-[0.08em] transition-colors hover:text-[#F4F1EA]"
                          >
                            <span>Regime</span>
                            <SortIcon
                              column="regime"
                              activeColumn={activeSortColumn}
                              direction={sortDirection}
                            />
                          </button>
                        </th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[#1D232C]">
                      {visibleTokens.map((row) => {
                        const dexLabel = formatDexBadge(row.dexName, row.dexId);
                        const isDuplicateTicker =
                          duplicateLeaderboardSymbols.has(
                            row.symbol.trim().toUpperCase()
                          );
                        const overhangBarWidth = computeBarWidthPct(
                          row.profitOverhangSupplyPct,
                          wallScaleMax
                        );
                        const resistanceBarWidth = computeBarWidthPct(
                          row.underwaterResistanceSupplyPct,
                          wallScaleMax
                        );

                        return (
                          <tr
                            key={row.address}
                            tabIndex={0}
                            onClick={(e) => handleRowNavigate(row.address, e)}
                            onKeyDown={(e) => handleRowKeyDown(row.address, e)}
                            className="group cursor-pointer bg-[#10141B] transition-colors hover:bg-[#151B24] focus-visible:bg-[#151B24] focus-visible:outline-none"
                          >
                            {/* 1. Token */}
                            <td className="py-4 pl-5 pr-3">
                              <Link
                                href={`/token/${row.address}`}
                                className="flex items-center gap-3 focus:outline-none"
                              >
                                <TokenAvatar
                                  imageUrl={row.imageUrl}
                                  symbol={row.symbol}
                                />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-sans text-sm font-semibold text-[#F4F1EA] group-hover:underline group-hover:decoration-[#8B95A5] group-hover:underline-offset-4">
                                      {row.symbol}
                                    </span>
                                    {isDuplicateTicker ? (
                                      <span
                                        title={`Duplicate ticker — Solana mint: ${row.address}`}
                                        className="rounded-xs border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#FBBF24]"
                                      >
                                        {shortenAddress(row.address, 4, 4)}
                                      </span>
                                    ) : null}
                                    {dexLabel ? (
                                      <span className="border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                                        {dexLabel}
                                      </span>
                                    ) : null}
                                    {row.gtScore !== null ? (
                                      <span
                                        title={`CoinGecko / GeckoTerminal composite GT Score: ${row.gtScore.toFixed(1)} / 100`}
                                        className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${getGtScoreBadgeTone(
                                          row.gtScore
                                        )}`}
                                      >
                                        <span className="opacity-80">GT Score</span>
                                        <strong className="font-semibold">
                                          {Math.round(row.gtScore)}
                                        </strong>
                                      </span>
                                    ) : null}
                                    {row.isIlliquidOrSuspectedSpoof ? (
                                      <span
                                        title={
                                          row.poolWarningDetail ??
                                          "Illiquid or suspected spoofed pool reserve"
                                        }
                                        className="inline-flex items-center gap-1 border border-[#F59E0B]/45 bg-[#F59E0B]/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#FBBF24]"
                                      >
                                        <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                        <span>
                                          {row.poolWarningLabel ===
                                          "Suspected Spoof Pool"
                                            ? "Spoof Risk"
                                            : "Illiquid"}
                                        </span>
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#8B95A5]">
                                    <span className="max-w-[145px] truncate">
                                      {row.name}
                                    </span>
                                    <span
                                      className="text-[#28313E]"
                                      aria-hidden="true"
                                    >
                                      ·
                                    </span>
                                    <span className="font-mono text-[10px] text-[#8B95A5]/80">
                                      {shortenAddress(row.address, 4, 4)}
                                    </span>
                                  </div>
                                </div>
                              </Link>
                            </td>

                            {/* 2. Spot Price + 24h % */}
                            <td className="px-3 py-4 text-right font-mono tabular-nums">
                              <div className="text-sm font-medium text-[#F4F1EA]">
                                {formatUsdPrice(row.priceUsd)}
                              </div>
                              <div
                                className={`mt-0.5 text-[11px] ${getPctToneClass(
                                  row.priceChange24hPct
                                )}`}
                              >
                                {formatSignedPct(row.priceChange24hPct, 2)}
                              </div>
                            </td>

                            {/* 3. Liquidity + Locked % */}
                            <td className="px-3 py-4 text-right font-mono tabular-nums">
                              <div className="text-sm text-[#F4F1EA]">
                                {formatCompactUsd(row.liquidityUsd)}
                              </div>
                              {row.lockedLiquidityPercentage !== null ? (
                                <div className="mt-0.5 inline-flex items-center justify-end gap-1 text-[11px] text-[#8B95A5]">
                                  <Lock className="h-2.5 w-2.5 text-[#8B95A5]/80" />
                                  <span>
                                    {formatPct(
                                      row.lockedLiquidityPercentage,
                                      1
                                    )}{" "}
                                    locked
                                  </span>
                                </div>
                              ) : row.isIlliquidOrSuspectedSpoof ? (
                                <div className="mt-0.5 text-[11px] text-[#F59E0B]">
                                  OH/Liq N/A · spoof
                                </div>
                              ) : row.overhangToLiquidityRatio !== null ? (
                                <div className="mt-0.5 text-[11px] text-[#8B95A5]">
                                  {row.overhangToLiquidityRatio.toFixed(2)}×
                                  OH/Liq
                                </div>
                              ) : (
                                <div className="mt-0.5 text-[11px] text-[#8B95A5]/60">
                                  —
                                </div>
                              )}
                            </td>

                            {/* 4. 24h Volume + Net Buy/Sell */}
                            <td className="px-3 py-4 text-right font-mono tabular-nums">
                              <div className="text-sm text-[#F4F1EA]">
                                {formatCompactUsd(row.volume24hUsd)}
                              </div>
                              {row.netBuyVolume24hUsd !== null ? (
                                <div
                                  className={`mt-0.5 text-[11px] ${getPctToneClass(
                                    row.netBuyVolume24hUsd
                                  )}`}
                                >
                                  Net {formatSignedUsd(row.netBuyVolume24hUsd)}
                                </div>
                              ) : (
                                <div className="mt-0.5 text-[11px] text-[#8B95A5]/60">
                                  —
                                </div>
                              )}
                            </td>

                            {/* 5. In-Profit Overhang % (Emerald bar + supply % + USD overhang) */}
                            <td className="px-3 py-4">
                              <div className="w-[155px] font-mono tabular-nums">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-sm font-semibold text-[#10B981]">
                                    {formatPct(row.profitOverhangSupplyPct, 1)}
                                  </span>
                                  <span className="text-[11px] text-[#8B95A5]">
                                    {formatCompactUsd(row.profitOverhangUsd)}
                                  </span>
                                </div>
                                <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#18202B]">
                                  <div
                                    className="h-full bg-[#10B981] transition-all duration-300"
                                    style={{ width: `${overhangBarWidth}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* 6. Underwater Wall % (Coral bar + supply % + USD resistance) */}
                            <td className="px-3 py-4">
                              <div className="w-[155px] font-mono tabular-nums">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-sm font-semibold text-[#EF4444]">
                                    {formatPct(
                                      row.underwaterResistanceSupplyPct,
                                      1
                                    )}
                                  </span>
                                  <span className="text-[11px] text-[#8B95A5]">
                                    {formatCompactUsd(
                                      row.underwaterResistanceUsd
                                    )}
                                  </span>
                                </div>
                                <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#18202B]">
                                  <div
                                    className="h-full bg-[#EF4444] transition-all duration-300"
                                    style={{ width: `${resistanceBarWidth}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* 7. Regime Badge + Coverage */}
                            <td className="py-4 pl-3 pr-5 text-right">
                              <div className="inline-flex items-center gap-2.5">
                                <div className="flex flex-col items-end gap-1">
                                  <RegimeBadge
                                    classification={row.regime.classification}
                                  />
                                  <span className="font-mono text-[10px] tabular-nums text-[#8B95A5]">
                                    {row.pricedWhaleCount} whales ·{" "}
                                    {formatPct(row.costBasisCoveragePct, 0)} cov
                                  </span>
                                </div>
                                <ChevronRight
                                  aria-hidden="true"
                                  className="h-4 w-4 text-[#8B95A5]/50 transition-transform group-hover:translate-x-0.5 group-hover:text-[#F4F1EA]"
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* MOBILE / TABLET RESPONSIVE EDITORIAL CARDS (< lg) */}
                <div className="divide-y divide-[#1D232C] lg:hidden">
                  {visibleTokens.map((row) => {
                    const dexLabel = formatDexBadge(row.dexName, row.dexId);
                    const isDuplicateTicker = duplicateLeaderboardSymbols.has(
                      row.symbol.trim().toUpperCase()
                    );
                    const overhangBarWidth = computeBarWidthPct(
                      row.profitOverhangSupplyPct,
                      wallScaleMax
                    );
                    const resistanceBarWidth = computeBarWidthPct(
                      row.underwaterResistanceSupplyPct,
                      wallScaleMax
                    );

                    return (
                      <Link
                        key={row.address}
                        href={`/token/${row.address}`}
                        className="block bg-[#10141B] p-4 transition-colors hover:bg-[#151B24] sm:p-5"
                      >
                        {/* Top Row: Token Identity + Regime Badge */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <TokenAvatar
                              imageUrl={row.imageUrl}
                              symbol={row.symbol}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-sans text-sm font-semibold text-[#F4F1EA]">
                                  {row.symbol}
                                </span>
                                {isDuplicateTicker ? (
                                  <span
                                    title={`Duplicate ticker — Solana mint: ${row.address}`}
                                    className="rounded-xs border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#FBBF24]"
                                  >
                                    {shortenAddress(row.address, 4, 4)}
                                  </span>
                                ) : null}
                                {dexLabel ? (
                                  <span className="border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#8B95A5]">
                                    {dexLabel}
                                  </span>
                                ) : null}
                                {row.gtScore !== null ? (
                                  <span
                                    title={`CoinGecko / GeckoTerminal composite GT Score: ${row.gtScore.toFixed(1)} / 100`}
                                    className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${getGtScoreBadgeTone(
                                      row.gtScore
                                    )}`}
                                  >
                                    <span className="opacity-80">GT Score</span>
                                    <strong className="font-semibold">
                                      {Math.round(row.gtScore)}
                                    </strong>
                                  </span>
                                ) : null}
                                {row.isIlliquidOrSuspectedSpoof ? (
                                  <span
                                    title={
                                      row.poolWarningDetail ??
                                      "Illiquid or suspected spoofed pool reserve"
                                    }
                                    className="inline-flex items-center gap-1 border border-[#F59E0B]/45 bg-[#F59E0B]/12 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#FBBF24]"
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                    <span>
                                      {row.poolWarningLabel ===
                                      "Suspected Spoof Pool"
                                        ? "Spoof Risk"
                                        : "Illiquid"}
                                    </span>
                                  </span>
                                ) : null}
                              </div>
                              <p className="truncate text-xs text-[#8B95A5]">
                                {row.name} · {shortenAddress(row.address, 4, 4)}
                              </p>
                            </div>
                          </div>

                          <RegimeBadge
                            classification={row.regime.classification}
                            compact
                          />
                        </div>

                        {/* Middle Row: Spot Price / Liquidity / 24h Volume */}
                        <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#1D232C] py-3 font-mono tabular-nums">
                          <div>
                            <div className="font-sans text-[10px] uppercase tracking-wider text-[#8B95A5]">
                              Spot
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-[#F4F1EA] sm:text-sm">
                              {formatUsdPrice(row.priceUsd)}
                            </div>
                            <div
                              className={`text-[10px] ${getPctToneClass(
                                row.priceChange24hPct
                              )}`}
                            >
                              {formatSignedPct(row.priceChange24hPct, 2)}
                            </div>
                          </div>

                          <div>
                            <div className="font-sans text-[10px] uppercase tracking-wider text-[#8B95A5]">
                              Liquidity
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-[#F4F1EA] sm:text-sm">
                              {formatCompactUsd(row.liquidityUsd)}
                            </div>
                            <div className="text-[10px] text-[#8B95A5]">
                              {row.lockedLiquidityPercentage !== null
                                ? `${formatPct(
                                    row.lockedLiquidityPercentage,
                                    1
                                  )} locked`
                                : "—"}
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="font-sans text-[10px] uppercase tracking-wider text-[#8B95A5]">
                              24h Vol
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-[#F4F1EA] sm:text-sm">
                              {formatCompactUsd(row.volume24hUsd)}
                            </div>
                            <div
                              className={`text-[10px] ${getPctToneClass(
                                row.netBuyVolume24hUsd
                              )}`}
                            >
                              {row.netBuyVolume24hUsd !== null
                                ? `Net ${formatSignedUsd(
                                    row.netBuyVolume24hUsd
                                  )}`
                                : "—"}
                            </div>
                          </div>
                        </div>

                        {/* Bottom Row: Dual Overhang vs. Resistance Wall Bars */}
                        <div className="mt-3.5 grid grid-cols-2 gap-4 font-mono tabular-nums">
                          <div>
                            <div className="flex items-baseline justify-between gap-1 text-[11px]">
                              <span className="font-sans text-[10px] uppercase tracking-wider text-[#8B95A5]">
                                Overhang
                              </span>
                              <span className="font-semibold text-[#10B981]">
                                {formatPct(row.profitOverhangSupplyPct, 1)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#18202B]">
                              <div
                                className="h-full bg-[#10B981]"
                                style={{ width: `${overhangBarWidth}%` }}
                              />
                            </div>
                            <div className="mt-1 text-[10px] text-[#8B95A5]">
                              {formatCompactUsd(row.profitOverhangUsd)}
                            </div>
                          </div>

                          <div>
                            <div className="flex items-baseline justify-between gap-1 text-[11px]">
                              <span className="font-sans text-[10px] uppercase tracking-wider text-[#8B95A5]">
                                Underwater
                              </span>
                              <span className="font-semibold text-[#EF4444]">
                                {formatPct(
                                  row.underwaterResistanceSupplyPct,
                                  1
                                )}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#18202B]">
                              <div
                                className="h-full bg-[#EF4444]"
                                style={{ width: `${resistanceBarWidth}%` }}
                              />
                            </div>
                            <div className="mt-1 text-[10px] text-[#8B95A5]">
                              {formatCompactUsd(row.underwaterResistanceUsd)}
                            </div>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>

                {/* Scale Legend & Coverage Footnote */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] bg-[#0C0F14] px-4 py-2.5 font-mono text-[11px] text-[#8B95A5] sm:px-5">
                  <span>
                    Wall bars share a uniform 0%–{wallScaleMax}% supply scale
                    across overhang &amp; resistance columns.
                  </span>
                  <span className="tabular-nums">
                    Click any row to open full Cost-Basis Wall &amp; Wallet
                    Overlay →
                  </span>
                </div>
              </>
            )}
          </div>
        </section>

        {/* ----------------------------------------------------------------- */}
        {/* 3. METHODOLOGY & HEURISTIC DISCLAIMER NOTE                        */}
        {/* ----------------------------------------------------------------- */}
        <section
          aria-label="Methodology and Heuristic Disclaimer"
          className="mt-8 border border-[#1D232C] bg-[#10141B]"
        >
          <div className="grid grid-cols-1 gap-px bg-[#1D232C] md:grid-cols-3">
            <div className="bg-[#10141B] p-4 sm:p-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F1EA]">
                01 · Non-Whale Entity Hygiene
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#8B95A5]">
                Known Solana AMM liquidity pools, burn addresses, program
                vaults, and centralized exchange wallets are stripped before
                whale cost-basis supply walls are computed.
              </p>
            </div>

            <div className="bg-[#10141B] p-4 sm:p-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#10B981]">
                02 · Overhang vs. Resistance Walls
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#8B95A5]">
                Priced top-40 holders whose average entry sits below spot form{" "}
                <span className="text-[#10B981]">In-Profit Overhang</span>{" "}
                (supply primed to take profit); holders bought above spot form{" "}
                <span className="text-[#EF4444]">Underwater Resistance</span>{" "}
                (supply primed to sell at breakeven).
              </p>
            </div>

            <div className="bg-[#10141B] p-4 sm:p-5">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F59E0B]">
                03 · Transparent Regime Classification
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#8B95A5]">
                Regimes combine all 5 live onchain signals—top-trader exits,
                30d holder trajectory, 24h net DEX buy/sell volume, locked
                liquidity, and whale cost-basis overhang—strictly gated by
                minimum whale pricing coverage and pool liquidity integrity.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#1D232C] bg-[#0C0F14] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-start gap-2.5 text-xs leading-relaxed text-[#8B95A5]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B95A5]" />
              <p>{COSTWALL_HEURISTIC_DISCLAIMER}</p>
            </div>

            <CoinGeckoAttribution
              variant="inline"
              showExternalIcon
              className="shrink-0"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
