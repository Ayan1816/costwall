"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Loader2,
  Search,
  X,
} from "lucide-react";
import {
  COSTWALL_HEURISTIC_DISCLAIMER,
  type ApiErrorResponse,
  type SearchLeaderboardResponse,
  type SearchTokenRow,
} from "@/lib/api-types";
import {
  formatCompactUsd,
  formatSignedPct,
  formatUsdPrice,
  shortenAddress,
} from "@/lib/format";
import { ConnectWalletButton } from "@/components/WalletProvider";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

const SOLANA_MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function TokenAvatar({
  symbol,
  imageUrl,
}: {
  symbol: string;
  imageUrl: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imageUrl && !imgFailed) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={imageUrl}
        alt={`${symbol} icon`}
        width={24}
        height={24}
        onError={() => setImgFailed(true)}
        className="h-6 w-6 shrink-0 rounded-full border border-[#28313E] bg-[#151B24] object-cover"
      />
    );
  }

  const monogram = (symbol.trim().slice(0, 2) || "?").toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#28313E] bg-[#151B24] font-mono text-[10px] font-semibold text-[#F4F1EA]"
    >
      {monogram}
    </span>
  );
}

function GlobalTokenSearch({
  onNavigate,
}: {
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchTokenRow[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [emptyMsg, setEmptyMsg] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  const clearSearch = useCallback(() => {
    setQuery("");
    setResults([]);
    setIsOpen(false);
    setIsLoading(false);
    setErrorMsg(null);
    setEmptyMsg(null);
    setActiveIndex(-1);
  }, []);

  const navigateToToken = useCallback(
    (address: string) => {
      clearSearch();
      onNavigate?.();
      router.push(`/token/${address}`);
    },
    [clearSearch, onNavigate, router]
  );

  const handleQueryChange = (nextValue: string) => {
    setQuery(nextValue);
    setActiveIndex(-1);

    const trimmed = nextValue.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setIsOpen(false);
      setIsLoading(false);
      setErrorMsg(null);
      setEmptyMsg(null);
      return;
    }

    setIsOpen(true);
    setIsLoading(true);
    setErrorMsg(null);
    setEmptyMsg(null);
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/leaderboard?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        const payload = (await res.json()) as
          | SearchLeaderboardResponse
          | ApiErrorResponse;

        if (controller.signal.aborted) return;

        if (!res.ok || "error" in payload) {
          const apiErr = payload as ApiErrorResponse;
          setResults([]);
          setEmptyMsg(null);
          setErrorMsg(
            apiErr.message ||
              "Live CoinGecko pool search is temporarily unavailable."
          );
          setIsLoading(false);
          return;
        }

        if (payload.mode === "search") {
          setResults(payload.results);
          setErrorMsg(null);
          setEmptyMsg(
            payload.results.length === 0
              ? payload.message ||
                  `No indexed Solana pools matched “${trimmed}”.`
              : null
          );
        }
        setIsLoading(false);
      } catch (err) {
        if (controller.signal.aborted) return;
        setResults([]);
        setEmptyMsg(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Unable to reach the search endpoint."
        );
        setIsLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setIsOpen(false);
      inputRef.current?.blur();
      return;
    }

    if (event.key === "ArrowDown" && results.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev + 1) % results.length);
      return;
    }

    if (event.key === "ArrowUp" && results.length > 0) {
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      const trimmed = query.trim();
      if (activeIndex >= 0 && activeIndex < results.length) {
        navigateToToken(results[activeIndex].address);
        return;
      }
      if (results.length > 0) {
        navigateToToken(results[0].address);
        return;
      }
      if (SOLANA_MINT_PATTERN.test(trimmed)) {
        navigateToToken(trimmed);
      }
    }
  };

  const trimmedQuery = query.trim();
  const isDirectMint = SOLANA_MINT_PATTERN.test(trimmedQuery);

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#8B95A5]"
        />
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          onFocus={() => {
            if (trimmedQuery.length >= 2) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search Solana token symbol, name, or mint address…"
          maxLength={100}
          aria-label="Search Solana tokens"
          aria-controls={listboxId}
          aria-expanded={isOpen && trimmedQuery.length >= 2}
          aria-autocomplete="list"
          spellCheck={false}
          autoComplete="off"
          className="h-9 w-full rounded-[3px] border border-[#1D232C] bg-[#10141B] pl-9 pr-8 font-sans text-xs text-[#F4F1EA] placeholder:text-[#8B95A5]/80 transition-colors focus:border-[#28313E] focus:bg-[#151B24] focus:outline-none focus:ring-1 focus:ring-[#F59E0B]/40"
        />
        {isLoading ? (
          <Loader2
            aria-label="Searching"
            className="absolute right-2.5 h-3.5 w-3.5 animate-spin text-[#8B95A5]"
          />
        ) : query.length > 0 ? (
          <button
            type="button"
            onClick={clearSearch}
            aria-label="Clear search"
            className="absolute right-2 flex h-5 w-5 items-center justify-center rounded-sm text-[#8B95A5] transition-colors hover:text-[#F4F1EA]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {isOpen && trimmedQuery.length >= 2 && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[4px] border border-[#28313E] bg-[#10141B] shadow-[0_20px_50px_rgba(0,0,0,0.75)]"
        >
          {isLoading && results.length === 0 ? (
            <div className="flex items-center gap-2.5 px-3.5 py-4 text-xs text-[#8B95A5]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#F59E0B]" />
              <span className="font-mono">
                Querying live Solana pools…
              </span>
            </div>
          ) : errorMsg ? (
            <div className="flex items-start gap-2.5 px-3.5 py-3.5 text-xs text-[#EF4444]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium text-[#F4F1EA]">
                  Live search unavailable
                </p>
                <p className="text-[#8B95A5] leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          ) : results.length > 0 ? (
            <ul className="max-h-80 divide-y divide-[#1D232C] overflow-y-auto">
              {results.map((row, idx) => {
                const isActive = idx === activeIndex;
                const pctColor =
                  row.priceChange24hPct === null
                    ? "text-[#8B95A5]"
                    : row.priceChange24hPct >= 0
                      ? "text-[#10B981]"
                      : "text-[#EF4444]";
                return (
                  <li key={row.address} role="option" aria-selected={isActive}>
                    <button
                      type="button"
                      onClick={() => navigateToToken(row.address)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                        isActive ? "bg-[#151B24]" : "hover:bg-[#151B24]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <TokenAvatar
                          symbol={row.symbol}
                          imageUrl={row.imageUrl}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-[#F4F1EA]">
                              {row.symbol}
                            </span>
                            <span className="truncate text-xs text-[#8B95A5]">
                              {row.name}
                            </span>
                            {(row.dexName || row.dexId) && (
                              <span className="hidden sm:inline-block shrink-0 rounded-[2px] border border-[#1D232C] bg-[#090B0E] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-[#8B95A5]">
                                {row.dexName || row.dexId}
                              </span>
                            )}
                            {row.isIlliquidOrSuspectedSpoof && (
                              <span
                                title={
                                  row.poolWarningDetail ??
                                  "Illiquid or suspected spoofed pool reserve"
                                }
                                className={`inline-flex shrink-0 items-center gap-1 rounded-[2px] border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
                                  row.poolWarningLabel === "Suspected Spoof Pool"
                                    ? "border-[#EF4444]/45 bg-[#EF4444]/12 text-[#F87171]"
                                    : "border-[#F59E0B]/45 bg-[#F59E0B]/12 text-[#FBBF24]"
                                }`}
                              >
                                <AlertTriangle className="h-2.5 w-2.5" />
                                {row.poolWarningLabel === "Suspected Spoof Pool"
                                  ? "Spoof Risk"
                                  : "Illiquid"}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-[#8B95A5]">
                            {shortenAddress(row.address, 6, 4)}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right font-mono tabular-nums">
                        <div className="flex items-center justify-end gap-1.5 text-xs text-[#F4F1EA]">
                          <span>{formatUsdPrice(row.priceUsd)}</span>
                          <span className={`text-[10px] ${pctColor}`}>
                            {formatSignedPct(row.priceChange24hPct)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-[#8B95A5]">
                          Vol {formatCompactUsd(row.volume24hUsd)} · Liq{" "}
                          {formatCompactUsd(row.liquidityUsd)}
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="space-y-2 px-3.5 py-3.5 text-xs">
              <p className="text-[#8B95A5]">
                {emptyMsg || `No Solana pools matched “${trimmedQuery}”.`}
              </p>
              {isDirectMint && (
                <button
                  type="button"
                  onClick={() => navigateToToken(trimmedQuery)}
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[#F59E0B] hover:underline"
                >
                  Open observatory directly for {shortenAddress(trimmedQuery, 6, 4)}
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-[#1D232C] bg-[#0B0E13] px-3.5 py-1.5 font-mono text-[10px] text-[#8B95A5]">
            <span>Solana Mainnet</span>
            <CoinGeckoAttribution
              variant="compact"
              className="font-mono text-[10px] text-[#8B95A5] hover:text-[#F4F1EA]"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function CostWallMark() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="1.5" y="1.5" width="15" height="15" rx="1.5" stroke="#28313E" />
      <rect x="4" y="9" width="2.2" height="5" fill="#10B981" />
      <rect x="7.9" y="4" width="2.2" height="10" fill="#F59E0B" />
      <rect x="11.8" y="6.5" width="2.2" height="7.5" fill="#EF4444" />
    </svg>
  );
}

function ShellHeader() {
  const pathname = usePathname();
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  if (pathname?.startsWith("/embed")) {
    return null;
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#1D232C] bg-[#090B0E]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:gap-5 sm:px-6 lg:px-8">
        <div className="flex shrink-0 items-center gap-3.5">
          <Link
            href="/"
            className="group flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#F59E0B]"
          >
            <CostWallMark />
            <span className="font-serif text-[22px] font-medium leading-none tracking-[-0.02em] text-[#F4F1EA] transition-colors group-hover:text-white">
              CostWall
            </span>
          </Link>
          <span
            aria-hidden="true"
            className="hidden h-4 w-px bg-[#28313E] xl:inline-block"
          />
          <span className="hidden font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#8B95A5] xl:inline-block">
            Solana Onchain Terminal
          </span>
        </div>

        <div className="hidden flex-1 max-w-lg md:block">
          <GlobalTokenSearch />
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileSearchOpen((open) => !open)}
            aria-label={mobileSearchOpen ? "Close token search" : "Open token search"}
            aria-expanded={mobileSearchOpen}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[3px] border border-[#1D232C] bg-[#10141B] text-[#8B95A5] transition-colors hover:border-[#28313E] hover:text-[#F4F1EA] md:hidden"
          >
            {mobileSearchOpen ? (
              <X className="h-4 w-4" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </button>
          <ConnectWalletButton />
        </div>
      </div>

      {mobileSearchOpen && (
        <div className="border-t border-[#1D232C] bg-[#090B0E] px-4 py-2.5 md:hidden">
          <GlobalTokenSearch onNavigate={() => setMobileSearchOpen(false)} />
        </div>
      )}
    </header>
  );
}

function ShellFooter() {
  const pathname = usePathname();

  if (pathname?.startsWith("/embed")) {
    return null;
  }

  return (
    <footer className="border-t border-[#1D232C] bg-[#0B0E13]">
      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="flex items-center gap-2">
              <CostWallMark />
              <span className="font-serif text-lg font-medium tracking-[-0.015em] text-[#F4F1EA]">
                CostWall
              </span>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#8B95A5]">
                · Solana Whale Cost-Basis Observatory
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#8B95A5]">
              Editorial onchain analytics mapping top-40 non-LP whale entry
              cost-basis concentrations, in-profit dump overhang, and underwater
              breakeven resistance walls across Solana markets.
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
            <CoinGeckoAttribution
              variant="pill"
              showExternalIcon
              iconStyle="arrow"
            />
            <span className="font-mono text-[10px] text-[#8B95A5]">
              Live Solana RPC &amp; Onchain Pool Telemetry
            </span>
          </div>
        </div>

        <div className="mt-6 border-t border-[#1D232C] pt-5">
          <p className="text-[11px] leading-relaxed text-[#8B95A5]">
            <span className="font-mono font-medium uppercase tracking-[0.12em] text-[#F59E0B]/90">
              Methodology &amp; Disclaimer:{" "}
            </span>
            {COSTWALL_HEURISTIC_DISCLAIMER}
          </p>
        </div>
      </div>
    </footer>
  );
}

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <div className="flex min-h-full w-full min-w-0 flex-1 flex-col overflow-x-clip bg-[#090B0E] text-[#F4F1EA]">
      <Suspense fallback={null}>
        <ShellHeader />
      </Suspense>
      <main className="flex w-full min-w-0 flex-1 flex-col overflow-x-hidden">
        {children}
      </main>
      <Suspense fallback={null}>
        <ShellFooter />
      </Suspense>
    </div>
  );
}

export default AppShell;
