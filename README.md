# CostWall

**Solana Top-40 Holder Cost-Basis, Whale Profit Overhang & Breakeven Resistance Observatory** — *Built for the CoinGecko × Superteam "Long Tail" Solana Hackathon (Track 1: Analytics, Data & Media)*

> **Live App**: **[https://costwall.vercel.app](https://costwall.vercel.app)** · **[Data powered by CoinGecko](https://www.coingecko.com)** · Live Solana Onchain Telemetry & Solana RPC Verification · Zero Mock Data · **License**: [Apache-2.0](./LICENSE)

CostWall is read-only: it never requests signatures or sends transactions.

---

## Judge Quick-Start / Demo Flow

1. **Open Leaderboard (`/`)** → toggle **Riskiest Overhang** / **Safest Structure** pills and inspect live `GT Score` badges & regime filters.
2. **Click any token** → inspect the 10-bucket **Cost-Basis Wall**, weighted whale basis, and **`Dev holds X%`** masthead badge.
3. **Scroll to "Where Do YOU Stand vs. the Whales?"** → click a 1-click preset whale wallet or paste any Solana address for the live **You vs. Whales** overlay & Solana RPC balance.
4. **Inspect Smart-Money & Ledger** → expand the 5-signal heuristic regime breakdown, 30-day holder trajectory, top-50 smart-money exits, and excluded LP/PDA audit tab.
5. **Open Embed & Export Card** → export a 1200×675 X / Twitter PNG data-story card (with real proxied token logo) or copy the live `<iframe>` widget snippet.

---

## Executive Thesis

**Price charts show *what* happened. CostWall maps *where the top-40 non-LP whales actually bought* — revealing in-profit dump overhang vs. underwater breakeven resistance walls before you trade.**

On Solana's long-tail DEX markets, a 50% rally or 40% drawdown means completely different things depending on where large holders established their entries:

- **In-Profit Dump Overhang (`avg buy < spot`)**: When top non-LP wallets sit on 2×–4×+ unrealized gains and their supply dwarfs primary pool liquidity, rallies face concentrated profit-taking risk.
- **Underwater Breakeven Resistance (`avg buy > spot`)**: When large holders are trapped above spot price, rebounds routinely stall as trapped supply exits at breakeven.
- **Your Position vs. the Whales**: Most traders never know whether they bought earlier than the top holders or stepped directly into whale exit liquidity.

CostWall combines **CoinGecko Pro / Analyst Onchain Solana endpoints** with **onchain Solana RPC account verification** inside an editorial data-journalism terminal (Newsreader serif headlines, Inter UI, tabular JetBrains Mono figures) so traders, analysts, and crypto media can inspect real supply structure in seconds.

---

## Live Screenshots

*All screenshots below were captured directly from the live production deployment at [https://costwall.vercel.app](https://costwall.vercel.app) using 100% live CoinGecko Onchain API and Solana RPC telemetry.*

### 1. Long-Tail Overhang Leaderboard (`/`)
Coverage-gated 10/10 Solana long-tail leaderboard displaying the observatory subtitle (*Solana Top-40 Holder Cost-Basis, Whale Profit Overhang & Breakeven Resistance Observatory*), live aggregate totals (`$33.6M` in-profit overhang vs. `$8.69M` underwater wall across 325 priced whales and 26 filtered LP/CEX accounts), **Riskiest Overhang** / **Safest Structure** toggle pills, regime filters, and per-token **`GT Score`** badges.

![CostWall Long-Tail Overhang Leaderboard](docs/screenshots/01-leaderboard.png)

### 2. Token Masthead & Top-40 Whale Cost-Basis Wall (`/token/[address]`)
Live `STONK` Token Observatory masthead (`$0.0601`, `+6.26%` 24h, `$45.5M` Market Cap, `GT Info Verified`, `GT Score 95/100`, **`Dev holds 0%`** badge, `7.83×` Overhang/Liquidity, and `Retail Exit-Liquidity` high-confidence 5/5 regime) paired with its 10-bucket Cost-Basis Wall mapping 24 priced non-LP whales (`69.2%` coverage) — exposing `$7.93M` in profit overhang (`17.43%` supply, 14 whales) vs. `$3.74M` in underwater breakeven resistance (`8.22%` supply, 10 whales) around a `$0.0727` weighted whale cost basis.

![CostWall Live Whale Cost-Basis Wall Chart](docs/screenshots/02-cost-basis-wall.png)

### 3. "Where Do YOU Stand vs. the Whales?" Personal Wallet Overlay
Read-only Phantom/Solflare wallet connect, any-address paste, and 1-click live whale/trader pills — here benchmarking live `STONK` whale `9BMz…QdLU` (`$0.0124` entry, `Early Whale Positioning`, Rank `#4 of 24`, `14.7%` of tracked top-40 whale supply bought below and sitting on `+$1.36M` unrealized profit) alongside its real-time Solana RPC SPL balance (`14.9M STONK`, est. `$896.8K`).

![CostWall Personal Wallet Overlay Benchmark](docs/screenshots/03-wallet-overlay.png)

### 4. Media & Embed Studio — Live `<iframe>` Widget & 1200×675 X Card (`/embed/[address]`)
Live Media & Distribution Studio for `STONK` showcasing the interactive `540px` standalone `/embed/[address]` `<iframe>` widget (`$0.0601` spot, `$7.93M` in-profit overhang vs. `$3.74M` underwater wall, `$0.0727` weighted whale cost basis, `69%` coverage), height preset selector (`420px` / `480px` / `540px`), copyable `<iframe>` HTML snippet, and one-click tab switch for 1200×675 X/Twitter PNG card export.

![CostWall Media & Embed Studio with Live Iframe Widget](docs/screenshots/04-smart-money-embed.png)

---

## Core Features

### 1. Top-40 Cost-Basis Wall Chart (`src/components/CostBasisWallChart.tsx`)
- Filters LP pools, AMM vaults, burn addresses, CEX hot wallets, and off-curve PDAs out of the top-40 holders, then buckets every priced non-LP whale into **10 cost-basis zones** relative to live spot price:
  - **5 Emerald In-Profit Dump Overhang zones (`< spot`)**: `< -75% (4x+ Profit)`, `-75% to -50% (2x-4x)`, `-50% to -25%`, `-25% to -10%`, `-10% to 0%`.
  - **5 Crimson Underwater Breakeven Resistance walls (`> spot`)**: `0% to +10%`, `+10% to +25%`, `+25% to +50%`, `+50% to +100%`, `> +100% (2x+ Underwater)`.
- Displays **Spot Price**, **Weighted Whale Cost Basis**, and optional **`YOUR ENTRY`** reference markers, a **USD Value ($) / % Supply** metric toggle, headline overhang/underwater/weighted-basis/coverage KPIs, a spoof/illiquid quote-depth warning strip when triggered, and **click-to-filter** synchronization with the Whale Ledger (`src/components/HolderLedger.tsx`). Both `overhangToLiquidityRatio` and `resistanceToLiquidityRatio` are computed in `src/lib/costwall-math.ts` (with `Overhang / Liquidity` surfaced in the observatory masthead and suppressed to `N/A` on spoof/illiquid pools).

### 2. "Where Do YOU Stand vs. the Whales?" Wallet Overlay (`src/components/WalletOverlayPanel.tsx`)
- Connect **Phantom** or **Solflare** directly via Solana Wallet Adapter, paste any Solana wallet address, or click a live whale/trader wallet pill from the active token's real response for instant 1-click inspection.
- Queries CoinGecko's live Wallet PnL endpoint (with automatic pagination up to 5 pages for wallets with >100 traded tokens and live `top_holders` fallback) alongside a real-time **Solana RPC SPL balance** check (`getParsedTokenAccountsByOwner`).
- Plots an amber **`YOUR ENTRY`** marker directly onto the Cost-Basis Wall chart and computes a **supply-weighted percentile ranking** (excluding the inspected wallet from its own peer-whale cohort), rank among priced whales, whale supply/USD sitting cheaper vs. higher than your entry, **`whalesBelowUnrealizedProfitUsd`** (sum of positive unrealized profit of tracked whales bought below your entry), positioning tier (`Early Whale Positioning`, `Mid-Pack Entry`, `Late Entry — Heavy Supply Below`, `Top-Tick Entry — 100% Whale Supply Below`), and a plain-English editorial verdict.
- **Whale Unrealized PnL Methodology**: Across the Cost-Basis Wall, Whale Ledger, and Wallet Overlay verdict (`whalesBelowUnrealizedProfitUsd`), each tracked whale's unrealized PnL is recomputed as **`balance × (spot − avg buy price)`** from CoinGecko `top_holders` (`amount` and `average_buy_price_usd`) rather than taken directly from CoinGecko's raw `unrealized_pnl_usd` field, ensuring 100% internal consistency with the live spot price and cost-basis buckets.
- CostWall is read-only: it never requests signatures or sends transactions.

### 3. Smart-Money Exit vs. Holder Trajectory (`src/components/SmartMoneyPanel.tsx`)
- **30-Day Holder Trajectory**: Time-scaled numeric timestamp X-axis area chart (`type="number"`, `scale="time"`, `domain={['dataMin', 'dataMax']}`) tracking live holder expansion or contraction (`30d` & timestamp-accurate `7d` delta) so sparse gaps scale proportionally by real time.
- **24h Pool Order Flow & Depth**: Primary DEX pool reserve depth, base/quote liquidity composition (switching to `Actual <Quote> Depth` when spoofed/illiquid), locked liquidity %, 24h buy/sell/net-buy USD breakdown, and transaction cadence (`1H` / `6H` / `24H` buys, sells, unique buyer/seller wallets, and buy-share bars).
- **Top-50 Smart-Money Traders**: Sortable table classifying traders into `Prof. Exit`, `Loss Exit`, `Holding`, and `Partial` badges with filter pills (`All`, `Prof. Exits`, `Loss Exits`, `Accumulating`), surfacing realized/unrealized PnL, average buy/sell prices, exit ratios (`sold / bought`), and 1-click overlay inspection.

### 4. Unified Primary Pool Selector, Spoof/Illiquid Quote-Side Guard & Heuristic Regime Engine (`src/lib/costwall-math.ts`, `src/components/TokenObservatoryClient.tsx`)
- **Unified Deterministic Primary Pool Selector (`selectPrimaryPool` / `comparePrimaryPoolCandidates`)**:
  - Shared across `/api/leaderboard` (megafilter deduplication, candidate enrichment, direct mint lookup, and symbol/name search), `/api/token/[address]`, and `/api/wallet/[address]/overlay` so every surface picks the exact same primary pool for any token regardless of CoinGecko's input ordering.
  - Ranks candidates strictly by: (1) integrity tier — organic pools (`0`) > illiquid non-spoof pools (`1`) > suspected spoof pools (`2`); (2) within suspected spoof pools, higher real 24h volume first, then reserve; (3) within organic/illiquid pools, deeper reported reserve (`reserveInUsd`) first, then higher 24h volume; (4) deterministic ASCII `poolAddress` tie-breaker.
- **Spoof & Illiquid Quote-Side Depth Guard (`assessPoolIntegrity`)**:
  - Automatically flags low-volume (`< $1,000` 24h volume) or illiquid (`< $1,000` reserve) pools as **`Illiquid Pool`**, and flags severely inflated reserves (`> $1M` reserve with `< $5K` 24h volume, or `>= $50K` reserve with `< $50K` 24h volume and `> 1,000×` reserve-to-volume ratio) or quote-imbalanced pools (`>= $50K` reported reserve paired with `< $1,000` actual quote-side USD reserve on `< $50K` or unavailable 24h volume) as **`Suspected Spoof Pool`**.
  - Replaces the headline Pool Liquidity readout with **`Actual <Quote> Depth`** (e.g., `Actual SOL Depth` / `Actual USDC Depth` from `quoteTokenLiquidityUsd`, or `Unverified` when absent) while demoting the raw figure to `CoinGecko reported: <reserve>`, suppresses **`Overhang / Liquidity`** to **`N/A` (`Suppressed — spoof reserve`)**, suppresses inflated FDV (`Suppressed` / `Suspected spoof / low volume`), suppresses inflated USD valuations & PnL across the Cost-Basis Wall, **`HolderLedger.tsx`** (priced whales, unpriced whales, and excluded accounts), and **`SmartMoneyPanel.tsx`** (Top-50 net realized PnL, trader buy/sell USD, and trader realized/unrealized PnL) while retaining actual quote-side depth, real 24h volume, supply shares, and onchain token balances, suppresses heuristic regime scoring to `Insufficient Data`, demotes spoof/illiquid pools in primary pool selection and search ranking, and stamps a prominent **`SUSPECTED SPOOF / ILLIQUID`** badge inside `/embed/[address]` and exported 1200×675 PNG cards.
- **Transparent 5-Signal Regime Classification & Unified Cost-Basis Coverage Gate**:
  - Classifies each token into **`Healthy Accumulation`**, **`Retail Exit-Liquidity`**, or **`Whale Capitulation`** (or **`Insufficient Data`**) with normalized score shares and explicit `HIGH` / `MEDIUM` / `LOW` confidence.
  - **Unified Coverage Gate**: Uses one single shared constant (`MIN_PRICED_WHALE_COUNT = 3`, `MIN_COST_BASIS_COVERAGE_PCT = 15%`) across both the leaderboard and `/token/[address]`. If `pricedWhaleCount < 3` **OR** `costBasisCoveragePct < 15%`: ALWAYS returns **`Insufficient Data`**. Caps confidence at **`LOW`** when `15% <= coverage < 20%`, **`MEDIUM`** when `20% <= coverage < 35%`, and permits **`HIGH`** ONLY when `coverage >= 35%` **AND** `availableSignalCount >= 4` (with score margin `>= 20`).
  - Expandable **5-signal scoring breakdown** showing exact values, points awarded per regime, and rationale for every signal:
    1. **Top Traders Exit Behavior** (up to 35 pts)
    2. **30-Day Holder Trajectory** (up to 25 pts)
    3. **24h Pool Net Buy Volume** (up to 25 pts)
    4. **Locked Liquidity & Pool Depth** (up to 15 pts)
    5. **CostWall Overhang Balance** (up to 20 pts)

### 5. 10/10 Coverage-Gated Long-Tail Overhang Leaderboard & Live Search (`src/components/LeaderboardObservatory.tsx`, `src/components/AppShell.tsx`)
- **10/10 Coverage-Gated Default Leaderboard**: Scans up to 3 pages of CoinGecko's Solana Megafilter (`checks=good_gt_score`, `include=base_token,dex`), filtering out major wrapped, stablecoin, and LST assets (`WETH`, `WBTC`, `WSOL`, `SOL`, `USDC`, `USDT`, `stSOL`, `jitoSOL`, `mSOL`, `bSOL`, `cbBTC`, `PYUSD`, `USDS`, `USD1` across canonical mints, symbols, and pool pair prefixes) so discovery showcases genuine Solana long-tail tokens.
- Uses a fast `top_holders` pre-screen and bounded concurrency (`4`) to enrich candidates with the unified `selectPrimaryPool` selector and enforce **`meetsLeaderboardCoverageGate`**: each qualifying default row requires an **organic (non-spoof / non-illiquid) pool**, **≥ 3 priced non-LP whales**, **≥ 15% cost-basis supply coverage**, and a non-`Insufficient Data` regime classification (backfilling with remaining evaluated rows only if fewer than 10 qualify across all 3 pages).
- Sortable by symbol, spot price, liquidity, 24h volume, profit overhang %, underwater resistance %, or regime, with 1-click **"Riskiest Overhang"** and **"Safest Structure"** quick-view toggle pills (ranking down `LOW` confidence and below-gate tokens so low-confidence entries are not ranked #1), live **`GT Score`** badges per token row/card, short-mint (`first 4…last 4`) badges beside duplicate ticker symbols, and regime filter pills.
- Instant debounced search across both the global header bar and homepage supporting **token symbol, token name, or direct 32–44 character Solana mint address**, deduplicated per mint via `selectPrimaryPool` and ranked by organic 24h DEX volume (boosting CoinGecko-indexed tokens and exact symbol matches) while demoting spoof/illiquid pools (up to 15 results).
- Default leaderboard responses are cached in-memory for 120s (with in-flight deduplication) and served with HTTP `Cache-Control: public, s-maxage=60, stale-while-revalidate=120` edge cache headers on `/api/leaderboard` and `/api/token/[address]`.

### 6. Media & Embed Studio + Dynamic SEO (`src/components/EmbedStudioModal.tsx`, `src/app/embed/[address]/page.tsx`)
- **Live Embeddable `<iframe>` Widget**: Chromeless, self-contained live chart widget served at `/embed/[address]` (`robots: noindex, nofollow`, selectable `420px`, `480px`, or `540px` height presets, live preview, spoof/illiquid alert strip & badge, and copyable HTML snippet).
- **1-Click 1200×675 X / Twitter Data-Story PNG Card**: Renders a publication-grade 16:9 snapshot (`costwall-<symbol>-card.png`) via `html-to-image` (`includeQueryParams: true`) featuring the real token logo loaded through CostWall's same-origin SSRF-hardened `GET /api/logo?url=<encoded>` proxy (strictly allowlisting `https://` URLs on `coin-images.coingecko.com` and `assets.geckoterminal.com`, blocking credentials, non-443 ports, non-allowlisted redirects, SVG/HTML content types, and bodies > 2 MB, with guaranteed fallback to token initials only if a token has no logo or the fetch fails), the 10-band Cost-Basis Wall SVG, headline overhang/resistance/basis metrics, regime badge, optional active wallet entry marker & verdict, spoof/illiquid warning badge and `Actual <Quote> Depth` fallback when triggered, CoinGecko Brand Kit logo attribution, and heuristic disclaimer.
- **Token-Specific OG/Twitter Metadata & Crawlability**:
  - Cached (`"use cache"`, `cacheLife("minutes")`) `generateMetadata` on `/token/[address]` resolves live token symbol/name via `getTokenInfo` (falling back to `getTokenOverview`) to generate token-specific `<title>` (e.g., `CLAUDIA Cost-Basis Wall · CostWall`), description, canonical URL, OpenGraph tags, and Twitter `summary_large_image` metadata referencing the dynamic `1200×630` `/opengraph-image` card (`src/app/opengraph-image.tsx`).
  - **`/robots.txt`** (`src/app/robots.ts`) allows `/`, disallows `/api/` and `/embed/`, and points crawlers to `https://costwall.vercel.app/sitemap.xml`.
  - **`/sitemap.xml`** (`src/app/sitemap.ts`) serves a cached (`"use cache"`, `cacheLife("days")`) XML sitemap for `https://costwall.vercel.app`.

---

## How CoinGecko API is used

All market, holder, trader, pool, and wallet PnL telemetry is fetched exclusively server-side through `src/lib/coingecko.ts` against **`https://pro-api.coingecko.com/api/v3`** using the **`x-cg-pro-api-key`** header. Every upstream response is validated at runtime with **Zod**, cached in a bounded per-endpoint in-memory TTL cache (30s–120s, max 500 entries) with in-flight request deduplication, protected by 12s request timeouts, and retried up to 2 attempts with `429 Retry-After` handling (wait capped at 3s).

| # | CoinGecko Pro / Analyst Endpoint | Server Wrapper (`src/lib/coingecko.ts`) | Cache TTL | What It Powers |
|---|---|---|---|---|
| 1 | `GET /onchain/networks/solana/tokens/{address}/top_holders?holders=40&include_pnl_details=true` | `getTokenTopHolders` | 120s | Top-40 holder balances, supply %, `average_buy_price_usd`, realized PnL → Cost-Basis Wall buckets, Whale Ledger, Leaderboard overhang, Wallet Overlay whale benchmark (whale unrealized PnL is recomputed as `balance × (spot − avg buy price)` rather than taken directly from `unrealized_pnl_usd`) |
| 2 | `GET /onchain/networks/solana/tokens/{address}/top_traders?traders=50&include_address_label=true` | `getTokenTopTraders` | 120s | Top-50 smart-money traders PnL, average buy/sell prices, exit ratios, 1-click test wallets, and Regime Signal #1 |
| 3 | `GET /onchain/networks/solana/tokens/{address}/holders_chart?days=30` | `getTokenHoldersChart` | 120s | 30-day holder count trajectory chart, 30d/7d growth metrics, and Regime Signal #2 |
| 4 | `GET /onchain/networks/solana/tokens/{address}/info` | `getTokenInfo` | 60s | Token metadata, social links, GT score breakdown (surfaced on leaderboard & token masthead), **`developer_holding_percentage`** (`Dev holds X.X%` badge), holder concentration buckets, mint/freeze authority flags, and dynamic `/token/[address]` metadata |
| 5 | `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | `getTokenOverview` | 30s | Live spot USD price, market cap, FDV, total supply, total reserves, 24h volume, and `top_pools` discovery (for unified primary pool selection & known LP exclusion) |
| 6 | `GET /onchain/networks/solana/pools/{pool}?include_volume_breakdown=true&include_composition=true` | `getPoolDetail` | 120s | Primary pool reserve depth, base/quote liquidity composition (quote-side spoof guard), 24h buy/sell/net-buy volume breakdown, locked liquidity %, and Regime Signals #3 & #4 |
| 7 | `GET /onchain/wallets/{address}/pnl?networks=solana[&page=N]` | `getWalletPnl` | 45s | Connected or searched wallet's Solana token `average_buy_price_usd`, buy/sell counts & volumes, and realized/unrealized PnL for the Wallet Overlay (supports optional `&page=N` pagination up to 5 pages for active wallets with >100 tokens) |
| 8 | `GET /onchain/pools/megafilter?networks=solana&checks=good_gt_score&include=base_token,dex` | `getMegafilterPools` | 120s | Real-time Solana Long-Tail Overhang Leaderboard candidate discovery (up to 3 pages) |
| 9 | `GET /onchain/search/pools?query={q}&network=solana&include=base_token,dex` | `searchSolanaPools` | 45s | Live symbol and name search across indexed Solana DEX pools |

### Server-Only API Key Security & Rate Limiting
- **`import "server-only"` enforcement**: Both `src/lib/coingecko.ts` and `src/lib/api-utils.ts` import `"server-only"` so Next.js fails the build immediately if any client component attempts to import them.
- **Private environment secrets**: `COINGECKO_API_KEY` is read solely from `process.env.COINGECKO_API_KEY` inside server Route Handlers (`src/app/api/**`) and server metadata loaders. It is **never** prefixed with `NEXT_PUBLIC_`, never serialized to client bundles, never logged, and never echoed in API error payloads.
- **Shared distributed API rate limiting (`src/lib/rate-limit.ts`)**: All `/api/*` routes (`/api/leaderboard`, `/api/token/[address]`, `/api/wallet/[address]/overlay`, and `/api/logo`) enforce shared sliding-window rate limiting (**60 requests/minute per client IP**) via `@upstash/ratelimit` + `@upstash/redis` when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are configured, returning HTTP `429` (`error: "RATE_LIMITED"`) with `Retry-After`, `X-RateLimit-*`, and `Cache-Control: no-store` headers. If Upstash env vars are omitted, CostWall logs a single process-wide warning and falls back cleanly to its bounded in-memory sliding-window limiter (capped at 10,000 tracked keys with reverse-proxy IP extraction across `x-forwarded-for`, `x-real-ip`, `cf-connecting-ip`, and `x-vercel-forwarded-for`).
- **Input Hygiene, Real 404 Validation & HTTP Security / CSP Headers (`next.config.ts`, `src/proxy.ts`)**: `/api/leaderboard?q=` rejects control characters (`/[\x00-\x1f\x7f]/`) and queries exceeding 100 characters with HTTP `400` (`Cache-Control: no-store`), `/api/token/[address]`, `/token/[address]`, and `/embed/[address]` share the exact same canonical Solana base58 address validator (returning HTTP `400` on the API and a real HTTP `404` via `notFound()` + `src/proxy.ts` on invalid mint pages), API error JSON payloads omit internal upstream `endpoint` paths, and `next.config.ts` sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy` globally while enforcing `X-Frame-Options: SAMEORIGIN` + `frame-ancestors 'self';` on normal routes and `frame-ancestors *;` ONLY on `/embed/:path*` so `/embed/*` stays 100% iframe-embeddable.
- **Zero-Mock-Data Guarantee**: Every chart, leaderboard row, whale position, excluded account, smart-money trader, wallet overlay, and regime score is computed from **100% live CoinGecko Pro API and Solana RPC responses**. CostWall never falls back to hardcoded tokens, synthetic candles, or fabricated wallet entries in production routes or UI; if `COINGECKO_API_KEY` is missing (`503`), unauthorized (`502`), or rate-limited (`429`), the UI renders clean, explicit error or empty states with partial provenance warnings.

---

## How Solana is used

CostWall pairs CoinGecko's Solana onchain endpoints with direct **Solana mainnet RPC verification** and **Solana Wallet Adapter** integration so non-human protocol vaults never distort whale cost-basis metrics and traders can benchmark their own wallets live:

- **Solana Wallet Adapter (`src/components/WalletProvider.tsx`)**:
  - Integrates `@solana/wallet-adapter-react`, `@solana/wallet-adapter-react-ui`, `@solana/wallet-adapter-phantom`, and `@solana/wallet-adapter-solflare` with **Phantom** (`PhantomWalletAdapter`) and **Solflare** (`SolflareWalletAdapter`), configured against `NEXT_PUBLIC_SOLANA_RPC_URL` (defaulting to `https://api.mainnet-beta.solana.com`).
  - Uses hydration-safe mounting (`useSyncExternalStore`) for `ConnectWalletButton` and custom editorial hairline styling in `src/app/globals.css`.
- **Onchain Solana RPC Account Verification (`src/lib/solana-rpc.ts`)**:
  - **Server RPC Precedence & Credential Hygiene**: `getSolanaRpcUrl()` prefers optional server-only `SOLANA_RPC_URL`, then `NEXT_PUBLIC_SOLANA_RPC_URL`, then `https://api.mainnet-beta.solana.com`, and `sanitizeSolanaRpcUrlForDisplay()` strips query parameters and credentials before exposing `rpcEndpoint` in API provenance payloads.
  - **Ed25519 Off-Curve PDA Detection**: Runs `PublicKey.isOnCurve()` on every top-40 holder address to detect off-curve Program Derived Addresses (`OFF_CURVE_PDA`).
  - **Batched `getMultipleAccountsInfo` Inspection**: Queries up to 100 accounts per RPC batch (with a strict 2,500 ms default timeout — 2,000 ms during leaderboard batch enrichment — so public RPC latency never stalls API responses) to detect executable programs (`PROGRAM_ACCOUNT`), DEX/AMM pool accounts across 13 major Solana DEX programs (Raydium AMM V4 / CPMM / CLMM, Orca Whirlpool, Meteora DLMM / Dynamic AMM / DAMM v2, Pump.fun, PumpSwap AMM, Phoenix, OpenBook V2, Lifinity V2, Jupiter Perps), and SPL Token / Token-2022 byte-offset `32..64` owner authorities to separate LP vaults (`LP_TOKEN_VAULT`) and PDA vaults (`PDA_TOKEN_VAULT`) from human wallet ATAs (`HUMAN_WALLET_ATA`).
  - **Transparent Excluded Accounts Audit Ledger**: Every filtered LP pool, program vault, CEX hot wallet, burn address, or invalid account is preserved in the **Excluded Accounts** tab of `src/components/HolderLedger.tsx` alongside its matched rule, curve status, and owner program.
  - **Live SPL Token Balance Lookup**: `getWalletSplTokenBalance` queries `getParsedTokenAccountsByOwner` during `/api/wallet/[address]/overlay` to display real-time wallet holdings (and accurately flag transfer/airdrop holders without DEX buy history), falling back cleanly to CoinGecko PnL-derived balances if RPC is unavailable.
- **Solscan Deep Links**: Direct links (`https://solscan.io/token/...` and `https://solscan.io/account/...`) for tokens, primary pools, top-40 whales, excluded accounts, top-50 traders, and inspected/connected wallets.

---

## Local Setup, Run & Testing

### Prerequisites
- **Node.js 20+** and **npm**
- A **CoinGecko Pro / Analyst API key** with access to the CoinGecko Onchain Analyst endpoints listed above
- *(Optional)* A dedicated Solana mainnet RPC URL (e.g., Helius, QuickNode, or Triton) for higher RPC throughput beyond the default public mainnet endpoint

### 1. Clone, Install & Configure Environment (`.env.example`)
```bash
git clone https://github.com/Ayan1816/costwall.git
cd costwall
npm ci
cp .env.example .env.local
```

Populate `.env.local` (`.env.example` commits empty placeholders and `.gitignore` keeps `.env.local` out of version control):
```bash
# Required — server-only CoinGecko Pro / Analyst API key (NEVER prefix with NEXT_PUBLIC_)
COINGECKO_API_KEY=your_coingecko_pro_api_key_here

# Optional — public Solana RPC endpoint for wallet & onchain balance/mint queries
NEXT_PUBLIC_SOLANA_RPC_URL=https://api.mainnet-beta.solana.com

# Optional — private server-only Solana RPC endpoint (preferred over NEXT_PUBLIC_SOLANA_RPC_URL on the server; credentials stripped from provenance)
# SOLANA_RPC_URL=https://mainnet.helius-rpc.com/?api-key=your_key_here

# Optional — Upstash Redis REST credentials for shared distributed API rate limiting across /api/*
# When omitted, CostWall logs a single warning and falls back to the per-instance in-memory limiter.
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

### 2. Development, Testing & Production Commands
```bash
# Start local development server (http://localhost:3000)
npm run dev

# Run Vitest automated test suite (79 passing tests across 7 test files:
#   35 costwall-math + 4 coingecko + 9 api-hygiene + 7 solana-rpc + 8 rate-limit + 8 audit-fixes + 8 logo-proxy)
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
| `/` | App Page | 10/10 Coverage-Gated Long-Tail Overhang Leaderboard, regime filters, sortable table & live search |
| `/token/[address]` | App Page | Full Token Observatory + cached token-specific `generateMetadata` (OG/Twitter cards & canonical URL) |
| `/embed/[address]` | App Page | Chromeless live `<iframe>` widget (`noindex, nofollow`) for external articles, dashboards, and media embeds |
| `GET /api/leaderboard` | Route Handler | Coverage-gated top-10 Solana long-tail megafilter tokens (≥ 15% coverage, ≥ 3 priced whales, organic non-spoof pools, unified `selectPrimaryPool`, excluding wrapped majors/stables/LSTs; best-effort 60 req/min per-instance rate limit; `s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/leaderboard?q=<query>` | Route Handler | Live Solana pool search by symbol/name (up to 15 tokens) or direct Solana mint address lookup, using `selectPrimaryPool` + volume-first ranking that demotes spoof/illiquid pools (best-effort 60 req/min per-instance rate limit; `s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/token/[address]` | Route Handler | Aggregated token observatory payload (6 CoinGecko Analyst+ endpoints + unified `selectPrimaryPool` + Solana RPC classification + CostWall math + quote-side spoof guard + 5-signal regime; best-effort 60 req/min per-instance rate limit; `s-maxage=60, stale-while-revalidate=120`) |
| `GET /api/wallet/[address]/overlay?token=<mint>` | Route Handler | Live wallet PnL (up to 5 pages + `top_holders` fallback) + Solana RPC SPL balance + supply-weighted whale percentile comparison & `YOUR ENTRY` chart coordinate (best-effort 60 req/min per-instance rate limit) |
| `GET /api/logo?url=<encoded>` | Route Handler | Same-origin CORS-safe token logo proxy strictly allowlisting `https://` URLs on `coin-images.coingecko.com` and `assets.geckoterminal.com` (SSRF-hardened: blocks credentials, non-443 ports, non-allowlisted redirects, SVG/HTML, and > 2 MB bodies; `Cache-Control: public, max-age=3600, s-maxage=86400`, `X-Content-Type-Options: nosniff`) |
| `/opengraph-image` | Metadata Route | Dynamic `1200×630` PNG OpenGraph & Twitter preview image (`next/og`) |
| `/robots.txt` & `/sitemap.xml` | Metadata Routes | Dynamic Next.js crawl directives (allowing `/`, disallowing `/api/` and `/embed/`) and cached (`cacheLife("days")`) XML sitemap for `https://costwall.vercel.app` |

---

## Project Architecture

```text
LICENSE                                         # Apache License 2.0 (Copyright 2026 Ayan)
.env.example                                    # Committed environment template (empty secret placeholders)
docs/
├── HACKATHON_RULES.md                          # Non-negotiable hackathon zero-mock, security & compliance rules
└── screenshots/
    ├── 01-leaderboard.png                      # Live 10/10 Long-Tail Overhang Leaderboard capture (subtitle, Riskiest/Safest pills, GT Score)
    ├── 02-cost-basis-wall.png                  # Live STONK Masthead (Dev holds badge) & Top-40 Cost-Basis Wall chart capture
    ├── 03-wallet-overlay.png                   # Live "Where Do YOU Stand vs. the Whales?" active overlay capture
    └── 04-smart-money-embed.png                # Live Media & Embed Studio with standalone <iframe> widget preview & HTML snippet
public/
└── coingecko-logo.svg                          # CoinGecko Brand Kit dark-background lockup logo
src/
├── proxy.ts                                    # Next.js 16.5 Node.js Proxy validating /token/[address] & /embed/[address] mints for true HTTP 404s
├── app/
│   ├── globals.css                             # Tailwind v4 editorial tokens + Wallet Adapter dark hairline styles
│   ├── icon.svg                                # Custom CostWall obsidian & emerald/amber/coral cost-wall SVG icon
│   ├── layout.tsx                              # Newsreader / Inter / JetBrains Mono fonts + metadataBase + WalletProvider + AppShell
│   ├── not-found.tsx                           # Branded dark editorial 404 page linking back to /
│   ├── page.tsx                                # Home route → LeaderboardObservatory
│   ├── opengraph-image.tsx                     # Dynamic 1200×630 editorial typographic OpenGraph / Twitter preview image
│   ├── robots.ts                               # /robots.txt crawler directives (allows /, disallows /api/ & /embed/)
│   ├── sitemap.ts                              # /sitemap.xml cached XML sitemap (cacheLife("days"))
│   ├── token/[address]/page.tsx                # Token Observatory route + cached token-specific generateMetadata (OG/Twitter)
│   ├── embed/[address]/page.tsx                # Chromeless embed route (noindex, nofollow) → EmbedWallClient
│   └── api/
│       ├── leaderboard/route.ts                # GET /api/leaderboard (10/10 coverage-gated long-tail) & ?q= search + rate limit + edge Cache-Control
│       ├── logo/route.ts                       # GET /api/logo?url=<encoded> SSRF-hardened same-origin token logo proxy for PNG card export
│       ├── token/[address]/route.ts            # GET /api/token/[address] + unified primary pool + rate limit + edge Cache-Control
│       └── wallet/[address]/overlay/route.ts   # GET /api/wallet/[address]/overlay?token=[mint] + rate limit
├── components/
│   ├── AppShell.tsx                            # Editorial navbar, global debounced search, footer (hidden on /embed)
│   ├── CoinGeckoAttribution.tsx                # Compliant CoinGecko Brand Kit logo + "Data powered by" attribution links
│   ├── WalletProvider.tsx                      # Solana Wallet Adapter (Phantom & Solflare) + hydration-safe Connect button
│   ├── LeaderboardObservatory.tsx              # Sortable live leaderboard, regime filters, search results & spoof badges
│   ├── TokenObservatoryClient.tsx              # Full token observatory orchestrator, quote-depth/FDV guards & 5-signal regime breakdown
│   ├── CostBasisWallChart.tsx                  # Interactive 10-band Cost-Basis Wall chart + Spot/Whale/User markers & spoof strip
│   ├── WalletOverlayPanel.tsx                  # Wallet connect, address paste, 1-click live whale/trader testing & verdict
│   ├── SmartMoneyPanel.tsx                     # Time-scaled 30d holder chart, 24h pool flow (1H/6H/24H cadence) & Top-50 traders table
│   ├── HolderLedger.tsx                        # Filterable Top-40 Whale Ledger + transparent Excluded Accounts audit tab
│   ├── EmbedStudioModal.tsx                    # 1200×675 PNG Data-Story card exporter (html-to-image) & <iframe> studio
│   └── EmbedWallClient.tsx                     # Live standalone embed widget client with spoof/illiquid alerts
└── lib/
    ├── coingecko.ts                            # Server-only CoinGecko Pro/Analyst API client (Zod + 30s–120s TTL cache + retry)
    ├── coingecko.test.ts                       # 4 Vitest unit tests covering developer_holding_percentage & token /info parsing
    ├── coingecko-types.ts                      # Shared normalized CoinGecko TypeScript types
    ├── costwall-math.ts                        # Holder filter, 10-band bucketing, whalesBelowUnrealizedProfitUsd, selectPrimaryPool, unified 15% gate, Safest Structure ranking & regime
    ├── costwall-math.test.ts                   # 35 Vitest unit tests covering math, wallet overlay verdict, primary pool selector, spoof guard, unified gate & Safest Structure ranking
    ├── api-hygiene.test.ts                     # 9 Vitest unit tests covering API HTTP 400 validation, control chars, real 404s, CSP headers, error redaction & rate limits
    ├── audit-fixes.test.ts                     # 8 Vitest unit/SSR tests covering spoof USD suppression, PNG logo proxy fallback, methodology docs & leaner wallet deps
    ├── logo-proxy.test.ts                      # 8 Vitest unit tests covering /api/logo strict host allowlist, SSRF/redirect/port/credential rejection, SVG/HTML & 2 MB caps
    ├── solana-rpc.ts                           # Shared base58 validator, Ed25519 curve PDA check, batched RPC classification, SPL balance, RPC URL sanitization & Solscan URLs
    ├── solana-rpc.test.ts                      # 7 Vitest unit tests covering curve checks, RPC batching, timeout fallback & RPC URL sanitization
    ├── rate-limit.ts                           # Shared Upstash Redis sliding-window limiter (60 req/min per IP) with single-warning in-memory fallback
    ├── rate-limit.test.ts                      # 8 Vitest unit tests covering Upstash & in-memory enforcement, single-warning fallback, key eviction & HTTP 429
    ├── spoof-suppression.ts                    # Shared spoof/illiquid USD suppression formatters for HolderLedger & SmartMoneyPanel
    ├── card-export.ts                          # Strict logo URL allowlist, same-origin /api/logo proxy builder & PNG export fallback ladder
    ├── api-utils.ts                            # Server-only error mapping, concurrency limiter, edge cache headers & attribution
    ├── api-types.ts                            # Client-safe API response contract types
    └── format.ts                               # Editorial price, compact USD, percentage, quote symbol & address formatters
```

---

## License

Copyright 2026 Ayan.

Licensed under the **Apache License, Version 2.0 (`Apache-2.0`)**. See the full license text in [`LICENSE`](./LICENSE).

Note: The CoinGecko logo and brand assets are trademarks of CoinGecko and are not covered by the Apache-2.0 license.

---

## Compliance, Attribution & Disclaimer

- **Attribution**: **[Data powered by CoinGecko](https://www.coingecko.com)** — prominently displayed with a direct link to `https://www.coingecko.com` across the global footer, leaderboard, token observatory, wallet overlay, live embed widget, and exported PNG data-story cards.
- **Methodology & Disclaimer**:
  > All CostWall scores, overhang metrics, resistance walls, percentile rankings, and regime classifications (Healthy Accumulation / Retail Exit-Liquidity / Whale Capitulation) are app-computed heuristics for informational purposes only — not financial advice and not official CoinGecko ratings.
