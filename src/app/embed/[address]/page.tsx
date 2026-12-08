import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { parseSolanaMintAddress } from "@/lib/solana-rpc";
import { EmbedWallClient } from "@/components/EmbedWallClient";

export const metadata: Metadata = {
  title: "Embed Widget",
  description:
    "Live embeddable Solana whale cost-basis wall widget powered by CoinGecko onchain data.",
  robots: {
    index: false,
    follow: false,
  },
};

function safeDecodeAddress(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function EmbedWallLoader({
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
  return <EmbedWallClient key={validMint} address={validMint} />;
}

function EmbedWallShellFallback() {
  return (
    <div className="flex min-h-screen flex-col bg-[#090B0E] p-3 sm:p-4">
      <div className="flex flex-1 flex-col rounded-xl border border-[#1D232C] bg-[#10141B] p-4">
        <div className="h-9 w-full animate-pulse rounded bg-[#151B24]" />
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="h-12 animate-pulse rounded bg-[#151B24]" />
          <div className="h-12 animate-pulse rounded bg-[#151B24]" />
          <div className="h-12 animate-pulse rounded bg-[#151B24]" />
        </div>
        <div className="mt-3 flex-1 min-h-[180px] animate-pulse rounded-lg bg-[#0B0E13]" />
      </div>
    </div>
  );
}

export default function EmbedTokenPage({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  return (
    <Suspense fallback={<EmbedWallShellFallback />}>
      <EmbedWallLoader params={params} />
    </Suspense>
  );
}
