import { connection, NextRequest, NextResponse } from "next/server";
import {
  isAllowedImageContentType,
  validateAllowedLogoUrl,
} from "@/lib/card-export";
import { enforceApiRateLimit } from "@/lib/rate-limit";

export const LOGO_FETCH_TIMEOUT_MS = 5_000;
export const LOGO_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const LOGO_MAX_REDIRECTS = 2;

const LOGO_SUCCESS_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";

function errorResponse(
  status: number,
  error: string,
  message: string
): NextResponse {
  return NextResponse.json(
    { error, message },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    }
  );
}

function isRedirectStatus(status: number): boolean {
  return (
    status === 301 ||
    status === 302 ||
    status === 303 ||
    status === 307 ||
    status === 308
  );
}

async function readImageBytesWithLimit(
  response: Response,
  maxBytes: number
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    return null;
  }
  return new Uint8Array(buffer);
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  await connection();

  const rateLimited = await enforceApiRateLimit(request);
  if (rateLimited) return rateLimited;

  const rawUrl = request.nextUrl.searchParams.get("url");
  const validated = validateAllowedLogoUrl(rawUrl);
  if (!validated.ok) {
    return errorResponse(400, "INVALID_LOGO_URL", validated.reason);
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), LOGO_FETCH_TIMEOUT_MS);

  try {
    let currentUrl = validated.url;
    let upstreamResponse: Response | null = null;

    for (let hops = 0; hops <= LOGO_MAX_REDIRECTS; hops++) {
      const response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept:
            "image/png,image/jpeg,image/webp,image/gif,image/avif,image/*;q=0.8",
        },
      });

      if (isRedirectStatus(response.status)) {
        await response.body?.cancel().catch(() => {});

        if (hops >= LOGO_MAX_REDIRECTS) {
          return errorResponse(
            400,
            "TOO_MANY_REDIRECTS",
            "Too many redirects while fetching token logo."
          );
        }

        const rawLocation = response.headers.get("location")?.trim();
        if (!rawLocation) {
          return errorResponse(
            400,
            "DISALLOWED_REDIRECT",
            "Upstream redirect omitted Location header."
          );
        }

        // If the Location header specifies a scheme, validate the raw string first
        // so empty-credential tricks like `https://@coin-images.coingecko.com/...`
        // cannot be normalized away by `new URL(location, currentUrl)`.
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawLocation)) {
          const rawRedirectCheck = validateAllowedLogoUrl(rawLocation);
          if (!rawRedirectCheck.ok) {
            return errorResponse(
              400,
              "DISALLOWED_REDIRECT",
              "Upstream redirect points to a non-allowlisted or unsafe URL."
            );
          }
        }

        // Reject protocol-relative redirects with credentials/ports or non-allowlisted hosts
        let resolvedLocation: string;
        try {
          resolvedLocation = new URL(rawLocation, currentUrl).toString();
        } catch {
          return errorResponse(
            400,
            "DISALLOWED_REDIRECT",
            "Upstream redirect target is malformed."
          );
        }

        if (rawLocation.startsWith("//")) {
          const protoRelativeCheck = validateAllowedLogoUrl(
            `https:${rawLocation}`
          );
          if (!protoRelativeCheck.ok) {
            return errorResponse(
              400,
              "DISALLOWED_REDIRECT",
              "Upstream redirect points to a non-allowlisted or unsafe URL."
            );
          }
        }

        const validatedRedirect = validateAllowedLogoUrl(resolvedLocation);
        if (!validatedRedirect.ok) {
          return errorResponse(
            400,
            "DISALLOWED_REDIRECT",
            "Upstream redirect points to a non-allowlisted or unsafe URL."
          );
        }

        currentUrl = validatedRedirect.url;
        continue;
      }

      upstreamResponse = response;
      break;
    }

    if (!upstreamResponse) {
      return errorResponse(
        400,
        "TOO_MANY_REDIRECTS",
        "Too many redirects while fetching token logo."
      );
    }

    if (!upstreamResponse.ok) {
      await upstreamResponse.body?.cancel().catch(() => {});
      if (upstreamResponse.status === 404) {
        return errorResponse(
          404,
          "LOGO_NOT_FOUND",
          "Token logo was not found on the upstream image host."
        );
      }
      return errorResponse(
        502,
        "UPSTREAM_ERROR",
        "Upstream image host returned an error while fetching token logo."
      );
    }

    const rawContentType = upstreamResponse.headers.get("content-type");
    if (!isAllowedImageContentType(rawContentType)) {
      await upstreamResponse.body?.cancel().catch(() => {});
      return errorResponse(
        415,
        "UNSUPPORTED_MEDIA_TYPE",
        "Upstream response is not a supported raster image."
      );
    }

    const cleanContentType = rawContentType!.split(";")[0].trim().toLowerCase();

    const contentLengthHeader = upstreamResponse.headers.get("content-length");
    if (contentLengthHeader !== null) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > LOGO_MAX_BYTES) {
        await upstreamResponse.body?.cancel().catch(() => {});
        return errorResponse(
          413,
          "IMAGE_TOO_LARGE",
          `Token logo exceeds the ${LOGO_MAX_BYTES} byte limit.`
        );
      }
    }

    const imageBytes = await readImageBytesWithLimit(
      upstreamResponse,
      LOGO_MAX_BYTES
    );
    if (imageBytes === null) {
      return errorResponse(
        413,
        "IMAGE_TOO_LARGE",
        `Token logo exceeds the ${LOGO_MAX_BYTES} byte limit.`
      );
    }

    if (imageBytes.byteLength === 0) {
      return errorResponse(
        502,
        "EMPTY_IMAGE",
        "Upstream image host returned an empty body."
      );
    }

    return new NextResponse(imageBytes, {
      status: 200,
      headers: {
        "Content-Type": cleanContentType,
        "Content-Length": String(imageBytes.byteLength),
        "Cache-Control": LOGO_SUCCESS_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    const isTimeout =
      controller.signal.aborted ||
      (err instanceof Error && err.name === "AbortError");
    if (isTimeout) {
      return errorResponse(
        504,
        "UPSTREAM_TIMEOUT",
        "Timed out while fetching token logo from upstream image host."
      );
    }
    return errorResponse(
      502,
      "UPSTREAM_ERROR",
      "Failed to fetch token logo from upstream image host."
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
