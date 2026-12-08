export const CARD_TOKEN_LOGO_ATTR = "data-card-token-logo";

export interface CardPngExportOptions {
  width: number;
  height: number;
  pixelRatio: number;
  cacheBust?: boolean;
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
 * Validates that a token `imageUrl` is a safe `https:`, `http:`, or root-relative
 * image URL suitable for rendering inside the PNG export card.
 */
export function resolveCardLogoUrl(
  rawUrl: string | null | undefined
): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * `html-to-image` DOM filter predicate that strips only external token logo
 * `<img>` nodes marked with `data-card-token-logo="true"`, revealing the
 * underlying monogram initials emblem so PNG export never fails on CORS errors.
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
 * Attempts PNG rendering with the real token logo first, stepping down cleanly
 * through `cacheBust: false`, `skipFonts: true`, and finally stripping only the
 * external token logo node so the monogram initials emblem exports cleanly even
 * when remote CDNs reject cross-origin fetch requests.
 */
export async function exportCardToPngWithFallback(
  node: HTMLElement,
  renderToPng: CardToPngRenderer,
  baseOptions: Omit<CardPngExportOptions, "cacheBust" | "skipFonts" | "filter">
): Promise<CardPngExportResult> {
  const attempts: Array<{
    options: CardPngExportOptions;
    usedMonogramFallback: boolean;
  }> = [
    {
      options: { ...baseOptions, cacheBust: true },
      usedMonogramFallback: false,
    },
    {
      options: { ...baseOptions, cacheBust: false },
      usedMonogramFallback: false,
    },
    {
      options: { ...baseOptions, cacheBust: false, skipFonts: true },
      usedMonogramFallback: false,
    },
    {
      options: {
        ...baseOptions,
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
