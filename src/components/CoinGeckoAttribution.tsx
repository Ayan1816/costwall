import { ArrowUpRight, ExternalLink } from "lucide-react";

export const COINGECKO_ATTRIBUTION_URL = "https://www.coingecko.com";
export const COINGECKO_ATTRIBUTION_TEXT = "Data powered by CoinGecko";

export interface CoinGeckoLogoMarkProps {
  size?: number;
  className?: string;
}

/**
 * Self-contained CoinGecko brand mark SVG (no external asset fetch so
 * html-to-image PNG exports and SSR render cleanly with zero CORS issues).
 */
export function CoinGeckoLogoMark({
  size = 16,
  className = "",
}: CoinGeckoLogoMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`.trim()}
    >
      {/* Signature CoinGecko lime circle */}
      <circle cx="12" cy="12" r="11" fill="#8DC63F" />
      {/* Subtle inner highlight ring */}
      <circle
        cx="12"
        cy="12"
        r="10.25"
        stroke="#A6DA5B"
        strokeOpacity="0.55"
        strokeWidth="0.75"
      />
      {/* Stylized gecko head silhouette */}
      <path
        d="M17.4 13.8C17.4 16.5 15.1 18.4 11.7 18.4C8.4 18.4 6.2 16.4 6.2 13.4C6.2 9.9 8.7 6.8 12.6 6.8C15.6 6.8 17.8 8.7 17.8 11.2C17.8 12.2 17.6 13.0 17.4 13.8Z"
        fill="#F4F8EC"
        fillOpacity="0.92"
      />
      {/* Warm golden-green brow contour */}
      <path
        d="M7.6 14.3C9.1 15.6 11.4 16.2 14.4 15.5C15.5 15.2 16.4 14.7 17.0 14.0"
        stroke="#4D7C0F"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      {/* Expressive gecko eye */}
      <circle cx="13.9" cy="10.6" r="2.05" fill="#1A2E05" />
      <circle cx="14.45" cy="10.05" r="0.68" fill="#FFFFFF" />
      {/* Subtle snout dot */}
      <circle cx="9.2" cy="11.8" r="0.65" fill="#4D7C0F" />
    </svg>
  );
}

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

export function CoinGeckoAttribution({
  variant = "inline",
  showExternalIcon = false,
  iconStyle = "external",
  className = "",
}: CoinGeckoAttributionProps) {
  const logoSize =
    variant === "pill" ? 16 : variant === "export" ? 15 : variant === "compact" ? 13 : 15;

  const variantClasses: Record<CoinGeckoAttributionVariant, string> = {
    inline:
      "inline-flex items-center gap-1.5 font-mono text-[11px] text-[#F4F1EA]/85 underline decoration-[#28313E] underline-offset-4 transition-colors hover:text-[#F4F1EA] hover:decoration-[#F4F1EA]",
    pill:
      "inline-flex items-center gap-2 rounded-[3px] border border-[#1D232C] bg-[#10141B] px-3 py-1.5 font-mono text-[11px] font-medium text-[#F4F1EA] transition-colors hover:border-[#28313E] hover:bg-[#151B24]",
    compact:
      "inline-flex items-center gap-1.5 font-sans text-[11px] font-medium text-[#F4F1EA] underline-offset-2 transition-colors hover:underline",
    export:
      "inline-flex items-center gap-1.5 font-sans text-[11.5px] font-semibold text-[#F4F1EA] underline-offset-2 hover:underline",
  };

  return (
    <a
      href={COINGECKO_ATTRIBUTION_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`${variantClasses[variant]} ${className}`.trim()}
    >
      <CoinGeckoLogoMark size={logoSize} />
      <span>{COINGECKO_ATTRIBUTION_TEXT}</span>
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
