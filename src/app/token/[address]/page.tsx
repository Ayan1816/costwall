import { Suspense } from "react";
import type { Metadata } from "next";
import { TokenObservatoryClient } from "@/components/TokenObservatoryClient";

export const metadata: Metadata = {
  title: "Token Observatory",
  description:
    "Live Solana whale cost-basis walls, profit overhang vs. breakeven resistance analysis, wallet entry benchmarking, and transparent heuristic regime signals.",
};

function safeDecodeAddress(raw: string): string {
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw.trim();
  }
}

async function TokenObservatoryLoader({
  params,
}: {
  params: Promise<{ address: string }>;
}) {
  const { address } = await params;
  const decoded = safeDecodeAddress(address);
  return <TokenObservatoryClient key={decoded} address={decoded} />;
}

function TokenObservatoryShellFallback() {
  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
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
