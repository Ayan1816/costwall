# CostWall

**Solana Whale Cost-Basis Observatory** — *Built for the CoinGecko × Superteam "Long Tail" Solana Hackathon (Track 1: Analytics, Data & Media)*

> **Live App**: **[https://costwall.vercel.app](https://costwall.vercel.app)** · **[Data powered by CoinGecko](https://www.coingecko.com)** · Live Solana Onchain Telemetry & Solana RPC Verification · Zero Mock Data

---

## Executive Thesis

**Price charts show *what* happened. CostWall maps *where the top-40 non-LP whales actually bought* — revealing in-profit dump overhang vs. underwater breakeven resistance walls before you trade.**

On Solana's long-tail DEX markets, a 50% rally or 40% drawdown means completely different things depending on where large holders established their entries:

- **In-Profit Dump Overhang (`avg buy < spot`)**: When top non-LP wallets sit on 2×–4×+ unrealized gains and their supply dwarfs primary pool liquidity, rallies face concentrated profit-taking risk.
- **Underwater Breakeven Resistance (`avg buy > spot`)**: When large holders are trapped above spot price, rebounds routinely stall as trapped supply exits at breakeven.
- **Your Position vs. the Whales**: Most traders never know whether they bought earlier than the top holders or stepped directly into whale exit liquidity.

CostWall combines **CoinGecko Pro / Analyst Onchain Solana endpoints** with **onchain Solana RPC account verification** inside an editorial data-journalism terminal (Newsreader serif headlines, Inter UI, tabular JetBrains Mono figures) so traders, analysts, and crypto media can inspect real supply structure in seconds.

---

## Core Features

### 1. Top-40 Cost-Basis Wall Chart (`src/components/CostBasisWallChart.tsx`)
- Filters LP pools, AMM vaults, burn addresses, CEX hot wallets, and off-curve PDAs out of the top-40 holders, then buckets every priced non-LP whale into **10 cost-basis zones** relative to live spot price:
  - **5 Emerald In-Profit Dump Overhang zones (`< spot`)**: `< -75% (4x+ Profit)`, `-75% to -50% (2x-4x)`, `-50% to -25%`, `-25% to -10%`, `-10% to 0%`.
  - **5 Crimson Underwater Breakeven Resistance walls (`> spot`)**: `0% to +10%`, `+10% to +25%`, `+25% to +50%`, `+50% to +100%`, `> +100% (2x+ Underwater)`.
- Displays **Spot Price** and **Weighted Whale Cost Basis** reference markers, **USD Value / % Supply** metric toggle, **Overhang-to-Liquidity** & **Resistance-to-Liquidity** ratios, cost-basis coverage %, and **click-to-filter** synchronization with the Whale Ledger (`src/components/HolderLedger.tsx`).

### 2. "Where Do YOU Stand vs. the Whales?" Wallet Overlay (`src/components/WalletOverlayPanel.tsx`)
- Connect **Phantom** or **Solflare** directly via Solana Wallet Adapter, paste any Solana wallet address, or click a live whale/trader wallet pill from the active token's real response for instant 1-click inspection.
- Queries CoinGecko's live Wallet PnL endpoint (with automatic pagination up to 5 pages for wallets with >100 traded tokens and live `top_holders` fallback) alongside a real-time **Solana RPC SPL balance** check (`getParsedTokenAccountsByOwner`).
- Plots an amber **`YOUR ENTRY`** marker directly onto the Cost-Basis Wall chart and computes a **supply-weighted percentile ranking** (excluding the inspected wallet from its own peer-whale cohort), rank among priced whales, whale supply/USD sitting cheaper vs. higher than your entry, positioning tier (`Early Whale Positioning`, `Mid-Pack Entry`, `Late Entry — Heavy Supply Below`, `Top-Tick Entry — 100% Whale Supply Below`), and a plain-English editorial verdict.

### 3. Smart-Money Exit vs. Holder Trajectory (`src/components/SmartMoneyPanel.tsx`)
- **30-Day Holder Trajectory**: Time-scaled numeric timestamp X-axis area chart (`type="number"`, `domain={['dataMin', 'dataMax']}`) tracking live holder expansion or contraction (`30d` & timestamp-accurate `7d` delta) so sparse gaps scale proportionally by real time.
- **24h Pool Order Flow & Depth**: Primary DEX pool reserve depth, base/quote liquidity composition, locked liquidity %, 24h buy/sell/net-buy USD breakdown, and transaction counts/unique traders across `5m`–`24h` windows.
- **Top-50 Smart-Money Traders**: Sortable, filterable table (`Profitable Exit`, `Loss Exit`, `Accumulating`, `Partial`) surfacing realized/unrealized PnL, average buy/sell prices, exit ratios (`sold / bought`), and 1-click overlay inspection.

### 4. Transparent Heuristic Regime Classification, Coverage Gate & Spoof Guard (`src/lib/costwall-math.ts`, `src/components/TokenObservatoryClient.tsx`)
- Classifies each token into **`Healthy Accumulation`**, **`Retail Exit-Liquidity`**, or **`Whale Capitulation`** (or **`Insufficient Data`**) with normalized score shares and explicit `HIGH` / `MEDIUM` / `LOW` confidence.
- **Strict Cost-Basis Coverage Gate**:
  - If `pricedWhaleCount < 3` **OR** `costBasisCoveragePct < 10%`: ALWAYS returns **`Insufficient Data`**.
  - Caps confidence at **`LOW`** when `10% <= coverage < 20%`, **`MEDIUM`** when `20% <= coverage < 35%`, and permits **`HIGH`** ONLY when `coverage >= 35%` **AND** `availableSignalCount >= 4`.
- **Spoof & Illiquid Pool Integrity Guard**:
  - Automatically flags low-volume (`< $1,000` 24h volume), illiquid (`< $1,000` reserve), inflated-reserve (`> $1M` reserve with `< $5K` volume or `> 1,000×` reserve-to-volume ratio on `< $50K` volume), or quote-imbalanced pools (`< $1,000` actual quote-side depth against `>= $50K` reported reserve).
  - Relabels inflated liquidity as **`REPORTED RESERVE (INFLATED)`** alongside actual quote-side USD depth (e.g., USDC/SOL side), flags FDV as **`UNVERIFIED FDV`**, suppresses heuristic regime scoring to `Insufficient Data`, demotes spoof pools in volume-first search ranking, and stamps a prominent **`SUSPECTED SPOOF / ILLIQUID`** badge inside `/embed/[address]` and exported 1200×675 PNG cards.
- Features an **expandable 5-signal scoring breakdown** showing exact values, points awarded per regime, and rationale for every signal:
  1. **Top Traders Exit Behavior** (up to 35 pts)
  2. **30-Day Holder Trajectory** (up to 25 pts)
  3. **24h Pool Net Buy Volume** (up to 25 pts)
  4. **Locked Liquidity & Pool Depth** (up to 15 pts)
  5. **CostWall Overhang Balance** (up to 20 pts)

### 5. Long-Tail Overhang Leaderboard & Live Search (`src/components/LeaderboardObservatory.tsx`, `src/components/AppShell.tsx`)
- Real-time Solana leaderboard powered by CoinGecko's Megafilter (`checks=good_gt_score`), filtering out major wrapped/stablecoin/LST mints (`WETH`, `WBTC`, `WSOL`, `USDC`, `USDT`, `stSOL`, `jitoSOL`, `mSOL`, `PYUSD`, `USDS`, `USD1`, `cbBTC`, `bSOL`) so discovery showcases genuine Solana long-tail tokens enriched with Top-40 in-profit overhang, underwater wall size, weighted whale cost basis, overhang-to-liquidity ratio, and heuristic regime.
- Sortable by symbol, spot price, liquidity, 24h volume, profit overhang %, underwater resistance %, or regime, with regime filter pills.
- Instant debounced search across both the global header bar and homepage supporting **token symbol, token name, or direct 32–44 character Solana mint address**, ranked by organic 24h DEX volume and CoinGecko indexing while demoting spoof/copycat pools.
- Served with HTTP `Cache-Control: public, s-maxage=60, stale-while-revalidate=120` edge cache headers on `/api/leaderboard` and `/api/token/[address]`.

### 6. Media & Embed Studio + Dynamic SEO (`src/components/EmbedStudioModal.tsx`, `src/app/embed/[address]/page.tsx`)
- **Live Embeddable `<iframe>` Widget**: Chromeless, self-contained live chart widget served at `/embed/[address]` (with selectable `420px`, `480px`, or `540px` height presets, live preview, spoof/illiquid badge alerts, and copyable HTML snippet).
- **1-Click 1200×675 X / Twitter Data-Story PNG Card**: Renders a publication-grade 16:9 snapshot (`costwall-<symbol>-card.png`) via `html-to-image` featuring the 10-band Cost-Basis Wall SVG, headline overhang/resistance/basis metrics, regime badge, optional active wallet entry marker & verdict, spoof/illiquid warning badge when triggered, CoinGecko Brand Kit logo attribution, and heuristic disclaimer.
- **Token-Specific Social Metadata & Crawlability**: Dynamic `generateMetadata` on `/token/[address]` produces token-specific `<title>`, OpenGraph, and Twitter cards (e.g. `POPCAT Cost-Basis Wall · CostWall`), complemented by `/opengraph-image`, `/robots.txt`, and `/sitemap.xml`.

---

## Verified CoinGecko Analyst+ Endpoints & Server-Only Security

All market, holder, trader, pool, and wallet PnL telemetry is fetched exclusively through `src/lib/coingecko.ts` against **`https://pro-api.coingecko.com/api/v3`** using the **`x-cg-pro-api-key`** header, validated at runtime with **Zod**, and protected by per-endpoint in-memory TTL caching (30s–60s), in-flight request deduplication, 12s request timeouts, and `429 Retry-After` handling.

| # | CoinGecko Pro / Analyst Endpoint | Server Wrapper (`src/lib/coingecko.ts`) | Cache TTL | What It Powers |
|---|---|---|---|---|
| 1 | `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=40&include_pnl_details=true` | `getTokenTopHolders` | 45s | Top-40 holder balances, supply %, `average_buy_price_usd`, unrealized/realized PnL → Cost-Basis Wall buckets, Whale Ledger, Leaderboard overhang, Wallet Overlay whale benchmark |
| 2 | `GET /onchain/networks/solana/tokens/{address}/top_traders?traders=50&include_address_label=true` | `getTokenTopTraders` | 45s | Top-50 smart-money traders PnL, average buy/sell prices, exit ratios, 1-click test wallets, and Regime Signal #1 |
| 3 | `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=30` | `getTokenHoldersChart` | 60s | 30-day holder count trajectory chart, 30d/7d growth metrics, and Regime Signal #2 |
| 4 | `GET /onchain/networks/solana/tokens/{address}/info` | `getTokenInfo` | 60s | Token metadata, social links, GT score breakdown, holder concentration buckets, mint/freeze authority flags |
| 5 | `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | `getTokenOverview` | 30s | Live spot USD price, market cap, FDV, total supply, total reserves, 24h volume, and `top_pools` discovery (for primary pool selection & known LP exclusion) |
| 6 | `GET /onchain/networks/solana/pools/{pool}?include_volume_breakdown=true&include_composition=true` | `getPoolDetail` | 30s | Primary pool reserve depth, base/quote liquidity composition, 24h buy/sell/net-buy volume breakdown, locked liquidity %, and Regime Signals #3 & #4 |
| 7 | `GET /onchain/wallets/{address}/pnl?networks=solana[&page=N]` | `getWalletPnl` | 45s | Connected or searched wallet's Solana token `average_buy_price_usd`, buy/sell counts & volumes, and realized/unrealized PnL for the Wallet Overlay (supports optional `&page=N` pagination up to 5 pages for active wallets with >100 tokens) |
| 8 | `GET /onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex` | `getMegafilterPools` | 60s | Real-time Solana Long-Tail Overhang Leaderboard candidate discovery |
| 9 | `GET /onchain/search/pools?query={q}&network=solana&include=base_token,dex` | `searchSolanaPools` | 45s | Live symbol and name search across indexed Solana DEX pools |

### Server-Only Security Architecture
- **`import "server-only"` enforcement**: Both `src/lib/coingecko.ts` and `src/lib/api-utils.ts` import `"server-only"` so Next.js immediately fails the build if any client component attempts to bundle them.
- **Private environment secret**: `COINGECKO_API_KEY` is read solely from `process.env.COINGECKO_API_KEY` inside server Route Handlers (`src/app/api/**`). It is **never** prefixed with `NEXT_PUBLIC_`, never serialized to client bundles, never logged, and never echoed in API error payloads.
- **Git hygiene**: `.env.example` commits empty secret placeholders; `.gitignore` ignores `.env*` (including `.env.local`) while explicitly allowing `!.env.example`.

### Zero-Mock-Data Guarantee
- Every chart, leaderboard row, whale position, excluded account, smart-money trader, wallet overlay, and regime score is computed from **100% live CoinGecko Pro API and Solana RPC responses**.
- CostWall **never** falls back to hardcoded tokens, synthetic candles, or fabricated wallet entries in production routes or UI. If `COINGECKO_API_KEY` is missing (`503`), unauthorized (`502`), rate-limited (`429` with `Retry-After`), or an upstream endpoint returns partial/empty data, the UI renders clean, explicit error or empty states with partial provenance warnings.
- Deterministic fixtures exist strictly inside automated Vitest unit tests (`src/lib/costwall-math.test.ts` and `src/lib/solana-rpc.test.ts`).

---

## Solana Integration

- **Solana Wallet Adapter (`src/components/WalletProvider.tsx`)**:
  - Integrates `@solana/wallet-adapter-react`, `@solana/wallet-adapter-react-ui`, and `@solana/wallet-adapter-wallets` with **Phantom** (`PhantomWalletAdapter`) and **Solflare** (`SolflareWalletAdapter`), configured against `NEXT_PUBLIC_SOLANA_RPC_URL` (defaulting to `https://api.mainnet-beta.solana.com`).
  - Uses hydration-safe mounting (`useSyncExternalStore`) for `ConnectWalletButton` and custom editorial hairline styling in `src/app/globals.css`.
- **Onchain Solana RPC Account Verification (`src/lib/solana-rpc.ts`)**:
  - **Ed25519 Off-Curve PDA Detection**: Runs `PublicKey.isOnCurve()` on every top-40 holder address to identify off-curve Program Derived Addresses (`OFF_CURVE_PDA`).
  - **Batched `getMultipleAccountsInfo` Inspection**: Queries up to 100 accounts per RPC batch (with a strict 2,500 ms timeout fallback so public RPC latency never stalls API responses) to detect executable programs (`PROGRAM_ACCOUNT`), DEX/AMM pool accounts across 13 major Solana DEX programs (Raydium AMM V4 / CPMM / CLMM, Orca Whirlpool, Meteora DLMM / Dynamic AMM / DAMM v2, Pump.fun, PumpSwap AMM, Phoenix, OpenBook V2, Lifinity V2, Jupiter Perps), and SPL Token / Token-2022 byte-offset `32..64` owner authorities to separate LP vaults (`LP_TOKEN_VAULT`) and PDA vaults (`PDA_TOKEN_VAULT`) from human wallet ATAs (`HUMAN_WALLET_ATA`).
  - **Transparent Excluded Accounts Ledger**: Every filtered LP pool, program vault, CEX wallet, burn address, or invalid account is preserved in the **Excluded Accounts** tab of `src/components/HolderLedger.tsx` alongside its matched rule, curve status, and owner program.
  - **Live SPL Token Balance Lookup**: `getWalletSplTokenBalance` calls `getParsedTokenAccountsByOwner` during `/api/wallet/[address]/overlay` to display real-time wallet holdings (and accurately identify transfer/airdrop holders without DEX buy history), falling back to CoinGecko PnL-derived balances if RPC is unavailable.
- **Solscan Deep Links**: Direct links (`https://solscan.io/token/...` and `https://solscan.io/account/...`) for tokens, primary pools, top-40 whales, excluded accounts, top-50 traders, and inspected/connected wallets.

---

## Local Setup, Run & Verification

### Prerequisites
- **Node.js 20+** and **npm**
- A **CoinGecko Pro / Analyst API key** with access to the CoinGecko Onchain Analyst endpoints listed above
- *(Optional)* A dedicated Solana mainnet RPC URL (e.g., Helius, QuickNode, or Triton) for higher RPC throughput beyond the default public mainnet endpoint

### 1. Install & Configure Environment
```bash
npm install
cp .env.example .env.local
```

Edit `.env.local` and configure your keys:
```bash
# Required — server-only CoinGecko Pro / Analyst API key (NEVER prefix with NEXT_PUBLIC_)
COINGECKO_API_KEY=your_coingecko_pro_api_key_here

# Optional — public Solana RPC endpoint (defaults to https://api.mainnet-beta.solana.com)
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

### 2. Development & Production Commands
```bash
# Start local development server (http://localhost:3000)
npm run dev

# Run Vitest unit test suite (35 tests: 28 costwall-math + 7 solana-rpc)
npm test

# TypeScript strict type checking
npx tsc --noEmit

# ESLint check
npm run lint

# Production build (Next.js 16.5 Turbopack + cacheComponents)
npm run build

# Start production server
npm run start
```

### 3. Application & API Route Reference

| Route | Type | Description |
|---|---|---|
| `/` | App Page | Long-Tail Overhang Leaderboard, regime filters, sortable table & live search |
| `/token/[address]` | App Page | Full Token Observatory: Cost-Basis Wall chart, Wallet Overlay, Smart-Money panel, Whale/Excluded Ledger, Media & Embed Studio |
| `/embed/[address]` | App Page | Chromeless live `<iframe>` widget for external articles, dashboards, and media embeds |
| `GET /api/leaderboard` | Route Handler | Live top-10 Solana long-tail megafilter tokens (excluding wrapped majors/stables/LSTs) enriched with Top-40 overhang, underwater wall & regime (`s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/leaderboard?q=<query>` | Route Handler | Live Solana pool search by symbol/name or direct Solana mint address lookup, ranked by organic 24h volume (`s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/token/[address]` | Route Handler | Aggregated token observatory payload (6 CoinGecko Analyst+ endpoints + Solana RPC classification + CostWall math + spoof guard + 5-signal regime; `s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/wallet/[address]/overlay?token=<mint>` | Route Handler | Live wallet PnL + Solana RPC SPL balance + supply-weighted whale percentile comparison & `YOUR ENTRY` chart coordinate |
| `/robots.txt` & `/sitemap.xml` | Metadata Routes | Dynamic Next.js crawl directives and cached XML sitemap for `https://costwall.vercel.app` |

---

## Project Architecture

```text
public/
└── coingecko-logo.svg                          # CoinGecko Brand Kit dark-background lockup logo
src/
├── app/
│   ├── layout.tsx                              # Newsreader / Inter / JetBrains Mono fonts + metadataBase + WalletProvider + AppShell
│   ├── page.tsx                                # Home route → LeaderboardObservatory
│   ├── opengraph-image.tsx                     # Dynamic 1200×630 OpenGraph social preview image
│   ├── robots.ts                               # /robots.txt crawler directives
│   ├── sitemap.ts                              # /sitemap.xml cached XML sitemap
│   ├── token/[address]/page.tsx                # Token Observatory route + dynamic token-specific generateMetadata
│   ├── embed/[address]/page.tsx                # Chromeless embed route → EmbedWallClient
│   └── api/
│       ├── leaderboard/route.ts                # GET /api/leaderboard (long-tail filtered) & ?q= search + edge Cache-Control
│       ├── token/[address]/route.ts            # GET /api/token/[address] + edge Cache-Control
│       └── wallet/[address]/overlay/route.ts   # GET /api/wallet/[address]/overlay?token=[mint]
├── components/
│   ├── AppShell.tsx                            # Editorial navbar, global debounced search, footer (hidden on /embed)
│   ├── CoinGeckoAttribution.tsx                # Compliant CoinGecko Brand Kit logo + "Data powered by" attribution links
│   ├── WalletProvider.tsx                      # Solana Wallet Adapter (Phantom & Solflare) + hydration-safe Connect button
│   ├── LeaderboardObservatory.tsx              # Sortable live leaderboard, regime filters, search results & spoof badges
│   ├── TokenObservatoryClient.tsx              # Full token observatory orchestrator, spoof/FDV guards & 5-signal regime breakdown
│   ├── CostBasisWallChart.tsx                  # Interactive 10-band Cost-Basis Wall chart + Spot/Whale/User markers
│   ├── WalletOverlayPanel.tsx                  # Wallet connect, address paste, 1-click live whale/trader testing & verdict
│   ├── SmartMoneyPanel.tsx                     # Time-scaled 30d holder chart, 24h pool flow breakdown & Top-50 traders table
│   ├── HolderLedger.tsx                        # Filterable Top-40 Whale Ledger + transparent Excluded Accounts audit tab
│   ├── EmbedStudioModal.tsx                    # 1200×675 PNG Data-Story card exporter (html-to-image) & <iframe> studio
│   └── EmbedWallClient.tsx                     # Live standalone embed widget client with spoof/illiquid alerts
└── lib/
    ├── coingecko.ts                            # Server-only CoinGecko Pro/Analyst API client (Zod + TTL cache + retry)
    ├── coingecko-types.ts                      # Shared normalized CoinGecko TypeScript types
    ├── costwall-math.ts                        # Pure holder filter, 10-band bucketing, spoof guard, 10%/20%/35% coverage gate & regime
    ├── costwall-math.test.ts                   # 28 Vitest unit tests covering math, spoof guard, coverage gates & major filter
    ├── solana-rpc.ts                           # Ed25519 curve PDA check, batched RPC classification, SPL balance & Solscan URLs
    ├── solana-rpc.test.ts                      # 7 Vitest unit tests covering curve checks, RPC batching & timeout fallback
    ├── api-utils.ts                            # Server-only error mapping, concurrency limiter, edge cache headers & attribution
    ├── api-types.ts                            # Client-safe API response contract types
    └── format.ts                               # Editorial price, compact USD, percentage, quote symbol & address formatters
```

---

## Compliance, Attribution & Disclaimer

- **Attribution**: **[Data powered by CoinGecko](https://www.coingecko.com)** — prominently displayed with a direct link to `https://www.coingecko.com` across the global footer, leaderboard, token observatory, wallet overlay, live embed widget, and exported PNG data-story cards.
- **Methodology & Disclaimer**:
  > All CostWall scores, overhang metrics, resistance walls, percentile rankings, and regime classifications (Healthy Accumulation / Retail Exit-Liquidity / Whale Capitulation) are app-computed heuristics for informational purposes only — not financial advice and not official CoinGecko ratings.
