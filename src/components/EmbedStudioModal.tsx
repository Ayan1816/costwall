"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toPng } from "html-to-image";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  X,
} from "lucide-react";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  type CostWallBucket,
  type MarketRegimeLabel,
  type TokenObservatoryResponse,
  type WalletOverlayFoundResponse,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatTimestampUtc,
  formatUsdPrice,
  parseQuoteSymbolFromPoolName,
  shortenAddress,
} from "@/lib/format";
import {
  CARD_TOKEN_LOGO_ATTR,
  exportCardToPngWithFallback,
  resolveCardLogoUrl,
} from "@/lib/card-export";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

export interface EmbedStudioModalProps {
  open: boolean;
  onClose: () => void;
  data: TokenObservatoryResponse;
  activeOverlay?: WalletOverlayFoundResponse | null;
}

type StudioTab = "card" | "embed";
type EmbedHeight = 420 | 480 | 540;

const EMBED_HEIGHTS: readonly EmbedHeight[] = [420, 480, 540];

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 675;

const BUCKET_SHORT_TICKS: Record<string, string> = {
  in_profit_gt_75: "<0.25×",
  in_profit_50_75: "0.25–0.5×",
  in_profit_25_50: "0.5–0.75×",
  in_profit_10_25: "0.75–0.9×",
  in_profit_0_10: "0.9–1.0×",
  underwater_0_10: "1.0–1.1×",
  underwater_10_25: "1.1–1.25×",
  underwater_25_50: "1.25–1.5×",
  underwater_50_100: "1.5–2.0×",
  underwater_gt_100: ">2.0×",
};

const RATIO_EDGES: readonly [number, number][] = [
  [0, 0.25],
  [0.25, 0.5],
  [0.5, 0.75],
  [0.75, 0.9],
  [0.9, 1.0],
  [1.0, 1.1],
  [1.1, 1.25],
  [1.25, 1.5],
  [1.5, 2.0],
  [2.0, 4.0],
];

const REGIME_STYLES: Record<
  MarketRegimeLabel,
  {
    accent: string;
    bg: string;
    border: string;
    text: string;
  }
> = {
  "Healthy Accumulation": {
    accent: "#10B981",
    bg: "rgba(16, 185, 129, 0.12)",
    border: "rgba(16, 185, 129, 0.35)",
    text: "#34D399",
  },
  "Retail Exit-Liquidity": {
    accent: "#F59E0B",
    bg: "rgba(245, 158, 11, 0.12)",
    border: "rgba(245, 158, 11, 0.35)",
    text: "#FBBF24",
  },
  "Whale Capitulation": {
    accent: "#EF4444",
    bg: "rgba(239, 68, 68, 0.12)",
    border: "rgba(239, 68, 68, 0.35)",
    text: "#F87171",
  },
  "Insufficient Data": {
    accent: "#8B95A5",
    bg: "rgba(139, 149, 165, 0.12)",
    border: "rgba(139, 149, 165, 0.3)",
    text: "#A8B2C1",
  },
};

const subscribeNoop = () => () => {};

function getClientOrigin(): string {
  return window.location.origin;
}

function getServerOrigin(): string {
  return "https://costwall.vercel.app";
}

function computeEntryPlotFraction(
  entryPriceUsd: number,
  currentPriceUsd: number
): number | null {
  if (
    !Number.isFinite(entryPriceUsd) ||
    !Number.isFinite(currentPriceUsd) ||
    entryPriceUsd <= 0 ||
    currentPriceUsd <= 0
  ) {
    return null;
  }

  const ratio = entryPriceUsd / currentPriceUsd;
  if (Math.abs(ratio - 1) < 1e-6) {
    return 0.5;
  }

  for (let i = 0; i < RATIO_EDGES.length; i++) {
    const [low, high] = RATIO_EDGES[i];
    if (ratio <= high || i === RATIO_EDGES.length - 1) {
      const clamped = Math.min(high, Math.max(low, ratio));
      const within = high > low ? (clamped - low) / (high - low) : 0.5;
      return Math.min(0.98, Math.max(0.02, (i + within) / RATIO_EDGES.length));
    }
  }

  return 0.5;
}

function getMonogram(symbol: string, name: string): string {
  const clean = (symbol || name || "CW").replace(/[^a-zA-Z0-9]/g, "");
  return (clean.slice(0, 3) || "CW").toUpperCase();
}

function sanitizeFilenameSegment(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "token";
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

interface CardMiniWallSvgProps {
  buckets: CostWallBucket[];
  currentPriceUsd: number | null;
  userEntryPriceUsd: number | null;
}

function CardMiniWallSvg({
  buckets,
  currentPriceUsd,
  userEntryPriceUsd,
}: CardMiniWallSvgProps) {
  const hasBuckets = buckets.length > 0 && buckets.some((b) => b.holderCount > 0);
  const svgW = 1096;
  const svgH = 178;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 30;
  const padBottom = 34;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;
  const baselineY = padTop + plotH;
  const spotX = padLeft + plotW / 2;

  if (!hasBuckets || !currentPriceUsd || currentPriceUsd <= 0) {
    return (
      <div
        className="flex h-[178px] w-full flex-col items-center justify-center rounded-lg border border-[#1D232C] bg-[#0B0E13] px-6 text-center"
        style={{ borderColor: "#1D232C", backgroundColor: "#0B0E13" }}
      >
        <p className="font-serif text-[16px] text-[#F4F1EA]">
          No priced whale cost-basis clusters available
        </p>
        <p className="mt-1 font-sans text-[12px] text-[#8B95A5]">
          CoinGecko did not return positive DEX average buy prices for non-LP top-40 holders on this token.
        </p>
      </div>
    );
  }

  const maxValue = Math.max(
    ...buckets.map((b) => (Number.isFinite(b.valueUsd) ? b.valueUsd : 0)),
    1
  );
  const count = buckets.length;
  const slotW = plotW / count;
  const barGap = 10;
  const barW = Math.max(24, slotW - barGap);

  const entryFraction =
    userEntryPriceUsd !== null
      ? computeEntryPlotFraction(userEntryPriceUsd, currentPriceUsd)
      : null;
  const entryX = entryFraction !== null ? padLeft + entryFraction * plotW : null;

  return (
    <svg
      viewBox={`0 0 ${svgW} ${svgH}`}
      width={svgW}
      height={svgH}
      className="block h-[178px] w-full"
      role="img"
      aria-label="Whale Cost-Basis Wall distribution chart"
    >
      {/* Subtle horizontal grid hairlines */}
      {[0.25, 0.5, 0.75, 1].map((frac) => {
        const y = baselineY - frac * plotH;
        return (
          <line
            key={frac}
            x1={padLeft}
            y1={y}
            x2={svgW - padRight}
            y2={y}
            stroke="#1D232C"
            strokeWidth={1}
            strokeDasharray={frac === 1 ? undefined : "2 4"}
          />
        );
      })}

      {/* Zone side headers */}
      <text
        x={padLeft + 4}
        y={16}
        fill="#10B981"
        fontSize={10}
        fontWeight={600}
        letterSpacing="0.12em"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        ◀ IN-PROFIT DUMP OVERHANG (BOUGHT BELOW SPOT)
      </text>
      <text
        x={svgW - padRight - 4}
        y={16}
        textAnchor="end"
        fill="#EF4444"
        fontSize={10}
        fontWeight={600}
        letterSpacing="0.12em"
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        UNDERWATER BREAKEVEN RESISTANCE (BOUGHT ABOVE SPOT) ▶
      </text>

      {/* 10 Cost-Basis Buckets */}
      {buckets.map((bucket, idx) => {
        const xCenter = padLeft + (idx + 0.5) * slotW;
        const x = xCenter - barW / 2;
        const ratio = bucket.valueUsd > 0 ? bucket.valueUsd / maxValue : 0;
        const barH = bucket.holderCount > 0 ? Math.max(6, ratio * (plotH - 12)) : 2;
        const y = baselineY - barH;
        const isProfit = bucket.zone === "IN_PROFIT";
        const fill =
          bucket.holderCount === 0
            ? "#1A2029"
            : isProfit
            ? "#10B981"
            : "#EF4444";
        const fillOpacity = bucket.holderCount === 0 ? 0.55 : 0.85;
        const shortTick = BUCKET_SHORT_TICKS[bucket.id] ?? bucket.label;

        return (
          <g key={bucket.id}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={barH}
              rx={2}
              fill={fill}
              fillOpacity={fillOpacity}
            />
            {bucket.holderCount > 0 && (
              <text
                x={xCenter}
                y={Math.max(padTop + 10, y - 5)}
                textAnchor="middle"
                fill={isProfit ? "#6EE7B7" : "#FCA5A5"}
                fontSize={10}
                fontWeight={600}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {formatCompactUsd(bucket.valueUsd)}
              </text>
            )}
            <text
              x={xCenter}
              y={baselineY + 15}
              textAnchor="middle"
              fill="#8B95A5"
              fontSize={9.5}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
            >
              {shortTick}
            </text>
            {bucket.holderCount > 0 && (
              <text
                x={xCenter}
                y={baselineY + 28}
                textAnchor="middle"
                fill="#647082"
                fontSize={8.5}
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {bucket.holderCount}w · {formatPct(bucket.supplyPct, 1)}
              </text>
            )}
          </g>
        );
      })}

      {/* Baseline */}
      <line
        x1={padLeft}
        y1={baselineY}
        x2={svgW - padRight}
        y2={baselineY}
        stroke="#28313E"
        strokeWidth={1}
      />

      {/* Spot Divider */}
      <line
        x1={spotX}
        y1={padTop - 4}
        x2={spotX}
        y2={baselineY + 3}
        stroke="#F4F1EA"
        strokeWidth={1.5}
        strokeDasharray="4 3"
      />
      <rect
        x={spotX - 58}
        y={padTop - 16}
        width={116}
        height={18}
        rx={3}
        fill="#151B24"
        stroke="#F4F1EA"
        strokeOpacity={0.45}
        strokeWidth={1}
      />
      <text
        x={spotX}
        y={padTop - 4}
        textAnchor="middle"
        fill="#F4F1EA"
        fontSize={9.5}
        fontWeight={600}
        fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
      >
        SPOT {formatUsdPrice(currentPriceUsd)}
      </text>

      {/* Active User Entry Marker */}
      {entryX !== null && userEntryPriceUsd !== null && (
        <g>
          <line
            x1={entryX}
            y1={padTop + 4}
            x2={entryX}
            y2={baselineY + 3}
            stroke="#F59E0B"
            strokeWidth={2.5}
          />
          <circle cx={entryX} cy={baselineY} r={4} fill="#F59E0B" />
          <rect
            x={Math.min(svgW - padRight - 134, Math.max(padLeft, entryX - 67))}
            y={padTop + 6}
            width={134}
            height={20}
            rx={3}
            fill="#F59E0B"
          />
          <text
            x={Math.min(svgW - padRight - 67, Math.max(padLeft + 67, entryX))}
            y={padTop + 19}
            textAnchor="middle"
            fill="#090B0E"
            fontSize={9.5}
            fontWeight={700}
            fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
          >
            YOUR ENTRY {formatUsdPrice(userEntryPriceUsd)}
          </text>
        </g>
      )}
    </svg>
  );
}

export function EmbedStudioModal({
  open,
  onClose,
  data,
  activeOverlay = null,
}: EmbedStudioModalProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>("card");
  const [embedHeight, setEmbedHeight] = useState<EmbedHeight>(480);
  const [includeOverlayInCard, setIncludeOverlayInCard] = useState(true);
  const [exportStatus, setExportStatus] = useState<
    "idle" | "exporting" | "exported" | "error"
  >("idle");
  const [exportError, setExportError] = useState<string | null>(null);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [previewWidth, setPreviewWidth] = useState(840);
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);

  const previewViewportRef = useRef<HTMLDivElement | null>(null);
  const exportCardRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const exportTimerRef = useRef<number | null>(null);

  const origin = useSyncExternalStore(
    subscribeNoop,
    getClientOrigin,
    getServerOrigin
  );

  // Close on Escape and lock body scroll while open
  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  // Measure responsive preview viewport width via ResizeObserver (async callback)
  useEffect(() => {
    if (!open || activeTab !== "card") return;
    const node = previewViewportRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (typeof width === "number" && width > 0) {
        setPreviewWidth(width);
      }
    });

    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [open, activeTab]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const isSpoofOrIlliquid = Boolean(
    data.poolIntegrity?.isIlliquidOrSuspectedSpoof
  );
  const isSuspectedSpoof = Boolean(data.poolIntegrity?.isSuspectedSpoof);

  const hasUsableOverlay = Boolean(
    activeOverlay && activeOverlay.found && activeOverlay.hasCostBasis && activeOverlay.entryLine
  );
  const showOverlayInCard =
    !isSpoofOrIlliquid && hasUsableOverlay && includeOverlayInCard;

  const scale = useMemo(() => {
    const safeWidth = Math.max(260, previewWidth);
    return Math.min(1, safeWidth / CARD_WIDTH);
  }, [previewWidth]);

  const scaledHeight = Math.round(CARD_HEIGHT * scale);

  const embedPath = `/embed/${encodeURIComponent(data.token.address)}`;
  const embedSnippet = useMemo(() => {
    const safeTitle = escapeHtmlAttribute(
      `CostWall — ${data.token.symbol} Cost-Basis Wall`
    );
    const fullUrl = `${origin}${embedPath}`;
    return `<iframe\n  src="${fullUrl}"\n  title="${safeTitle}"\n  width="100%"\n  height="${embedHeight}"\n  style="border:1px solid #1D232C;border-radius:12px;background:#090B0E;"\n  loading="lazy"\n></iframe>`;
  }, [origin, embedPath, data.token.symbol, embedHeight]);

  const safeLogoUrl = useMemo(
    () => resolveCardLogoUrl(data.token.imageUrl),
    [data.token.imageUrl]
  );
  const shouldRenderTokenLogo = Boolean(
    safeLogoUrl && failedLogoUrl !== safeLogoUrl
  );

  const handleExportPng = useCallback(async () => {
    const node = exportCardRef.current;
    if (!node || exportStatus === "exporting") return;

    setExportStatus("exporting");
    setExportError(null);

    try {
      const { dataUrl, usedMonogramFallback } =
        await exportCardToPngWithFallback(node, toPng, {
          width: CARD_WIDTH,
          height: CARD_HEIGHT,
          pixelRatio: 1,
          backgroundColor: "#090B0E",
          style: {
            transform: "none",
          },
        });

      if (usedMonogramFallback && safeLogoUrl) {
        setFailedLogoUrl(safeLogoUrl);
      }

      const link = document.createElement("a");
      const symbolSlug = sanitizeFilenameSegment(data.token.symbol);
      link.download = `costwall-${symbolSlug}-card.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      setExportStatus("exported");
      if (exportTimerRef.current !== null) {
        window.clearTimeout(exportTimerRef.current);
      }
      exportTimerRef.current = window.setTimeout(() => {
        setExportStatus("idle");
      }, 2800);
    } catch (err) {
      setExportStatus("error");
      setExportError(
        err instanceof Error
          ? `PNG export failed: ${err.message}`
          : "Unable to export PNG image in this browser session."
      );
    }
  }, [data.token.symbol, exportStatus, safeLogoUrl]);

  const handleCopyEmbed = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopiedEmbed(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedEmbed(false);
      }, 2200);
    } catch {
      // Fallback for restricted clipboard contexts
      setCopiedEmbed(false);
    }
  }, [embedSnippet]);

  if (!open) return null;

  const regimeStyle = REGIME_STYLES[data.regime.classification];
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
  const priceChange = data.token.priceChange24hPct;
  const spotPriceUsd = data.costWall.hasValidPrice
    ? data.costWall.currentPriceUsd
    : data.token.priceUsd;
  const monogram = getMonogram(data.token.symbol, data.token.name);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040507]/85 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="embed-studio-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[#28313E] bg-[#0E1218] text-[#F4F1EA] shadow-2xl">
        {/* Modal Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1D232C] bg-[#10141B] px-5 py-4 sm:px-6">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#8B95A5]">
              Media &amp; Distribution Studio
            </p>
            <h2
              id="embed-studio-title"
              className="mt-0.5 font-serif text-2xl font-semibold tracking-tight text-[#F4F1EA]"
            >
              Export &amp; Embed — {data.token.name}{" "}
              <span className="font-mono text-base font-normal text-[#8B95A5]">
                ({data.token.symbol})
              </span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Media & Embed Studio"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#1D232C] bg-[#151B24] text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1D232C] bg-[#0B0E13] px-5 py-3 sm:px-6"
          role="tablist"
          aria-label="Studio export modes"
        >
          <div className="inline-flex rounded-lg border border-[#1D232C] bg-[#10141B] p-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "card"}
              onClick={() => setActiveTab("card")}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                activeTab === "card"
                  ? "bg-[#151B24] text-[#F4F1EA] shadow-sm ring-1 ring-[#28313E]"
                  : "text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5 text-[#F59E0B]" />
              X / Twitter Card (1200×675 PNG)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "embed"}
              onClick={() => setActiveTab("embed")}
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                activeTab === "embed"
                  ? "bg-[#151B24] text-[#F4F1EA] shadow-sm ring-1 ring-[#28313E]"
                  : "text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              <Code2 className="h-3.5 w-3.5 text-[#10B981]" />
              Live Embeddable Widget (&lt;iframe&gt;)
            </button>
          </div>

          <span className="font-mono text-[11px] text-[#8B95A5]">
            100% live CoinGecko snapshot · {formatTimestampUtc(data.provenance.fetchedAt)}
          </span>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {activeTab === "card" ? (
            <div className="space-y-5">
              {/* Responsive Viewport Scaling Exact 1200x675 Export Canvas */}
              <div
                ref={previewViewportRef}
                className="w-full overflow-hidden rounded-lg border border-[#1D232C] bg-[#06080A] p-2 sm:p-3"
              >
                <div
                  className="relative mx-auto overflow-hidden rounded border border-[#1D232C]"
                  style={{
                    width: `${Math.round(CARD_WIDTH * scale)}px`,
                    height: `${scaledHeight}px`,
                  }}
                >
                  <div
                    style={{
                      width: `${CARD_WIDTH}px`,
                      height: `${CARD_HEIGHT}px`,
                      transform: `scale(${scale})`,
                      transformOrigin: "top left",
                    }}
                  >
                    {/* EXACT 1200x675 PIXEL EXPORT NODE (UNTRANSFORMED FOR html-to-image) */}
                    <div
                      ref={exportCardRef}
                      className="flex flex-col justify-between bg-[#090B0E] text-[#F4F1EA]"
                      style={{
                        width: `${CARD_WIDTH}px`,
                        height: `${CARD_HEIGHT}px`,
                        backgroundColor: "#090B0E",
                        color: "#F4F1EA",
                        borderTop: `4px solid ${
                          isSpoofOrIlliquid
                            ? isSuspectedSpoof
                              ? "#EF4444"
                              : "#F59E0B"
                            : regimeStyle.accent
                        }`,
                        padding: "26px 34px 20px 34px",
                        boxSizing: "border-box",
                      }}
                    >
                      {/* Top Masthead Strip */}
                      <div
                        className="flex items-center justify-between border-b pb-3"
                        style={{ borderColor: "#1D232C" }}
                      >
                        <div className="flex items-center gap-3">
                          <span className="font-serif text-[22px] font-semibold tracking-tight text-[#F4F1EA]">
                            CostWall
                          </span>
                          <span
                            className="h-4 w-px"
                            style={{ backgroundColor: "#28313E" }}
                          />
                          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8B95A5]">
                            SOLANA WHALE COST-BASIS OBSERVATORY
                          </span>
                        </div>
                        <div className="flex items-center gap-4 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                          <span>MINT {shortenAddress(data.token.address, 6, 6)}</span>
                          <span style={{ color: "#28313E" }}>|</span>
                          <span>{formatTimestampUtc(data.provenance.fetchedAt)}</span>
                        </div>
                      </div>

                      {/* Hero Identity + Price + Regime Pill */}
                      <div className="mt-3.5 flex items-center justify-between gap-6">
                        <div className="flex items-center gap-4">
                          {/* Token Logo loaded via same-origin /api/logo proxy with graceful monogram fallback */}
                          <div
                            className="relative flex h-[58px] w-[58px] shrink-0 items-center justify-center overflow-hidden rounded-xl border font-serif text-[20px] font-semibold tracking-tight text-[#F4F1EA]"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#28313E",
                            }}
                          >
                            <span aria-hidden={shouldRenderTokenLogo}>
                              {monogram}
                            </span>
                            {shouldRenderTokenLogo && safeLogoUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={safeLogoUrl}
                                alt={`${data.token.name} logo`}
                                crossOrigin="anonymous"
                                referrerPolicy="no-referrer"
                                {...{ [CARD_TOKEN_LOGO_ATTR]: "true" }}
                                onError={() => setFailedLogoUrl(safeLogoUrl)}
                                className="absolute inset-0 h-full w-full object-cover"
                                style={{
                                  backgroundColor: "#10141B",
                                }}
                              />
                            )}
                          </div>
                          <div>
                            <div className="flex items-center gap-3">
                              <span className="max-w-[360px] truncate font-serif text-[36px] font-semibold leading-none tracking-tight text-[#F4F1EA]">
                                {data.token.name}
                              </span>
                              <span
                                className="rounded border px-2 py-0.5 font-mono text-[13px] font-medium uppercase tracking-wider text-[#A8B2C1]"
                                style={{
                                  backgroundColor: "#151B24",
                                  borderColor: "#28313E",
                                }}
                              >
                                {data.token.symbol}
                              </span>
                              {isSpoofOrIlliquid && (
                                <span
                                  className="inline-flex items-center gap-1.5 rounded border px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.12em]"
                                  style={{
                                    backgroundColor: isSuspectedSpoof
                                      ? "rgba(239, 68, 68, 0.16)"
                                      : "rgba(245, 158, 11, 0.16)",
                                    borderColor: isSuspectedSpoof
                                      ? "rgba(239, 68, 68, 0.65)"
                                      : "rgba(245, 158, 11, 0.65)",
                                    color: isSuspectedSpoof
                                      ? "#FCA5A5"
                                      : "#FDE68A",
                                  }}
                                >
                                  <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                    <line x1="12" y1="9" x2="12" y2="13" />
                                    <line x1="12" y1="17" x2="12.01" y2="17" />
                                  </svg>
                                  SUSPECTED SPOOF / ILLIQUID
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex items-center gap-3">
                              <span className="font-mono text-[26px] font-semibold leading-none tabular-nums text-[#F4F1EA]">
                                {formatUsdPrice(spotPriceUsd)}
                              </span>
                              {priceChange !== null && (
                                <span
                                  className="rounded px-2 py-0.5 font-mono text-[13px] font-semibold tabular-nums"
                                  style={{
                                    backgroundColor:
                                      priceChange >= 0
                                        ? "rgba(16, 185, 129, 0.14)"
                                        : "rgba(239, 68, 68, 0.14)",
                                    color:
                                      priceChange >= 0 ? "#34D399" : "#F87171",
                                  }}
                                >
                                  {formatSignedPct(priceChange, 2)} (24h)
                                </span>
                              )}
                              {isSpoofOrIlliquid ? (
                                <span
                                  className="font-mono text-[12px] font-semibold tabular-nums"
                                  style={{
                                    color: isSuspectedSpoof
                                      ? "#F87171"
                                      : "#FBBF24",
                                  }}
                                >
                                  FDV: Suppressed · Suspected spoof / low volume
                                </span>
                              ) : (
                                data.token.marketCapUsd !== null && (
                                  <span className="font-mono text-[12px] tabular-nums text-[#8B95A5]">
                                    MCap {formatCompactUsd(data.token.marketCapUsd)}
                                  </span>
                                )
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Regime Classification Badge */}
                        <div
                          className="shrink-0 rounded-lg border px-4 py-2.5 text-right"
                          style={{
                            backgroundColor: regimeStyle.bg,
                            borderColor: regimeStyle.border,
                            minWidth: "280px",
                          }}
                        >
                          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B95A5]">
                            HEURISTIC REGIME · {data.regime.confidence.replace("_", " ")}
                          </div>
                          <div
                            className="mt-1 font-serif text-[22px] font-semibold leading-tight"
                            style={{ color: regimeStyle.text }}
                          >
                            {data.regime.classification}
                          </div>
                          <div className="mt-1.5 flex items-center justify-end gap-2 font-mono text-[10px] tabular-nums text-[#A8B2C1]">
                            <span style={{ color: "#34D399" }}>
                              Acc {data.regime.normalizedScores.healthyAccumulation}%
                            </span>
                            <span>·</span>
                            <span style={{ color: "#FBBF24" }}>
                              Exit {data.regime.normalizedScores.retailExitLiquidity}%
                            </span>
                            <span>·</span>
                            <span style={{ color: "#F87171" }}>
                              Cap {data.regime.normalizedScores.whaleCapitulation}%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Crisp SVG Cost-Basis Wall Mini Visualization (Suppressed on Spoof / Illiquid Pools) */}
                      <div
                        className="mt-3.5 rounded-lg border px-4 py-2"
                        style={{
                          backgroundColor: "#10141B",
                          borderColor: isSpoofOrIlliquid
                            ? isSuspectedSpoof
                              ? "rgba(239, 68, 68, 0.45)"
                              : "rgba(245, 158, 11, 0.45)"
                            : "#1D232C",
                        }}
                      >
                        {isSpoofOrIlliquid ? (
                          <div
                            className="flex h-[178px] w-full flex-col items-center justify-center rounded-md border border-dashed px-8 text-center"
                            style={{
                              backgroundColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.06)"
                                : "rgba(245, 158, 11, 0.06)",
                              borderColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.5)"
                                : "rgba(245, 158, 11, 0.5)",
                            }}
                          >
                            <div
                              className="flex h-10 w-10 items-center justify-center rounded-md border"
                              style={{
                                backgroundColor: isSuspectedSpoof
                                  ? "rgba(239, 68, 68, 0.14)"
                                  : "rgba(245, 158, 11, 0.14)",
                                borderColor: isSuspectedSpoof
                                  ? "rgba(239, 68, 68, 0.5)"
                                  : "rgba(245, 158, 11, 0.5)",
                                color: isSuspectedSpoof ? "#F87171" : "#FBBF24",
                              }}
                            >
                              <svg
                                width="20"
                                height="20"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                <line x1="12" y1="9" x2="12" y2="13" />
                                <line x1="12" y1="17" x2="12.01" y2="17" />
                              </svg>
                            </div>
                            <p className="mt-2.5 font-serif text-[20px] font-semibold text-[#F4F1EA]">
                              Cost-Basis Wall Suppressed — Suspected Spoof / Illiquid Pricing
                            </p>
                            <p className="mt-1 max-w-[780px] font-sans text-[12.5px] leading-relaxed text-[#CBD5E1]">
                              Top-40 whale cost-basis bands and inflated USD overhang / FDV figures are suppressed because this pool exhibits suspected spoofed reserves or minimal real trading volume.
                            </p>
                            {data.poolIntegrity?.warningDetail && (
                              <p
                                className="mt-1.5 font-mono text-[11px]"
                                style={{
                                  color: isSuspectedSpoof ? "#FCA5A5" : "#FDE68A",
                                }}
                              >
                                {data.poolIntegrity.warningDetail}
                              </p>
                            )}
                          </div>
                        ) : (
                          <CardMiniWallSvg
                            buckets={data.costWall.buckets}
                            currentPriceUsd={spotPriceUsd}
                            userEntryPriceUsd={
                              showOverlayInCard && activeOverlay?.entryLine
                                ? activeOverlay.entryLine.priceUsd
                                : null
                            }
                          />
                        )}
                      </div>

                      {/* 4 Headline Metric Cells */}
                      {isSpoofOrIlliquid ? (
                        <div className="mt-3 grid grid-cols-4 gap-3">
                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.08)"
                                : "rgba(245, 158, 11, 0.08)",
                              borderColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.45)"
                                : "rgba(245, 158, 11, 0.45)",
                            }}
                          >
                            <div
                              className="font-mono text-[10px] uppercase tracking-[0.14em]"
                              style={{
                                color: isSuspectedSpoof ? "#F87171" : "#FBBF24",
                              }}
                            >
                              Market Cap / FDV
                            </div>
                            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-[#A8B2C1]">
                              Suppressed
                            </div>
                            <div
                              className="mt-0.5 truncate font-mono text-[11px]"
                              style={{
                                color: isSuspectedSpoof ? "#F87171" : "#FBBF24",
                              }}
                            >
                              Suspected spoof / low volume
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.08)"
                                : "rgba(245, 158, 11, 0.08)",
                              borderColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.45)"
                                : "rgba(245, 158, 11, 0.45)",
                            }}
                          >
                            <div
                              className="font-mono text-[10px] uppercase tracking-[0.14em]"
                              style={{
                                color: isSuspectedSpoof ? "#F87171" : "#FBBF24",
                              }}
                            >
                              Cost-Basis Wall
                            </div>
                            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-[#A8B2C1]">
                              Suppressed
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] text-[#8B95A5]">
                              Overhang / Liq: N/A
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.08)"
                                : "rgba(245, 158, 11, 0.08)",
                              borderColor: isSuspectedSpoof
                                ? "rgba(239, 68, 68, 0.45)"
                                : "rgba(245, 158, 11, 0.45)",
                            }}
                          >
                            <div
                              className="font-mono text-[10px] uppercase tracking-[0.14em]"
                              style={{
                                color: isSuspectedSpoof ? "#F87171" : "#FBBF24",
                              }}
                            >
                              Actual {quoteSymbol} Depth
                            </div>
                            <div
                              className="mt-1 font-mono text-[20px] font-semibold tabular-nums"
                              style={{
                                color: isSuspectedSpoof ? "#FCA5A5" : "#FDE68A",
                              }}
                            >
                              {quoteReserveUsd !== null
                                ? formatCompactUsd(quoteReserveUsd)
                                : "Unverified"}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[#8B95A5]">
                              CG reported {formatCompactUsd(poolLiquidityUsd)}
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#1D232C",
                            }}
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                              Real 24h Volume
                            </div>
                            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-[#F4F1EA]">
                              {formatCompactUsd(volume24hUsd)}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] text-[#8B95A5]">
                              Observed DEX spot turnover
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-3 grid grid-cols-4 gap-3">
                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#1D232C",
                            }}
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                              In-Profit Overhang
                            </div>
                            <div
                              className="mt-1 font-mono text-[20px] font-semibold tabular-nums"
                              style={{ color: "#10B981" }}
                            >
                              {formatCompactUsd(data.costWall.profitOverhangUsd)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                              {formatPct(data.costWall.profitOverhangSupplyPct, 2)} supply ·{" "}
                              {data.costWall.inProfitWhaleCount} whales
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#1D232C",
                            }}
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                              Underwater Wall
                            </div>
                            <div
                              className="mt-1 font-mono text-[20px] font-semibold tabular-nums"
                              style={{ color: "#EF4444" }}
                            >
                              {formatCompactUsd(data.costWall.underwaterResistanceUsd)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                              {formatPct(
                                data.costWall.underwaterResistanceSupplyPct,
                                2
                              )}{" "}
                              supply · {data.costWall.underwaterWhaleCount} whales
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#1D232C",
                            }}
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                              Weighted Whale Basis
                            </div>
                            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums text-[#F4F1EA]">
                              {formatUsdPrice(data.costWall.weightedWhaleCostBasisUsd)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                              Spot vs. basis{" "}
                              {formatSignedPct(
                                data.costWall.currentPriceVsWeightedCostBasisPct,
                                1
                              )}
                            </div>
                          </div>

                          <div
                            className="rounded-lg border px-3.5 py-2.5"
                            style={{
                              backgroundColor: "#10141B",
                              borderColor: "#1D232C",
                            }}
                          >
                            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                              Overhang / Liquidity
                            </div>
                            <div
                              className="mt-1 font-mono text-[20px] font-semibold tabular-nums"
                              style={{ color: "#F59E0B" }}
                            >
                              {data.costWall.overhangToLiquidityRatio !== null
                                ? `${data.costWall.overhangToLiquidityRatio.toFixed(2)}×`
                                : "—"}
                            </div>
                            <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-[#8B95A5]">
                              Pool Liq {formatCompactUsd(poolLiquidityUsd)}
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Wallet Verdict Quote (if active) or Regime Takeaway */}
                      <div
                        className="mt-3 flex items-center gap-3 rounded-lg border-l-[3px] px-3.5 py-2"
                        style={{
                          backgroundColor: "#10141B",
                          borderLeftColor: showOverlayInCard
                            ? "#F59E0B"
                            : regimeStyle.accent,
                        }}
                      >
                        <span
                          className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-[0.16em]"
                          style={{
                            color: showOverlayInCard
                              ? "#F59E0B"
                              : regimeStyle.text,
                          }}
                        >
                          {showOverlayInCard ? "WALLET VERDICT" : "OBSERVATORY NOTE"}
                        </span>
                        <p className="line-clamp-2 font-serif text-[13.5px] italic leading-snug text-[#F4F1EA]">
                          {showOverlayInCard && activeOverlay
                            ? activeOverlay.insight
                            : data.regime.summary}
                        </p>
                      </div>

                      {/* Compliant Bottom Attribution + Disclaimer Bar */}
                      <div
                        className="mt-3 flex items-center justify-between gap-6 border-t pt-2.5"
                        style={{ borderColor: "#1D232C" }}
                      >
                        <div className="flex shrink-0 items-center gap-2">
                          <CoinGeckoAttribution variant="export" />
                          <span className="font-mono text-[10px] text-[#8B95A5]">
                            coingecko.com
                          </span>
                        </div>
                        <p className="text-right font-sans text-[9.5px] leading-tight text-[#8B95A5]">
                          {COSTWALL_HEURISTIC_DISCLAIMER}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Controls & Export Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#1D232C] bg-[#10141B] px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-xs text-[#8B95A5]">
                    Canvas: <strong className="text-[#F4F1EA]">1200 × 675 px</strong> (16:9 X Card)
                  </span>
                  {hasUsableOverlay && !isSpoofOrIlliquid && (
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-[#28313E] bg-[#151B24] px-3 py-1 text-xs text-[#F4F1EA]">
                      <input
                        type="checkbox"
                        checked={includeOverlayInCard}
                        onChange={(e) => setIncludeOverlayInCard(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[#F59E0B]"
                      />
                      Include active wallet entry &amp; verdict
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {exportError && (
                    <span className="text-xs text-[#F87171]">{exportError}</span>
                  )}
                  <button
                    type="button"
                    onClick={handleExportPng}
                    disabled={exportStatus === "exporting"}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#F4F1EA] px-4 py-2 text-sm font-semibold text-[#090B0E] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {exportStatus === "exporting" ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Rendering PNG…
                      </>
                    ) : exportStatus === "exported" ? (
                      <>
                        <Check className="h-4 w-4 text-[#059669]" />
                        Downloaded 1200×675 PNG
                      </>
                    ) : (
                      <>
                        <Download className="h-4 w-4" />
                        Export 1200×675 PNG
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Height Selector + Direct Open */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs uppercase tracking-wider text-[#8B95A5]">
                    Widget Height
                  </span>
                  <div className="inline-flex rounded-lg border border-[#1D232C] bg-[#10141B] p-0.5">
                    {EMBED_HEIGHTS.map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setEmbedHeight(h)}
                        className={`rounded-md px-3 py-1 font-mono text-xs tabular-nums transition-colors ${
                          embedHeight === h
                            ? "bg-[#151B24] font-semibold text-[#F4F1EA] ring-1 ring-[#28313E]"
                            : "text-[#8B95A5] hover:text-[#F4F1EA]"
                        }`}
                      >
                        {h}px
                      </button>
                    ))}
                  </div>
                </div>

                <a
                  href={embedPath}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D232C] bg-[#10141B] px-3 py-1.5 font-mono text-xs text-[#F4F1EA] transition-colors hover:border-[#28313E] hover:bg-[#151B24]"
                >
                  Open standalone widget
                  <ExternalLink className="h-3.5 w-3.5 text-[#8B95A5]" />
                </a>
              </div>

              {/* Live Working Embed Preview */}
              <div className="rounded-xl border border-[#1D232C] bg-[#06080A] p-3">
                <iframe
                  src={embedPath}
                  title={`CostWall — ${data.token.symbol} Cost-Basis Wall Preview`}
                  width="100%"
                  height={embedHeight}
                  className="w-full rounded-lg border border-[#1D232C] bg-[#090B0E]"
                />
              </div>

              {/* Copyable HTML Snippet */}
              <div className="rounded-xl border border-[#1D232C] bg-[#10141B] p-4">
                <div className="mb-2.5 flex items-center justify-between gap-3">
                  <span className="font-mono text-xs uppercase tracking-[0.14em] text-[#8B95A5]">
                    Embed HTML Snippet
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyEmbed}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#28313E] bg-[#151B24] px-3 py-1.5 font-mono text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]/40"
                  >
                    {copiedEmbed ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#10B981]" />
                        Copied &lt;iframe&gt;
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#8B95A5]" />
                        Copy Snippet
                      </>
                    )}
                  </button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-[#1D232C] bg-[#090B0E] p-3.5 font-mono text-xs leading-relaxed text-[#CBD5E1]">
                  <code>{embedSnippet}</code>
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default EmbedStudioModal;
