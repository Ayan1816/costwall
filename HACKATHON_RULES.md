# CostWall — Hackathon Rules (Non-Negotiable)

Project: **CostWall**
Hackathon: **CoinGecko x Superteam "Long Tail" Solana Hackathon — Track 1 (Analytics, Data & Media)**

Every contributor, prompt, and code change in this repository MUST strictly adhere to all four rules below without exception.

---

## 1. ZERO MOCK / FAKE DATA

- Every chart, table, wallet overlay, token metric, liquidity breakdown, and regime signal MUST use **100% real live data** sourced from:
  - **CoinGecko Pro / Analyst API** (`https://pro-api.coingecko.com/api/v3`, authenticated with header `x-cg-pro-api-key`)
  - **Solana RPC** (`NEXT_PUBLIC_SOLANA_RPC_URL`)
- **NEVER** fabricate, hardcode, synthesize, or extrapolate fallback numbers, placeholder candles, fake whale rows, or simulated wallet entries in production UI or API routes.
- If `COINGECKO_API_KEY` is missing, rate-limited, unauthorized, or an upstream endpoint returns empty/partial data, surface a **clean, explicit error or empty state** explaining what is unavailable.
- Deterministic synthetic fixtures are permitted **solely inside automated unit test files** (`*.test.ts` / `*.spec.ts`) to verify pure math functions.

---

## 2. SECURITY

- `COINGECKO_API_KEY` MUST remain **strictly server-side** inside Next.js Route Handlers and server-only modules (`import "server-only"`), accessed exclusively via `process.env.COINGECKO_API_KEY`.
- **NEVER** prefix the CoinGecko API key with `NEXT_PUBLIC_`, pass it into client components, log it to stdout/stderr, or expose it in HTTP responses or error payloads.
- Commit `.env.example` with empty secret values; keep `.env.local` out of version control.

---

## 3. COMPLIANCE & ATTRIBUTION

- Display clear CoinGecko attribution wherever CoinGecko data is presented:
  - Exact text: **"Data powered by CoinGecko"** linking to `https://www.coingecko.com`.
- **NEVER** imply affiliation, sponsorship, or endorsement — do **NOT** use words such as `"partner"`, `"partnership"`, `"endorsed"`, `"official"`, or `"certified"` in reference to CoinGecko.
- Include a visible disclaimer stating that all CostWall scores, profit overhang metrics, breakeven resistance walls, percentile comparisons, and regime classifications (**Healthy Accumulation** / **Retail Exit-Liquidity** / **Whale Capitulation**) are **app-computed heuristics for informational purposes only**, and are **not financial advice** and **not official CoinGecko ratings**.

---

## 4. DESIGN QUALITY

- **Do NOT** clone or reskin generic SaaS dashboards, cookie-cutter crypto templates, or bloated widget grids.
- Build a distinctive, **institutional-grade editorial data-journalism terminal** inspired by Financial Times, Messari Research, and modern precision financial analytics:
  - High contrast, crisp typographic hierarchy (editorial serif/display headlines paired with tabular monospace numbers).
  - Generous whitespace, deliberate visual hierarchy, zero clutter, zero gratuitous neon/glassmorphism noise.
  - Fully responsive across desktop, tablet, and mobile viewports.
