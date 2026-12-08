"use client";

import { useId, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Lock,
  TrendingDown,
  TrendingUp,
  Unlock,
} from "lucide-react";
import type {
  PoolTransactionWindow,
  TokenObservatoryResponse,
  TokenTraderRecord,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatTokenAmount,
  formatUsdPrice,
  parseQuoteSymbolFromPoolName,
  shortenAddress,
} from "@/lib/format";
import {
  formatSpoofSafeCompactUsd,
  formatSpoofSafeSignedUsd,
  formatSpoofSafeUsdPrice,
  shouldSuppressSpoofUsd,
} from "@/lib/spoof-suppression";

export interface SmartMoneyPanelProps {
  tokenSymbol: string;
  holdersChart: TokenObservatoryResponse["holdersChart"];
  topTraders: TokenObservatoryResponse["topTraders"];
  topPool: TokenObservatoryResponse["topPool"];
  poolIntegrity?: TokenObservatoryResponse["poolIntegrity"];
  onInspectWallet?: (address: string) => void;
}

type TraderSortKey =
  | "realizedPnl"
  | "unrealizedPnl"
  | "totalBuyUsd"
  | "totalSellUsd"
  | "exitRatio"
  | "tokenBalance";

type SortDirection = "asc" | "desc";

type TraderBehaviorFilter = "ALL" | "PROFITABLE_EXIT" | "LOSS_EXIT" | "ACCUMULATING";

type TraderBehaviorTag = "PROFITABLE_EXIT" | "LOSS_EXIT" | "ACCUMULATING" | "PARTIAL";

interface EnrichedTrader {
  trader: TokenTraderRecord;
  exitRatio: number;
  behavior: TraderBehaviorTag;
}

interface HolderChartDatum {
  timestamp: string;
  timestampMs: number;
  holders: number;
  axisLabel: string;
  tooltipDate: string;
}

const DEFAULT_VISIBLE_TRADERS = 15;

const UTC_SHORT_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const UTC_TOOLTIP_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

function formatUtcAxisDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return "";
  return UTC_SHORT_DATE.format(date);
}

function formatUtcTooltipDate(timestampMs: number): string {
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return "—";
  return `${UTC_TOOLTIP_DATE.format(date)} UTC`;
}

function formatCompactInteger(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(2)}K`;
  return `${sign}${Math.round(abs).toLocaleString("en-US")}`;
}

function formatSignedInteger(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  if (rounded === 0) return "0";
  const sign = rounded > 0 ? "+" : "-";
  return `${sign}${Math.abs(rounded).toLocaleString("en-US")}`;
}

function formatDexLabel(dexId: string | null): string | null {
  if (!dexId) return null;
  return dexId
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function classifyTrader(trader: TokenTraderRecord): EnrichedTrader {
  const boughtTokens = Number.isFinite(trader.totalBuyTokenAmount)
    ? Math.max(0, trader.totalBuyTokenAmount)
    : 0;
  const soldTokens = Number.isFinite(trader.totalSellTokenAmount)
    ? Math.max(0, trader.totalSellTokenAmount)
    : 0;
  const boughtUsd = Number.isFinite(trader.totalBuyUsd)
    ? Math.max(0, trader.totalBuyUsd)
    : 0;
  const soldUsd = Number.isFinite(trader.totalSellUsd)
    ? Math.max(0, trader.totalSellUsd)
    : 0;

  let exitRatio = 0;
  if (boughtTokens > 0) {
    exitRatio = Math.min(1, Math.max(0, soldTokens / boughtTokens));
  } else if (boughtUsd > 0) {
    exitRatio = Math.min(1, Math.max(0, soldUsd / boughtUsd));
  } else {
    exitRatio = soldTokens > 0 || soldUsd > 0 ? 1 : 0;
  }

  const realized =
    trader.realizedPnlUsd !== null && Number.isFinite(trader.realizedPnlUsd)
      ? trader.realizedPnlUsd
      : null;
  const remainingBalance =
    trader.tokenBalance !== null && Number.isFinite(trader.tokenBalance)
      ? trader.tokenBalance
      : null;

  let behavior: TraderBehaviorTag = "PARTIAL";
  if (exitRatio >= 0.65 && (realized !== null ? realized > 0 : soldUsd > boughtUsd)) {
    behavior = "PROFITABLE_EXIT";
  } else if (
    exitRatio >= 0.45 &&
    (realized !== null ? realized < 0 : boughtUsd > 0 && soldUsd < boughtUsd * 0.9)
  ) {
    behavior = "LOSS_EXIT";
  } else if (exitRatio <= 0.35 && (remainingBalance === null || remainingBalance > 0)) {
    behavior = "ACCUMULATING";
  }

  return { trader, exitRatio, behavior };
}

function getSortValue(item: EnrichedTrader, key: TraderSortKey): number | null {
  const { trader, exitRatio } = item;
  switch (key) {
    case "realizedPnl":
      return trader.realizedPnlUsd !== null && Number.isFinite(trader.realizedPnlUsd)
        ? trader.realizedPnlUsd
        : null;
    case "unrealizedPnl":
      return trader.unrealizedPnlUsd !== null && Number.isFinite(trader.unrealizedPnlUsd)
        ? trader.unrealizedPnlUsd
        : null;
    case "totalBuyUsd":
      return Number.isFinite(trader.totalBuyUsd) ? trader.totalBuyUsd : null;
    case "totalSellUsd":
      return Number.isFinite(trader.totalSellUsd) ? trader.totalSellUsd : null;
    case "exitRatio":
      return Number.isFinite(exitRatio) ? exitRatio : null;
    case "tokenBalance":
      return trader.tokenBalance !== null && Number.isFinite(trader.tokenBalance)
        ? trader.tokenBalance
        : null;
  }
}

function pnlTextClass(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) {
    return "text-[#8B95A5]";
  }
  return value > 0 ? "text-[#10B981]" : "text-[#EF4444]";
}

interface HolderTooltipViewProps {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
  startHolders: number | null;
  strokeColor: string;
}

function isHolderChartDatum(value: unknown): value is HolderChartDatum {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.holders === "number" &&
    typeof record.tooltipDate === "string" &&
    typeof record.timestampMs === "number"
  );
}

function HolderTooltipView({
  active,
  payload,
  startHolders,
  strokeColor,
}: HolderTooltipViewProps) {
  if (!active || !payload || payload.length === 0) return null;
  const rawDatum = payload[0]?.payload;
  if (!isHolderChartDatum(rawDatum)) return null;
  const datum = rawDatum;

  const deltaFromStart =
    startHolders !== null && Number.isFinite(startHolders)
      ? datum.holders - startHolders
      : null;
  const pctFromStart =
    startHolders !== null && startHolders > 0 && deltaFromStart !== null
      ? (deltaFromStart / startHolders) * 100
      : null;

  return (
    <div className="border border-[#28313E] bg-[#090B0E]/95 px-3.5 py-2.5 shadow-xl backdrop-blur-sm">
      <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-[#8B95A5]">
        {datum.tooltipDate}
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className="inline-block h-2 w-2 rounded-full"
          style={{ backgroundColor: strokeColor }}
        />
        <span className="font-mono text-base font-medium tabular-nums text-[#F4F1EA]">
          {Math.round(datum.holders).toLocaleString("en-US")}
        </span>
        <span className="font-sans text-[11px] text-[#8B95A5]">holders</span>
      </div>
      {deltaFromStart !== null && (
        <div className="mt-1 font-mono text-[11px] tabular-nums text-[#8B95A5]">
          vs. start:{" "}
          <span
            className={
              deltaFromStart > 0
                ? "text-[#10B981]"
                : deltaFromStart < 0
                ? "text-[#EF4444]"
                : "text-[#F4F1EA]"
            }
          >
            {formatSignedInteger(deltaFromStart)}
            {pctFromStart !== null ? ` (${formatSignedPct(pctFromStart, 1)})` : ""}
          </span>
        </div>
      )}
    </div>
  );
}

interface SortHeaderButtonProps {
  label: string;
  sortKey: TraderSortKey;
  activeKey: TraderSortKey;
  direction: SortDirection;
  align?: "left" | "right";
  onSort: (key: TraderSortKey) => void;
}

function SortHeaderButton({
  label,
  sortKey,
  activeKey,
  direction,
  align = "right",
  onSort,
}: SortHeaderButtonProps) {
  const isActive = activeKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={`inline-flex items-center gap-1 font-sans text-[11px] font-medium uppercase tracking-[0.08em] transition-colors ${
        align === "right" ? "justify-end" : "justify-start"
      } ${isActive ? "text-[#F4F1EA]" : "text-[#8B95A5] hover:text-[#F4F1EA]"}`}
    >
      <span>{label}</span>
      {isActive ? (
        direction === "desc" ? (
          <ArrowDown className="h-3 w-3 text-[#F59E0B]" />
        ) : (
          <ArrowUp className="h-3 w-3 text-[#F59E0B]" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-50" />
      )}
    </button>
  );
}

function behaviorBadgeProps(behavior: TraderBehaviorTag): {
  label: string;
  className: string;
} {
  switch (behavior) {
    case "PROFITABLE_EXIT":
      return {
        label: "Prof. Exit",
        className: "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]",
      };
    case "LOSS_EXIT":
      return {
        label: "Loss Exit",
        className: "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#EF4444]",
      };
    case "ACCUMULATING":
      return {
        label: "Holding",
        className: "border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]",
      };
    case "PARTIAL":
      return {
        label: "Partial",
        className: "border-[#28313E] bg-[#151B24] text-[#8B95A5]",
      };
  }
}

export function SmartMoneyPanel({
  tokenSymbol,
  holdersChart,
  topTraders,
  topPool,
  poolIntegrity,
  onInspectWallet,
}: SmartMoneyPanelProps) {
  const rawGradientId = useId();
  const gradientId = `holderArea-${rawGradientId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const [sortKey, setSortKey] = useState<TraderSortKey>("realizedPnl");
  const [sortDir, setSortDir] = useState<SortDirection>("desc");
  const [behaviorFilter, setBehaviorFilter] = useState<TraderBehaviorFilter>("ALL");
  const [showAllTraders, setShowAllTraders] = useState(false);

  const trajectory = holdersChart.trajectory;
  const metrics = topTraders.metrics;
  const suppressUsd = shouldSuppressSpoofUsd(poolIntegrity);
  const isSuspectedSpoof = Boolean(poolIntegrity?.isSuspectedSpoof);

  // Prepare sorted holder trajectory chart data
  const chartData = useMemo<HolderChartDatum[]>(() => {
    return [...holdersChart.points]
      .filter((p) => Number.isFinite(p.timestampMs) && Number.isFinite(p.holders))
      .sort((a, b) => a.timestampMs - b.timestampMs)
      .map((p) => ({
        timestamp: p.timestamp,
        timestampMs: p.timestampMs,
        holders: p.holders,
        axisLabel: formatUtcAxisDate(p.timestampMs),
        tooltipDate: formatUtcTooltipDate(p.timestampMs),
      }));
  }, [holdersChart.points]);

  const yDomain = useMemo<[number, number]>(() => {
    if (chartData.length === 0) return [0, 100];
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const d of chartData) {
      if (d.holders < min) min = d.holders;
      if (d.holders > max) max = d.holders;
    }
    if (min === max) {
      const pad = Math.max(1, Math.round(min * 0.05));
      return [Math.max(0, min - pad), max + pad];
    }
    const span = max - min;
    const pad = Math.max(1, Math.round(span * 0.14));
    return [Math.max(0, Math.floor(min - pad)), Math.ceil(max + pad)];
  }, [chartData]);

  // Trajectory color strictly tied to real 30d % change
  const trajectoryStroke =
    trajectory.holderChangePct === null
      ? "#F4F1EA"
      : trajectory.holderChangePct >= 0
      ? "#10B981"
      : "#EF4444";

  const trajectoryDateSpan =
    chartData.length >= 2
      ? `${chartData[0].axisLabel} – ${chartData[chartData.length - 1].axisLabel} UTC`
      : chartData.length === 1
      ? `${chartData[0].axisLabel} UTC`
      : null;

  // Enrich, filter, and sort top traders
  const enrichedTraders = useMemo<EnrichedTrader[]>(
    () => topTraders.traders.map(classifyTrader),
    [topTraders.traders]
  );

  const behaviorCounts = useMemo(() => {
    let profitableExit = 0;
    let lossExit = 0;
    let accumulating = 0;
    for (const item of enrichedTraders) {
      if (item.behavior === "PROFITABLE_EXIT") profitableExit += 1;
      else if (item.behavior === "LOSS_EXIT") lossExit += 1;
      else if (item.behavior === "ACCUMULATING") accumulating += 1;
    }
    return {
      all: enrichedTraders.length,
      profitableExit,
      lossExit,
      accumulating,
    };
  }, [enrichedTraders]);

  const sortedTraders = useMemo(() => {
    const filtered =
      behaviorFilter === "ALL"
        ? enrichedTraders
        : enrichedTraders.filter((item) => item.behavior === behaviorFilter);

    return [...filtered].sort((a, b) => {
      const av = getSortValue(a, sortKey);
      const bv = getSortValue(b, sortKey);
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      const diff = av - bv;
      return sortDir === "desc" ? -diff : diff;
    });
  }, [enrichedTraders, behaviorFilter, sortKey, sortDir]);

  const visibleTraders = showAllTraders
    ? sortedTraders
    : sortedTraders.slice(0, DEFAULT_VISIBLE_TRADERS);

  const handleSort = (key: TraderSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  // Primary pool buy/sell metrics
  const buy24h =
    topPool?.buyVolumeUsd.h24 !== null &&
    topPool?.buyVolumeUsd.h24 !== undefined &&
    Number.isFinite(topPool.buyVolumeUsd.h24)
      ? Math.max(0, topPool.buyVolumeUsd.h24)
      : null;
  const sell24h =
    topPool?.sellVolumeUsd.h24 !== null &&
    topPool?.sellVolumeUsd.h24 !== undefined &&
    Number.isFinite(topPool.sellVolumeUsd.h24)
      ? Math.max(0, topPool.sellVolumeUsd.h24)
      : null;
  const net24h =
    topPool?.netBuyVolumeUsd.h24 !== null &&
    topPool?.netBuyVolumeUsd.h24 !== undefined &&
    Number.isFinite(topPool.netBuyVolumeUsd.h24)
      ? topPool.netBuyVolumeUsd.h24
      : null;
  const totalBuySell24h =
    buy24h !== null || sell24h !== null ? (buy24h ?? 0) + (sell24h ?? 0) : 0;
  const hasVolumeSplit = totalBuySell24h > 0;
  const buyShare24hPct = hasVolumeSplit ? ((buy24h ?? 0) / totalBuySell24h) * 100 : null;
  const sellShare24hPct =
    buyShare24hPct !== null ? Math.max(0, 100 - buyShare24hPct) : null;
  const netOfTotalVolPct =
    net24h !== null &&
    topPool?.volumeUsd.h24 !== null &&
    topPool?.volumeUsd.h24 !== undefined &&
    topPool.volumeUsd.h24 > 0
      ? (net24h / topPool.volumeUsd.h24) * 100
      : null;

  const txWindows: Array<{ label: string; window: PoolTransactionWindow | null }> = topPool
    ? [
        { label: "1H", window: topPool.transactions.h1 },
        { label: "6H", window: topPool.transactions.h6 },
        { label: "24H", window: topPool.transactions.h24 },
      ]
    : [];

  return (
    <section
      aria-label="Smart-Money Exits and Holder Trajectory"
      className="space-y-6"
    >
      {/* Section Header */}
      <div className="flex flex-col gap-3 border-b border-[#1D232C] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-sans text-[11px] font-medium uppercase tracking-[0.14em] text-[#8B95A5]">
            Flow &amp; Smart-Money Intelligence
          </p>
          <h2 className="mt-1 font-serif text-2xl font-medium tracking-[-0.01em] text-[#F4F1EA] sm:text-[28px]">
            Smart-Money Exits &amp; Holder Trajectory
          </h2>
          <p className="mt-1 max-w-2xl font-sans text-sm text-[#8B95A5]">
            30-day holder expansion, primary pool buy/sell order flow, and realized exit
            behavior across CoinGecko&apos;s top-50 indexed {tokenSymbol} traders.
          </p>
        </div>
        {trajectoryDateSpan && (
          <div className="font-mono text-xs tabular-nums text-[#8B95A5]">
            Window: <span className="text-[#F4F1EA]">{trajectoryDateSpan}</span>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden border border-[#1D232C] bg-[#1D232C] lg:grid-cols-4">
        <div className="bg-[#10141B] p-4">
          <div className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
            30d Holder Change
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-medium tabular-nums sm:text-2xl ${
              trajectory.holderChangePct === null
                ? "text-[#8B95A5]"
                : trajectory.holderChangePct >= 0
                ? "text-[#10B981]"
                : "text-[#EF4444]"
            }`}
          >
            {formatSignedPct(trajectory.holderChangePct, 1)}
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-[#8B95A5]">
            {trajectory.holderDelta !== null
              ? `${formatSignedInteger(trajectory.holderDelta)} holders`
              : "No 30d series"}
          </div>
        </div>

        <div className="bg-[#10141B] p-4">
          <div className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
            7d Momentum
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-medium tabular-nums sm:text-2xl ${
              trajectory.recent7dChangePct === null
                ? "text-[#8B95A5]"
                : trajectory.recent7dChangePct >= 0
                ? "text-[#10B981]"
                : "text-[#EF4444]"
            }`}
          >
            {formatSignedPct(trajectory.recent7dChangePct, 1)}
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-[#8B95A5]">
            {trajectory.dataPoints > 0
              ? `${trajectory.dataPoints} tracked snapshots`
              : "Insufficient history"}
          </div>
        </div>

        <div className="bg-[#10141B] p-4">
          <div className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
            Top-Trader Avg Exit Ratio
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-medium tabular-nums sm:text-2xl ${
              metrics.avgExitRatio === null
                ? "text-[#8B95A5]"
                : metrics.avgExitRatio >= 0.65
                ? "text-[#F59E0B]"
                : metrics.avgExitRatio <= 0.35
                ? "text-[#10B981]"
                : "text-[#F4F1EA]"
            }`}
          >
            {metrics.avgExitRatio !== null
              ? formatPct(metrics.avgExitRatio * 100, 1)
              : "—"}
          </div>
          <div className="mt-1 font-mono text-xs tabular-nums text-[#8B95A5]">
            {metrics.analyzedTraderCount > 0
              ? `${metrics.analyzedTraderCount} active traders analyzed`
              : "No trader records"}
          </div>
        </div>

        <div className="bg-[#10141B] p-4">
          <div className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
            Top-50 Net Realized PnL
          </div>
          <div
            className={`mt-1.5 font-mono text-xl font-medium tabular-nums sm:text-2xl ${
              suppressUsd
                ? "text-[#A8B2C1]"
                : pnlTextClass(metrics.netRealizedPnlUsd)
            }`}
          >
            {formatSpoofSafeSignedUsd(metrics.netRealizedPnlUsd, poolIntegrity)}
          </div>
          <div
            className={`mt-1 font-mono text-xs tabular-nums ${
              suppressUsd
                ? isSuspectedSpoof
                  ? "text-[#F87171]"
                  : "text-[#FBBF24]"
                : "text-[#8B95A5]"
            }`}
          >
            {suppressUsd
              ? "Suspected spoof / low volume"
              : metrics.profitableExitSharePct !== null
              ? `${formatPct(metrics.profitableExitSharePct, 0)} profitable exit share`
              : "No trader exit data"}
          </div>
        </div>
      </div>

      {/* Top 2-Column Analytical Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left (7 cols): 30-Day Holder Count Trajectory Chart */}
        <div className="flex flex-col justify-between border border-[#1D232C] bg-[#10141B] p-5 lg:col-span-7">
          <div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-serif text-lg font-medium text-[#F4F1EA]">
                    30-Day Holder Count Trajectory
                  </h3>
                  {trajectory.holderChangePct !== null && (
                    <span
                      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                        trajectory.holderChangePct >= 0
                          ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]"
                          : "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]"
                      }`}
                    >
                      {trajectory.holderChangePct >= 0 ? (
                        <TrendingUp className="h-3 w-3" />
                      ) : (
                        <TrendingDown className="h-3 w-3" />
                      )}
                      {formatSignedPct(trajectory.holderChangePct, 1)}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 font-sans text-xs text-[#8B95A5]">
                  Daily onchain holder wallets indexed by CoinGecko ({tokenSymbol})
                </p>
              </div>

              {trajectory.startHolders !== null && trajectory.endHolders !== null && (
                <div className="text-left sm:text-right">
                  <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                    Start → Current
                  </div>
                  <div className="mt-0.5 font-mono text-sm tabular-nums text-[#F4F1EA]">
                    {Math.round(trajectory.startHolders).toLocaleString("en-US")}
                    <span className="mx-1.5 text-[#8B95A5]">→</span>
                    <span className="font-medium">
                      {Math.round(trajectory.endHolders).toLocaleString("en-US")}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Chart Canvas or Honest Empty State */}
            <div className="mt-5">
              {chartData.length === 0 ? (
                <div className="flex h-[240px] flex-col items-center justify-center border border-dashed border-[#28313E] bg-[#090B0E]/60 px-6 text-center">
                  <AlertCircle className="h-5 w-5 text-[#8B95A5]" />
                  <p className="mt-2.5 font-serif text-base text-[#F4F1EA]">
                    No 30-day holder history returned by CoinGecko
                  </p>
                  <p className="mt-1 max-w-md font-sans text-xs leading-relaxed text-[#8B95A5]">
                    CoinGecko did not return daily holder snapshots for {tokenSymbol}.
                    Recently launched or newly indexed tokens may require additional
                    onchain history before a 30-day trajectory is populated.
                  </p>
                </div>
              ) : chartData.length === 1 ? (
                <div className="flex h-[240px] flex-col items-center justify-center border border-[#1D232C] bg-[#090B0E]/60 px-6 text-center">
                  <div className="font-sans text-[11px] uppercase tracking-[0.1em] text-[#8B95A5]">
                    Single Snapshot Available · {chartData[0].tooltipDate}
                  </div>
                  <div className="mt-2 font-mono text-3xl font-medium tabular-nums text-[#F4F1EA]">
                    {Math.round(chartData[0].holders).toLocaleString("en-US")}
                  </div>
                  <p className="mt-2 max-w-sm font-sans text-xs text-[#8B95A5]">
                    Only one historical holder point was returned by CoinGecko; at least
                    two snapshots are required to plot a multi-day trend line.
                  </p>
                </div>
              ) : (
                <div className="h-[240px] w-full min-w-0 overflow-hidden">
                  <ResponsiveContainer
                    width="100%"
                    height={240}
                    minWidth={0}
                    initialDimension={{ width: 520, height: 240 }}
                  >
                    <AreaChart
                      data={chartData}
                      margin={{ top: 10, right: 12, left: 0, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                          <stop
                            offset="0%"
                            stopColor={trajectoryStroke}
                            stopOpacity={0.22}
                          />
                          <stop
                            offset="100%"
                            stopColor={trajectoryStroke}
                            stopOpacity={0.01}
                          />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        stroke="#1D232C"
                        strokeDasharray="2 3"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="timestampMs"
                        type="number"
                        scale="time"
                        domain={["dataMin", "dataMax"]}
                        tickFormatter={(val: number | string) =>
                          formatUtcAxisDate(
                            typeof val === "number" ? val : Number(val)
                          )
                        }
                        stroke="#8B95A5"
                        tick={{
                          fill: "#8B95A5",
                          fontSize: 11,
                          fontFamily: "var(--font-jetbrains-mono), monospace",
                        }}
                        tickLine={false}
                        axisLine={{ stroke: "#1D232C" }}
                        minTickGap={38}
                      />
                      <YAxis
                        domain={yDomain}
                        stroke="#8B95A5"
                        width={54}
                        tickFormatter={(val: number | string) =>
                          formatCompactInteger(
                            typeof val === "number" ? val : Number(val)
                          )
                        }
                        tick={{
                          fill: "#8B95A5",
                          fontSize: 11,
                          fontFamily: "var(--font-jetbrains-mono), monospace",
                        }}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip
                        cursor={{
                          stroke: "#28313E",
                          strokeWidth: 1,
                          strokeDasharray: "3 3",
                        }}
                        content={(tooltipProps) => (
                          <HolderTooltipView
                            active={tooltipProps.active}
                            payload={tooltipProps.payload}
                            startHolders={trajectory.startHolders}
                            strokeColor={trajectoryStroke}
                          />
                        )}
                      />
                      <Area
                        type="monotone"
                        dataKey="holders"
                        stroke={trajectoryStroke}
                        strokeWidth={1.75}
                        fill={`url(#${gradientId})`}
                        isAnimationActive={false}
                        activeDot={{
                          r: 4,
                          fill: trajectoryStroke,
                          stroke: "#090B0E",
                          strokeWidth: 2,
                        }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Trajectory Audit Strip */}
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#1D232C] pt-4 sm:grid-cols-4">
            <div>
              <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                Start Holders
              </div>
              <div className="mt-0.5 font-mono text-sm tabular-nums text-[#F4F1EA]">
                {trajectory.startHolders !== null
                  ? Math.round(trajectory.startHolders).toLocaleString("en-US")
                  : "—"}
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                Current Holders
              </div>
              <div className="mt-0.5 font-mono text-sm tabular-nums text-[#F4F1EA]">
                {trajectory.endHolders !== null
                  ? Math.round(trajectory.endHolders).toLocaleString("en-US")
                  : "—"}
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                30d Net Delta
              </div>
              <div
                className={`mt-0.5 font-mono text-sm tabular-nums ${
                  trajectory.holderDelta === null
                    ? "text-[#8B95A5]"
                    : trajectory.holderDelta > 0
                    ? "text-[#10B981]"
                    : trajectory.holderDelta < 0
                    ? "text-[#EF4444]"
                    : "text-[#F4F1EA]"
                }`}
              >
                {formatSignedInteger(trajectory.holderDelta)}
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                7d Trajectory
              </div>
              <div
                className={`mt-0.5 font-mono text-sm tabular-nums ${
                  trajectory.recent7dChangePct === null
                    ? "text-[#8B95A5]"
                    : trajectory.recent7dChangePct >= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedPct(trajectory.recent7dChangePct, 1)}
              </div>
            </div>
          </div>
        </div>

        {/* Right (5 cols): 24h Buy / Sell Net Volume & Pool Liquidity Breakdown */}
        <div className="flex flex-col justify-between border border-[#1D232C] bg-[#10141B] p-5 lg:col-span-5">
          {topPool === null ? (
            <div className="flex h-full min-h-[300px] flex-col items-center justify-center border border-dashed border-[#28313E] bg-[#090B0E]/60 px-6 text-center">
              <Activity className="h-5 w-5 text-[#8B95A5]" />
              <p className="mt-2.5 font-serif text-base text-[#F4F1EA]">
                Primary pool telemetry unavailable
              </p>
              <p className="mt-1 max-w-xs font-sans text-xs leading-relaxed text-[#8B95A5]">
                CoinGecko did not return a primary Solana liquidity pool breakdown for{" "}
                {tokenSymbol}. 24h buy/sell order flow and locked liquidity metrics cannot
                be displayed.
              </p>
            </div>
          ) : (
            <>
              <div>
                {/* Pool Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-serif text-lg font-medium text-[#F4F1EA]">
                      24h Buy / Sell Flow &amp; Pool Depth
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-sans text-xs text-[#8B95A5]">
                      <span className="truncate text-[#F4F1EA]/90">
                        {topPool.name ?? `${tokenSymbol} Primary Pool`}
                      </span>
                      {topPool.dexId && (
                        <>
                          <span className="text-[#28313E]">·</span>
                          <span className="border border-[#1D232C] bg-[#151B24] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] text-[#8B95A5]">
                            {formatDexLabel(topPool.dexId)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <a
                    href={topPool.solscanUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 border border-[#1D232C] bg-[#151B24] px-2.5 py-1 font-mono text-[11px] text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
                    title={`View primary pool ${topPool.address} on Solscan`}
                  >
                    <span>{shortenAddress(topPool.address, 4, 4)}</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>

                {/* 24h Buy vs Sell Tug-of-War */}
                <div className="mt-5">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
                        24h Buy Volume
                      </div>
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="font-mono text-base font-medium tabular-nums text-[#10B981]">
                          {formatCompactUsd(buy24h)}
                        </span>
                        {buyShare24hPct !== null && (
                          <span className="font-mono text-[11px] tabular-nums text-[#8B95A5]">
                            {formatPct(buyShare24hPct, 1)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-sans text-[10px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
                        24h Sell Volume
                      </div>
                      <div className="mt-0.5 flex items-baseline justify-end gap-1.5">
                        {sellShare24hPct !== null && (
                          <span className="font-mono text-[11px] tabular-nums text-[#8B95A5]">
                            {formatPct(sellShare24hPct, 1)}
                          </span>
                        )}
                        <span className="font-mono text-base font-medium tabular-nums text-[#EF4444]">
                          {formatCompactUsd(sell24h)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Tug-of-War Proportion Bar */}
                  <div className="mt-2">
                    {hasVolumeSplit && buyShare24hPct !== null && sellShare24hPct !== null ? (
                      <div
                        className="flex h-2.5 w-full overflow-hidden border border-[#1D232C] bg-[#090B0E]"
                        role="img"
                        aria-label={`24h order flow split: ${formatPct(buyShare24hPct, 1)} buys vs ${formatPct(sellShare24hPct, 1)} sells`}
                      >
                        <div
                          className="h-full bg-[#10B981] transition-all"
                          style={{ width: `${buyShare24hPct}%` }}
                        />
                        <div className="w-px shrink-0 bg-[#090B0E]" />
                        <div
                          className="h-full bg-[#EF4444] transition-all"
                          style={{ width: `${sellShare24hPct}%` }}
                        />
                      </div>
                    ) : (
                      <div className="flex h-2.5 w-full items-center justify-center border border-[#1D232C] bg-[#151B24]">
                        <span className="sr-only">
                          No 24h buy/sell volume breakdown reported
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Net 24h Flow Readout */}
                  <div className="mt-3 flex items-center justify-between border border-[#1D232C] bg-[#151B24] px-3 py-2">
                    <span className="font-sans text-xs text-[#8B95A5]">
                      24h Net Buy Flow
                    </span>
                    <div className="flex items-baseline gap-2 font-mono tabular-nums">
                      <span
                        className={`text-sm font-medium ${pnlTextClass(net24h)}`}
                      >
                        {formatSignedUsd(net24h)}
                      </span>
                      {netOfTotalVolPct !== null && (
                        <span className="text-[11px] text-[#8B95A5]">
                          ({formatSignedPct(netOfTotalVolPct, 1)} of vol)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Multi-Timeframe Transaction Breakdown (1H / 6H / 24H) */}
                <div className="mt-5">
                  <div className="flex items-center justify-between">
                    <span className="font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-[#8B95A5]">
                      Transaction Cadence
                    </span>
                    <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-[#8B95A5]">
                      Buys / Sells · Buy Share
                    </span>
                  </div>
                  <div className="mt-2 divide-y divide-[#1D232C] border border-[#1D232C] bg-[#090B0E]/45">
                    {txWindows.map(({ label, window: win }) => {
                      const totalTx = win ? win.buys + win.sells : 0;
                      const buyTxPct = totalTx > 0 && win ? (win.buys / totalTx) * 100 : null;
                      return (
                        <div
                          key={label}
                          className="grid grid-cols-12 items-center gap-2 px-3 py-2 font-mono text-xs tabular-nums"
                        >
                          <div className="col-span-2 text-[#8B95A5]">{label}</div>
                          {win ? (
                            <>
                              <div className="col-span-5">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[#10B981]">
                                    {win.buys.toLocaleString("en-US")}B
                                  </span>
                                  <span className="text-[#28313E]">/</span>
                                  <span className="text-[#EF4444]">
                                    {win.sells.toLocaleString("en-US")}S
                                  </span>
                                </div>
                                {win.buyers !== null && win.sellers !== null && (
                                  <div className="mt-0.5 text-[10px] text-[#8B95A5]">
                                    {win.buyers.toLocaleString("en-US")} /{" "}
                                    {win.sellers.toLocaleString("en-US")} wallets
                                  </div>
                                )}
                              </div>
                              <div className="col-span-3">
                                <div className="flex h-1.5 w-full overflow-hidden bg-[#151B24]">
                                  {buyTxPct !== null ? (
                                    <>
                                      <div
                                        className="h-full bg-[#10B981]"
                                        style={{ width: `${buyTxPct}%` }}
                                      />
                                      <div
                                        className="h-full bg-[#EF4444]"
                                        style={{ width: `${100 - buyTxPct}%` }}
                                      />
                                    </>
                                  ) : null}
                                </div>
                              </div>
                              <div className="col-span-2 text-right text-[11px] text-[#8B95A5]">
                                {buyTxPct !== null ? formatPct(buyTxPct, 0) : "—"}
                              </div>
                            </>
                          ) : (
                            <div className="col-span-10 text-right text-[#8B95A5]">
                              Not reported
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Pool Liquidity & Locked Liquidity Footer */}
              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[#1D232C] pt-4">
                <div>
                  <div
                    className={`font-sans text-[10px] uppercase tracking-[0.1em] ${
                      poolIntegrity?.isIlliquidOrSuspectedSpoof
                        ? poolIntegrity.isSuspectedSpoof
                          ? "font-semibold text-[#F87171]"
                          : "font-semibold text-[#FBBF24]"
                        : "text-[#8B95A5]"
                    }`}
                  >
                    {poolIntegrity?.isIlliquidOrSuspectedSpoof
                      ? `Actual ${
                          parseQuoteSymbolFromPoolName(topPool.name) ?? "Quote"
                        } Depth`
                      : "Pool Liquidity"}
                  </div>
                  <div
                    className={`mt-0.5 font-mono text-base font-medium tabular-nums ${
                      poolIntegrity?.isIlliquidOrSuspectedSpoof
                        ? poolIntegrity.isSuspectedSpoof
                          ? "text-[#FCA5A5]"
                          : "text-[#FDE68A]"
                        : "text-[#F4F1EA]"
                    }`}
                  >
                    {poolIntegrity?.isIlliquidOrSuspectedSpoof
                      ? topPool.quoteTokenLiquidityUsd !== null
                        ? formatCompactUsd(topPool.quoteTokenLiquidityUsd)
                        : "Unverified"
                      : formatCompactUsd(topPool.reserveInUsd)}
                  </div>
                  {poolIntegrity?.isIlliquidOrSuspectedSpoof ? (
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                      CoinGecko reported: {formatCompactUsd(topPool.reserveInUsd)}
                    </div>
                  ) : (
                    topPool.baseTokenLiquidityUsd !== null &&
                    topPool.quoteTokenLiquidityUsd !== null && (
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                        {formatCompactUsd(topPool.baseTokenLiquidityUsd)} /{" "}
                        {formatCompactUsd(topPool.quoteTokenLiquidityUsd)}
                      </div>
                    )
                  )}
                </div>

                <div>
                  <div className="font-sans text-[10px] uppercase tracking-[0.1em] text-[#8B95A5]">
                    Locked Liquidity
                  </div>
                  {topPool.lockedLiquidityPercentage !== null ? (
                    <div
                      className={`mt-0.5 inline-flex items-center gap-1.5 font-mono text-base font-medium tabular-nums ${
                        topPool.lockedLiquidityPercentage >= 70
                          ? "text-[#10B981]"
                          : topPool.lockedLiquidityPercentage >= 30
                          ? "text-[#F59E0B]"
                          : "text-[#EF4444]"
                      }`}
                    >
                      {topPool.lockedLiquidityPercentage >= 50 ? (
                        <Lock className="h-3.5 w-3.5" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" />
                      )}
                      <span>{formatPct(topPool.lockedLiquidityPercentage, 1)}</span>
                    </div>
                  ) : (
                    <div className="mt-0.5 font-mono text-sm text-[#8B95A5]">
                      Unreported
                    </div>
                  )}
                  <div className="mt-0.5 font-sans text-[11px] text-[#8B95A5]">
                    {topPool.lockedLiquidityPercentage !== null
                      ? "CoinGecko pool telemetry"
                      : "Lock % not indexed"}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Full-Width: Top-50 Smart-Money Traders Table */}
      <div className="min-w-0 max-w-full border border-[#1D232C] bg-[#10141B]">
        {/* Table Header & Controls */}
        <div className="flex flex-col gap-4 border-b border-[#1D232C] p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h3 className="font-serif text-xl font-medium text-[#F4F1EA]">
                Top-50 Smart-Money Traders
              </h3>
              <p className="mt-0.5 font-sans text-xs text-[#8B95A5]">
                Realized profit-taking, remaining exposure, and exit ratios across active{" "}
                {tokenSymbol} traders.
              </p>
            </div>

            {/* Behavior Filter Pills */}
            {topTraders.traders.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "ALL", label: "All", count: behaviorCounts.all },
                    {
                      key: "PROFITABLE_EXIT",
                      label: "Prof. Exits",
                      count: behaviorCounts.profitableExit,
                    },
                    {
                      key: "LOSS_EXIT",
                      label: "Loss Exits",
                      count: behaviorCounts.lossExit,
                    },
                    {
                      key: "ACCUMULATING",
                      label: "Accumulating",
                      count: behaviorCounts.accumulating,
                    },
                  ] as const
                ).map((pill) => {
                  const active = behaviorFilter === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => {
                        setBehaviorFilter(pill.key);
                        setShowAllTraders(false);
                      }}
                      className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs transition-colors ${
                        active
                          ? "border-[#F4F1EA] bg-[#151B24] text-[#F4F1EA]"
                          : "border-[#1D232C] bg-[#090B0E]/60 text-[#8B95A5] hover:border-[#28313E] hover:text-[#F4F1EA]"
                      }`}
                    >
                      <span>{pill.label}</span>
                      <span className="font-mono text-[11px] tabular-nums opacity-80">
                        {pill.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Summary Metrics Pills Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 border border-[#1D232C] bg-[#151B24] px-3 py-1.5">
              <span className="font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                Analyzed Traders
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#F4F1EA]">
                {metrics.analyzedTraderCount}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 border border-[#1D232C] bg-[#151B24] px-3 py-1.5">
              <span className="font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                Profitable Exit Share
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#F59E0B]">
                {formatPct(metrics.profitableExitSharePct, 1)}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 border border-[#1D232C] bg-[#151B24] px-3 py-1.5">
              <span className="font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                Loss Exit Share
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#EF4444]">
                {formatPct(metrics.lossExitSharePct, 1)}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 border border-[#1D232C] bg-[#151B24] px-3 py-1.5">
              <span className="font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                Accumulating Share
              </span>
              <span className="font-mono text-xs font-medium tabular-nums text-[#10B981]">
                {formatPct(metrics.accumulatingTraderSharePct, 1)}
              </span>
            </div>

            <div className="inline-flex items-center gap-2 border border-[#1D232C] bg-[#151B24] px-3 py-1.5">
              <span className="font-sans text-[11px] uppercase tracking-[0.08em] text-[#8B95A5]">
                Net Realized PnL
              </span>
              <span
                className={`font-mono text-xs font-medium tabular-nums ${
                  suppressUsd
                    ? "text-[#A8B2C1]"
                    : pnlTextClass(metrics.netRealizedPnlUsd)
                }`}
              >
                {formatSpoofSafeSignedUsd(
                  metrics.netRealizedPnlUsd,
                  poolIntegrity
                )}
              </span>
            </div>
          </div>

          {suppressUsd && (
            <div
              role="status"
              className={`flex items-start gap-2.5 border px-3.5 py-2.5 text-xs leading-relaxed ${
                isSuspectedSpoof
                  ? "border-[#EF4444]/40 bg-[#EF4444]/[0.07] text-[#FCA5A5]"
                  : "border-[#F59E0B]/40 bg-[#F59E0B]/[0.07] text-[#FDE68A]"
              }`}
            >
              <AlertTriangle
                className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                  isSuspectedSpoof ? "text-[#F87171]" : "text-[#FBBF24]"
                }`}
              />
              <span>
                <strong className="font-mono uppercase tracking-[0.1em]">
                  Trader USD PnL &amp; Pricing Suppressed:
                </strong>{" "}
                <span className="text-[#CBD5E1]">
                  Suspected spoof / illiquid pool pricing distorts USD trade totals and
                  unrealized PnL. Exit ratios, buy/sell tx counts, and remaining token
                  balances remain live.
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Table Body or Empty State */}
        {topTraders.traders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <AlertCircle className="h-5 w-5 text-[#8B95A5]" />
            <p className="mt-2.5 font-serif text-base text-[#F4F1EA]">
              No top-trader PnL records returned by CoinGecko
            </p>
            <p className="mt-1 max-w-md font-sans text-xs leading-relaxed text-[#8B95A5]">
              CoinGecko did not return indexed top-50 trader PnL history for{" "}
              {tokenSymbol}. Smart-money exit ratios and realized PnL metrics will appear
              once swap-level trader attribution is available.
            </p>
          </div>
        ) : visibleTraders.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <p className="font-sans text-sm text-[#8B95A5]">
              No traders match the selected behavior filter.
            </p>
            <button
              type="button"
              onClick={() => setBehaviorFilter("ALL")}
              className="mt-3 border border-[#28313E] bg-[#151B24] px-3 py-1.5 font-sans text-xs text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]"
            >
              Show all {topTraders.traders.length} traders
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#1D232C] bg-[#090B0E]/60">
                    <th className="py-3 pl-5 pr-2 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                      #
                    </th>
                    <th className="px-3 py-3 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                      Trader
                    </th>
                    <th className="px-3 py-3 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                      Avg Buy / Sell
                    </th>
                    <th className="px-3 py-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <SortHeaderButton
                          label="Bought"
                          sortKey="totalBuyUsd"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                        <span className="text-[#28313E]">/</span>
                        <SortHeaderButton
                          label="Sold"
                          sortKey="totalSellUsd"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                        <span className="text-[#28313E]">·</span>
                        <SortHeaderButton
                          label="Exit"
                          sortKey="exitRatio"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                      </div>
                    </th>
                    <th className="px-3 py-3 text-right">
                      <SortHeaderButton
                        label="Remaining"
                        sortKey="tokenBalance"
                        activeKey={sortKey}
                        direction={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-3 py-3 text-right">
                      <SortHeaderButton
                        label="Realized PnL"
                        sortKey="realizedPnl"
                        activeKey={sortKey}
                        direction={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="py-3 pl-3 pr-5 text-right">
                      <SortHeaderButton
                        label="Unrealized PnL"
                        sortKey="unrealizedPnl"
                        activeKey={sortKey}
                        direction={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D232C]">
                  {visibleTraders.map(({ trader, exitRatio, behavior }, index) => {
                    const explorerHref =
                      trader.explorerUrl ??
                      `https://solscan.io/account/${encodeURIComponent(trader.address)}`;
                    const displayLabel = trader.label?.trim() || trader.name?.trim() || null;
                    const secondaryName =
                      trader.name?.trim() &&
                      trader.label?.trim() &&
                      trader.name.trim().toLowerCase() !== trader.label.trim().toLowerCase()
                        ? trader.name.trim()
                        : null;
                    const badge = behaviorBadgeProps(behavior);
                    const exitPct = Math.round(exitRatio * 100);
                    const exitBarColor =
                      behavior === "PROFITABLE_EXIT"
                        ? "bg-[#F59E0B]"
                        : behavior === "LOSS_EXIT"
                        ? "bg-[#EF4444]"
                        : behavior === "ACCUMULATING"
                        ? "bg-[#10B981]"
                        : "bg-[#8B95A5]";

                    return (
                      <tr
                        key={trader.address}
                        className="transition-colors hover:bg-[#151B24]/70"
                      >
                        <td className="py-3.5 pl-5 pr-2 align-top font-mono text-xs tabular-nums text-[#8B95A5]">
                          {index + 1}
                        </td>

                        {/* Trader Address + Badges + Overlay Action */}
                        <td className="px-3 py-3.5 align-top">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="font-mono text-xs font-medium text-[#F4F1EA]"
                              title={trader.address}
                            >
                              {shortenAddress(trader.address, 4, 4)}
                            </span>
                            <a
                              href={explorerHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                              aria-label={`View trader ${trader.address} on Solscan`}
                              title="Open on Solscan"
                            >
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            </a>
                            <span
                              className={`border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.05em] ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            {onInspectWallet && (
                              <button
                                type="button"
                                onClick={() => onInspectWallet(trader.address)}
                                className="inline-flex items-center gap-1 border border-[#1D232C] bg-[#090B0E] px-2 py-0.5 font-sans text-[11px] text-[#8B95A5] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
                                title={`Plot ${shortenAddress(trader.address)} entry on CostWall`}
                              >
                                <Crosshair className="h-3 w-3" />
                                <span>Overlay</span>
                              </button>
                            )}
                          </div>

                          {(displayLabel || secondaryName || trader.type) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {displayLabel && (
                                <span className="max-w-[200px] truncate border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-sans text-[10px] text-[#F4F1EA]/90">
                                  {displayLabel}
                                </span>
                              )}
                              {secondaryName && (
                                <span className="max-w-[160px] truncate font-sans text-[10px] text-[#8B95A5]">
                                  {secondaryName}
                                </span>
                              )}
                              {trader.type && (
                                <span className="border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.05em] text-[#8B95A5]">
                                  {trader.type}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Avg Buy / Avg Sell */}
                        <td className="px-3 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                          {suppressUsd ? (
                            <>
                              <div className="text-[#A8B2C1]">
                                {formatSpoofSafeUsdPrice(
                                  trader.averageBuyPriceUsd,
                                  poolIntegrity
                                )}
                              </div>
                              <div className="mt-1 text-[10px] text-[#8B95A5]">
                                USD suppressed
                              </div>
                            </>
                          ) : (
                            <>
                              <div className="text-[#F4F1EA]">
                                <span className="mr-1.5 text-[10px] text-[#8B95A5]">B</span>
                                {formatUsdPrice(trader.averageBuyPriceUsd)}
                              </div>
                              <div className="mt-1 text-[#8B95A5]">
                                <span className="mr-1.5 text-[10px] text-[#8B95A5]/70">S</span>
                                {formatUsdPrice(trader.averageSellPriceUsd)}
                              </div>
                            </>
                          )}
                        </td>

                        {/* Bought vs Sold USD + Exit Progress Bar */}
                        <td className="px-3 py-3.5 text-right align-top">
                          <div className="ml-auto max-w-[210px]">
                            <div className="flex items-center justify-between gap-3 font-mono text-xs tabular-nums">
                              {suppressUsd ? (
                                <span className="text-[11px] text-[#A8B2C1]">
                                  USD Suppressed
                                </span>
                              ) : (
                                <>
                                  <span className="text-[#10B981]">
                                    {formatSpoofSafeCompactUsd(
                                      trader.totalBuyUsd,
                                      poolIntegrity
                                    )}
                                  </span>
                                  <span className="text-[#EF4444]">
                                    {formatSpoofSafeCompactUsd(
                                      trader.totalSellUsd,
                                      poolIntegrity
                                    )}
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#151B24]">
                              <div
                                className={`h-full ${exitBarColor}`}
                                style={{ width: `${Math.min(100, Math.max(2, exitPct))}%` }}
                              />
                            </div>
                            <div className="mt-1 flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8B95A5]">
                              <span>
                                {trader.totalBuyCount}B / {trader.totalSellCount}S
                              </span>
                              <span>{exitPct}% exited</span>
                            </div>
                          </div>
                        </td>

                        {/* Remaining Balance */}
                        <td className="px-3 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                          {trader.tokenBalance !== null ? (
                            <>
                              <div className="text-[#F4F1EA]">
                                {formatTokenAmount(trader.tokenBalance)}
                              </div>
                              <div className="mt-0.5 text-[10px] uppercase text-[#8B95A5]">
                                {tokenSymbol}
                              </div>
                            </>
                          ) : (
                            <span className="text-[#8B95A5]">—</span>
                          )}
                        </td>

                        {/* Realized PnL */}
                        <td className="px-3 py-3.5 text-right align-top font-mono text-xs font-medium tabular-nums">
                          <span
                            className={
                              suppressUsd
                                ? "text-[#A8B2C1]"
                                : pnlTextClass(trader.realizedPnlUsd)
                            }
                          >
                            {formatSpoofSafeSignedUsd(
                              trader.realizedPnlUsd,
                              poolIntegrity
                            )}
                          </span>
                        </td>

                        {/* Unrealized PnL */}
                        <td className="py-3.5 pl-3 pr-5 text-right align-top font-mono text-xs font-medium tabular-nums">
                          <span
                            className={
                              suppressUsd
                                ? "text-[#A8B2C1]"
                                : pnlTextClass(trader.unrealizedPnlUsd)
                            }
                          >
                            {formatSpoofSafeSignedUsd(
                              trader.unrealizedPnlUsd,
                              poolIntegrity
                            )}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Footer / Show All Toggle */}
            <div className="flex flex-col items-center justify-between gap-3 border-t border-[#1D232C] bg-[#090B0E]/45 px-5 py-3 sm:flex-row">
              <div className="font-mono text-xs tabular-nums text-[#8B95A5]">
                Showing{" "}
                <span className="text-[#F4F1EA]">{visibleTraders.length}</span> of{" "}
                <span className="text-[#F4F1EA]">{sortedTraders.length}</span>
                {behaviorFilter !== "ALL"
                  ? ` filtered traders (${topTraders.traders.length} total)`
                  : " indexed traders"}
              </div>
              {sortedTraders.length > DEFAULT_VISIBLE_TRADERS && (
                <button
                  type="button"
                  onClick={() => setShowAllTraders((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 border border-[#28313E] bg-[#151B24] px-3 py-1.5 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]"
                >
                  {showAllTraders ? (
                    <>
                      <span>Show top {DEFAULT_VISIBLE_TRADERS}</span>
                      <ChevronUp className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Show all {sortedTraders.length} traders</span>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default SmartMoneyPanel;
