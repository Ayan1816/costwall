import { ArrowUpRight, ExternalLink } from "lucide-react";

export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com";
export const COINGECKO_ATTRIBUTION_TEXT = "Data powered by CoinGecko";
export const COINGECKO_ATTRIBUTION_PREFIX = "Data powered by";
export const COINGECKO_LOGO_SRC = "/coingecko-logo.svg";

export type CoinGeckoAttributionVariant =
  | "inline"
  | "pill"
  | "compact"
  | "export";

export interface CoinGeckoAttributionProps {
  variant?: CoinGeckoAttributionVariant;
  showExternalIcon?: boolean;
  iconStyle?: "arrow" | "external";
  className?: string;
}

const LOGO_DIMENSIONS: Record<
  CoinGeckoAttributionVariant,
  { width: number; height: number }
> = {
  inline: { width: 73, height: 16 },
  pill: { width: 82, height: 18 },
  compact: { width: 68, height: 15 },
  export: { width: 78, height: 17 },
};

export function CoinGeckoAttribution({
  variant = "inline",
  showExternalIcon = false,
  iconStyle = "external",
  className = "",
}: CoinGeckoAttributionProps) {
  const { width: logoWidth, height: logoHeight } = LOGO_DIMENSIONS[variant];

  const variantClasses: Record<CoinGeckoAttributionVariant, string> = {
    inline:
      "inline-flex items-center gap-1.5 font-mono text-[11px] text-[#F4F1EA]/85 transition-colors hover:text-[#F4F1EA]",
    pill:
      "inline-flex items-center gap-2 rounded-[3px] border border-[#1D232C] bg-[#10141B] px-3 py-1.5 font-mono text-[11px] font-medium text-[#F4F1EA] transition-colors hover:border-[#28313E] hover:bg-[#151B24]",
    compact:
      "inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-[#F4F1EA]/90 transition-colors hover:text-[#F4F1EA]",
    export:
      "inline-flex items-center gap-2 font-sans text-[11.5px] font-semibold text-[#F4F1EA]",
  };

  return (
    <a
      href={COINGECKO_ATTRIBUTION_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={COINGECKO_ATTRIBUTION_TEXT}
      className={`${variantClasses[variant]} ${className}`.trim()}
    >
      <span
        className={
          variant === "inline"
            ? "underline decoration-[#28313E] underline-offset-4 hover:decoration-[#F4F1EA]"
            : undefined
        }
      >
        {COINGECKO_ATTRIBUTION_PREFIX}
      </span>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={COINGECKO_LOGO_SRC}
        alt="CoinGecko"
        width={logoWidth}
        height={logoHeight}
        decoding="async"
        className="block shrink-0"
        style={{ height: `${logoHeight}px`, width: `${logoWidth}px` }}
      />
      {showExternalIcon ? (
        iconStyle === "arrow" ? (
          <ArrowUpRight className="h-3 w-3 shrink-0 text-[#8B95A5]" />
        ) : (
          <ExternalLink className="h-3 w-3 shrink-0 text-[#8B95A5]" />
        )
      ) : null}
    </a>
  );
}

export default CoinGeckoAttribution;
