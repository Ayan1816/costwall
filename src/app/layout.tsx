import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Newsreader } from "next/font/google";
import { WalletProvider } from "@/components/WalletProvider";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

const newsreader = Newsreader({
  variable: "--font-newsreader",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
  display: "swap",
});

const SITE_TITLE = "CostWall — Solana Whale Cost-Basis Observatory";
const SITE_DESCRIPTION =
  "Institutional Solana onchain terminal mapping where top-40 whales actually bought — exposing in-profit dump overhang, underwater breakeven resistance walls, and wallet cost-basis positioning.";

export const metadata: Metadata = {
  metadataBase: new URL("https://costwall.vercel.app"),
  title: {
    default: SITE_TITLE,
    template: "%s · CostWall",
  },
  description: SITE_DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "CostWall",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${inter.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full flex flex-col overflow-x-clip bg-[#090B0E] text-[#F4F1EA] font-sans">
        <WalletProvider>
          <AppShell>{children}</AppShell>
        </WalletProvider>
      </body>
    </html>
  );
}
