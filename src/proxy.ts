import { NextResponse, type NextRequest } from "next/server";
import { parseSolanaMintAddress } from "@/lib/solana-rpc";

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Validates dynamic `/token/[address]` and `/embed/[address]` mint segments
 * before Cache Components streams a 200 static shell so invalid mint URLs
 * (e.g. `/token/abc`, `/embed/abc`) always return a true HTTP 404 response
 * rendered by `src/app/not-found.tsx`.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = /^\/(?:token|embed)\/([^/]+)\/?$/.exec(pathname);
  if (!match) {
    return NextResponse.next();
  }

  const decoded = safeDecodeSegment(match[1]);
  if (!parseSolanaMintAddress(decoded)) {
    return NextResponse.rewrite(new URL("/__not-found__", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/token/:address", "/embed/:address"],
};
