"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Filter,
  Info,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE,
  type ExcludedAccountItem,
  type HolderExclusionReason,
  type PricedWhaleItem,
  type TokenObservatoryResponse,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatTimestampUtc,
  formatTokenAmount,
  formatUsdPrice,
  shortenAddress,
} from "@/lib/format";
import {
  formatSpoofSafeCompactUsd,
  formatSpoofSafeSignedUsd,
  formatSpoofSafeUsdPrice,
  shouldSuppressSpoofUsd,
} from "@/lib/spoof-suppression";

export interface HolderLedgerProps {
  tokenSymbol: string;
  currentPriceUsd: number | null;
  whales: TokenObservatoryResponse["whales"];
  excludedAccounts: TokenObservatoryResponse["excludedAccounts"];
  poolIntegrity?: TokenObservatoryResponse["poolIntegrity"];
  highlightedAddresses?: string[];
  onClearHighlight?: () => void;
  onInspectWallet?: (address: string) => void;
}

type LedgerTab = "whales" | "excluded";

type WhaleSortKey =
  | "rank"
  | "supplyPct"
  | "averageBuyPriceUsd"
  | "distanceFromCurrentPct"
  | "unrealizedPnlUsd"
  | "realizedPnlUsd";

type SortDirection = "asc" | "desc";

const EXCLUSION_REASON_ORDER: readonly HolderExclusionReason[] = [
  "LP_POOL",
  "VAULT_OR_PROGRAM",
  "CEX_WALLET",
  "BURN_ADDRESS",
  "INVALID_BALANCE",
];

const KNOWN_SOLANA_PROGRAM_NAMES: Record<string, string> = {
  "11111111111111111111111111111111": "System Program",
  TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA: "SPL Token",
  TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb: "Token-2022",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium AMM V4",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "Raydium CPMM",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "Raydium CLMM",
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Orca Whirlpool",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "Meteora DLMM",
  Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB: "Meteora AMM",
  cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: "Meteora DAMM v2",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun",
  pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA: "PumpSwap AMM",
  PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY: "Phoenix DEX",
  opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb: "OpenBook V2",
  "2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c": "Lifinity V2",
  PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu: "Jupiter Perps",
};

function exclusionReasonMeta(reason: HolderExclusionReason): {
  label: string;
  badgeClass: string;
} {
  switch (reason) {
    case "LP_POOL":
      return {
        label: "LP Pool",
        badgeClass: "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]",
      };
    case "VAULT_OR_PROGRAM":
      return {
        label: "Program / Vault",
        badgeClass: "border-[#8B95A5]/35 bg-[#151B24] text-[#F4F1EA]",
      };
    case "CEX_WALLET":
      return {
        label: "CEX Wallet",
        badgeClass: "border-[#F59E0B]/25 bg-[#151B24] text-[#F59E0B]",
      };
    case "BURN_ADDRESS":
      return {
        label: "Burn Address",
        badgeClass: "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#EF4444]",
      };
    case "INVALID_BALANCE":
      return {
        label: "Invalid Balance",
        badgeClass: "border-[#28313E] bg-[#151B24] text-[#8B95A5]",
      };
  }
}

function refinedExcludedBadge(account: ExcludedAccountItem): {
  label: string;
  badgeClass: string;
} {
  if (account.reason === "VAULT_OR_PROGRAM") {
    if (account.onchainKind === "OFF_CURVE_PDA") {
      return {
        label: "Off-Curve PDA",
        badgeClass: "border-[#8B95A5]/40 bg-[#151B24] text-[#F4F1EA]",
      };
    }
    if (account.onchainKind === "PDA_TOKEN_VAULT") {
      return {
        label: "PDA Token Vault",
        badgeClass: "border-[#8B95A5]/40 bg-[#151B24] text-[#F4F1EA]",
      };
    }
    if (account.onchainKind === "PROGRAM_ACCOUNT") {
      return {
        label: "Program Account",
        badgeClass: "border-[#8B95A5]/40 bg-[#151B24] text-[#F4F1EA]",
      };
    }
    return {
      label: "Program Vault",
      badgeClass: "border-[#8B95A5]/40 bg-[#151B24] text-[#F4F1EA]",
    };
  }
  return exclusionReasonMeta(account.reason);
}

function formatMatchedRule(rule: string): string {
  if (rule.startsWith("rpc:dex_program_owner:")) {
    const prog = rule.slice("rpc:dex_program_owner:".length);
    const known = KNOWN_SOLANA_PROGRAM_NAMES[prog];
    return known ? `rpc:dex_owner (${known})` : `rpc:dex_owner:${shortenAddress(prog, 4, 4)}`;
  }
  if (rule.startsWith("rpc:program_owner:")) {
    const prog = rule.slice("rpc:program_owner:".length);
    const known = KNOWN_SOLANA_PROGRAM_NAMES[prog];
    return known ? `rpc:program (${known})` : `rpc:program:${shortenAddress(prog, 4, 4)}`;
  }
  return rule;
}

function getWhaleSortValue(whale: PricedWhaleItem, key: WhaleSortKey): number | null {
  switch (key) {
    case "rank":
      return Number.isFinite(whale.rank) ? whale.rank : null;
    case "supplyPct":
      return Number.isFinite(whale.supplyPct) ? whale.supplyPct : null;
    case "averageBuyPriceUsd":
      return Number.isFinite(whale.averageBuyPriceUsd) ? whale.averageBuyPriceUsd : null;
    case "distanceFromCurrentPct":
      return Number.isFinite(whale.distanceFromCurrentPct)
        ? whale.distanceFromCurrentPct
        : null;
    case "unrealizedPnlUsd":
      return Number.isFinite(whale.unrealizedPnlUsd) ? whale.unrealizedPnlUsd : null;
    case "realizedPnlUsd":
      return whale.realizedPnlUsd !== null && Number.isFinite(whale.realizedPnlUsd)
        ? whale.realizedPnlUsd
        : null;
  }
}

function pnlColorClass(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) {
    return "text-[#8B95A5]";
  }
  return value > 0 ? "text-[#10B981]" : "text-[#EF4444]";
}

interface SortButtonProps {
  label: string;
  sortKey: WhaleSortKey;
  activeKey: WhaleSortKey;
  direction: SortDirection;
  align?: "left" | "right";
  onSort: (key: WhaleSortKey) => void;
}

function SortButton({
  label,
  sortKey,
  activeKey,
  direction,
  align = "right",
  onSort,
}: SortButtonProps) {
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

export function HolderLedger({
  tokenSymbol,
  currentPriceUsd,
  whales,
  excludedAccounts,
  poolIntegrity,
  highlightedAddresses,
  onClearHighlight,
  onInspectWallet,
}: HolderLedgerProps) {
  const suppressUsd = shouldSuppressSpoofUsd(poolIntegrity);
  const isSuspectedSpoof = Boolean(poolIntegrity?.isSuspectedSpoof);
  const [activeTab, setActiveTab] = useState<LedgerTab>("whales");
  const [sortKey, setSortKey] = useState<WhaleSortKey>("rank");
  const [sortDir, setSortDir] = useState<SortDirection>("asc");
  const [showUnpriced, setShowUnpriced] = useState(false);
  const [excludedReasonFilter, setExcludedReasonFilter] = useState<
    HolderExclusionReason | "ALL"
  >("ALL");

  const highlightSet = useMemo(() => {
    if (!highlightedAddresses || highlightedAddresses.length === 0) return null;
    return new Set(highlightedAddresses.map((addr) => addr.trim()));
  }, [highlightedAddresses]);

  const isHighlightActive = highlightSet !== null && highlightSet.size > 0;

  const filteredPricedWhales = useMemo(() => {
    const base = isHighlightActive
      ? whales.priced.filter((w) => highlightSet.has(w.address))
      : whales.priced;

    return [...base].sort((a, b) => {
      const av = getWhaleSortValue(a, sortKey);
      const bv = getWhaleSortValue(b, sortKey);
      if (av === null && bv === null) return a.rank - b.rank;
      if (av === null) return 1;
      if (bv === null) return -1;
      const diff = av - bv;
      return sortDir === "desc" ? -diff : diff;
    });
  }, [whales.priced, isHighlightActive, highlightSet, sortKey, sortDir]);

  const maxSupplyPct = useMemo(() => {
    let max = 0;
    for (const w of whales.priced) {
      if (Number.isFinite(w.supplyPct) && w.supplyPct > max) {
        max = w.supplyPct;
      }
    }
    return max;
  }, [whales.priced]);

  const zoneSummary = useMemo(() => {
    let inProfit = 0;
    let underwater = 0;
    let breakeven = 0;
    for (const w of filteredPricedWhales) {
      if (w.zone === "IN_PROFIT") inProfit += 1;
      else if (w.zone === "UNDERWATER") underwater += 1;
      else breakeven += 1;
    }
    return { inProfit, underwater, breakeven };
  }, [filteredPricedWhales]);

  const unpricedSupplyTotalPct = useMemo(() => {
    return whales.unpriced.reduce(
      (sum, h) => sum + (Number.isFinite(h.percentage) && h.percentage > 0 ? h.percentage : 0),
      0
    );
  }, [whales.unpriced]);

  const filteredExcludedAccounts = useMemo(() => {
    const list =
      excludedReasonFilter === "ALL"
        ? excludedAccounts.accounts
        : excludedAccounts.accounts.filter((acc) => acc.reason === excludedReasonFilter);
    return [...list].sort((a, b) => a.rank - b.rank);
  }, [excludedAccounts.accounts, excludedReasonFilter]);

  const handleSort = (key: WhaleSortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "rank" ? "asc" : "desc");
    }
  };

  const totalAccountedSupplyPct =
    Math.max(0, whales.keptSupplyPct) + Math.max(0, excludedAccounts.excludedSupplyPct);
  const keptBarShare =
    totalAccountedSupplyPct > 0
      ? (Math.max(0, whales.keptSupplyPct) / totalAccountedSupplyPct) * 100
      : 0;
  const excludedBarShare =
    totalAccountedSupplyPct > 0 ? Math.max(0, 100 - keptBarShare) : 0;

  const rpc = excludedAccounts.rpcVerification;

  return (
    <section aria-label="Whale and Account Ledger" className="space-y-5">
      {/* Section Header + Supply Audit Summary */}
      <div className="flex flex-col gap-4 border-b border-[#1D232C] pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-sans text-[11px] font-medium uppercase tracking-[0.14em] text-[#8B95A5]">
            Onchain Holder Audit &amp; Entity Filter
          </p>
          <h2 className="mt-1 font-serif text-2xl font-medium tracking-[-0.01em] text-[#F4F1EA] sm:text-[28px]">
            Whale &amp; Account Ledger
          </h2>
          <p className="mt-1 font-sans text-sm text-[#8B95A5]">
            Top-40 {tokenSymbol} holders audited into{" "}
            <span className="font-mono tabular-nums text-[#F4F1EA]">
              {formatPct(whales.keptSupplyPct, 2)}
            </span>{" "}
            kept non-LP whale supply vs.{" "}
            <span className="font-mono tabular-nums text-[#F59E0B]">
              {formatPct(excludedAccounts.excludedSupplyPct, 2)}
            </span>{" "}
            excluded LP, CEX, burn, and program vault supply.
          </p>
        </div>

        {/* Supply Split Micro-Gauge & Snapshot Timestamp */}
        <div className="flex flex-col gap-1.5 sm:min-w-[260px]">
          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
            <span className="text-[#F4F1EA]">
              Kept Whales {formatPct(whales.keptSupplyPct, 1)}
            </span>
            <span className="text-[#8B95A5]">
              Excluded {formatPct(excludedAccounts.excludedSupplyPct, 1)}
            </span>
          </div>
          <div className="flex h-1.5 w-full overflow-hidden border border-[#1D232C] bg-[#151B24]">
            {totalAccountedSupplyPct > 0 && (
              <>
                <div
                  className="h-full bg-[#F4F1EA]"
                  style={{ width: `${keptBarShare}%` }}
                />
                <div className="w-px bg-[#090B0E]" />
                <div
                  className="h-full bg-[#F59E0B]/75"
                  style={{ width: `${excludedBarShare}%` }}
                />
              </>
            )}
          </div>
          {whales.lastUpdatedAt && (
            <div className="text-right font-mono text-[10px] text-[#8B95A5]">
              Snapshot: {formatTimestampUtc(whales.lastUpdatedAt)}
            </div>
          )}
        </div>
      </div>

      {/* Highlighted CostWall Bucket Filter Banner */}
      {isHighlightActive && (
        <div
          role="status"
          className="flex flex-col items-start justify-between gap-3 border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-3 sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-2.5 text-sm text-[#F4F1EA]">
            <Filter className="h-4 w-4 shrink-0 text-[#F59E0B]" />
            <span>
              Filtered to{" "}
              <span className="font-mono font-medium tabular-nums text-[#F59E0B]">
                {filteredPricedWhales.length}
              </span>{" "}
              {filteredPricedWhales.length === 1 ? "whale" : "whales"} in selected
              cost-basis wall bucket
              {!suppressUsd && currentPriceUsd !== null && currentPriceUsd > 0 && (
                <span className="ml-2 font-mono text-xs text-[#8B95A5]">
                  (Spot {formatUsdPrice(currentPriceUsd)})
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {activeTab !== "whales" && (
              <button
                type="button"
                onClick={() => setActiveTab("whales")}
                className="border border-[#F59E0B]/50 bg-[#090B0E] px-2.5 py-1 font-sans text-xs font-medium text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/15"
              >
                View filtered whales
              </button>
            )}
            {onClearHighlight && (
              <button
                type="button"
                onClick={onClearHighlight}
                className="inline-flex items-center gap-1 border border-[#28313E] bg-[#090B0E] px-2.5 py-1 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Clear filter</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Spoof / Illiquid USD Suppression Notice */}
      {suppressUsd && (
        <div
          role="status"
          className={`flex items-start gap-3 border px-4 py-3 text-xs leading-relaxed ${
            isSuspectedSpoof
              ? "border-[#EF4444]/40 bg-[#EF4444]/[0.07] text-[#FCA5A5]"
              : "border-[#F59E0B]/40 bg-[#F59E0B]/[0.07] text-[#FDE68A]"
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              isSuspectedSpoof ? "text-[#F87171]" : "text-[#FBBF24]"
            }`}
          />
          <div>
            <span className="font-mono font-semibold uppercase tracking-[0.12em]">
              USD Valuations &amp; PnL Suppressed —{" "}
              {isSuspectedSpoof ? "Suspected Spoof Pool" : "Illiquid Pool"}:
            </span>{" "}
            <span className="text-[#CBD5E1]">
              Dollar position values, cost-basis totals, and USD PnL are hidden to prevent
              inflated spoof valuations. Real onchain supply shares, token balances,
              transaction counts, and Solana RPC account audits remain active.
            </span>
          </div>
        </div>
      )}

      {/* Main Tabbed Ledger Frame */}
      <div className="min-w-0 max-w-full border border-[#1D232C] bg-[#10141B]">
        {/* Editorial Tabs Header */}
        <div
          role="tablist"
          aria-label="Holder Ledger Views"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D232C] bg-[#090B0E]/55 px-4 pt-2 sm:px-5"
        >
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "whales"}
              onClick={() => setActiveTab("whales")}
              className={`relative inline-flex items-center gap-2 border-b-2 px-3 py-3 font-sans text-xs font-medium tracking-[0.02em] transition-colors sm:text-sm ${
                activeTab === "whales"
                  ? "border-[#F4F1EA] text-[#F4F1EA]"
                  : "border-transparent text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              <span>Filtered Top-40 Whales</span>
              <span className="border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#F4F1EA]">
                {isHighlightActive
                  ? `${filteredPricedWhales.length}/${whales.priced.length}`
                  : whales.priced.length}
              </span>
              {whales.unpriced.length > 0 && (
                <span className="hidden font-mono text-[11px] tabular-nums text-[#8B95A5] sm:inline">
                  +{whales.unpriced.length} unpriced
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "excluded"}
              onClick={() => setActiveTab("excluded")}
              className={`relative inline-flex items-center gap-2 border-b-2 px-3 py-3 font-sans text-xs font-medium tracking-[0.02em] transition-colors sm:text-sm ${
                activeTab === "excluded"
                  ? "border-[#F59E0B] text-[#F4F1EA]"
                  : "border-transparent text-[#8B95A5] hover:text-[#F4F1EA]"
              }`}
            >
              <span>Excluded LP / CEX / Program Accounts</span>
              <span className="border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[#F59E0B]">
                {excludedAccounts.accounts.length}
              </span>
            </button>
          </div>

          {activeTab === "whales" && filteredPricedWhales.length > 0 && (
            <div className="hidden items-center gap-3 pb-2 font-mono text-[11px] tabular-nums lg:flex">
              <span className="text-[#10B981]">{zoneSummary.inProfit} in profit</span>
              <span className="text-[#28313E]">·</span>
              <span className="text-[#EF4444]">{zoneSummary.underwater} underwater</span>
              {zoneSummary.breakeven > 0 && (
                <>
                  <span className="text-[#28313E]">·</span>
                  <span className="text-[#8B95A5]">
                    {zoneSummary.breakeven} breakeven
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* TAB 1: FILTERED TOP-40 WHALES */}
        {activeTab === "whales" && (
          <div>
            {whales.priced.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <AlertCircle className="h-5 w-5 text-[#8B95A5]" />
                <p className="mt-2.5 font-serif text-base text-[#F4F1EA]">
                  No priced non-LP whales returned by CoinGecko
                </p>
                <p className="mt-1 max-w-md font-sans text-xs leading-relaxed text-[#8B95A5]">
                  None of the non-LP {tokenSymbol} top-40 holder wallets had an indexed
                  DEX average buy price.
                  {whales.unpriced.length > 0
                    ? ` Inspect the ${whales.unpriced.length} unpriced non-LP holder wallets below.`
                    : ""}
                </p>
              </div>
            ) : filteredPricedWhales.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <p className="font-sans text-sm text-[#8B95A5]">
                  No priced whales matched the selected cost-basis wall bucket filter.
                </p>
                {onClearHighlight && (
                  <button
                    type="button"
                    onClick={onClearHighlight}
                    className="mt-3 border border-[#28313E] bg-[#151B24] px-3 py-1.5 font-sans text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F4F1EA]"
                  >
                    Clear bucket filter
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#1D232C] bg-[#090B0E]/45">
                      <th className="py-3 pl-5 pr-2">
                        <SortButton
                          label="Rank"
                          sortKey="rank"
                          activeKey={sortKey}
                          direction={sortDir}
                          align="left"
                          onSort={handleSort}
                        />
                      </th>
                      <th className="px-3 py-3 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Wallet Address
                      </th>
                      <th className="px-3 py-3 text-right">
                        <SortButton
                          label="Supply % & Value"
                          sortKey="supplyPct"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                      </th>
                      <th className="px-3 py-3 text-right">
                        <SortButton
                          label="Avg Buy Price"
                          sortKey="averageBuyPriceUsd"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                      </th>
                      <th className="px-3 py-3 text-right">
                        <SortButton
                          label="Distance vs Spot"
                          sortKey="distanceFromCurrentPct"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                      </th>
                      <th className="px-3 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <SortButton
                            label="Unrealized PnL"
                            sortKey="unrealizedPnlUsd"
                            activeKey={sortKey}
                            direction={sortDir}
                            onSort={handleSort}
                          />
                          <span
                            title={WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE}
                            aria-label={WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE}
                            className="inline-flex cursor-help text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                          >
                            <Info className="h-3 w-3" />
                          </span>
                        </div>
                      </th>
                      <th className="px-3 py-3 text-right">
                        <SortButton
                          label="Realized PnL"
                          sortKey="realizedPnlUsd"
                          activeKey={sortKey}
                          direction={sortDir}
                          onSort={handleSort}
                        />
                      </th>
                      <th className="py-3 pl-3 pr-5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Buys / Sells
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D232C]">
                    {filteredPricedWhales.map((w) => {
                      const explorerHref =
                        w.explorerUrl ??
                        `https://solscan.io/account/${encodeURIComponent(w.address)}`;
                      const barPct =
                        maxSupplyPct > 0
                          ? Math.min(100, Math.max(3, (w.supplyPct / maxSupplyPct) * 100))
                          : 0;
                      const zoneBadgeClass =
                        w.zone === "IN_PROFIT"
                          ? "border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]"
                          : w.zone === "UNDERWATER"
                          ? "border-[#EF4444]/35 bg-[#EF4444]/10 text-[#EF4444]"
                          : "border-[#28313E] bg-[#151B24] text-[#8B95A5]";
                      const zoneLabel =
                        w.zone === "IN_PROFIT"
                          ? "In Profit"
                          : w.zone === "UNDERWATER"
                          ? "Underwater"
                          : "Breakeven";
                      const hasTxCounts =
                        w.totalBuyCount !== null || w.totalSellCount !== null;

                      return (
                        <tr
                          key={w.address}
                          className="transition-colors hover:bg-[#151B24]/70"
                        >
                          {/* Rank */}
                          <td className="py-3.5 pl-5 pr-2 align-top font-mono text-xs tabular-nums text-[#8B95A5]">
                            #{w.rank}
                          </td>

                          {/* Wallet Address + Label + Solscan + Plot Entry */}
                          <td className="px-3 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="font-mono text-xs font-medium text-[#F4F1EA]"
                                title={w.address}
                              >
                                {shortenAddress(w.address, 4, 4)}
                              </span>
                              <a
                                href={explorerHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                                aria-label={`Inspect wallet ${w.address} on Solscan`}
                                title="Open on Solscan"
                              >
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </a>
                              {onInspectWallet && (
                                <button
                                  type="button"
                                  onClick={() => onInspectWallet(w.address)}
                                  className="inline-flex items-center gap-1 border border-[#1D232C] bg-[#090B0E] px-2 py-0.5 font-sans text-[11px] text-[#8B95A5] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
                                  title={`Plot ${shortenAddress(w.address)} entry line on CostWall`}
                                >
                                  <Crosshair className="h-3 w-3" />
                                  <span>Plot Entry</span>
                                </button>
                              )}
                            </div>
                            {(w.label || w.onchainKind === "HUMAN_WALLET_ATA") && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                {w.label && (
                                  <span className="max-w-[200px] truncate border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-sans text-[10px] text-[#F4F1EA]/90">
                                    {w.label}
                                  </span>
                                )}
                                {w.onchainKind === "HUMAN_WALLET_ATA" && (
                                  <span className="border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#8B95A5]">
                                    SPL ATA
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Supply % (with micro bar) & Current Value USD */}
                          <td className="px-3 py-3.5 text-right align-top">
                            <div className="ml-auto max-w-[155px]">
                              <div className="flex items-baseline justify-between gap-2 font-mono text-xs tabular-nums">
                                <span className="font-medium text-[#F4F1EA]">
                                  {formatPct(w.supplyPct, 2)}
                                </span>
                                <span
                                  className={
                                    suppressUsd ? "text-[#A8B2C1]" : "text-[#8B95A5]"
                                  }
                                  title={
                                    suppressUsd
                                      ? "USD value suppressed — suspected spoof / illiquid pool"
                                      : undefined
                                  }
                                >
                                  {formatSpoofSafeCompactUsd(
                                    w.currentValueUsd,
                                    poolIntegrity
                                  )}
                                </span>
                              </div>
                              <div className="mt-1.5 h-1.5 w-full overflow-hidden bg-[#151B24]">
                                <div
                                  className={`h-full ${
                                    w.zone === "IN_PROFIT"
                                      ? "bg-[#10B981]/80"
                                      : w.zone === "UNDERWATER"
                                      ? "bg-[#EF4444]/80"
                                      : "bg-[#8B95A5]/80"
                                  }`}
                                  style={{ width: `${barPct}%` }}
                                />
                              </div>
                              <div className="mt-1 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                                {formatTokenAmount(w.amount)} {tokenSymbol}
                              </div>
                            </div>
                          </td>

                          {/* Avg Buy Price */}
                          <td className="px-3 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                            <div
                              className={`font-medium ${
                                suppressUsd ? "text-[#A8B2C1]" : "text-[#F4F1EA]"
                              }`}
                            >
                              {formatSpoofSafeUsdPrice(
                                w.averageBuyPriceUsd,
                                poolIntegrity
                              )}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#8B95A5]">
                              {suppressUsd
                                ? "USD suppressed"
                                : `Basis ${formatCompactUsd(w.costBasisUsd)}`}
                            </div>
                          </td>

                          {/* Distance from Spot */}
                          <td className="px-3 py-3.5 text-right align-top">
                            <div className="inline-flex flex-col items-end">
                              <span
                                className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-xs font-medium tabular-nums ${zoneBadgeClass}`}
                              >
                                <span>{formatSignedPct(w.distanceFromCurrentPct, 1)}</span>
                              </span>
                              <span className="mt-1 font-sans text-[10px] uppercase tracking-[0.06em] text-[#8B95A5]">
                                {zoneLabel}
                              </span>
                            </div>
                          </td>

                          {/* Unrealized PnL ($ & %) */}
                          <td className="px-3 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                            <div
                              className={`font-medium ${
                                suppressUsd
                                  ? "text-[#A8B2C1]"
                                  : pnlColorClass(w.unrealizedPnlUsd)
                              }`}
                            >
                              {formatSpoofSafeSignedUsd(
                                w.unrealizedPnlUsd,
                                poolIntegrity
                              )}
                            </div>
                            {suppressUsd ? (
                              <div className="mt-0.5 text-[10px] text-[#8B95A5]">
                                Spoof / illiquid
                              </div>
                            ) : (
                              <div
                                className={`mt-0.5 text-[11px] opacity-85 ${pnlColorClass(
                                  w.unrealizedPnlPct
                                )}`}
                              >
                                {formatSignedPct(w.unrealizedPnlPct, 1)}
                              </div>
                            )}
                          </td>

                          {/* Realized PnL ($) */}
                          <td className="px-3 py-3.5 text-right align-top font-mono text-xs font-medium tabular-nums">
                            <span
                              className={
                                suppressUsd
                                  ? "text-[#A8B2C1]"
                                  : pnlColorClass(w.realizedPnlUsd)
                              }
                            >
                              {formatSpoofSafeSignedUsd(
                                w.realizedPnlUsd,
                                poolIntegrity
                              )}
                            </span>
                          </td>

                          {/* Buy / Sell Counts */}
                          <td className="py-3.5 pl-3 pr-5 text-right align-top font-mono text-xs tabular-nums">
                            {hasTxCounts ? (
                              <span>
                                <span className="text-[#10B981]">
                                  {w.totalBuyCount ?? "—"}B
                                </span>
                                <span className="mx-1 text-[#28313E]">/</span>
                                <span className="text-[#EF4444]">
                                  {w.totalSellCount ?? "—"}S
                                </span>
                              </span>
                            ) : (
                              <span className="text-[#8B95A5]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Collapsible Unpriced Non-LP Whales Disclosure */}
            {whales.unpriced.length > 0 && (
              <div className="border-t border-[#1D232C] bg-[#090B0E]/45">
                <button
                  type="button"
                  onClick={() => setShowUnpriced((prev) => !prev)}
                  aria-expanded={showUnpriced}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-[#151B24]/60"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="border border-[#28313E] bg-[#151B24] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                      {whales.unpriced.length}
                    </span>
                    <span className="font-sans text-xs font-medium text-[#F4F1EA] sm:text-sm">
                      {whales.unpriced.length} Non-LP{" "}
                      {whales.unpriced.length === 1 ? "Whale" : "Whales"} Without Indexed
                      DEX Buy Price
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#8B95A5]">
                      ({formatPct(unpricedSupplyTotalPct, 2)} of supply — excluded from
                      cost-basis wall, shown here for full auditability)
                    </span>
                  </div>
                  {showUnpriced ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-[#8B95A5]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[#8B95A5]" />
                  )}
                </button>

                {showUnpriced && (
                  <div className="overflow-x-auto border-t border-[#1D232C]">
                    <table className="w-full min-w-[760px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#1D232C] bg-[#090B0E]/70">
                          <th className="py-2.5 pl-5 pr-2 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Rank
                          </th>
                          <th className="px-3 py-2.5 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Wallet Address
                          </th>
                          <th className="px-3 py-2.5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Supply % &amp; Value
                          </th>
                          <th className="px-3 py-2.5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Token Balance
                          </th>
                          <th className="px-3 py-2.5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Realized PnL
                          </th>
                          <th className="px-3 py-2.5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Buys / Sells
                          </th>
                          <th className="py-2.5 pl-3 pr-5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                            Cost-Basis Status
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1D232C]">
                        {whales.unpriced.map((h) => {
                          const explorerHref =
                            h.explorerUrl ??
                            `https://solscan.io/account/${encodeURIComponent(h.address)}`;
                          const valueUsd =
                            currentPriceUsd !== null &&
                            currentPriceUsd > 0 &&
                            h.amount > 0
                              ? h.amount * currentPriceUsd
                              : h.valueUsd;
                          const hasTxCounts =
                            h.totalBuyCount !== null || h.totalSellCount !== null;

                          return (
                            <tr
                              key={h.address}
                              className="transition-colors hover:bg-[#151B24]/50"
                            >
                              <td className="py-3 pl-5 pr-2 font-mono text-xs tabular-nums text-[#8B95A5]">
                                #{h.rank}
                              </td>
                              <td className="px-3 py-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className="font-mono text-xs text-[#F4F1EA]"
                                    title={h.address}
                                  >
                                    {shortenAddress(h.address, 4, 4)}
                                  </span>
                                  <a
                                    href={explorerHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                                    aria-label={`Inspect wallet ${h.address} on Solscan`}
                                  >
                                    <ArrowUpRight className="h-3.5 w-3.5" />
                                  </a>
                                  {h.label && (
                                    <span className="max-w-[180px] truncate border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-sans text-[10px] text-[#F4F1EA]/90">
                                      {h.label}
                                    </span>
                                  )}
                                  {onInspectWallet && (
                                    <button
                                      type="button"
                                      onClick={() => onInspectWallet(h.address)}
                                      className="inline-flex items-center gap-1 border border-[#1D232C] bg-[#090B0E] px-2 py-0.5 font-sans text-[11px] text-[#8B95A5] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B]"
                                    >
                                      <Crosshair className="h-3 w-3" />
                                      <span>Inspect</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                                <span className="text-[#F4F1EA]">
                                  {formatPct(h.percentage, 2)}
                                </span>
                                <span
                                  className={`ml-2 ${
                                    suppressUsd ? "text-[#A8B2C1]" : "text-[#8B95A5]"
                                  }`}
                                >
                                  {formatSpoofSafeCompactUsd(valueUsd, poolIntegrity)}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-[#8B95A5]">
                                {formatTokenAmount(h.amount)} {tokenSymbol}
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                                <span
                                  className={
                                    suppressUsd
                                      ? "text-[#A8B2C1]"
                                      : pnlColorClass(h.realizedPnlUsd)
                                  }
                                >
                                  {formatSpoofSafeSignedUsd(
                                    h.realizedPnlUsd,
                                    poolIntegrity
                                  )}
                                </span>
                              </td>
                              <td className="px-3 py-3 text-right font-mono text-xs tabular-nums">
                                {hasTxCounts ? (
                                  <span>
                                    <span className="text-[#10B981]">
                                      {h.totalBuyCount ?? "—"}B
                                    </span>
                                    <span className="mx-1 text-[#28313E]">/</span>
                                    <span className="text-[#EF4444]">
                                      {h.totalSellCount ?? "—"}S
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-[#8B95A5]">—</span>
                                )}
                              </td>
                              <td className="py-3 pl-3 pr-5 text-right">
                                <span className="border border-[#28313E] bg-[#151B24] px-2 py-0.5 font-mono text-[10px] text-[#8B95A5]">
                                  No DEX buy price
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: EXCLUDED LP / CEX / PROGRAM ACCOUNTS */}
        {activeTab === "excluded" && (
          <div>
            {/* Onchain Solana RPC Verification Transparency Banner */}
            <div className="border-b border-[#1D232C] bg-[#151B24] p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex items-start gap-3">
                  {rpc.rpcSucceeded ? (
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#10B981]" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#F59E0B]" />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-sans text-sm font-medium text-[#F4F1EA]">
                        Solana Onchain Account Verification
                      </h3>
                      <span
                        className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.06em] ${
                          rpc.rpcSucceeded
                            ? "border-[#10B981]/35 bg-[#10B981]/10 text-[#10B981]"
                            : "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]"
                        }`}
                      >
                        {rpc.rpcSucceeded
                          ? "Live RPC Verified"
                          : "Offline PDA + Label Fallback"}
                      </span>
                    </div>
                    <p className="mt-1 font-sans text-xs leading-relaxed text-[#8B95A5]">
                      {rpc.rpcSucceeded ? (
                        <>
                          Batched <span className="font-mono text-[#F4F1EA]/90">getMultipleAccountsInfo</span>{" "}
                          and Ed25519 curve checks verified program ownership, SPL token
                          vault authorities, and off-curve PDAs to prevent LP/CEX accounts
                          from distorting whale cost basis.
                        </>
                      ) : (
                        <>
                          Live Solana RPC lookup did not complete
                          {rpc.rpcError ? ` (${rpc.rpcError})` : ""}. Accounts below were
                          still audited using cryptographic Ed25519 off-curve PDA checks,
                          known Solana pool authorities, and CoinGecko entity labels.
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Verification Counters */}
                <div className="grid shrink-0 grid-cols-2 gap-px border border-[#1D232C] bg-[#1D232C] sm:grid-cols-4">
                  <div className="bg-[#090B0E] px-3 py-2">
                    <div className="font-sans text-[10px] uppercase tracking-[0.08em] text-[#8B95A5]">
                      Checked
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#F4F1EA]">
                      {rpc.checkedCount}
                    </div>
                  </div>
                  <div className="bg-[#090B0E] px-3 py-2">
                    <div className="font-sans text-[10px] uppercase tracking-[0.08em] text-[#8B95A5]">
                      Off-Curve PDAs
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#F4F1EA]">
                      {rpc.offCurveCount}
                    </div>
                  </div>
                  <div className="bg-[#090B0E] px-3 py-2">
                    <div className="font-sans text-[10px] uppercase tracking-[0.08em] text-[#8B95A5]">
                      LP Pools
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#F59E0B]">
                      {rpc.lpPoolCount}
                    </div>
                  </div>
                  <div className="bg-[#090B0E] px-3 py-2">
                    <div className="font-sans text-[10px] uppercase tracking-[0.08em] text-[#8B95A5]">
                      Program Vaults
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-medium tabular-nums text-[#F4F1EA]">
                      {rpc.programVaultCount}
                    </div>
                  </div>
                </div>
              </div>

              {/* Exclusion Reason Summary Breakdown Badges (Interactive Filter) */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#1D232C] pt-4">
                <button
                  type="button"
                  onClick={() => setExcludedReasonFilter("ALL")}
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs transition-colors ${
                    excludedReasonFilter === "ALL"
                      ? "border-[#F4F1EA] bg-[#090B0E] text-[#F4F1EA]"
                      : "border-[#1D232C] bg-[#10141B] text-[#8B95A5] hover:border-[#28313E] hover:text-[#F4F1EA]"
                  }`}
                >
                  <span>All Excluded</span>
                  <span className="font-mono text-[11px] tabular-nums">
                    {excludedAccounts.accounts.length}
                  </span>
                </button>

                {EXCLUSION_REASON_ORDER.map((reason) => {
                  const count = excludedAccounts.counts[reason] ?? 0;
                  const meta = exclusionReasonMeta(reason);
                  const active = excludedReasonFilter === reason;
                  return (
                    <button
                      key={reason}
                      type="button"
                      disabled={count === 0}
                      onClick={() =>
                        setExcludedReasonFilter((prev) =>
                          prev === reason ? "ALL" : reason
                        )
                      }
                      className={`inline-flex items-center gap-1.5 border px-2.5 py-1 font-sans text-xs transition-colors ${
                        count === 0
                          ? "cursor-default border-[#1D232C] bg-[#10141B]/60 text-[#8B95A5]/50"
                          : active
                          ? `${meta.badgeClass} ring-1 ring-[#F4F1EA]/40`
                          : "border-[#1D232C] bg-[#10141B] text-[#8B95A5] hover:border-[#28313E] hover:text-[#F4F1EA]"
                      }`}
                    >
                      <span>{meta.label}</span>
                      <span className="font-mono text-[11px] tabular-nums">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Excluded Accounts Table or Honest Empty State */}
            {excludedAccounts.accounts.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <ShieldCheck className="h-5 w-5 text-[#10B981]" />
                <p className="mt-2.5 font-serif text-base text-[#F4F1EA]">
                  No excluded accounts among top-40 holders
                </p>
                <p className="mt-1 max-w-md font-sans text-xs leading-relaxed text-[#8B95A5]">
                  None of the top-40 {tokenSymbol} holder accounts matched LP pool, CEX
                  wallet, burn address, or program vault exclusion rules.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#1D232C] bg-[#090B0E]/45">
                      <th className="py-3 pl-5 pr-2 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Rank
                      </th>
                      <th className="px-3 py-3 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Account Address
                      </th>
                      <th className="px-3 py-3 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Supply % &amp; Value
                      </th>
                      <th className="px-3 py-3 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Exclusion Reason
                      </th>
                      <th className="px-3 py-3 font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Matched Rule
                      </th>
                      <th className="py-3 pl-3 pr-5 text-right font-sans text-[11px] font-medium uppercase tracking-[0.08em] text-[#8B95A5]">
                        Onchain Curve / Program
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D232C]">
                    {filteredExcludedAccounts.map((acc) => {
                      const badge = refinedExcludedBadge(acc);
                      const ownerProgramName = acc.ownerProgram
                        ? KNOWN_SOLANA_PROGRAM_NAMES[acc.ownerProgram] ?? null
                        : null;
                      const curveLabel =
                        acc.isOnCurve === false
                          ? "Off-curve PDA"
                          : acc.isOnCurve === true
                          ? "On-curve"
                          : "Unchecked";

                      return (
                        <tr
                          key={acc.address}
                          className="transition-colors hover:bg-[#151B24]/70"
                        >
                          {/* Rank */}
                          <td className="py-3.5 pl-5 pr-2 align-top font-mono text-xs tabular-nums text-[#8B95A5]">
                            #{acc.rank}
                          </td>

                          {/* Account Address + Label + Solscan */}
                          <td className="px-3 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="font-mono text-xs font-medium text-[#F4F1EA]"
                                title={acc.address}
                              >
                                {shortenAddress(acc.address, 4, 4)}
                              </span>
                              <a
                                href={acc.explorerUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                                aria-label={`Inspect excluded account ${acc.address} on Solscan`}
                                title="Open on Solscan"
                              >
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </a>
                            </div>
                            {acc.label && (
                              <div className="mt-1.5">
                                <span className="inline-block max-w-[220px] truncate border border-[#28313E] bg-[#151B24] px-1.5 py-0.5 font-sans text-[10px] text-[#F4F1EA]/90">
                                  {acc.label}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Supply % & Value USD */}
                          <td className="px-3 py-3.5 text-right align-top font-mono text-xs tabular-nums">
                            <div className="font-medium text-[#F4F1EA]">
                              {formatPct(acc.percentage, 2)}
                            </div>
                            <div
                              className={`mt-0.5 ${
                                suppressUsd ? "text-[#A8B2C1]" : "text-[#8B95A5]"
                              }`}
                            >
                              {formatSpoofSafeCompactUsd(acc.valueUsd, poolIntegrity)}
                            </div>
                            <div className="mt-0.5 text-[10px] text-[#8B95A5]/80">
                              {formatTokenAmount(acc.amount)} {tokenSymbol}
                            </div>
                          </td>

                          {/* Exact Exclusion Reason Badge */}
                          <td className="px-3 py-3.5 align-top">
                            <span
                              className={`inline-flex items-center border px-2 py-0.5 font-mono text-[11px] font-medium ${badge.badgeClass}`}
                            >
                              {badge.label}
                            </span>
                          </td>

                          {/* Matched Rule */}
                          <td className="px-3 py-3.5 align-top">
                            <code
                              title={acc.matchedRule}
                              className="inline-block max-w-[240px] truncate border border-[#1D232C] bg-[#090B0E] px-2 py-0.5 font-mono text-[11px] text-[#8B95A5]"
                            >
                              {formatMatchedRule(acc.matchedRule)}
                            </code>
                          </td>

                          {/* Onchain Curve / Program Status */}
                          <td className="py-3.5 pl-3 pr-5 text-right align-top">
                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={`inline-flex items-center border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.05em] ${
                                  acc.isOnCurve === false
                                    ? "border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B]"
                                    : "border-[#28313E] bg-[#151B24] text-[#8B95A5]"
                                }`}
                              >
                                {curveLabel}
                              </span>
                              {acc.ownerProgram && (
                                <a
                                  href={`https://solscan.io/account/${encodeURIComponent(
                                    acc.ownerProgram
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`Owner program: ${acc.ownerProgram}`}
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
                                >
                                  <span>
                                    {ownerProgramName
                                      ? `${ownerProgramName} (${shortenAddress(
                                          acc.ownerProgram,
                                          4,
                                          4
                                        )})`
                                      : shortenAddress(acc.ownerProgram, 4, 4)}
                                  </span>
                                  <ArrowUpRight className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export default HolderLedger;
