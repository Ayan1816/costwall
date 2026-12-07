/**
 * Client-safe editorial number, currency, address, and UTC timestamp formatters.
 * All numeric outputs are designed for tabular-nums JetBrains Mono rendering.
 */

function isFiniteNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function normalizeZero(value: number): number {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

/**
 * Formats USD token prices across macro and Solana micro-cap scales
 * (e.g. $12.45, $0.0145, $0.00001234). Returns "—" for null/NaN.
 */
export function formatUsdPrice(price: number | null | undefined): string {
  if (!isFiniteNumber(price)) return "—";

  const normalized = normalizeZero(price);
  if (normalized === 0) return "$0.00";

  const sign = normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);

  if (abs >= 1000) {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  if (abs >= 10) {
    return `${sign}$${abs.toFixed(2)}`;
  }

  if (abs >= 1) {
    return `${sign}$${abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })}`;
  }

  if (abs >= 0.01) {
    return `${sign}$${abs.toFixed(4)}`;
  }

  if (abs >= 0.0001) {
    return `${sign}$${abs.toFixed(6)}`;
  }

  if (abs >= 0.000001) {
    return `${sign}$${abs.toFixed(8)}`;
  }

  if (abs >= 1e-10) {
    // Preserve 4 significant digits without scientific notation
    const leadingZeros = Math.max(0, Math.floor(-Math.log10(abs)));
    const decimals = Math.min(14, leadingZeros + 4);
    const fixed = abs.toFixed(decimals).replace(/0+$/, "");
    return `${sign}$${fixed}`;
  }

  return `${sign}$${abs.toExponential(2)}`;
}

/**
 * Formats USD totals compactly ($1.24B, $42.5M, $180.2K, $420).
 * Handles negatives cleanly; returns "—" for null/NaN.
 */
export function formatCompactUsd(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return "—";

  const normalized = normalizeZero(value);
  if (normalized === 0) return "$0";

  const sign = normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);

  if (abs >= 1e12) {
    const scaled = abs / 1e12;
    return `${sign}$${scaled.toFixed(scaled >= 10 ? 1 : 2)}T`;
  }

  if (abs >= 1e9) {
    const scaled = abs / 1e9;
    return `${sign}$${scaled.toFixed(scaled >= 10 ? 1 : 2)}B`;
  }

  if (abs >= 1e6) {
    const scaled = abs / 1e6;
    return `${sign}$${scaled.toFixed(scaled >= 10 ? 1 : 2)}M`;
  }

  if (abs >= 1e3) {
    const scaled = abs / 1e3;
    return `${sign}$${scaled.toFixed(scaled >= 10 ? 1 : 2)}K`;
  }

  if (abs >= 100) {
    return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
  }

  if (abs >= 0.01) {
    return `${sign}$${abs.toFixed(2)}`;
  }

  return `${sign}<$0.01`;
}

/**
 * Formats signed compact USD deltas (+$142.3K / -$18.4K / $0).
 */
export function formatSignedUsd(value: number | null | undefined): string {
  if (!isFiniteNumber(value)) return "—";

  const normalized = normalizeZero(value);
  if (normalized === 0) return "$0";

  if (normalized > 0) {
    return `+${formatCompactUsd(normalized)}`;
  }

  return `-${formatCompactUsd(Math.abs(normalized))}`;
}

/**
 * Formats an unsigned percentage (e.g. "14.2%"). Returns "—" for null/NaN.
 */
export function formatPct(
  value: number | null | undefined,
  decimals = 1
): string {
  if (!isFiniteNumber(value)) return "—";

  const normalized = normalizeZero(value);
  return `${normalized.toFixed(decimals)}%`;
}

/**
 * Formats a signed percentage (e.g. "+14.2%", "-6.8%", "0.0%").
 */
export function formatSignedPct(
  value: number | null | undefined,
  decimals = 1
): string {
  if (!isFiniteNumber(value)) return "—";

  const normalized = normalizeZero(value);
  if (normalized > 0) {
    return `+${normalized.toFixed(decimals)}%`;
  }
  return `${normalized.toFixed(decimals)}%`;
}

/**
 * Formats token quantities compactly (1.24M, 420.5K, 84.25).
 */
export function formatTokenAmount(amount: number | null | undefined): string {
  if (!isFiniteNumber(amount)) return "—";

  const normalized = normalizeZero(amount);
  if (normalized === 0) return "0";

  const sign = normalized < 0 ? "-" : "";
  const abs = Math.abs(normalized);

  if (abs >= 1e12) {
    const scaled = abs / 1e12;
    return `${sign}${scaled.toFixed(scaled >= 10 ? 1 : 2)}T`;
  }

  if (abs >= 1e9) {
    const scaled = abs / 1e9;
    return `${sign}${scaled.toFixed(scaled >= 10 ? 1 : 2)}B`;
  }

  if (abs >= 1e6) {
    const scaled = abs / 1e6;
    return `${sign}${scaled.toFixed(scaled >= 10 ? 1 : 2)}M`;
  }

  if (abs >= 1e3) {
    const scaled = abs / 1e3;
    return `${sign}${scaled.toFixed(scaled >= 10 ? 1 : 2)}K`;
  }

  if (abs >= 1) {
    return `${sign}${abs.toLocaleString("en-US", {
      maximumFractionDigits: 2,
    })}`;
  }

  return `${sign}${abs.toFixed(4).replace(/\.?0+$/, "")}`;
}

/**
 * Extracts the quote asset symbol from a DEX pool name such as "POPCAT / SOL 0.3%" -> "SOL".
 */
export function parseQuoteSymbolFromPoolName(
  poolName: string | null | undefined
): string | null {
  if (!poolName) return null;
  const slashIdx = poolName.indexOf("/");
  if (slashIdx === -1) return null;
  const rhs = poolName.slice(slashIdx + 1).trim();
  if (!rhs) return null;
  const token = rhs.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9._-]/g, "") ?? "";
  return token.length > 0 ? token.toUpperCase() : null;
}

/**
 * Truncates a Solana base58 address cleanly (default "Ab12…Xy89").
 */
export function shortenAddress(
  address: string,
  head = 4,
  tail = 4
): string {
  const trimmed = address?.trim() ?? "";
  if (!trimmed) return "—";
  if (trimmed.length <= head + tail + 1) return trimmed;
  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`;
}

const UTC_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

/**
 * Formats an ISO timestamp into a clean UTC editorial string
 * (e.g. "Dec 6, 2026 · 16:31 UTC"). Returns "—" for invalid input.
 */
export function formatTimestampUtc(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";

  const parts = UTC_DATE_TIME_FORMATTER.formatToParts(date);
  const lookup = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";

  const month = lookup("month");
  const day = lookup("day");
  const year = lookup("year");
  const hour = lookup("hour");
  const minute = lookup("minute");

  if (!month || !day || !year || !hour || !minute) {
    return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
  }

  return `${month} ${day}, ${year} · ${hour}:${minute} UTC`;
}
