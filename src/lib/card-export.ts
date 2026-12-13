export const CARD_TOKEN_LOGO_ATTR = "data-card-token-logo";

export const ALLOWED_LOGO_HOSTS = [
  "coin-images.coingecko.com",
  "assets.geckoterminal.com",
] as const;

export type AllowedLogoHost = (typeof ALLOWED_LOGO_HOSTS)[number];

const ALLOWED_LOGO_HOST_SET = new Set<string>(ALLOWED_LOGO_HOSTS);
const MAX_LOGO_URL_LENGTH = 2048;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

export type LogoUrlValidationResult =
  | {
      ok: true;
      url: string;
      hostname: AllowedLogoHost;
    }
  | {
      ok: false;
      reason: string;
    };

/**
 * Strictly validates an upstream token logo URL for `/api/logo` proxying.
 *
 * Security invariants (SSRF defense):
 * - Scheme must be strictly `https://`
 * - Hostname must strictly match `coin-images.coingecko.com` or `assets.geckoterminal.com`
 * - Credentials (`user:pass@`, `user@`, or empty `@`) are rejected
 * - Non-443 ports are rejected
 * - Control characters, backslashes, and oversized URLs (> 2048 chars) are rejected
 */
export function validateAllowedLogoUrl(
  rawUrl: string | null | undefined
): LogoUrlValidationResult {
  if (typeof rawUrl !== "string") {
    return { ok: false, reason: "Missing required `url` query parameter." };
  }

  if (CONTROL_CHAR_REGEX.test(rawUrl)) {
    return { ok: false, reason: "Logo URL must not contain control characters." };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: "Missing required `url` query parameter." };
  }

  if (trimmed.length > MAX_LOGO_URL_LENGTH) {
    return {
      ok: false,
      reason: `Logo URL exceeds maximum length of ${MAX_LOGO_URL_LENGTH} characters.`,
    };
  }

  if (trimmed.includes("\\")) {
    return { ok: false, reason: "Logo URL must not contain backslashes." };
  }

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//.exec(trimmed);
  if (!schemeMatch || schemeMatch[1].toLowerCase() !== "https") {
    return { ok: false, reason: "Only https:// URLs are permitted." };
  }

  // Inspect raw authority before WHATWG URL normalization so empty-credential
  // tricks like `https://@coin-images.coingecko.com/...` or non-443 ports are caught.
  const afterScheme = trimmed.slice(schemeMatch[0].length);
  const authorityEnd = afterScheme.search(/[/?#]/);
  const rawAuthority =
    authorityEnd === -1 ? afterScheme : afterScheme.slice(0, authorityEnd);

  if (!rawAuthority) {
    return { ok: false, reason: "Logo URL is missing a valid hostname." };
  }

  if (rawAuthority.includes("@")) {
    return {
      ok: false,
      reason: "Embedded credentials are not permitted in logo URLs.",
    };
  }

  const colonIdx = rawAuthority.indexOf(":");
  if (colonIdx !== -1 && rawAuthority.slice(colonIdx) !== ":443") {
    return {
      ok: false,
      reason: "Non-443 ports are not permitted in logo URLs.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Malformed logo URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Only https:// URLs are permitted." };
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return {
      ok: false,
      reason: "Embedded credentials are not permitted in logo URLs.",
    };
  }

  if (parsed.port !== "") {
    return {
      ok: false,
      reason: "Non-443 ports are not permitted in logo URLs.",
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOGO_HOST_SET.has(hostname)) {
    return {
      ok: false,
      reason:
        "Logo hostname is not allowed. Only coin-images.coingecko.com and assets.geckoterminal.com are permitted.",
    };
  }

  // Strip any client-side fragment before fetching upstream
  parsed.hash = "";

  return {
    ok: true,
    url: parsed.toString(),
    hostname: hostname as AllowedLogoHost,
  };
}

/**
 * Validates that an upstream `Content-Type` header represents a raster image
 * (starts with `image/` and excludes SVG/HTML/XML content).
 */
export function isAllowedImageContentType(
  rawContentType: string | null | undefined
): boolean {
  if (!rawContentType) return false;
  const mimeType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!mimeType.startsWith("image/")) return false;
  const subtype = mimeType.slice("image/".length);
  if (!subtype || !/^[a-z0-9.+-]+$/.test(subtype)) return false;
  if (
    subtype.includes("svg") ||
    subtype.includes("html") ||
    subtype.includes("xml")
  ) {
    return false;
  }
  return true;
}

/**
 * Builds the same-origin `/api/logo?url=...` proxy URL for an allowlisted
 * external token logo URL. Returns `null` if the URL is not strictly allowlisted.
 */
export function buildLogoProxyUrl(
  rawUrl: string | null | undefined
): string | null {
  const validated = validateAllowedLogoUrl(rawUrl);
  if (!validated.ok) return null;
  return `/api/logo?url=${encodeURIComponent(validated.url)}`;
}

export interface CardPngExportOptions {
  width: number;
  height: number;
  pixelRatio: number;
  cacheBust?: boolean;
  includeQueryParams?: boolean;
  skipFonts?: boolean;
  backgroundColor: string;
  style?: Record<string, string>;
  filter?: (domNode: HTMLElement) => boolean;
}

export type CardToPngRenderer = (
  node: HTMLElement,
  options: CardPngExportOptions
) => Promise<string>;

/**
 * Resolves a token `imageUrl` into a same-origin URL safe for canvas / PNG
 * card export without triggering browser CORS tainting:
 * - Allowlisted `https://` CoinGecko / GeckoTerminal URLs → `/api/logo?url=<encoded>`
 * - Safe root-relative paths (e.g. `/coingecko-logo.svg`) → preserved as-is
 * - Any other URL → `null` (falls back cleanly to the token initials monogram)
 */
export function resolveCardLogoUrl(
  rawUrl: string | null | undefined
): string | null {
  if (!rawUrl || CONTROL_CHAR_REGEX.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  return buildLogoProxyUrl(trimmed);
}

/**
 * `html-to-image` DOM filter predicate that strips only token logo `<img>`
 * nodes marked with `data-card-token-logo="true"`, revealing the underlying
 * monogram initials emblem so PNG export never fails if the logo fetch fails.
 */
export function excludeExternalCardLogo(domNode: HTMLElement): boolean {
  if (typeof domNode?.getAttribute === "function") {
    return domNode.getAttribute(CARD_TOKEN_LOGO_ATTR) !== "true";
  }
  return true;
}

export interface CardPngExportResult {
  dataUrl: string;
  usedMonogramFallback: boolean;
}

/**
 * Attempts PNG rendering with the same-origin proxied token logo first
 * (`includeQueryParams: true` so distinct `/api/logo?url=...` tokens never
 * collide in `html-to-image`'s internal cache), stepping down cleanly through
 * cache-busting, `skipFonts: true`, and finally stripping only the token logo
 * node so the monogram initials emblem exports cleanly if the logo fetch fails.
 */
export async function exportCardToPngWithFallback(
  node: HTMLElement,
  renderToPng: CardToPngRenderer,
  baseOptions: Omit<
    CardPngExportOptions,
    "cacheBust" | "includeQueryParams" | "skipFonts" | "filter"
  >
): Promise<CardPngExportResult> {
  const attempts: Array<{
    options: CardPngExportOptions;
    usedMonogramFallback: boolean;
  }> = [
    {
      options: {
        ...baseOptions,
        includeQueryParams: true,
        cacheBust: false,
      },
      usedMonogramFallback: false,
    },
    {
      options: {
        ...baseOptions,
        includeQueryParams: true,
        cacheBust: true,
      },
      usedMonogramFallback: false,
    },
    {
      options: {
        ...baseOptions,
        includeQueryParams: true,
        cacheBust: false,
        skipFonts: true,
      },
      usedMonogramFallback: false,
    },
    {
      options: {
        ...baseOptions,
        includeQueryParams: true,
        cacheBust: false,
        skipFonts: true,
        filter: excludeExternalCardLogo,
      },
      usedMonogramFallback: true,
    },
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const dataUrl = await renderToPng(node, attempt.options);
      return {
        dataUrl,
        usedMonogramFallback: attempt.usedMonogramFallback,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Unable to export PNG image.");
}
