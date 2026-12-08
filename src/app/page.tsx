import type { Metadata } from "next";
import { LeaderboardObservatory } from "@/components/LeaderboardObservatory";

export const metadata: Metadata = {
  title: {
    absolute:
      "CostWall — Solana Top-40 Holder Cost-Basis, Whale Profit Overhang & Breakeven Resistance Observatory",
  },
  description:
    "Solana Top-40 Holder Cost-Basis, Whale Profit Overhang & Breakeven Resistance Observatory. Map where top-40 non-LP whales actually bought before you become exit liquidity.",
};

export default function HomePage() {
  return <LeaderboardObservatory />;
}
