"use client";

import { useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  Crosshair,
  FilterX,
  Info,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { CostWallBucket } from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatTokenAmount,
  formatUsdPrice,
  shortenAddress,
} from "@/lib/format";

export interface CostBasisWallChartProps {
  tokenSymbol: string;
  currentPriceUsd: number | null;
  buckets: CostWallBucket[];
  weightedWhaleCostBasisUsd: number | null;
  profitOverhangUsd: number;
  profitOverhangSupplyPct: number;
  underwaterResistanceUsd: number;
  underwaterResistanceSupplyPct: number;
  costBasisCoveragePct: number;
  isIlliquidOrSuspectedSpoof?: boolean;
  isSuspectedSpoof?: boolean;
  quoteReserveUsd?: number | null;
  quoteSymbol?: string | null;
  reportedReserveUsd?: number | null;
  volume24hUsd?: number | null;
  warningDetail?: string | null;
  userEntryLine?: {
    priceUsd: number;
    walletAddress?: string;
    distanceFromCurrentPct?: number | null;
    zone?: "IN_PROFIT" | "UNDERWATER" | "AT_BREAKEVEN" | null;
  } | null;
  compact?: boolean;
  onSelectBucket?: (bucket: CostWallBucket | null) => void;
}

type MetricMode = "usd" | "supply";

interface BucketGeometry {
  bucket: CostWallBucket;
  index: number;
  slotStart: number;
  slotEnd: number;
  barX: number;
  barWidth: number;
  centerX: number;
  value: number;
  barY: number;
  barHeight: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function computeNiceCeiling(rawMax: number): number {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 1;
  const padded = rawMax * 1.14;
  const exponent = Math.floor(Math.log10(padded));
  const magnitude = Math.pow(10, exponent);
  const fraction = padded / magnitude;
  const niceSteps = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10];
  const niceFraction = niceSteps.find((s) => s >= fraction) ?? 10;
  return niceFraction * magnitude;
}

function getShortBucketLabel(bucket: CostWallBucket): string {
  switch (bucket.id) {
    case "in_profit_gt_75":
      return "< -75%";
    case "in_profit_50_75":
      return "-75/-50%";
    case "in_profit_25_50":
      return "-50/-25%";
    case "in_profit_10_25":
      return "-25/-10%";
    case "in_profit_0_10":
      return "-10/0%";
    case "underwater_0_10":
      return "0/+10%";
    case "underwater_10_25":
      return "+10/+25%";
    case "underwater_25_50":
      return "+25/+50%";
    case "underwater_50_100":
      return "+50/+100%";
    case "underwater_gt_100":
      return "> +100%";
    default:
      return bucket.label;
  }
}

function getCompactPriceTick(bucket: CostWallBucket): string {
  if (
    (bucket.minMultiplier === 0 || bucket.priceMinUsd === 0) &&
    bucket.priceMaxUsd !== null
  ) {
    return `<${formatUsdPrice(bucket.priceMaxUsd)}`;
  }
  if (bucket.priceMinUsd !== null && bucket.priceMaxUsd === null) {
    return `>${formatUsdPrice(bucket.priceMinUsd)}`;
  }
  if (bucket.priceMinUsd !== null && bucket.priceMaxUsd !== null) {
    const mid = (bucket.priceMinUsd + bucket.priceMaxUsd) / 2;
    return `~${formatUsdPrice(mid)}`;
  }
  return "";
}

function formatBucketPriceRange(bucket: CostWallBucket): string {
  const minIsZero = bucket.minMultiplier === 0 || bucket.priceMinUsd === 0;
  if (minIsZero && bucket.priceMaxUsd !== null) {
    return `Below ${formatUsdPrice(bucket.priceMaxUsd)}`;
  }
  if (bucket.priceMinUsd !== null && bucket.priceMaxUsd === null) {
    return `Above ${formatUsdPrice(bucket.priceMinUsd)}`;
  }
  if (bucket.priceMinUsd !== null && bucket.priceMaxUsd !== null) {
    return `${formatUsdPrice(bucket.priceMinUsd)} – ${formatUsdPrice(bucket.priceMaxUsd)}`;
  }
  return "—";
}

function mapPriceToAxisX(params: {
  priceUsd: number | null | undefined;
  currentPriceUsd: number;
  geometries: BucketGeometry[];
  spotX: number;
}): number | null {
  const { priceUsd, currentPriceUsd, geometries, spotX } = params;
  if (
    priceUsd === null ||
    priceUsd === undefined ||
    !Number.isFinite(priceUsd) ||
    priceUsd <= 0 ||
    !Number.isFinite(currentPriceUsd) ||
    currentPriceUsd <= 0 ||
    geometries.length === 0
  ) {
    return null;
  }

  const ratio = priceUsd / currentPriceUsd;
  if (Math.abs(ratio - 1) <= 1e-6) {
    return spotX;
  }

  if (ratio < 1) {
    const inProfitGeos = geometries.filter(
      (g) => g.bucket.zone === "IN_PROFIT"
    );
    if (inProfitGeos.length === 0) return spotX;

    const matched =
      inProfitGeos.find((g) => {
        const min = g.bucket.minMultiplier ?? 0;
        const max = g.bucket.maxMultiplier ?? 1;
        return ratio >= min && ratio < max;
      }) ?? inProfitGeos[inProfitGeos.length - 1];

    const min = matched.bucket.minMultiplier ?? 0;
    const max = matched.bucket.maxMultiplier ?? 1;
    const span = max - min;
    const t = span > 0 ? clamp((ratio - min) / span, 0.06, 0.94) : 0.5;
    return matched.slotStart + t * (matched.slotEnd - matched.slotStart);
  }

  const underwaterGeos = geometries.filter(
    (g) => g.bucket.zone === "UNDERWATER"
  );
  if (underwaterGeos.length === 0) return spotX;

  const matched =
    underwaterGeos.find((g) => {
      const min = g.bucket.minMultiplier ?? 1;
      const max = g.bucket.maxMultiplier;
      return ratio > min && (max === null || ratio <= max);
    }) ?? underwaterGeos[underwaterGeos.length - 1];

  const min = matched.bucket.minMultiplier ?? 1;
  const max = matched.bucket.maxMultiplier;
  let t: number;
  if (max !== null && max > min) {
    t = clamp((ratio - min) / (max - min), 0.06, 0.94);
  } else {
    // Open-ended upper resistance wall (>2.0x): logarithmic compression so 2x..8x+ stay inside the slot
    const safeMin = Math.max(min, 1);
    t = clamp(Math.log2(ratio / safeMin) / 2, 0.08, 0.93);
  }

  return matched.slotStart + t * (matched.slotEnd - matched.slotStart);
}

export function CostBasisWallChart({
  tokenSymbol,
  currentPriceUsd,
  buckets,
  weightedWhaleCostBasisUsd,
  profitOverhangUsd,
  profitOverhangSupplyPct,
  underwaterResistanceUsd,
  underwaterResistanceSupplyPct,
  costBasisCoveragePct,
  isIlliquidOrSuspectedSpoof = false,
  isSuspectedSpoof = false,
  quoteReserveUsd = null,
  quoteSymbol = null,
  reportedReserveUsd = null,
  volume24hUsd = null,
  warningDetail = null,
  userEntryLine,
  compact = false,
  onSelectBucket,
}: CostBasisWallChartProps) {
  const uid = useId().replace(/:/g, "");
  const [metricMode, setMetricMode] = useState<MetricMode>("usd");
  const [hoveredBucketId, setHoveredBucketId] = useState<string | null>(null);
  const [selectedBucketId, setSelectedBucketId] = useState<string | null>(null);

  const hasValidData =
    currentPriceUsd !== null &&
    Number.isFinite(currentPriceUsd) &&
    currentPriceUsd > 0 &&
    buckets.length > 0 &&
    buckets.some((b) => b.holderCount > 0);

  const activeSelectedBucket = useMemo(
    () =>
      onSelectBucket
        ? buckets.find((b) => b.id === selectedBucketId) ?? null
        : null,
    [buckets, onSelectBucket, selectedBucketId]
  );

  const inProfitWhaleCount = useMemo(
    () =>
      buckets
        .filter((b) => b.zone === "IN_PROFIT")
        .reduce((acc, b) => acc + b.holderCount, 0),
    [buckets]
  );

  const underwaterWhaleCount = useMemo(
    () =>
      buckets
        .filter((b) => b.zone === "UNDERWATER")
        .reduce((acc, b) => acc + b.holderCount, 0),
    [buckets]
  );

  const spotVsWhaleAvgPct = useMemo(() => {
    if (
      !currentPriceUsd ||
      currentPriceUsd <= 0 ||
      !weightedWhaleCostBasisUsd ||
      weightedWhaleCostBasisUsd <= 0
    ) {
      return null;
    }
    return (
      ((currentPriceUsd - weightedWhaleCostBasisUsd) /
        weightedWhaleCostBasisUsd) *
      100
    );
  }, [currentPriceUsd, weightedWhaleCostBasisUsd]);

  const svgWidth = 960;
  const svgHeight = compact ? 286 : 390;
  const plotLeft = compact ? 58 : 74;
  const plotRight = svgWidth - (compact ? 18 : 24);
  const plotTop = compact ? 58 : 92;
  const plotBottom = compact ? 234 : 308;
  const plotWidth = plotRight - plotLeft;
  const plotHeight = plotBottom - plotTop;

  const chartModel = useMemo(() => {
    if (!hasValidData || !currentPriceUsd || currentPriceUsd <= 0) {
      return null;
    }

    const getMetricValue = (b: CostWallBucket): number =>
      metricMode === "usd" ? Math.max(0, b.valueUsd) : Math.max(0, b.supplyPct);

    const rawMax = buckets.reduce(
      (max, b) => Math.max(max, getMetricValue(b)),
      0
    );
    const yMax = computeNiceCeiling(rawMax > 0 ? rawMax : 1);

    const splitIndexRaw = buckets.findIndex((b) => b.zone === "UNDERWATER");
    const splitIndex = splitIndexRaw === -1 ? buckets.length : splitIndexRaw;
    const hasBothSides = splitIndex > 0 && splitIndex < buckets.length;
    const spotGap = hasBothSides ? (compact ? 14 : 22) : 0;

    const drawableWidth = plotWidth - spotGap;
    const slotWidth = drawableWidth / buckets.length;

    const geometries: BucketGeometry[] = buckets.map((bucket, index) => {
      const offsetAfterSplit = hasBothSides && index >= splitIndex ? spotGap : 0;
      const slotStart = plotLeft + index * slotWidth + offsetAfterSplit;
      const slotEnd = slotStart + slotWidth;
      const barPad = clamp(slotWidth * 0.14, 4, 10);
      const barX = slotStart + barPad;
      const barWidth = Math.max(12, slotWidth - barPad * 2);
      const centerX = (slotStart + slotEnd) / 2;

      const value = getMetricValue(bucket);
      const rawHeight = (value / yMax) * plotHeight;
      const barHeight =
        bucket.holderCount > 0 && value > 0
          ? Math.max(compact ? 4 : 5, rawHeight)
          : 0;
      const barY = plotBottom - barHeight;

      return {
        bucket,
        index,
        slotStart,
        slotEnd,
        barX,
        barWidth,
        centerX,
        value,
        barY,
        barHeight,
      };
    });

    const spotX = hasBothSides
      ? plotLeft + splitIndex * slotWidth + spotGap / 2
      : splitIndex === 0
      ? plotLeft
      : plotRight;

    const whaleAvgX = mapPriceToAxisX({
      priceUsd: weightedWhaleCostBasisUsd,
      currentPriceUsd,
      geometries,
      spotX,
    });

    const userEntryX =
      userEntryLine &&
      Number.isFinite(userEntryLine.priceUsd) &&
      userEntryLine.priceUsd > 0
        ? mapPriceToAxisX({
            priceUsd: userEntryLine.priceUsd,
            currentPriceUsd,
            geometries,
            spotX,
          })
        : null;

    const tickRatios = compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
    const yTicks = tickRatios.map((ratio) => ({
      ratio,
      value: yMax * ratio,
      y: plotBottom - ratio * plotHeight,
    }));

    return {
      yMax,
      geometries,
      spotX,
      whaleAvgX,
      userEntryX,
      yTicks,
      hasBothSides,
    };
  }, [
    buckets,
    compact,
    currentPriceUsd,
    hasValidData,
    metricMode,
    plotBottom,
    plotHeight,
    plotLeft,
    plotRight,
    plotWidth,
    userEntryLine,
    weightedWhaleCostBasisUsd,
  ]);

  const hoveredGeo = useMemo(() => {
    if (!chartModel || !hoveredBucketId) return null;
    return (
      chartModel.geometries.find((g) => g.bucket.id === hoveredBucketId) ??
      null
    );
  }, [chartModel, hoveredBucketId]);

  function handleBucketToggle(bucket: CostWallBucket) {
    if (!onSelectBucket) return;
    const nextId = selectedBucketId === bucket.id ? null : bucket.id;
    setSelectedBucketId(nextId);
    onSelectBucket(nextId ? bucket : null);
  }

  function handleClearSelection() {
    setSelectedBucketId(null);
    onSelectBucket?.(null);
  }

  const userDistancePct = useMemo(() => {
    if (!userEntryLine || !currentPriceUsd || currentPriceUsd <= 0) return null;
    if (
      userEntryLine.distanceFromCurrentPct !== undefined &&
      userEntryLine.distanceFromCurrentPct !== null &&
      Number.isFinite(userEntryLine.distanceFromCurrentPct)
    ) {
      return userEntryLine.distanceFromCurrentPct;
    }
    if (!Number.isFinite(userEntryLine.priceUsd) || userEntryLine.priceUsd <= 0) {
      return null;
    }
    return ((userEntryLine.priceUsd - currentPriceUsd) / currentPriceUsd) * 100;
  }, [currentPriceUsd, userEntryLine]);

  // Strict suppression when pool is suspected spoofed or illiquid
  if (isIlliquidOrSuspectedSpoof) {
    const accentBorder = isSuspectedSpoof
      ? "border-[#EF4444]/45 bg-[#EF4444]/[0.06]"
      : "border-[#F59E0B]/45 bg-[#F59E0B]/[0.06]";
    const accentBadge = isSuspectedSpoof
      ? "border-[#EF4444]/55 bg-[#EF4444]/15 text-[#F87171]"
      : "border-[#F59E0B]/55 bg-[#F59E0B]/15 text-[#FBBF24]";
    const accentIconBox = isSuspectedSpoof
      ? "border-[#EF4444]/45 bg-[#EF4444]/12 text-[#F87171]"
      : "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#FBBF24]";
    const accentText = isSuspectedSpoof ? "text-[#FCA5A5]" : "text-[#FDE68A]";

    return (
      <section
        className={`rounded-sm border border-[#1D232C] bg-[#10141B] ${
          compact ? "p-3.5" : "p-5 sm:p-6"
        }`}
        aria-label={`${tokenSymbol} Cost-Basis Wall Suppressed`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#1D232C] pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B95A5]">
              Onchain Cost-Basis Distribution
            </p>
            {!compact && (
              <h2 className="mt-1 font-serif text-2xl font-medium tracking-tight text-[#F4F1EA]">
                {tokenSymbol} Whale Cost-Basis Wall
              </h2>
            )}
          </div>
          <span
            role="status"
            className={`inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.12em] ${accentBadge}`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Wall Suppressed ·{" "}
            {isSuspectedSpoof ? "Suspected Spoof" : "Illiquid Pool"}
          </span>
        </div>

        <div
          role="alert"
          className={`rounded-sm border border-dashed ${accentBorder} ${
            compact ? "mt-3 px-4 py-4" : "mt-5 px-6 py-8 sm:py-10"
          }`}
        >
          <div
            className={`flex flex-col items-center text-center ${
              compact ? "gap-2" : "gap-3.5"
            }`}
          >
            <div
              className={`flex items-center justify-center rounded-sm border ${accentIconBox} ${
                compact ? "h-8 w-8" : "h-11 w-11"
              }`}
            >
              <AlertTriangle className={compact ? "h-4 w-4" : "h-5 w-5"} />
            </div>

            <div className="space-y-1.5">
              <h3
                className={`font-serif font-medium text-[#F4F1EA] ${
                  compact ? "text-base" : "text-xl"
                }`}
              >
                Cost-Basis Wall Suppressed — Suspected Spoof / Illiquid Pricing
              </h3>
              <p
                className={`mx-auto max-w-2xl leading-relaxed text-[#CBD5E1] ${
                  compact ? "text-[11px]" : "text-xs sm:text-sm"
                }`}
              >
                The whale cost-basis wall chart and inflated USD overhang
                valuations for{" "}
                <span className="font-mono text-[#F4F1EA]">{tokenSymbol}</span>{" "}
                are suppressed due to suspected spoofed pool reserves or
                illiquid trading volume distorting spot price.
              </p>
              {warningDetail && (
                <p className={`font-mono text-[11px] ${accentText}`}>
                  {warningDetail}
                </p>
              )}
            </div>

            {compact ? (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 rounded-sm border border-[#1D232C] bg-[#0B0E13] px-3 py-1.5 font-mono text-[10px] tabular-nums text-[#CBD5E1]">
                <span>
                  Actual {quoteSymbol || "Quote"} Depth:{" "}
                  <strong className={accentText}>
                    {quoteReserveUsd !== null
                      ? formatCompactUsd(quoteReserveUsd)
                      : "Unverified"}
                  </strong>
                </span>
                <span className="text-[#28313E]">|</span>
                <span>
                  24h Vol:{" "}
                  <strong className="text-[#F4F1EA]">
                    {volume24hUsd !== null ? formatCompactUsd(volume24hUsd) : "—"}
                  </strong>
                </span>
                <span className="text-[#28313E]">|</span>
                <span>
                  Overhang / Liq:{" "}
                  <strong className="text-[#A8B2C1]">N/A</strong>
                </span>
              </div>
            ) : (
              <div className="mt-2 grid w-full max-w-2xl grid-cols-1 divide-y divide-[#1D232C] rounded-sm border border-[#1D232C] bg-[#0B0E13] text-left sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="px-4 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                    Actual {quoteSymbol || "Quote"} Depth
                  </p>
                  <p
                    className={`mt-1 font-mono text-base font-semibold tabular-nums ${accentText}`}
                  >
                    {quoteReserveUsd !== null
                      ? formatCompactUsd(quoteReserveUsd)
                      : "Unverified"}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                    {reportedReserveUsd !== null
                      ? `CG reported: ${formatCompactUsd(reportedReserveUsd)}`
                      : "Verified quote-side reserve"}
                  </p>
                </div>

                <div className="px-4 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                    Real 24h Volume
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F4F1EA]">
                    {volume24hUsd !== null ? formatCompactUsd(volume24hUsd) : "—"}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-[#8B95A5]">
                    Observed DEX spot turnover
                  </p>
                </div>

                <div className="px-4 py-3">
                  <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                    FDV / Wall Valuation
                  </p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-[#A8B2C1]">
                    Suppressed
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-[#8B95A5]">
                    Suspected spoof / low volume
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Empty state when no live priced whale cost-basis data exists
  if (!hasValidData || !chartModel || !currentPriceUsd) {
    return (
      <section
        className={`rounded-sm border border-[#1D232C] bg-[#10141B] ${
          compact ? "p-4" : "p-6"
        }`}
        aria-label={`${tokenSymbol} Cost-Basis Wall`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D232C] pb-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B95A5]">
              Whale Cost-Basis Distribution
            </p>
            <h2 className="mt-1 font-serif text-xl font-medium tracking-tight text-[#F4F1EA]">
              {tokenSymbol} Cost-Basis Wall
            </h2>
          </div>
          {currentPriceUsd !== null && currentPriceUsd > 0 && (
            <div className="rounded-sm border border-[#1D232C] bg-[#090B0E] px-2.5 py-1 font-mono text-xs tabular-nums text-[#F4F1EA]">
              Spot {formatUsdPrice(currentPriceUsd)}
            </div>
          )}
        </div>

        <div
          className={`flex flex-col items-center justify-center rounded-sm border border-dashed border-[#28313E] bg-[#0B0E13] text-center ${
            compact ? "mt-3 px-4 py-8" : "mt-5 px-6 py-14"
          }`}
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-sm border border-[#28313E] bg-[#151B24] text-[#8B95A5]">
            <Info className="h-5 w-5" />
          </div>
          <h3 className="mt-3 font-serif text-lg font-medium text-[#F4F1EA]">
            No Priced Whale Cost-Basis Data Available
          </h3>
          <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-[#8B95A5]">
            CoinGecko did not return verified DEX average buy prices for tracked
            non-LP top holders of{" "}
            <span className="font-mono text-[#F4F1EA]">{tokenSymbol}</span> at a
            live spot price. CostWall never fabricates synthetic walls when
            onchain entry prices are unavailable.
          </p>
        </div>
      </section>
    );
  }

  // Compute collision-free top marker pill coordinates
  const spotLabel = `SPOT ${formatUsdPrice(currentPriceUsd)}`;
  const spotPillWidth = Math.max(106, spotLabel.length * 6.8 + 20);
  const spotPillX = clamp(
    chartModel.spotX - spotPillWidth / 2,
    plotLeft,
    plotRight - spotPillWidth
  );
  const spotPillY = compact ? 6 : 8;

  const userLabel =
    userEntryLine && chartModel.userEntryX !== null
      ? compact
        ? `YOUR ENTRY · ${formatUsdPrice(userEntryLine.priceUsd)}`
        : `YOUR ENTRY · ${formatUsdPrice(userEntryLine.priceUsd)}${
            userDistancePct !== null
              ? ` (${formatSignedPct(userDistancePct, 1)})`
              : ""
          }`
      : null;
  const userPillWidth = userLabel
    ? Math.max(138, userLabel.length * 6.7 + 24)
    : 0;
  const userPillX =
    chartModel.userEntryX !== null
      ? clamp(
          chartModel.userEntryX - userPillWidth / 2,
          plotLeft,
          plotRight - userPillWidth
        )
      : 0;
  const userOverlapsSpot =
    userLabel !== null &&
    userPillX < spotPillX + spotPillWidth + 10 &&
    userPillX + userPillWidth + 10 > spotPillX;
  const userPillY = userOverlapsSpot ? (compact ? 30 : 38) : spotPillY;

  const whaleLabel =
    weightedWhaleCostBasisUsd !== null &&
    weightedWhaleCostBasisUsd > 0 &&
    chartModel.whaleAvgX !== null
      ? `WHALE AVG ${formatUsdPrice(weightedWhaleCostBasisUsd)}`
      : null;
  const whalePillWidth = whaleLabel
    ? Math.max(120, whaleLabel.length * 6.4 + 20)
    : 0;
  const whalePillX =
    chartModel.whaleAvgX !== null
      ? clamp(
          chartModel.whaleAvgX - whalePillWidth / 2,
          plotLeft,
          plotRight - whalePillWidth
        )
      : 0;

  const whaleOverlapsSpot =
    whaleLabel !== null &&
    whalePillX < spotPillX + spotPillWidth + 8 &&
    whalePillX + whalePillWidth + 8 > spotPillX;
  const whaleOverlapsUserOnRow2 =
    whaleLabel !== null &&
    userLabel !== null &&
    userPillY > spotPillY &&
    whalePillX < userPillX + userPillWidth + 8 &&
    whalePillX + whalePillWidth + 8 > userPillX;
  const whaleOverlapsUserOnRow1 =
    whaleLabel !== null &&
    userLabel !== null &&
    userPillY === spotPillY &&
    whalePillX < userPillX + userPillWidth + 8 &&
    whalePillX + whalePillWidth + 8 > userPillX;

  let whalePillY: number | null = null;
  if (whaleLabel && !compact) {
    if (!whaleOverlapsSpot && !whaleOverlapsUserOnRow1) {
      whalePillY = spotPillY;
    } else if (!whaleOverlapsUserOnRow2) {
      whalePillY = 38;
    } else {
      whalePillY = 66;
    }
  } else if (whaleLabel && compact && !userLabel && !whaleOverlapsSpot) {
    whalePillY = spotPillY;
  }

  return (
    <section
      className={`rounded-sm border border-[#1D232C] bg-[#10141B] ${
        compact ? "p-3.5" : "p-5 sm:p-6"
      }`}
      aria-label={`${tokenSymbol} Whale Cost-Basis Wall Chart`}
    >
      {/* Chart Header + Metric Mode Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B95A5]">
              Onchain Cost-Basis Distribution
            </span>
            {activeSelectedBucket && (
              <button
                type="button"
                onClick={handleClearSelection}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#F59E0B]/50 bg-[#F59E0B]/10 px-2 py-0.5 font-mono text-[10px] text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/20"
              >
                <FilterX className="h-3 w-3" />
                <span>
                  Filtered: {activeSelectedBucket.label} (
                  {activeSelectedBucket.holderCount})
                </span>
              </button>
            )}
          </div>
          {!compact && (
            <h2 className="mt-1 font-serif text-2xl font-medium tracking-tight text-[#F4F1EA]">
              {tokenSymbol} Whale Cost-Basis Wall
            </h2>
          )}
        </div>

        {/* Metric Toggle: USD Value ($) vs % of Total Supply */}
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Chart metric mode"
            className="inline-flex rounded-sm border border-[#1D232C] bg-[#090B0E] p-0.5"
          >
            <button
              type="button"
              onClick={() => setMetricMode("usd")}
              aria-pressed={metricMode === "usd"}
              className={`rounded-xs px-2.5 py-1 font-mono text-[11px] transition-colors ${
                metricMode === "usd"
                  ? "bg-[#151B24] text-[#F4F1EA] shadow-[inset_0_0_0_1px_#28313E]"
                  : "text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              USD Value ($)
            </button>
            <button
              type="button"
              onClick={() => setMetricMode("supply")}
              aria-pressed={metricMode === "supply"}
              className={`rounded-xs px-2.5 py-1 font-mono text-[11px] transition-colors ${
                metricMode === "supply"
                  ? "bg-[#151B24] text-[#F4F1EA] shadow-[inset_0_0_0_1px_#28313E]"
                  : "text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              % Supply
            </button>
          </div>
        </div>
      </div>

      {/* Editorial 4-Column Summary KPI Header Strip (Full Mode Only) */}
      {!compact && (
        <div className="mt-4 grid grid-cols-2 divide-y divide-[#1D232C] rounded-sm border border-[#1D232C] bg-[#0B0E13] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#10B981]">
              <TrendingUp className="h-3.5 w-3.5" />
              <span>In-Profit Overhang</span>
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F4F1EA]">
              {formatCompactUsd(profitOverhangUsd)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
              {formatPct(profitOverhangSupplyPct, 2)} supply ·{" "}
              {inProfitWhaleCount}{" "}
              {inProfitWhaleCount === 1 ? "whale" : "whales"}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#EF4444]">
              <TrendingDown className="h-3.5 w-3.5" />
              <span>Underwater Wall</span>
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F4F1EA]">
              {formatCompactUsd(underwaterResistanceUsd)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
              {formatPct(underwaterResistanceSupplyPct, 2)} supply ·{" "}
              {underwaterWhaleCount}{" "}
              {underwaterWhaleCount === 1 ? "whale" : "whales"}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
              <Crosshair className="h-3.5 w-3.5 text-[#F4F1EA]" />
              <span>Weighted Whale Basis</span>
            </div>
            <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums text-[#F4F1EA]">
              {formatUsdPrice(weightedWhaleCostBasisUsd)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
              {spotVsWhaleAvgPct !== null ? (
                <span
                  className={
                    spotVsWhaleAvgPct >= 0
                      ? "text-[#10B981]"
                      : "text-[#EF4444]"
                  }
                >
                  Spot {formatSignedPct(spotVsWhaleAvgPct, 1)} vs whale avg
                </span>
              ) : (
                "Insufficient weighted basis"
              )}
            </div>
          </div>

          <div className="p-3.5">
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
              <span>Cost-Basis Coverage</span>
              <span className="tabular-nums text-[#F4F1EA]">
                {formatPct(costBasisCoveragePct, 1)}
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1D232C]">
              <div
                className="h-full bg-[#F4F1EA] transition-all duration-300"
                style={{
                  width: `${clamp(costBasisCoveragePct, 0, 100)}%`,
                }}
              />
            </div>
            <div className="mt-2 font-mono text-[11px] text-[#8B95A5]">
              Priced share of tracked non-LP top-40 supply
            </div>
          </div>
        </div>
      )}

      {/* Zone Legend Strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-[#1D232C] ${
          compact ? "mt-2.5 pb-2" : "mt-4 pb-2.5"
        }`}
      >
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-[1px] bg-[#10B981]" />
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#10B981]">
            In-Profit Dump Overhang
          </span>
          {!compact && (
            <span className="hidden text-[11px] text-[#8B95A5] md:inline">
              · Bought below spot
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-[#8B95A5]">
          {weightedWhaleCostBasisUsd !== null &&
            weightedWhaleCostBasisUsd > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rotate-45 border border-[#94A3B8] bg-[#151B24]" />
                <span>
                  Whale Avg:{" "}
                  <strong className="font-medium tabular-nums text-[#F4F1EA]">
                    {formatUsdPrice(weightedWhaleCostBasisUsd)}
                  </strong>
                </span>
              </span>
            )}
          {userEntryLine && userEntryLine.priceUsd > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[#F59E0B]">
              <span className="inline-block h-2 w-2 rounded-full bg-[#F59E0B]" />
              <span>
                Your Entry:{" "}
                <strong className="font-semibold tabular-nums">
                  {formatUsdPrice(userEntryLine.priceUsd)}
                </strong>
                {userEntryLine.walletAddress
                  ? ` (${shortenAddress(userEntryLine.walletAddress)})`
                  : ""}
              </span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {!compact && (
            <span className="hidden text-[11px] text-[#8B95A5] md:inline">
              Bought above spot ·
            </span>
          )}
          <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#EF4444]">
            Underwater Breakeven Resistance
          </span>
          <span className="inline-block h-2 w-2 rounded-[1px] bg-[#EF4444]" />
        </div>
      </div>

      {/* Interactive Precision SVG Chart Container */}
      <div
        className={`relative select-none rounded-sm bg-[#0B0E13] ${
          compact ? "mt-2 pt-1" : "mt-3 pt-2"
        }`}
        onMouseLeave={() => setHoveredBucketId(null)}
      >
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className={`block h-auto w-full overflow-visible ${
              compact ? "min-w-[540px] sm:min-w-0" : "min-w-[660px] sm:min-w-0"
            }`}
            role="img"
            aria-label={`${tokenSymbol} whale cost-basis wall across 10 price-multiplier buckets`}
          >
          <defs>
            <linearGradient
              id={`greenBar-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor="#10B981" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.24" />
            </linearGradient>
            <linearGradient
              id={`greenBarActive-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor="#34D399" stopOpacity="1" />
              <stop offset="100%" stopColor="#10B981" stopOpacity="0.45" />
            </linearGradient>
            <linearGradient
              id={`redBar-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor="#EF4444" stopOpacity="0.92" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0.24" />
            </linearGradient>
            <linearGradient
              id={`redBarActive-${uid}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor="#F87171" stopOpacity="1" />
              <stop offset="100%" stopColor="#EF4444" stopOpacity="0.45" />
            </linearGradient>
            <filter
              id={`amberGlow-${uid}`}
              x="-40%"
              y="-10%"
              width="180%"
              height="120%"
            >
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle Left / Right Zone Ambient Backplates */}
          <rect
            x={plotLeft}
            y={plotTop}
            width={Math.max(0, chartModel.spotX - plotLeft)}
            height={plotHeight}
            fill="#10B981"
            fillOpacity="0.025"
          />
          <rect
            x={chartModel.spotX}
            y={plotTop}
            width={Math.max(0, plotRight - chartModel.spotX)}
            height={plotHeight}
            fill="#EF4444"
            fillOpacity="0.025"
          />

          {/* Horizontal Gridlines & Tabular Y-Axis Ticks */}
          {chartModel.yTicks.map((tick) => (
            <g key={tick.ratio}>
              <line
                x1={plotLeft}
                x2={plotRight}
                y1={tick.y}
                y2={tick.y}
                stroke={tick.ratio === 0 ? "#28313E" : "#1A212B"}
                strokeWidth={tick.ratio === 0 ? 1.2 : 1}
                strokeDasharray={tick.ratio === 0 ? undefined : "3 4"}
              />
              <text
                x={plotLeft - 10}
                y={tick.y + 4}
                textAnchor="end"
                fill="#A8B2C1"
                fontSize={compact ? 11 : 12}
                fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {metricMode === "usd"
                  ? tick.value === 0
                    ? "$0"
                    : formatCompactUsd(tick.value)
                  : tick.value === 0
                  ? "0%"
                  : `${tick.value >= 10 ? tick.value.toFixed(0) : tick.value.toFixed(1)}%`}
              </text>
            </g>
          ))}

          {/* Interactive Bucket Columns & Bars */}
          {chartModel.geometries.map((geo) => {
            const isGreen = geo.bucket.zone === "IN_PROFIT";
            const isHovered = hoveredBucketId === geo.bucket.id;
            const isSelected = Boolean(onSelectBucket) && selectedBucketId === geo.bucket.id;
            const isActive = isHovered || isSelected;
            const hasWhales = geo.bucket.holderCount > 0;
            const capColor = isGreen ? "#10B981" : "#EF4444";
            const fillId = isGreen
              ? isActive
                ? `url(#greenBarActive-${uid})`
                : `url(#greenBar-${uid})`
              : isActive
              ? `url(#redBarActive-${uid})`
              : `url(#redBar-${uid})`;

            const valueLabel =
              metricMode === "usd"
                ? formatCompactUsd(geo.bucket.valueUsd)
                : formatPct(geo.bucket.supplyPct, 1);

            return (
              <g
                key={geo.bucket.id}
                role={onSelectBucket ? "button" : undefined}
                tabIndex={0}
                aria-label={`${geo.bucket.label}: ${geo.bucket.holderCount} whales, ${formatCompactUsd(geo.bucket.valueUsd)}, ${formatPct(geo.bucket.supplyPct, 2)} of supply`}
                className={
                  onSelectBucket
                    ? "cursor-pointer outline-none"
                    : "outline-none"
                }
                onMouseEnter={() => setHoveredBucketId(geo.bucket.id)}
                onFocus={() => setHoveredBucketId(geo.bucket.id)}
                onBlur={() =>
                  setHoveredBucketId((curr) =>
                    curr === geo.bucket.id ? null : curr
                  )
                }
                onClick={() => handleBucketToggle(geo.bucket)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleBucketToggle(geo.bucket);
                  }
                }}
              >
                {/* Full-height column hover/selection hit target */}
                <rect
                  x={geo.slotStart}
                  y={plotTop}
                  width={geo.slotEnd - geo.slotStart}
                  height={plotHeight + (compact ? 42 : 62)}
                  fill={
                    isSelected
                      ? isGreen
                        ? "rgba(16, 185, 129, 0.08)"
                        : "rgba(239, 68, 68, 0.08)"
                      : isHovered
                      ? "rgba(244, 241, 234, 0.04)"
                      : "transparent"
                  }
                />

                {isSelected && (
                  <rect
                    x={geo.slotStart + 1}
                    y={plotTop + 1}
                    width={Math.max(0, geo.slotEnd - geo.slotStart - 2)}
                    height={plotHeight - 2}
                    fill="none"
                    stroke={capColor}
                    strokeOpacity="0.6"
                    strokeWidth="1"
                    strokeDasharray="3 3"
                  />
                )}

                {/* Bar Body */}
                {geo.barHeight > 0 ? (
                  <>
                    <rect
                      x={geo.barX}
                      y={geo.barY}
                      width={geo.barWidth}
                      height={geo.barHeight}
                      rx={1.5}
                      fill={fillId}
                    />
                    {/* Crisp 2px top luminous cap */}
                    <rect
                      x={geo.barX}
                      y={geo.barY}
                      width={geo.barWidth}
                      height={2.2}
                      fill={capColor}
                    />
                    {/* Value micro-label above bar */}
                    <text
                      x={geo.centerX}
                      y={Math.max(plotTop + 12, geo.barY - (compact ? 6 : 8))}
                      textAnchor="middle"
                      fill={isActive ? "#F4F1EA" : "#CBD5E1"}
                      fontSize={compact ? 10.5 : 11.5}
                      fontWeight={isActive ? 600 : 500}
                      fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {valueLabel}
                    </text>
                    {/* Whale count micro-tag inside or above bar in full mode */}
                    {!compact && geo.barHeight >= 24 && (
                      <text
                        x={geo.centerX}
                        y={geo.barY + 15}
                        textAnchor="middle"
                        fill="#090B0E"
                        fillOpacity="0.82"
                        fontSize={9.5}
                        fontWeight={700}
                        fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {geo.bucket.holderCount}w
                      </text>
                    )}
                  </>
                ) : (
                  /* Minimal honest empty-bucket baseline tick */
                  <rect
                    x={geo.barX}
                    y={plotBottom - 2}
                    width={geo.barWidth}
                    height={2}
                    fill="#1D232C"
                  />
                )}

                {/* X-Axis Primary Multiplier Label */}
                <text
                  x={geo.centerX}
                  y={plotBottom + (compact ? 20 : 22)}
                  textAnchor="middle"
                  fill={isActive ? "#F4F1EA" : hasWhales ? "#E2E8F0" : "#8B95A5"}
                  fontSize={compact ? 11 : 12}
                  fontWeight={isActive ? 600 : 500}
                  fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {getShortBucketLabel(geo.bucket)}
                </text>

                {/* X-Axis Secondary Dollar Price Reference (Full Mode) */}
                {!compact && (
                  <text
                    x={geo.centerX}
                    y={plotBottom + 40}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize={11}
                    fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {getCompactPriceTick(geo.bucket)}
                  </text>
                )}

                {/* Whale Count Tick Row (Full Mode) */}
                {!compact && (
                  <text
                    x={geo.centerX}
                    y={plotBottom + 57}
                    textAnchor="middle"
                    fill={
                      hasWhales
                        ? isGreen
                          ? "#10B981"
                          : "#EF4444"
                        : "#647082"
                    }
                    fillOpacity={hasWhales ? 0.9 : 0.75}
                    fontSize={10.5}
                    fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {hasWhales ? `${geo.bucket.holderCount} whale${geo.bucket.holderCount === 1 ? "" : "s"}` : "0"}
                  </text>
                )}
              </g>
            );
          })}

          {/* Weighted Whale Cost Basis Marker (Subtle Slate/Ivory Dotted Reference) */}
          {chartModel.whaleAvgX !== null && whaleLabel && (
            <g className="pointer-events-none">
              <line
                x1={chartModel.whaleAvgX}
                x2={chartModel.whaleAvgX}
                y1={whalePillY !== null ? whalePillY + 22 : plotTop}
                y2={plotBottom}
                stroke="#94A3B8"
                strokeWidth={1.25}
                strokeDasharray="2 3"
                strokeOpacity="0.85"
              />
              {/* Diamond anchor on baseline */}
              <polygon
                points={`${chartModel.whaleAvgX},${plotBottom - 4} ${chartModel.whaleAvgX + 4},${plotBottom} ${chartModel.whaleAvgX},${plotBottom + 4} ${chartModel.whaleAvgX - 4},${plotBottom}`}
                fill="#151B24"
                stroke="#CBD5E1"
                strokeWidth={1.2}
              />
              {whalePillY !== null && (
                <>
                  <rect
                    x={whalePillX}
                    y={whalePillY}
                    width={whalePillWidth}
                    height={21}
                    rx={2}
                    fill="#151B24"
                    stroke="#475569"
                    strokeWidth={1}
                  />
                  <text
                    x={whalePillX + whalePillWidth / 2}
                    y={whalePillY + 14}
                    textAnchor="middle"
                    fill="#CBD5E1"
                    fontSize={9.5}
                    fontWeight={500}
                    fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {whaleLabel}
                  </text>
                </>
              )}
            </g>
          )}

          {/* Crisp Vertical SPOT PRICE Divider */}
          <g className="pointer-events-none">
            <line
              x1={chartModel.spotX}
              x2={chartModel.spotX}
              y1={spotPillY + 23}
              y2={plotBottom + 4}
              stroke="#F59E0B"
              strokeOpacity={chartModel.userEntryX !== null ? 0.55 : 0.85}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <circle
              cx={chartModel.spotX}
              cy={plotTop}
              r={3}
              fill="#090B0E"
              stroke="#F59E0B"
              strokeWidth={1.5}
            />
            <rect
              x={spotPillX}
              y={spotPillY}
              width={spotPillWidth}
              height={22}
              rx={2}
              fill="#151B24"
              stroke="#F59E0B"
              strokeOpacity={chartModel.userEntryX !== null ? 0.65 : 0.9}
              strokeWidth={1}
            />
            <text
              x={spotPillX + spotPillWidth / 2}
              y={spotPillY + 14.5}
              textAnchor="middle"
              fill="#F4F1EA"
              fontSize={10}
              fontWeight={600}
              fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {spotLabel}
            </text>
          </g>

          {/* Hero Glowing Amber "YOUR ENTRY" Line (Active Wallet Overlay) */}
          {chartModel.userEntryX !== null && userLabel && (
            <g className="pointer-events-none">
              {/* Subtle vertical amber glow aura */}
              <line
                x1={chartModel.userEntryX}
                x2={chartModel.userEntryX}
                y1={userPillY + 24}
                y2={plotBottom}
                stroke="#F59E0B"
                strokeWidth={5}
                strokeOpacity={0.18}
              />
              {/* Crisp primary amber vertical rule */}
              <line
                x1={chartModel.userEntryX}
                x2={chartModel.userEntryX}
                y1={userPillY + 24}
                y2={plotBottom + 3}
                stroke="#F59E0B"
                strokeWidth={2.2}
                filter={`url(#amberGlow-${uid})`}
              />
              {/* Beacon diamond at top of plot */}
              <polygon
                points={`${chartModel.userEntryX},${plotTop - 5} ${chartModel.userEntryX + 5},${plotTop} ${chartModel.userEntryX},${plotTop + 5} ${chartModel.userEntryX - 5},${plotTop}`}
                fill="#F59E0B"
                stroke="#090B0E"
                strokeWidth={1.2}
              />
              {/* Baseline pointer triangle */}
              <polygon
                points={`${chartModel.userEntryX},${plotBottom + 1} ${chartModel.userEntryX - 4.5},${plotBottom + 8} ${chartModel.userEntryX + 4.5},${plotBottom + 8}`}
                fill="#F59E0B"
              />
              {/* High-contrast amber YOUR ENTRY badge */}
              <rect
                x={userPillX}
                y={userPillY}
                width={userPillWidth}
                height={24}
                rx={2}
                fill="#F59E0B"
              />
              <text
                x={userPillX + userPillWidth / 2}
                y={userPillY + 15.5}
                textAnchor="middle"
                fill="#090B0E"
                fontSize={10}
                fontWeight={700}
                fontFamily="var(--font-jetbrains-mono), ui-monospace, monospace"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {userLabel}
              </text>
            </g>
          )}
        </svg>
        </div>

        {/* Rich Interactive Hover / Focus Tooltip */}
        {hoveredGeo && (
          <div
            role="tooltip"
            className="pointer-events-none absolute top-3 z-20 w-72 max-w-[calc(100%-16px)] rounded-sm border border-[#28313E] bg-[#10141B]/95 p-3.5 shadow-2xl backdrop-blur-sm transition-all duration-100"
            style={{
              left:
                hoveredGeo.centerX / svgWidth > 0.56
                  ? `max(8px, calc(${(hoveredGeo.centerX / svgWidth) * 100}% - 304px))`
                  : `min(calc(100% - 296px), calc(${(hoveredGeo.centerX / svgWidth) * 100}% + 16px))`,
            }}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#1D232C] pb-2">
              <span
                className={`font-mono text-[10px] font-semibold uppercase tracking-[0.12em] ${
                  hoveredGeo.bucket.zone === "IN_PROFIT"
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {hoveredGeo.bucket.zone === "IN_PROFIT"
                  ? "In-Profit Dump Overhang"
                  : "Underwater Breakeven Resistance"}
              </span>
              <span className="rounded-xs border border-[#28313E] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#F4F1EA]">
                {hoveredGeo.bucket.holderCount}{" "}
                {hoveredGeo.bucket.holderCount === 1 ? "whale" : "whales"}
              </span>
            </div>

            <div className="mt-2">
              <div className="font-mono text-xs font-semibold text-[#F4F1EA]">
                {hoveredGeo.bucket.label}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                Entry range: {formatBucketPriceRange(hoveredGeo.bucket)}
              </div>
            </div>

            <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[#1D232C] pt-2.5 font-mono text-[11px] tabular-nums">
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[#8B95A5]">
                  {hoveredGeo.bucket.zone === "IN_PROFIT"
                    ? "Overhang Value"
                    : "Wall Value"}
                </dt>
                <dd className="mt-0.5 font-semibold text-[#F4F1EA]">
                  {formatCompactUsd(hoveredGeo.bucket.valueUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[#8B95A5]">
                  Total Supply
                </dt>
                <dd className="mt-0.5 font-semibold text-[#F4F1EA]">
                  {formatPct(hoveredGeo.bucket.supplyPct, 2)}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[#8B95A5]">
                  Cost Basis
                </dt>
                <dd className="mt-0.5 text-[#CBD5E1]">
                  {formatCompactUsd(hoveredGeo.bucket.costBasisUsd)}
                </dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase tracking-wider text-[#8B95A5]">
                  Unrealized PnL
                </dt>
                <dd
                  className={`mt-0.5 font-semibold ${
                    hoveredGeo.bucket.unrealizedPnlUsd >= 0
                      ? "text-[#10B981]"
                      : "text-[#EF4444]"
                  }`}
                >
                  {formatSignedUsd(hoveredGeo.bucket.unrealizedPnlUsd)}
                </dd>
              </div>
              <div className="col-span-2 flex items-center justify-between border-t border-[#1D232C] pt-1.5 text-[10px] text-[#8B95A5]">
                <span>Tracked Tokens</span>
                <span className="text-[#CBD5E1]">
                  {formatTokenAmount(hoveredGeo.bucket.tokenAmount)}{" "}
                  {tokenSymbol}
                </span>
              </div>
            </dl>

            {onSelectBucket && (
              <p className="mt-2 border-t border-[#1D232C] pt-1.5 font-sans text-[10px] text-[#8B95A5]">
                {selectedBucketId === hoveredGeo.bucket.id
                  ? "Click bar to clear whale ledger filter"
                  : "Click bar to filter whale ledger below"}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Footer Hint Bar (Full Mode) */}
      {!compact && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B95A5]">
          <p>
            Left of spot shows early whale supply sitting on unrealized profit
            (sell overhang). Right of spot shows underwater whales likely to
            sell near breakeven.
          </p>
          {onSelectBucket && (
            <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-[#8B95A5]">
              Click any bar to inspect whales
            </span>
          )}
        </div>
      )}
    </section>
  );
}

export default CostBasisWallChart;
