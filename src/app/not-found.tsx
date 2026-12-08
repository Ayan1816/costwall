import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { CoinGeckoAttribution } from "@/components/CoinGeckoAttribution";

export const metadata: Metadata = {
  title: "404 — Page Not Found",
  description:
    "The requested CostWall page or Solana observatory route could not be found.",
};

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
      <div className="overflow-hidden rounded-xl border border-[#1D232C] border-t-2 border-t-[#F59E0B] bg-[#10141B]">
        <div className="p-6 sm:p-10">
          <div className="flex flex-wrap items-center gap-3">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#28313E] bg-[#090B0E]"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <rect x="2" y="10" width="3.5" height="7" rx="0.75" fill="#10B981" />
                <rect x="8.25" y="3" width="3.5" height="14" rx="0.75" fill="#F59E0B" />
                <rect x="14.5" y="6.5" width="3.5" height="10.5" rx="0.75" fill="#EF4444" />
              </svg>
            </span>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em]">
              <span className="rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2 py-0.5 font-semibold text-[#FBBF24]">
                HTTP 404
              </span>
              <span className="text-[#8B95A5]">Observatory Route Not Found</span>
            </div>
          </div>

          <h1 className="mt-6 font-serif text-3xl font-semibold tracking-tight text-[#F4F1EA] sm:text-4xl">
            This page does not exist on CostWall.
          </h1>

          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#CBD5E1] sm:text-base">
            The requested URL or Solana token observatory path could not be
            located. Return to the live Long-Tail Overhang Leaderboard or search
            any Solana token symbol, name, or mint address in the header bar
            above.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-[#F4F1EA] px-4 py-2.5 text-sm font-semibold text-[#090B0E] transition-colors hover:bg-white"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Observatory Leaderboard
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg border border-[#28313E] bg-[#151B24] px-4 py-2.5 font-mono text-xs text-[#CBD5E1] transition-colors hover:border-[#F4F1EA]/40 hover:text-[#F4F1EA]"
            >
              <Compass className="h-3.5 w-3.5 text-[#F59E0B]" />
              Browse Live Solana Tokens
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D232C] bg-[#0B0E13] px-6 py-3 text-xs text-[#8B95A5] sm:px-10">
          <CoinGeckoAttribution variant="compact" className="text-xs" />
          <span className="font-mono text-[11px] tracking-[0.04em] text-[#8B95A5]">
            costwall.vercel.app
          </span>
        </div>
      </div>
    </div>
  );
}
