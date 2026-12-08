"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Crosshair,
  Database,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import {
  buildWalletOverlayVerdict,
  COSTWALL_HEURISTIC_DISCLAIMER,
  WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE,
} from "@/lib/costwall-math";
import type {
  ApiErrorResponse,
  UserPositioningTier,
  WalletOverlayFoundResponse,
  WalletOverlayResponse,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatPct,
  formatSignedPct,
  formatSignedUsd,
  formatTokenAmount,
  formatUsdPrice,
  shortenAddress,
} from "@/lib/format";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

export interface QuickTestWallet {
  address: string;
  label: string | null;
  role: "whale" | "trader";
  rank?: number;
  metricLabel?: string;
}

export interface WalletOverlayPanelProps {
  tokenAddress: string;
  tokenSymbol: string;
  currentPriceUsd: number | null;
  quickWallets: QuickTestWallet[];
  externalWalletAddress?: string | null;
  onOverlayChange?: (overlay: WalletOverlayFoundResponse | null) => void;
}

interface OverlayErrorState {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number | null;
}

type LookupOutcome =
  | { kind: "success"; data: WalletOverlayResponse }
  | { kind: "error"; error: OverlayErrorState };

const SOLANA_BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function isValidSolanaAddressShape(address: string): boolean {
  return SOLANA_BASE58_REGEX.test(address.trim());
}

async function fetchWalletOverlay(
  walletAddress: string,
  tokenAddress: string,
  signal: AbortSignal
): Promise<LookupOutcome> {
  try {
    const res = await fetch(
      `/api/wallet/${encodeURIComponent(walletAddress)}/overlay?token=${encodeURIComponent(tokenAddress)}`,
      {
        method: "GET",
        cache: "no-store",
        signal,
      }
    );

    let payload: unknown = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const apiErr = (payload ?? {}) as Partial<ApiErrorResponse>;
      return {
        kind: "error",
        error: {
          status: res.status,
          code: apiErr.error ?? `HTTP_${res.status}`,
          message:
            apiErr.message ??
            (res.status === 429
              ? "CoinGecko API rate limit reached. Please wait a moment and try again."
              : res.status === 503
              ? "CoinGecko Pro API key is not configured on the server."
              : res.status === 400
              ? "Invalid Solana wallet or token address."
              : "Unable to load live wallet overlay data from CoinGecko."),
          retryAfterSeconds: apiErr.retryAfterSeconds ?? null,
        },
      };
    }

    return {
      kind: "success",
      data: payload as WalletOverlayResponse,
    };
  } catch (err) {
    if (
      (err instanceof DOMException || err instanceof Error) &&
      err.name === "AbortError"
    ) {
      throw err;
    }
    return {
      kind: "error",
      error: {
        status: 0,
        code: "NETWORK_ERROR",
        message:
          "Network error while querying live wallet PnL. Check your connection and retry.",
      },
    };
  }
}

function getTierBadgeStyle(tier: UserPositioningTier): {
  label: string;
  classes: string;
} {
  switch (tier) {
    case "EARLY_WHALE":
      return {
        label: "Early Whale",
        classes:
          "border-[#10B981]/45 bg-[#10B981]/12 text-[#10B981]",
      };
    case "MID_PACK":
      return {
        label: "Mid-Pack",
        classes:
          "border-[#28313E] bg-[#151B24] text-[#F4F1EA]",
      };
    case "LATE_ENTRY":
      return {
        label: "Late Entry",
        classes:
          "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#F59E0B]",
      };
    case "TOP_TICK":
      return {
        label: "Top-Tick",
        classes:
          "border-[#EF4444]/45 bg-[#EF4444]/12 text-[#EF4444]",
      };
  }
}

function getZoneBadgeStyle(
  zone: "IN_PROFIT" | "UNDERWATER" | "AT_BREAKEVEN" | null | undefined
): { label: string; classes: string } | null {
  if (zone === "IN_PROFIT") {
    return {
      label: "In Profit",
      classes: "border-[#10B981]/40 bg-[#10B981]/10 text-[#10B981]",
    };
  }
  if (zone === "UNDERWATER") {
    return {
      label: "Underwater",
      classes: "border-[#EF4444]/40 bg-[#EF4444]/10 text-[#EF4444]",
    };
  }
  if (zone === "AT_BREAKEVEN") {
    return {
      label: "At Breakeven",
      classes: "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]",
    };
  }
  return null;
}

export function WalletOverlayPanel({
  tokenAddress,
  tokenSymbol,
  currentPriceUsd,
  quickWallets,
  externalWalletAddress,
  onOverlayChange,
}: WalletOverlayPanelProps) {
  const { publicKey, connected } = useWallet();
  const { setVisible: setWalletModalVisible } = useWalletModal();

  const [inputAddress, setInputAddress] = useState("");
  const [queriedAddress, setQueriedAddress] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<OverlayErrorState | null>(null);
  const [result, setResult] = useState<WalletOverlayResponse | null>(null);

  const onOverlayChangeRef = useRef(onOverlayChange);
  useEffect(() => {
    onOverlayChangeRef.current = onOverlayChange;
  }, [onOverlayChange]);

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const runLookup = useCallback(
    async (rawAddress: string) => {
      const trimmed = rawAddress.trim();
      if (!trimmed) {
        setValidationError("Enter a Solana wallet address to compare.");
        return;
      }
      if (!isValidSolanaAddressShape(trimmed)) {
        setValidationError(
          "Invalid Solana address format. Expected a 32–44 character base58 public key."
        );
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++requestSeqRef.current;

      setInputAddress(trimmed);
      setQueriedAddress(trimmed);
      setValidationError(null);
      setErrorState(null);
      setIsLoading(true);

      try {
        const outcome = await fetchWalletOverlay(
          trimmed,
          tokenAddress,
          controller.signal
        );
        if (controller.signal.aborted || seq !== requestSeqRef.current) {
          return;
        }

        if (outcome.kind === "success") {
          setResult(outcome.data);
          setErrorState(null);
          onOverlayChangeRef.current?.(
            outcome.data.found && outcome.data.hasCostBasis
              ? outcome.data
              : null
          );
        } else {
          setResult(null);
          setErrorState(outcome.error);
          onOverlayChangeRef.current?.(null);
        }
        setIsLoading(false);
      } catch {
        // Request aborted by a newer lookup or unmount
      }
    },
    [tokenAddress]
  );

  // Sync external wallet inspection requests (e.g., from HolderLedger or SmartMoneyPanel)
  useEffect(() => {
    const trimmed = externalWalletAddress?.trim();
    if (!trimmed) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;
    let active = true;

    Promise.resolve()
      .then(() => {
        if (
          !active ||
          controller.signal.aborted ||
          seq !== requestSeqRef.current
        ) {
          return null;
        }
        setInputAddress(trimmed);
        setQueriedAddress(trimmed);
        setValidationError(null);
        setErrorState(null);
        setIsLoading(true);
        return fetchWalletOverlay(trimmed, tokenAddress, controller.signal);
      })
      .then((outcome) => {
        if (
          !active ||
          !outcome ||
          controller.signal.aborted ||
          seq !== requestSeqRef.current
        ) {
          return;
        }
        if (outcome.kind === "success") {
          setResult(outcome.data);
          setErrorState(null);
          onOverlayChangeRef.current?.(
            outcome.data.found && outcome.data.hasCostBasis
              ? outcome.data
              : null
          );
        } else {
          setResult(null);
          setErrorState(outcome.error);
          onOverlayChangeRef.current?.(null);
        }
        setIsLoading(false);
      })
      .catch(() => {
        // Aborted cleanly
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [externalWalletAddress, tokenAddress]);

  function handleFormSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runLookup(inputAddress);
  }

  function handleClearOverlay() {
    abortRef.current?.abort();
    requestSeqRef.current += 1;
    setInputAddress("");
    setQueriedAddress(null);
    setValidationError(null);
    setErrorState(null);
    setResult(null);
    setIsLoading(false);
    onOverlayChangeRef.current?.(null);
  }

  const connectedAddress = connected && publicKey ? publicKey.toBase58() : null;
  const hasActiveResultOrError =
    result !== null || errorState !== null || isLoading;

  const effectiveSpotPrice =
    result && result.found && result.currentPriceUsd !== null
      ? result.currentPriceUsd
      : currentPriceUsd;

  const activeTierBadge =
    result && result.found && result.comparison
      ? getTierBadgeStyle(result.comparison.positioningTier)
      : null;

  const activeZoneBadge =
    result && result.found
      ? getZoneBadgeStyle(result.entryLine?.zone)
      : null;

  return (
    <section
      className="rounded-sm border border-[#1D232C] bg-[#10141B] p-5 sm:p-6"
      aria-label="Wallet Cost-Basis Overlay Benchmark"
    >
      {/* Editorial Section Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1D232C] pb-4">
        <div>
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-[#F59E0B]">
            <Crosshair className="h-3.5 w-3.5" />
            <span>Personal Cost-Basis Benchmark</span>
          </div>
          <h2 className="mt-1.5 font-serif text-2xl font-medium tracking-tight text-[#F4F1EA] sm:text-[28px]">
            Where Do YOU Stand vs. the Whales?
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[#8B95A5]">
            Benchmark any Solana wallet&apos;s live CoinGecko DEX average buy
            price against tracked top-40 non-LP{" "}
            <span className="font-mono text-[#F4F1EA]">{tokenSymbol}</span>{" "}
            whales and plot your exact entry onto the Cost-Basis Wall above.
          </p>
        </div>

        {hasActiveResultOrError && (
          <button
            type="button"
            onClick={handleClearOverlay}
            className="inline-flex items-center gap-1.5 rounded-sm border border-[#28313E] bg-[#090B0E] px-3 py-1.5 font-mono text-xs text-[#8B95A5] transition-colors hover:border-[#F4F1EA]/40 hover:text-[#F4F1EA]"
          >
            <X className="h-3.5 w-3.5" />
            <span>Clear Overlay</span>
          </button>
        )}
      </div>

      {/* Three Zero-Friction Entry Paths */}
      <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,260px)_1fr]">
        {/* Path 1: Connected Solana Wallet */}
        <div className="flex flex-col justify-between rounded-sm border border-[#1D232C] bg-[#0B0E13] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
              1. Connected Wallet
            </span>
            {connectedAddress ? (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#10B981]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                {shortenAddress(connectedAddress, 4, 4)}
              </span>
            ) : (
              <span className="font-mono text-[10px] text-[#647082]">
                Phantom / Solflare
              </span>
            )}
          </div>

          {connectedAddress ? (
            <button
              type="button"
              onClick={() => void runLookup(connectedAddress)}
              disabled={isLoading}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-sm border border-[#F59E0B] bg-[#F59E0B] px-3 py-2 font-mono text-xs font-semibold text-[#090B0E] transition-colors hover:bg-[#FBBF24] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading && queriedAddress === connectedAddress ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wallet className="h-3.5 w-3.5" />
              )}
              <span>Analyze Connected Wallet</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setWalletModalVisible(true)}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-sm border border-[#28313E] bg-[#151B24] px-3 py-2 font-mono text-xs font-medium text-[#F4F1EA] transition-colors hover:border-[#F59E0B]/60 hover:text-[#F59E0B]"
            >
              <Wallet className="h-3.5 w-3.5" />
              <span>Connect Phantom / Solflare</span>
            </button>
          )}
        </div>

        {/* Path 2: Paste Any Solana Address */}
        <div className="flex flex-col justify-between rounded-sm border border-[#1D232C] bg-[#0B0E13] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="costwall-wallet-input"
              className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]"
            >
              2. Paste Any Solana Address
            </label>
            {effectiveSpotPrice !== null && effectiveSpotPrice > 0 && (
              <span className="font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Live Spot: {formatUsdPrice(effectiveSpotPrice)}
              </span>
            )}
          </div>

          <form
            onSubmit={handleFormSubmit}
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            noValidate
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#647082]" />
              <input
                id="costwall-wallet-input"
                type="text"
                value={inputAddress}
                onChange={(e) => {
                  setInputAddress(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="Paste Solana base58 wallet address…"
                spellCheck={false}
                autoComplete="off"
                className="w-full rounded-sm border border-[#28313E] bg-[#090B0E] py-2 pr-8 pl-8.5 font-mono text-xs text-[#F4F1EA] placeholder:text-[#556070] focus:border-[#F59E0B] focus:outline-none"
              />
              {inputAddress && (
                <button
                  type="button"
                  onClick={() => {
                    setInputAddress("");
                    setValidationError(null);
                  }}
                  aria-label="Clear wallet input"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-xs p-0.5 text-[#8B95A5] hover:text-[#F4F1EA]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={isLoading || !inputAddress.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-sm border border-[#F4F1EA]/20 bg-[#F4F1EA] px-4 py-2 font-mono text-xs font-semibold text-[#090B0E] transition-colors hover:bg-[#FFFFFF] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Crosshair className="h-3.5 w-3.5" />
              )}
              <span>Compare</span>
            </button>
          </form>

          {validationError && (
            <p
              role="alert"
              className="mt-2 flex items-center gap-1.5 font-mono text-[11px] text-[#F59E0B]"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{validationError}</span>
            </p>
          )}
        </div>
      </div>

      {/* Subtle Read-Only Security Reassurance */}
      <p className="mt-2.5 flex items-center gap-1.5 font-mono text-[11px] text-[#8B95A5]">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#10B981]/80" />
        <span>
          Read-only: CostWall never requests signatures or sends transactions.
        </span>
      </p>

      {/* Path 3: 1-Click Live Token Wallets (Strictly Real Onchain Wallets from Page Data) */}
      {quickWallets.length > 0 && (
        <div className="mt-3 rounded-sm border border-[#1D232C] bg-[#0B0E13] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-[#F59E0B]" />
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4F1EA]">
                3. 1-Click Live Token Wallets
              </span>
              <span className="rounded-xs border border-[#1D232C] bg-[#151B24] px-1.5 py-0.5 font-mono text-[10px] text-[#8B95A5]">
                Real Onchain Addresses
              </span>
            </div>
            <span className="text-[11px] text-[#8B95A5]">
              Click any active {tokenSymbol} holder or trader to test live
              overlay
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-2">
            {quickWallets.map((w) => {
              const isSelected = queriedAddress === w.address;
              const roleBadge =
                w.role === "whale"
                  ? w.rank
                    ? `Whale #${w.rank}`
                    : "Top Whale"
                  : w.rank
                  ? `Trader #${w.rank}`
                  : "Top Trader";

              return (
                <button
                  key={`${w.role}-${w.address}`}
                  type="button"
                  onClick={() => void runLookup(w.address)}
                  disabled={isLoading}
                  className={`group inline-flex items-center gap-2 rounded-sm border px-2.5 py-1.5 font-mono text-[11px] transition-colors disabled:opacity-60 ${
                    isSelected
                      ? "border-[#F59E0B] bg-[#F59E0B]/12 text-[#F4F1EA]"
                      : "border-[#1D232C] bg-[#10141B] text-[#CBD5E1] hover:border-[#28313E] hover:bg-[#151B24] hover:text-[#F4F1EA]"
                  }`}
                >
                  <span
                    className={`rounded-xs px-1.5 py-0.5 text-[10px] font-medium ${
                      w.role === "whale"
                        ? "bg-[#10B981]/12 text-[#10B981]"
                        : "bg-[#F59E0B]/12 text-[#F59E0B]"
                    }`}
                  >
                    {roleBadge}
                  </span>
                  <span className="text-[#F4F1EA]">
                    {w.label ? w.label : shortenAddress(w.address, 4, 4)}
                  </span>
                  {w.metricLabel && (
                    <span className="tabular-nums text-[#8B95A5]">
                      · {w.metricLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div
          className="mt-4 rounded-sm border border-[#1D232C] bg-[#0B0E13] p-5"
          aria-live="polite"
        >
          <div className="flex items-center gap-3">
            <Loader2 className="h-4 w-4 animate-spin text-[#F59E0B]" />
            <div className="font-mono text-xs text-[#F4F1EA]">
              Fetching live CoinGecko Wallet PnL &amp; Solana RPC balance for{" "}
              <span className="text-[#F59E0B]">
                {queriedAddress ? shortenAddress(queriedAddress, 6, 6) : "wallet"}
              </span>
              …
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-16 animate-pulse rounded-sm border border-[#1D232C] bg-[#151B24]/60"
              />
            ))}
          </div>
        </div>
      )}

      {/* Error State (400 / 429 / 503 / Upstream) */}
      {!isLoading && errorState && (
        <div
          role="alert"
          className={`mt-4 rounded-sm border p-4 ${
            errorState.status === 429 || errorState.status === 400
              ? "border-[#F59E0B]/40 bg-[#F59E0B]/8"
              : "border-[#EF4444]/40 bg-[#EF4444]/8"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              {errorState.status === 429 ? (
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              ) : (
                <AlertCircle
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    errorState.status === 400
                      ? "text-[#F59E0B]"
                      : "text-[#EF4444]"
                  }`}
                />
              )}
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#F4F1EA]">
                    {errorState.status === 503
                      ? "Live API Configuration Required"
                      : errorState.status === 429
                      ? "Upstream Rate Limit Reached"
                      : errorState.status === 400
                      ? "Invalid Solana Address"
                      : "Wallet Overlay Unavailable"}
                  </h3>
                  <span className="rounded-xs border border-[#28313E] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[10px] text-[#8B95A5]">
                    {errorState.code}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#CBD5E1]">
                  {errorState.message}
                </p>
                {errorState.retryAfterSeconds ? (
                  <p className="mt-1 font-mono text-[11px] text-[#F59E0B]">
                    Suggested retry window: ~{errorState.retryAfterSeconds}s
                  </p>
                ) : null}
              </div>
            </div>

            {queriedAddress && errorState.status !== 400 && (
              <button
                type="button"
                onClick={() => void runLookup(queriedAddress)}
                className="inline-flex items-center gap-1.5 rounded-sm border border-[#28313E] bg-[#10141B] px-3 py-1.5 font-mono text-xs text-[#F4F1EA] transition-colors hover:border-[#F59E0B]/60 hover:text-[#F59E0B]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Honest Not Found State (No DEX history or token position) */}
      {!isLoading && result && !result.found && (
        <div className="mt-4 rounded-sm border border-[#28313E] bg-[#0B0E13] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D232C] pb-3">
            <div className="flex items-center gap-2">
              <span className="rounded-xs border border-[#28313E] bg-[#151B24] px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                No Position Indexed
              </span>
              <span className="font-mono text-xs text-[#F4F1EA]">
                {shortenAddress(result.walletAddress, 6, 6)}
              </span>
            </div>
            <a
              href={`https://solscan.io/account/${result.walletAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
            >
              <span>Solscan</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>
          <p className="mt-3 font-serif text-base text-[#F4F1EA]">
            {result.message}
          </p>
          <p className="mt-1.5 text-xs text-[#8B95A5]">
            Try one of the live onchain{" "}
            <span className="font-mono text-[#CBD5E1]">{tokenSymbol}</span>{" "}
            whales or top traders above to inspect how real positions map onto
            the Cost-Basis Wall.
          </p>
        </div>
      )}

      {/* Found Without Verified DEX Cost Basis (Transfer / Airdrop or Missing Buy Avg) */}
      {!isLoading && result && result.found && !result.hasCostBasis && (
        <div className="mt-4 space-y-4 rounded-sm border border-[#28313E] bg-[#0B0E13] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1D232C] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-xs border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#F59E0B]">
                No DEX Cost Basis
              </span>
              <span className="font-mono text-xs text-[#F4F1EA]">
                {shortenAddress(result.walletAddress, 6, 6)}
              </span>
            </div>
            <a
              href={result.solscanWalletUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
            >
              <span>View on Solscan</span>
              <ArrowUpRight className="h-3 w-3" />
            </a>
          </div>

          <p className="font-serif text-lg leading-snug text-[#F4F1EA]">
            {result.insight}
          </p>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-sm border border-[#1D232C] bg-[#10141B] p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                  Current Balance
                </span>
                <span
                  className={`rounded-xs px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                    result.position.balanceSource === "solana_rpc"
                      ? "bg-[#10B981]/12 text-[#10B981]"
                      : "bg-[#151B24] text-[#8B95A5]"
                  }`}
                >
                  {result.position.balanceSource === "solana_rpc"
                    ? "Solana RPC"
                    : "PnL-Derived"}
                </span>
              </div>
              <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                {formatTokenAmount(result.position.balance)}{" "}
                {result.tokenSymbol ?? tokenSymbol}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#8B95A5]">
                Est. {formatCompactUsd(result.position.estimatedValueUsd)}
              </div>
            </div>

            <div className="rounded-sm border border-[#1D232C] bg-[#10141B] p-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                DEX Buys / Sells
              </div>
              <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-[#F4F1EA]">
                {result.position.totalBuyCount} /{" "}
                {result.position.totalSellCount}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#8B95A5]">
                Indexed swaps
              </div>
            </div>

            <div className="rounded-sm border border-[#1D232C] bg-[#10141B] p-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                Realized PnL
              </div>
              <div
                className={`mt-1.5 font-mono text-sm font-semibold tabular-nums ${
                  result.position.realizedPnlUsd === null
                    ? "text-[#8B95A5]"
                    : result.position.realizedPnlUsd >= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedUsd(result.position.realizedPnlUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#8B95A5]">
                From DEX history
              </div>
            </div>

            <div className="rounded-sm border border-[#1D232C] bg-[#10141B] p-3">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#8B95A5]">
                Chart Entry Line
              </div>
              <div className="mt-1.5 font-mono text-sm font-semibold text-[#8B95A5]">
                Not Plotted
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-[#647082]">
                Requires DEX buy price
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Found With Verified DEX Cost Basis — Full Editorial Verdict & Telemetry */}
      {!isLoading && result && result.found && result.hasCostBasis && (
        <div className="mt-5 space-y-4">
          {/* Bold Editorial Verdict Banner */}
          <div className="rounded-sm border border-[#28313E] border-l-[3px] border-l-[#F59E0B] bg-[#151B24] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xs border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#F59E0B]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F59E0B]" />
                  Plotted on Chart · Your Entry
                </span>

                {activeTierBadge && (
                  <span
                    className={`rounded-xs border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] ${activeTierBadge.classes}`}
                  >
                    {activeTierBadge.label}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px]">
                <span className="text-[#8B95A5]">
                  {shortenAddress(result.walletAddress, 6, 6)}
                </span>
                <a
                  href={result.solscanWalletUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#F4F1EA] underline decoration-[#28313E] underline-offset-4 transition-colors hover:text-[#F59E0B] hover:decoration-[#F59E0B]"
                >
                  <span>Solscan</span>
                  <ArrowUpRight className="h-3 w-3" />
                </a>
              </div>
            </div>

            <div className="mt-3 flex items-start gap-2">
              <p className="font-serif text-lg leading-snug text-[#F4F1EA] sm:text-[21px]">
                {result.comparison
                  ? buildWalletOverlayVerdict(result.comparison)
                  : result.insight}
              </p>
              {result.comparison && (
                <span className="group relative mt-1 shrink-0">
                  <button
                    type="button"
                    aria-label="How whale unrealized PnL is calculated"
                    title={WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE}
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-[#28313E] bg-[#0B0E13] text-[#8B95A5] transition-colors hover:border-[#F59E0B]/60 hover:text-[#F59E0B] focus:border-[#F59E0B] focus:text-[#F59E0B] focus:outline-none"
                  >
                    <Info className="h-3 w-3" />
                  </button>
                  <span
                    role="tooltip"
                    className="pointer-events-none absolute right-0 top-full z-20 mt-2 hidden w-72 rounded-sm border border-[#28313E] bg-[#090B0E] p-2.5 font-sans text-[11px] leading-relaxed text-[#CBD5E1] shadow-xl group-hover:block group-focus-within:block"
                  >
                    {WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Visual Whale Supply Percentile Bar */}
          {result.comparison && (
            <div className="rounded-sm border border-[#1D232C] bg-[#0B0E13] p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8B95A5]">
                    Entry Rank vs. Tracked Top-40 Non-LP Whales
                  </span>
                  <div className="mt-0.5 font-mono text-xs text-[#CBD5E1]">
                    {result.comparison.positioningLabel}
                  </div>
                </div>
                <div className="rounded-sm border border-[#28313E] bg-[#10141B] px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-[#F4F1EA]">
                  Rank #{result.comparison.rankAmongWhales}{" "}
                  <span className="font-normal text-[#8B95A5]">
                    of {result.comparison.totalComparedWallets}
                  </span>
                </div>
              </div>

              {/* Dual-Tone Supply Distribution Bar with Amber Entry Pin */}
              <div className="relative mt-4">
                <div className="flex h-3.5 w-full overflow-hidden rounded-xs border border-[#28313E] bg-[#151B24]">
                  <div
                    className="h-full bg-[#EF4444]/75 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, result.comparison.whaleSupplyBelowUserPct))}%`,
                    }}
                    title={`Whale supply cheaper than you: ${formatPct(result.comparison.whaleSupplyBelowUserPct, 1)}`}
                  />
                  {result.comparison.whaleSupplyAtUserPct > 0 && (
                    <div
                      className="h-full bg-[#F59E0B]/70"
                      style={{
                        width: `${Math.min(100, Math.max(0, result.comparison.whaleSupplyAtUserPct))}%`,
                      }}
                    />
                  )}
                  <div
                    className="h-full bg-[#10B981]/75 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, result.comparison.cheaperThanWhaleSupplyPct))}%`,
                    }}
                    title={`Whale supply more expensive than you: ${formatPct(result.comparison.cheaperThanWhaleSupplyPct, 1)}`}
                  />
                </div>

                {/* Crisp Amber Vertical Entry Marker on Bar */}
                <div
                  className="pointer-events-none absolute -top-1 bottom-0 flex flex-col items-center"
                  style={{
                    left: `${Math.min(98.5, Math.max(1.5, result.comparison.whaleSupplyBelowUserPct))}%`,
                    transform: "translateX(-50%)",
                  }}
                >
                  <div className="h-5.5 w-0.5 bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]" />
                </div>
              </div>

              {/* Percentile Breakdown Labels */}
              <div className="mt-3 grid gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-2">
                <div className="flex items-center justify-between rounded-xs border border-[#1D232C] bg-[#10141B] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-[1px] bg-[#EF4444]" />
                    <span className="text-[#8B95A5]">
                      Cheaper whale supply below you
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-[#F4F1EA]">
                      {formatPct(result.comparison.whaleSupplyBelowUserPct, 1)}
                    </span>
                    <span className="ml-1.5 text-[10px] text-[#8B95A5]">
                      ({formatCompactUsd(result.comparison.whaleValueBelowUserUsd)} ·{" "}
                      {result.comparison.whalesWithLowerEntryCount}w
                      {result.comparison.whalesBelowUnrealizedProfitUsd > 0 ? (
                        <>
                          {" "}
                          ·{" "}
                          <span
                            title={WHALE_UNREALIZED_PNL_METHODOLOGY_NOTE}
                            className="inline-flex cursor-help items-center gap-1 text-[#10B981] underline decoration-[#10B981]/40 decoration-dotted underline-offset-2"
                          >
                            {formatSignedUsd(
                              result.comparison.whalesBelowUnrealizedProfitUsd
                            )}{" "}
                            profit
                          </span>
                        </>
                      ) : null}
                      )
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xs border border-[#1D232C] bg-[#10141B] px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-[1px] bg-[#10B981]" />
                    <span className="text-[#8B95A5]">
                      More expensive whale supply above
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold text-[#F4F1EA]">
                      {formatPct(result.comparison.cheaperThanWhaleSupplyPct, 1)}
                    </span>
                    <span className="ml-1.5 text-[10px] text-[#8B95A5]">
                      ({formatCompactUsd(result.comparison.whaleValueAboveUserUsd)} ·{" "}
                      {result.comparison.whalesWithHigherEntryCount}w)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Position Telemetry Grid */}
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-[#1D232C] bg-[#1D232C] sm:grid-cols-4">
            {/* Avg Buy Price */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                  Avg Buy Price
                </span>
                {activeZoneBadge && (
                  <span
                    className={`rounded-xs border px-1.5 py-0.5 font-mono text-[9px] uppercase ${activeZoneBadge.classes}`}
                  >
                    {activeZoneBadge.label}
                  </span>
                )}
              </div>
              <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[#F59E0B]">
                {formatUsdPrice(result.position.averageBuyPriceUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Spot {formatUsdPrice(effectiveSpotPrice)}
              </div>
            </div>

            {/* vs. Spot % */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                Entry vs. Spot
              </div>
              <div
                className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
                  result.entryLine?.distanceFromCurrentPct === null ||
                  result.entryLine?.distanceFromCurrentPct === undefined
                    ? "text-[#8B95A5]"
                    : result.entryLine.distanceFromCurrentPct <= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedPct(result.entryLine?.distanceFromCurrentPct, 1)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                {result.comparison?.userUnrealizedPnlPct !== null &&
                result.comparison?.userUnrealizedPnlPct !== undefined
                  ? `Return ${formatSignedPct(result.comparison.userUnrealizedPnlPct, 1)}`
                  : "Relative to live spot"}
              </div>
            </div>

            {/* vs. Weighted Whale Cost Basis */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                vs. Whale Avg Cost
              </div>
              <div
                className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
                  result.comparison?.vsWeightedWhaleCostBasisPct === null ||
                  result.comparison?.vsWeightedWhaleCostBasisPct === undefined
                    ? "text-[#8B95A5]"
                    : result.comparison.vsWeightedWhaleCostBasisPct <= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedPct(
                  result.comparison?.vsWeightedWhaleCostBasisPct,
                  1
                )}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Whale avg{" "}
                {formatUsdPrice(
                  result.whaleContext?.weightedWhaleCostBasisUsd ?? null
                )}
              </div>
            </div>

            {/* Current Balance + Balance Source Badge */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                  Balance
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                    result.position.balanceSource === "solana_rpc"
                      ? "bg-[#10B981]/12 text-[#10B981]"
                      : "bg-[#151B24] text-[#8B95A5]"
                  }`}
                >
                  <Database className="h-2.5 w-2.5" />
                  {result.position.balanceSource === "solana_rpc"
                    ? "Solana RPC"
                    : "PnL-Derived"}
                </span>
              </div>
              <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[#F4F1EA]">
                {formatTokenAmount(result.position.balance)}{" "}
                <span className="text-xs font-normal text-[#8B95A5]">
                  {result.tokenSymbol ?? tokenSymbol}
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Est. {formatCompactUsd(result.position.estimatedValueUsd)}
              </div>
            </div>

            {/* Realized PnL */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                Realized PnL
              </div>
              <div
                className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
                  result.position.realizedPnlUsd === null
                    ? "text-[#8B95A5]"
                    : result.position.realizedPnlUsd >= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedUsd(result.position.realizedPnlUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Sold {formatCompactUsd(result.position.totalSellUsd)}
              </div>
            </div>

            {/* Unrealized PnL */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                Unrealized PnL
              </div>
              <div
                className={`mt-1.5 font-mono text-base font-semibold tabular-nums ${
                  result.position.unrealizedPnlUsd === null
                    ? "text-[#8B95A5]"
                    : result.position.unrealizedPnlUsd >= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatSignedUsd(result.position.unrealizedPnlUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                Bought {formatCompactUsd(result.position.totalBuyUsd)}
              </div>
            </div>

            {/* Buy / Sell Tx Counts */}
            <div className="bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                Buy / Sell Txs
              </div>
              <div className="mt-1.5 font-mono text-base font-semibold tabular-nums text-[#F4F1EA]">
                <span className="text-[#10B981]">
                  {result.position.totalBuyCount}B
                </span>
                <span className="mx-1.5 text-[#3B4454]">/</span>
                <span className="text-[#EF4444]">
                  {result.position.totalSellCount}S
                </span>
              </div>
              <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8B95A5]">
                {result.position.averageSellPriceUsd !== null
                  ? `Avg sell ${formatUsdPrice(result.position.averageSellPriceUsd)}`
                  : "No recorded DEX sells"}
              </div>
            </div>

            {/* Onchain Verification Link */}
            <div className="flex flex-col justify-between bg-[#0B0E13] p-3.5">
              <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8B95A5]">
                Onchain Ledger
              </div>
              <a
                href={result.solscanWalletUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 font-mono text-xs font-medium text-[#F4F1EA] transition-colors hover:text-[#F59E0B]"
              >
                <span>Inspect on Solscan</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
              <div className="mt-0.5 font-mono text-[10px] text-[#8B95A5]">
                {result.whaleContext
                  ? `Benchmarked vs ${result.whaleContext.pricedWhaleCount} whales`
                  : "Solana mainnet account"}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Heuristic Disclaimer & Attribution */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] pt-3 text-[11px] leading-relaxed text-[#647082]">
        <p className="max-w-3xl">{COSTWALL_HEURISTIC_DISCLAIMER}</p>
        <CoinGeckoAttribution
          variant="compact"
          className="shrink-0 font-mono text-[10px] text-[#8B95A5] underline decoration-[#28313E] underline-offset-4 hover:text-[#F4F1EA]"
        />
      </div>
    </section>
  );
}

export default WalletOverlayPanel;
