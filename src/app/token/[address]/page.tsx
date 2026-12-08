import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { notFound } from "next/navigation";
import {
  getTokenInfo,
  getTokenOverview,
  isCoinGeckoApiKeyConfigured,
} from "@/lib/coingecko";
import { parseSolanaMintAddress } from "@/lib/solana-rpc";
import { TokenObservatoryClient } from "@/components/TokenObservatoryClient";

const DEFAULT_OG_TITLE = "Token Observatory · CostWall";
const DEFAULT_OG_DESCRIPTION =
  "Live Solana whale cost-basis walls, profit overhang vs. breakeven resistance analysis, wallet entry benchmarking, and transparent heuristic regime signals.";

function safeDecodeAddress(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function getCachedTokenMetadataSummary(address: string): Promise<{
  name: string | null;
  symbol: string | null;
} | null> {
  "use cache";
  cacheLife("minutes");

  if (!isCoinGeckoApiKeyConfigured() || !parseSolanaMintAddress(address)) {
    return null;
  }

  try {
    const info = await getTokenInfo(address);
    if (info.symbol || info.name) {
      return { name: info.name, symbol: info.symbol };
    }
  } catch {
    // Fall back to lightweight overview metadata if /info is unavailable
  }

  try {
    const overview = await getTokenOverview(address);
    if (overview.symbol || overview.name) {
      return { name: overview.name, symbol: overview.symbol };
    }
  } catch {
    return null;
  }

  return null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ address: string }>;
}): Promise<Metadata> {
  const { address } = await params;
  const decoded = safeDecodeAddress(address);
  const validMint = parseSolanaMintAddress(decoded);
  if (!validMint) {
    notFound();
  }
  const summary = await getCachedTokenMetadataSummary(validMint);

  const symbol = summary?.symbol?.trim() || null;
  const name = summary?.name?.trim() || null;
  const displayTicker = symbol ?? name;

  const pageTitle = displayTicker
    ? `${displayTicker} Cost-Basis Wall`
    : "Token Observatory";
  const fullSocialTitle = displayTicker
    ? `${displayTicker} Cost-Basis Wall · CostWall`
    : DEFAULT_OG_TITLE;
  const description = displayTicker
    ? name && symbol && name.toLowerCase() !== symbol.toLowerCase()
      ? `Live Solana whale cost-basis wall for ${name} (${symbol}) — mapping top-40 in-profit dump overhang, underwater breakeven resistance, wallet entry benchmarking, and transparent heuristic regime signals.`
      : `Live Solana whale cost-basis wall for ${displayTicker} — mapping top-40 in-profit dump overhang, underwater breakeven resistance, wallet entry benchmarking, and transparent heuristic regime signals.`
    : DEFAULT_OG_DESCRIPTION;

  const canonicalPath = `/token/${encodeURIComponent(validMint)}`;

  return {
    title: pageTitle,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      type: "website",
      siteName: "CostWall",
      url: canonicalPath,
      title: fullSocialTitle,
      description,
      images: [
        {
          url: "/opengraph-image",
          width: 1200,
          height: 630,
          alt: displayTicker
            ? `${displayTicker} Cost-Basis Wall — CostWall`
            : "CostWall — Solana Whale Cost-Basis Observatory",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: fullSocialTitle,
      description,
      images: ["/opengraph-image"],
    },
  };
}

async function TokenObservatoryLoader({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  const decoded = safeDecodeAddress(address);
  const validMint = parseSolanaMintAddress(decoded);
  if (!validMint) {
    notFound();
  }
  return <TokenObservatoryClient key={validMint} address={validMint} />;
}

function TokenObservatoryShellFallback() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between">
        <div className="h-5 w-44 animate-pulse rounded bg-[#151B24]" />
        <div className="h-9 w-40 animate-pulse rounded-lg bg-[#151B24]" />
      </div>
      <div className="h-56 animate-pulse rounded-xl border border-[#1D232C] bg-[#10141B]" />
      <div className="h-40 animate-pulse rounded-xl border border-[#1D232C] bg-[#10141B]" />
      <div className="h-96 animate-pulse rounded-xl border border-[#1D232C] bg-[#10141B]" />
    </div>
  );
}

export default function TokenObservatoryPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  return (
    <Suspense fallback={<TokenObservatoryShellFallback />}>
      <TokenObservatoryLoader params={params} />
    </Suspense>
  );
}
