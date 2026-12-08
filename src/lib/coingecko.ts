import "server-only";
import { z } from "zod";
import type {
  CoinGeckoErrorCode,
  HolderChartPoint,
  IncludedPoolSummary,
  IncludedTokenMetadata,
  MegafilterPoolRecord,
  MegafilterPoolsResult,
  PoolDetailResult,
  PoolSearchRecord,
  PoolSearchResult,
  PoolTransactionsBreakdown,
  PoolTransactionWindow,
  TimeframeMetrics,
  TokenHolderRecord,
  TokenHoldersChartResult,
  TokenInfoResult,
  TokenOverviewResult,
  TokenTopHoldersResult,
  TokenTopTradersResult,
  TokenTraderRecord,
  WalletPnlResult,
} from "./coingecko-types";

export * from "./coingecko-types";

const COINGECKO_PRO_BASE_URL = "https://pro-api.coingecko.com/api/v3";
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_CACHE_ENTRIES = 500;
const MAX_RETRY_AFTER_WAIT_MS = 3_000;

const SOLANA_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const CACHE_TTL_MS = {
  TOP_HOLDERS: 120_000,
  TOP_TRADERS: 120_000,
  HOLDERS_CHART: 120_000,
  TOKEN_INFO: 60_000,
  TOKEN_OVERVIEW: 30_000,
  POOL_DETAIL: 120_000,
  WALLET_PNL: 45_000,
  MEGAFILTER: 120_000,
  SEARCH_POOLS: 45_000,
} as const;

export class CoinGeckoApiError extends Error {
  public readonly code: CoinGeckoErrorCode;
  public readonly status: number;
  public readonly retryAfterSeconds: number | null;
  public readonly endpoint: string;
  public readonly userMessage: string;

  constructor(params: {
    code: CoinGeckoErrorCode;
    message: string;
    userMessage: string;
    status?: number;
    retryAfterSeconds?: number | null;
    endpoint: string;
  }) {
    super(params.message);
    this.name = "CoinGeckoApiError";
    this.code = params.code;
    this.status = params.status ?? 0;
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
    this.endpoint = params.endpoint;
    this.userMessage = params.userMessage;
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class InMemoryTtlCache {
  private readonly store = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  get<T>(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number): void {
    const now = Date.now();
    if (this.store.size >= MAX_CACHE_ENTRIES) {
      for (const [k, v] of this.store.entries()) {
        if (now >= v.expiresAt) {
          this.store.delete(k);
        }
      }
      if (this.store.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.store.keys().next().value;
        if (oldestKey !== undefined) {
          this.store.delete(oldestKey);
        }
      }
    }
    this.store.set(key, { value, expiresAt: now + ttlMs });
  }

  async getOrFetch<T>(
    key: string,
    ttlMs: number,
    fetcher: () => Promise<T>,
    bypassCache = false
  ): Promise<T> {
    if (!bypassCache) {
      const cached = this.get<T>(key);
      if (cached !== undefined) {
        return cached;
      }
    }

    const existingFlight = this.inFlight.get(key);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }

    const promise = fetcher()
      .then((result) => {
        this.set(key, result, ttlMs);
        return result;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  clear(): void {
    this.store.clear();
  }

  size(): number {
    const now = Date.now();
    for (const [k, v] of this.store.entries()) {
      if (now >= v.expiresAt) {
        this.store.delete(k);
      }
    }
    return this.store.size;
  }
}

const cache = new InMemoryTtlCache();

export function clearCoinGeckoCache(): void {
  cache.clear();
}

export function getCoinGeckoCacheStats(): { entries: number } {
  return { entries: cache.size() };
}

export function isValidSolanaAddress(address: string): boolean {
  return SOLANA_ADDRESS_REGEX.test(address.trim());
}

function assertSolanaAddress(address: string, fieldName: string, endpoint: string): string {
  const trimmed = address.trim();
  if (!SOLANA_ADDRESS_REGEX.test(trimmed)) {
    throw new CoinGeckoApiError({
      code: "INVALID_ARGUMENT",
      status: 400,
      endpoint,
      message: `Invalid Solana ${fieldName}: "${trimmed}"`,
      userMessage: `Invalid Solana ${fieldName}. Please provide a valid base58 Solana address.`,
    });
  }
  return trimmed;
}

function getServerApiKey(endpoint: string): string {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  if (!apiKey) {
    throw new CoinGeckoApiError({
      code: "MISSING_API_KEY",
      status: 503,
      endpoint,
      message: "COINGECKO_API_KEY is not configured on the server.",
      userMessage:
        "CoinGecko Pro API key is not configured. Set COINGECKO_API_KEY in .env.local to load live onchain data.",
    });
  }
  return apiKey;
}

// ---------------------------------------------------------------------------
// Parsing helpers & Zod schemas
// ---------------------------------------------------------------------------

const numericNullableSchema = z.preprocess((val) => {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}, z.number().nullable());

export function parseDeveloperHoldingPercentage(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") {
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  if (typeof val === "string") {
    const cleaned = val.trim().replace(/%$/, "").trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

const developerHoldingPercentageSchema = z.preprocess(
  parseDeveloperHoldingPercentage,
  z.number().nullable()
);

const numericDefaultZeroSchema = z.preprocess((val) => {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (typeof val === "string") {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}, z.number());

const stringNullableSchema = z.preprocess((val) => {
  if (val === null || val === undefined) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}, z.string().nullable());

const timeframeMetricsSchema = z
  .object({
    m5: numericNullableSchema.optional(),
    m15: numericNullableSchema.optional(),
    m30: numericNullableSchema.optional(),
    h1: numericNullableSchema.optional(),
    h6: numericNullableSchema.optional(),
    h24: numericNullableSchema.optional(),
  })
  .passthrough()
  .nullable()
  .optional()
  .transform(
    (v): TimeframeMetrics => ({
      m5: v?.m5 ?? null,
      m15: v?.m15 ?? null,
      m30: v?.m30 ?? null,
      h1: v?.h1 ?? null,
      h6: v?.h6 ?? null,
      h24: v?.h24 ?? null,
    })
  );

const transactionWindowSchema = z
  .object({
    buys: numericDefaultZeroSchema.optional(),
    sells: numericDefaultZeroSchema.optional(),
    buyers: numericNullableSchema.optional(),
    sellers: numericNullableSchema.optional(),
  })
  .passthrough()
  .nullable()
  .optional()
  .transform((v): PoolTransactionWindow | null => {
    if (!v) return null;
    return {
      buys: v.buys ?? 0,
      sells: v.sells ?? 0,
      buyers: v.buyers ?? null,
      sellers: v.sellers ?? null,
    };
  });

const transactionsBreakdownSchema = z
  .object({
    m5: transactionWindowSchema,
    m15: transactionWindowSchema,
    m30: transactionWindowSchema,
    h1: transactionWindowSchema,
    h6: transactionWindowSchema,
    h24: transactionWindowSchema,
  })
  .passthrough()
  .nullable()
  .optional()
  .transform(
    (v): PoolTransactionsBreakdown => ({
      m5: v?.m5 ?? null,
      m15: v?.m15 ?? null,
      m30: v?.m30 ?? null,
      h1: v?.h1 ?? null,
      h6: v?.h6 ?? null,
      h24: v?.h24 ?? null,
    })
  );

const relationshipIdSchema = z
  .object({
    data: z
      .object({
        id: z.string(),
        type: z.string().optional(),
      })
      .nullable()
      .optional(),
  })
  .optional();

function stripNetworkPrefix(id: string | null | undefined): string | null {
  if (!id) return null;
  const idx = id.indexOf("_");
  if (idx === -1) return id;
  return id.slice(idx + 1) || null;
}

// 1. Top holders schema
const rawHolderItemSchema = z
  .object({
    rank: numericDefaultZeroSchema.optional(),
    address: z.string(),
    label: stringNullableSchema.optional(),
    amount: numericDefaultZeroSchema.optional(),
    percentage: numericDefaultZeroSchema.optional(),
    value: numericDefaultZeroSchema.optional(),
    average_buy_price_usd: numericNullableSchema.optional(),
    total_buy_count: numericNullableSchema.optional(),
    total_sell_count: numericNullableSchema.optional(),
    unrealized_pnl_usd: numericNullableSchema.optional(),
    unrealized_pnl_percentage: numericNullableSchema.optional(),
    realized_pnl_usd: numericNullableSchema.optional(),
    realized_pnl_percentage: numericNullableSchema.optional(),
    explorer_url: stringNullableSchema.optional(),
  })
  .passthrough();

const topHoldersResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        last_updated_at: stringNullableSchema.optional(),
        holders: z.array(rawHolderItemSchema).default([]),
      })
      .passthrough(),
  }),
});

// 2. Top traders schema
const rawTraderItemSchema = z
  .object({
    address: z.string(),
    name: stringNullableSchema.optional(),
    label: stringNullableSchema.optional(),
    type: stringNullableSchema.optional(),
    realized_pnl_usd: numericNullableSchema.optional(),
    unrealized_pnl_usd: numericNullableSchema.optional(),
    token_balance: numericNullableSchema.optional(),
    average_buy_price_usd: numericNullableSchema.optional(),
    average_sell_price_usd: numericNullableSchema.optional(),
    total_buy_count: numericDefaultZeroSchema.optional(),
    total_sell_count: numericDefaultZeroSchema.optional(),
    total_buy_token_amount: numericDefaultZeroSchema.optional(),
    total_sell_token_amount: numericDefaultZeroSchema.optional(),
    total_buy_usd: numericDefaultZeroSchema.optional(),
    total_sell_usd: numericDefaultZeroSchema.optional(),
    explorer_url: stringNullableSchema.optional(),
  })
  .passthrough();

const topTradersResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        traders: z.array(rawTraderItemSchema).optional(),
        top_traders: z.array(rawTraderItemSchema).optional(),
      })
      .passthrough(),
  }),
});

// 3. Holders chart schema
const holdersChartPointSchema = z.tuple([
  z.union([z.string(), z.number()]),
  numericDefaultZeroSchema,
]);

const holdersChartResponseSchema = z.object({
  data: z.object({
    id: z.string().optional(),
    type: z.string().optional(),
    attributes: z
      .object({
        token_holders_list: z.array(holdersChartPointSchema).default([]),
      })
      .passthrough(),
  }),
  meta: z
    .object({
      token: z
        .object({
          name: stringNullableSchema.optional(),
          symbol: stringNullableSchema.optional(),
          coingecko_coin_id: stringNullableSchema.optional(),
          address: stringNullableSchema.optional(),
        })
        .passthrough()
        .optional(),
    })
    .passthrough()
    .optional(),
});

// 4. Token info schema
const tokenInfoResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        address: z.string(),
        name: stringNullableSchema.optional(),
        symbol: stringNullableSchema.optional(),
        decimals: numericNullableSchema.optional(),
        image_url: stringNullableSchema.optional(),
        banner_image_url: stringNullableSchema.optional(),
        coingecko_coin_id: stringNullableSchema.optional(),
        websites: z.array(z.string()).nullable().optional(),
        discord_url: stringNullableSchema.optional(),
        telegram_handle: stringNullableSchema.optional(),
        twitter_handle: stringNullableSchema.optional(),
        description: stringNullableSchema.optional(),
        gt_score: numericNullableSchema.optional(),
        gt_score_details: z
          .object({
            pool: numericNullableSchema.optional(),
            transaction: numericNullableSchema.optional(),
            creation: numericNullableSchema.optional(),
            info: numericNullableSchema.optional(),
            holders: numericNullableSchema.optional(),
          })
          .passthrough()
          .nullable()
          .optional(),
        gt_verified: z.boolean().nullable().optional(),
        categories: z.array(z.string()).nullable().optional(),
        gt_category_ids: z.array(z.string()).nullable().optional(),
        holders: z
          .object({
            count: numericNullableSchema.optional(),
            distribution_percentage: z
              .object({
                top_10: numericNullableSchema.optional(),
                "11_20": numericNullableSchema.optional(),
                "21_40": numericNullableSchema.optional(),
                rest: numericNullableSchema.optional(),
              })
              .passthrough()
              .nullable()
              .optional(),
            last_updated: stringNullableSchema.optional(),
          })
          .passthrough()
          .nullable()
          .optional(),
        mint_authority: stringNullableSchema.optional(),
        freeze_authority: stringNullableSchema.optional(),
        developer_holding_percentage: developerHoldingPercentageSchema.optional(),
      })
      .passthrough(),
  }),
});

// 5. Token overview + included top pools schema
const includedPoolItemSchema = z
  .object({
    id: z.string(),
    type: z.string(),
    attributes: z
      .object({
        address: stringNullableSchema.optional(),
        name: stringNullableSchema.optional(),
        pool_created_at: stringNullableSchema.optional(),
        base_token_price_usd: numericNullableSchema.optional(),
        quote_token_price_usd: numericNullableSchema.optional(),
        fdv_usd: numericNullableSchema.optional(),
        market_cap_usd: numericNullableSchema.optional(),
        reserve_in_usd: numericNullableSchema.optional(),
        total_reserve_in_usd: numericNullableSchema.optional(),
        volume_usd: timeframeMetricsSchema,
        price_change_percentage: timeframeMetricsSchema,
      })
      .passthrough(),
    relationships: z
      .object({
        base_token: relationshipIdSchema,
        quote_token: relationshipIdSchema,
        dex: relationshipIdSchema,
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const tokenOverviewResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        address: z.string(),
        name: stringNullableSchema.optional(),
        symbol: stringNullableSchema.optional(),
        decimals: numericNullableSchema.optional(),
        image_url: stringNullableSchema.optional(),
        coingecko_coin_id: stringNullableSchema.optional(),
        total_supply: numericNullableSchema.optional(),
        normalized_total_supply: numericNullableSchema.optional(),
        price_usd: numericNullableSchema.optional(),
        fdv_usd: numericNullableSchema.optional(),
        market_cap_usd: numericNullableSchema.optional(),
        total_reserve_in_usd: numericNullableSchema.optional(),
        volume_usd: timeframeMetricsSchema,
      })
      .passthrough(),
    relationships: z
      .object({
        top_pools: z
          .object({
            data: z
              .array(
                z.object({
                  id: z.string(),
                  type: z.string().optional(),
                })
              )
              .default([]),
          })
          .optional(),
      })
      .passthrough()
      .optional(),
  }),
  included: z.array(z.record(z.string(), z.unknown())).optional(),
});

// 6. Pool detail schema
const poolDetailResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        address: stringNullableSchema.optional(),
        name: stringNullableSchema.optional(),
        pool_created_at: stringNullableSchema.optional(),
        base_token_price_usd: numericNullableSchema.optional(),
        quote_token_price_usd: numericNullableSchema.optional(),
        base_token_balance: numericNullableSchema.optional(),
        quote_token_balance: numericNullableSchema.optional(),
        base_token_liquidity_usd: numericNullableSchema.optional(),
        quote_token_liquidity_usd: numericNullableSchema.optional(),
        composition: z
          .object({
            base_token_balance: numericNullableSchema.optional(),
            quote_token_balance: numericNullableSchema.optional(),
            base_token_liquidity_usd: numericNullableSchema.optional(),
            quote_token_liquidity_usd: numericNullableSchema.optional(),
            base_token_reserve_in_usd: numericNullableSchema.optional(),
            quote_token_reserve_in_usd: numericNullableSchema.optional(),
          })
          .passthrough()
          .nullable()
          .optional(),
        reserve_in_usd: numericNullableSchema.optional(),
        total_reserve_in_usd: numericNullableSchema.optional(),
        fdv_usd: numericNullableSchema.optional(),
        market_cap_usd: numericNullableSchema.optional(),
        locked_liquidity_percentage: numericNullableSchema.optional(),
        volume_usd: timeframeMetricsSchema,
        buy_volume_usd: timeframeMetricsSchema,
        sell_volume_usd: timeframeMetricsSchema,
        net_buy_volume_usd: timeframeMetricsSchema,
        price_change_percentage: timeframeMetricsSchema,
        transactions: transactionsBreakdownSchema,
      })
      .passthrough(),
    relationships: z
      .object({
        base_token: relationshipIdSchema,
        quote_token: relationshipIdSchema,
        dex: relationshipIdSchema,
      })
      .passthrough()
      .optional(),
  }),
});

// 7. Wallet PnL schema
const walletPnlResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        wallet_address: stringNullableSchema.optional(),
        total_realized_pnl_usd: numericNullableSchema.optional(),
        total_unrealized_pnl_usd: numericNullableSchema.optional(),
        total_tokens: numericDefaultZeroSchema.optional(),
        networks: z
          .array(
            z
              .object({
                network: z.string(),
                realized_pnl_usd: numericNullableSchema.optional(),
                unrealized_pnl_usd: numericNullableSchema.optional(),
                tokens: numericNullableSchema.optional(),
              })
              .passthrough()
          )
          .default([]),
        token_stats: z
          .array(
            z
              .object({
                network: z.string().default("solana"),
                address: z.string(),
                name: stringNullableSchema.optional(),
                symbol: stringNullableSchema.optional(),
                decimals: numericNullableSchema.optional(),
                realized_pnl_usd: numericNullableSchema.optional(),
                unrealized_pnl_usd: numericNullableSchema.optional(),
                average_buy_price_usd: numericNullableSchema.optional(),
                average_sell_price_usd: numericNullableSchema.optional(),
                total_buy_count: numericDefaultZeroSchema.optional(),
                total_sell_count: numericDefaultZeroSchema.optional(),
                total_buy_token_amount: numericDefaultZeroSchema.optional(),
                total_sell_token_amount: numericDefaultZeroSchema.optional(),
                total_buy_usd: numericDefaultZeroSchema.optional(),
                total_sell_usd: numericDefaultZeroSchema.optional(),
              })
              .passthrough()
          )
          .default([]),
      })
      .passthrough(),
  }),
});

// 8. Megafilter pools schema
const megafilterPoolItemSchema = z
  .object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        address: stringNullableSchema.optional(),
        name: stringNullableSchema.optional(),
        pool_created_at: stringNullableSchema.optional(),
        base_token_price_usd: numericNullableSchema.optional(),
        quote_token_price_usd: numericNullableSchema.optional(),
        fdv_usd: numericNullableSchema.optional(),
        market_cap_usd: numericNullableSchema.optional(),
        reserve_in_usd: numericNullableSchema.optional(),
        total_reserve_in_usd: numericNullableSchema.optional(),
        locked_liquidity_percentage: numericNullableSchema.optional(),
        volume_usd: timeframeMetricsSchema,
        price_change_percentage: timeframeMetricsSchema,
        last_trade_timestamp: numericNullableSchema.optional(),
        gt_score: numericNullableSchema.optional(),
      })
      .passthrough(),
    relationships: z
      .object({
        base_token: relationshipIdSchema,
        quote_token: relationshipIdSchema,
        dex: relationshipIdSchema,
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const includedTokenItemSchema = z
  .object({
    id: z.string(),
    type: z.literal("token"),
    attributes: z
      .object({
        address: stringNullableSchema.optional(),
        name: stringNullableSchema.optional(),
        symbol: stringNullableSchema.optional(),
        decimals: numericNullableSchema.optional(),
        image_url: stringNullableSchema.optional(),
        coingecko_coin_id: stringNullableSchema.optional(),
        gt_score: numericNullableSchema.optional(),
      })
      .passthrough(),
  })
  .passthrough();

const includedDexItemSchema = z
  .object({
    id: z.string(),
    type: z.literal("dex"),
    attributes: z
      .object({
        name: stringNullableSchema.optional(),
      })
      .passthrough(),
  })
  .passthrough();

function indexIncludedResources(included: Array<Record<string, unknown>> | undefined): {
  tokensById: Map<string, IncludedTokenMetadata>;
  dexNamesById: Map<string, string>;
} {
  const tokensById = new Map<string, IncludedTokenMetadata>();
  const dexNamesById = new Map<string, string>();

  for (const item of included ?? []) {
    if (item.type === "token") {
      const parsed = includedTokenItemSchema.safeParse(item);
      if (parsed.success) {
        const t = parsed.data;
        const address = t.attributes.address ?? stripNetworkPrefix(t.id) ?? t.id;
        tokensById.set(t.id, {
          id: t.id,
          address,
          name: t.attributes.name ?? null,
          symbol: t.attributes.symbol ?? null,
          decimals: t.attributes.decimals ?? null,
          imageUrl: t.attributes.image_url ?? null,
          coingeckoCoinId: t.attributes.coingecko_coin_id ?? null,
          gtScore: t.attributes.gt_score ?? null,
        });
      }
    } else if (item.type === "dex") {
      const parsed = includedDexItemSchema.safeParse(item);
      if (parsed.success && parsed.data.attributes.name) {
        dexNamesById.set(parsed.data.id, parsed.data.attributes.name);
      }
    }
  }

  return { tokensById, dexNamesById };
}

const megafilterResponseSchema = z.object({
  data: z.array(megafilterPoolItemSchema).default([]),
  included: z.array(z.record(z.string(), z.unknown())).optional(),
});

// 9. Search pools schema
const searchPoolItemSchema = z
  .object({
    id: z.string(),
    type: z.string().optional(),
    attributes: z
      .object({
        address: stringNullableSchema.optional(),
        name: stringNullableSchema.optional(),
        pool_created_at: stringNullableSchema.optional(),
        base_token_price_usd: numericNullableSchema.optional(),
        quote_token_price_usd: numericNullableSchema.optional(),
        fdv_usd: numericNullableSchema.optional(),
        market_cap_usd: numericNullableSchema.optional(),
        reserve_in_usd: numericNullableSchema.optional(),
        total_reserve_in_usd: numericNullableSchema.optional(),
        h24_volume_usd: numericNullableSchema.optional(),
        volume_usd: timeframeMetricsSchema,
        price_change_percentage: timeframeMetricsSchema,
      })
      .passthrough(),
    relationships: z
      .object({
        base_token: relationshipIdSchema,
        quote_token: relationshipIdSchema,
        dex: relationshipIdSchema,
      })
      .passthrough()
      .optional(),
  })
  .passthrough();

const searchPoolsResponseSchema = z.object({
  data: z.array(searchPoolItemSchema).default([]),
  included: z.array(z.record(z.string(), z.unknown())).optional(),
});

// ---------------------------------------------------------------------------
// Core HTTP fetch with TTL caching, rate-limit handling & safe error mapping
// ---------------------------------------------------------------------------

function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const asSeconds = Number(headerValue);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) {
    return Math.ceil(asSeconds);
  }
  const asDate = Date.parse(headerValue);
  if (Number.isFinite(asDate)) {
    const diffSec = Math.ceil((asDate - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : 0;
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchCoinGeckoJson<TSchema extends z.ZodTypeAny>(params: {
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  ttlMs: number;
  schema: TSchema;
  bypassCache?: boolean;
}): Promise<z.infer<TSchema>> {
  const searchParams = new URLSearchParams();
  if (params.query) {
    for (const [k, v] of Object.entries(params.query)) {
      if (v !== undefined && v !== "") {
        searchParams.set(k, String(v));
      }
    }
  }

  const queryString = searchParams.toString();
  const relativeEndpoint = queryString ? `${params.path}?${queryString}` : params.path;
  const apiKey = getServerApiKey(relativeEndpoint);

  return cache.getOrFetch(
    relativeEndpoint,
    params.ttlMs,
    async () => {
      const url = `${COINGECKO_PRO_BASE_URL}${relativeEndpoint}`;
      const maxAttempts = 2;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let response: Response;
        try {
          response = await fetch(url, {
            method: "GET",
            headers: {
              Accept: "application/json",
              "x-cg-pro-api-key": apiKey,
            },
            cache: "no-store",
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          });
        } catch (err) {
          const isTimeout =
            err instanceof Error &&
            (err.name === "TimeoutError" || err.name === "AbortError");
          if (attempt < maxAttempts && !isTimeout) {
            await sleep(400);
            continue;
          }
          throw new CoinGeckoApiError({
            code: isTimeout ? "TIMEOUT" : "NETWORK_ERROR",
            status: isTimeout ? 504 : 502,
            endpoint: relativeEndpoint,
            message: `CoinGecko request failed (${isTimeout ? "timeout" : "network"}): ${
              err instanceof Error ? err.message : String(err)
            }`,
            userMessage: isTimeout
              ? "CoinGecko API timed out while fetching live onchain data. Please try again."
              : "Could not reach CoinGecko API. Check network connectivity and try again.",
          });
        }

        if (response.status === 429) {
          const retryAfterSeconds = parseRetryAfterSeconds(
            response.headers.get("retry-after")
          );
          const waitMs =
            retryAfterSeconds !== null
              ? retryAfterSeconds * 1000
              : 1_000 + Math.floor(Math.random() * 500);

          if (attempt < maxAttempts && waitMs <= MAX_RETRY_AFTER_WAIT_MS) {
            await sleep(waitMs);
            continue;
          }

          throw new CoinGeckoApiError({
            code: "RATE_LIMITED",
            status: 429,
            retryAfterSeconds,
            endpoint: relativeEndpoint,
            message: `CoinGecko Pro API rate limit exceeded on ${relativeEndpoint}`,
            userMessage: retryAfterSeconds
              ? `CoinGecko API rate limit reached. Please retry in ${retryAfterSeconds}s.`
              : "CoinGecko API rate limit reached. Please wait a moment and try again.",
          });
        }

        if (response.status === 401) {
          throw new CoinGeckoApiError({
            code: "UNAUTHORIZED",
            status: 401,
            endpoint: relativeEndpoint,
            message: "CoinGecko API rejected the configured x-cg-pro-api-key (401).",
            userMessage:
              "CoinGecko Pro API key is invalid or unauthorized. Verify COINGECKO_API_KEY in .env.local.",
          });
        }

        if (response.status === 403) {
          throw new CoinGeckoApiError({
            code: "FORBIDDEN",
            status: 403,
            endpoint: relativeEndpoint,
            message: `CoinGecko API plan does not permit access to ${relativeEndpoint} (403).`,
            userMessage:
              "Your CoinGecko API plan does not include access to this Onchain Analyst endpoint.",
          });
        }

        if (response.status === 404) {
          throw new CoinGeckoApiError({
            code: "NOT_FOUND",
            status: 404,
            endpoint: relativeEndpoint,
            message: `Resource not found on CoinGecko Onchain API: ${relativeEndpoint}`,
            userMessage:
              "This Solana token, pool, or wallet was not found in CoinGecko's onchain index.",
          });
        }

        if (response.status >= 500) {
          if (attempt < maxAttempts) {
            await sleep(500);
            continue;
          }
          throw new CoinGeckoApiError({
            code: "UPSTREAM_ERROR",
            status: response.status,
            endpoint: relativeEndpoint,
            message: `CoinGecko upstream error ${response.status} on ${relativeEndpoint}`,
            userMessage: `CoinGecko API is temporarily unavailable (HTTP ${response.status}). Please retry shortly.`,
          });
        }

        if (!response.ok) {
          throw new CoinGeckoApiError({
            code: "UPSTREAM_ERROR",
            status: response.status,
            endpoint: relativeEndpoint,
            message: `CoinGecko API returned HTTP ${response.status} on ${relativeEndpoint}`,
            userMessage: `Unexpected response from CoinGecko API (HTTP ${response.status}).`,
          });
        }

        let rawJson: unknown;
        try {
          rawJson = await response.json();
        } catch {
          throw new CoinGeckoApiError({
            code: "INVALID_RESPONSE",
            status: 502,
            endpoint: relativeEndpoint,
            message: `CoinGecko returned non-JSON payload for ${relativeEndpoint}`,
            userMessage: "CoinGecko API returned a malformed response.",
          });
        }

        const parsed = params.schema.safeParse(rawJson);
        if (!parsed.success) {
          throw new CoinGeckoApiError({
            code: "INVALID_RESPONSE",
            status: 502,
            endpoint: relativeEndpoint,
            message: `CoinGecko schema mismatch on ${relativeEndpoint}: ${parsed.error.issues
              .slice(0, 3)
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ")}`,
            userMessage:
              "Live data from CoinGecko did not match the expected onchain schema.",
          });
        }

        return parsed.data;
      }

      throw new CoinGeckoApiError({
        code: "UPSTREAM_ERROR",
        status: 502,
        endpoint: relativeEndpoint,
        message: `CoinGecko request exhausted retries on ${relativeEndpoint}`,
        userMessage: "Could not complete request to CoinGecko API.",
      });
    },
    params.bypassCache ?? false
  );
}

// ---------------------------------------------------------------------------
// Verified CoinGecko Pro / Analyst Onchain Solana Endpoints
// ---------------------------------------------------------------------------

/**
 * 1. GET /onchain/networks/solana/tokens/{addr}/top_holders?holders=40&include_pnl_details=true
 */
export async function getTokenTopHolders(
  tokenAddress: string,
  options?: {
    holders?: number;
    includePnlDetails?: boolean;
    bypassCache?: boolean;
  }
): Promise<TokenTopHoldersResult> {
  const pathPrefix = "/onchain/networks/solana/tokens";
  const addr = assertSolanaAddress(tokenAddress, "token address", `${pathPrefix}/{addr}/top_holders`);
  const holdersCount = Math.min(Math.max(Math.trunc(options?.holders ?? 40), 1), 50);
  const includePnlDetails = options?.includePnlDetails ?? true;

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}/top_holders`,
    query: {
      holders: holdersCount,
      include_pnl_details: includePnlDetails,
    },
    ttlMs: CACHE_TTL_MS.TOP_HOLDERS,
    schema: topHoldersResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const holders: TokenHolderRecord[] = raw.data.attributes.holders.map((h, idx) => ({
    rank: h.rank && h.rank > 0 ? h.rank : idx + 1,
    address: h.address,
    label: h.label ?? null,
    amount: h.amount ?? 0,
    percentage: h.percentage ?? 0,
    valueUsd: h.value ?? 0,
    averageBuyPriceUsd: h.average_buy_price_usd ?? null,
    totalBuyCount: h.total_buy_count ?? null,
    totalSellCount: h.total_sell_count ?? null,
    unrealizedPnlUsd: h.unrealized_pnl_usd ?? null,
    unrealizedPnlPercentage: h.unrealized_pnl_percentage ?? null,
    realizedPnlUsd: h.realized_pnl_usd ?? null,
    realizedPnlPercentage: h.realized_pnl_percentage ?? null,
    explorerUrl: h.explorer_url ?? null,
  }));

  return {
    tokenId: raw.data.id,
    lastUpdatedAt: raw.data.attributes.last_updated_at ?? null,
    holders,
  };
}

/**
 * 2. GET /onchain/networks/solana/tokens/{addr}/top_traders?traders=50&include_address_label=true
 */
export async function getTokenTopTraders(
  tokenAddress: string,
  options?: {
    traders?: number;
    includeAddressLabel?: boolean;
    bypassCache?: boolean;
  }
): Promise<TokenTopTradersResult> {
  const pathPrefix = "/onchain/networks/solana/tokens";
  const addr = assertSolanaAddress(tokenAddress, "token address", `${pathPrefix}/{addr}/top_traders`);
  const tradersCount = Math.min(Math.max(Math.trunc(options?.traders ?? 50), 1), 50);
  const includeAddressLabel = options?.includeAddressLabel ?? true;

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}/top_traders`,
    query: {
      traders: tradersCount,
      include_address_label: includeAddressLabel,
    },
    ttlMs: CACHE_TTL_MS.TOP_TRADERS,
    schema: topTradersResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const rawList = raw.data.attributes.traders ?? raw.data.attributes.top_traders ?? [];
  const traders: TokenTraderRecord[] = rawList.map((t) => ({
    address: t.address,
    name: t.name ?? null,
    label: t.label ?? null,
    type: t.type ?? null,
    realizedPnlUsd: t.realized_pnl_usd ?? null,
    unrealizedPnlUsd: t.unrealized_pnl_usd ?? null,
    tokenBalance: t.token_balance ?? null,
    averageBuyPriceUsd: t.average_buy_price_usd ?? null,
    averageSellPriceUsd: t.average_sell_price_usd ?? null,
    totalBuyCount: t.total_buy_count ?? 0,
    totalSellCount: t.total_sell_count ?? 0,
    totalBuyTokenAmount: t.total_buy_token_amount ?? 0,
    totalSellTokenAmount: t.total_sell_token_amount ?? 0,
    totalBuyUsd: t.total_buy_usd ?? 0,
    totalSellUsd: t.total_sell_usd ?? 0,
    explorerUrl: t.explorer_url ?? null,
  }));

  return {
    tokenId: raw.data.id,
    traders,
  };
}

/**
 * 3. GET /onchain/networks/solana/tokens/{addr}/holders_chart?days=30
 */
export async function getTokenHoldersChart(
  tokenAddress: string,
  options?: {
    days?: "7" | "30" | "max" | 7 | 30;
    bypassCache?: boolean;
  }
): Promise<TokenHoldersChartResult> {
  const pathPrefix = "/onchain/networks/solana/tokens";
  const addr = assertSolanaAddress(tokenAddress, "token address", `${pathPrefix}/{addr}/holders_chart`);
  const days = options?.days ?? 30;

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}/holders_chart`,
    query: { days: String(days) },
    ttlMs: CACHE_TTL_MS.HOLDERS_CHART,
    schema: holdersChartResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const points: HolderChartPoint[] = raw.data.attributes.token_holders_list
    .map(([ts, count]) => {
      const timestampMs =
        typeof ts === "number"
          ? ts > 1e12
            ? ts
            : ts * 1000
          : Date.parse(ts);
      if (!Number.isFinite(timestampMs)) return null;
      return {
        timestamp: new Date(timestampMs).toISOString(),
        timestampMs,
        holders: Math.max(0, Math.round(count)),
      };
    })
    .filter((p): p is HolderChartPoint => p !== null)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const metaToken = raw.meta?.token
    ? {
        name: raw.meta.token.name ?? null,
        symbol: raw.meta.token.symbol ?? null,
        coingeckoCoinId: raw.meta.token.coingecko_coin_id ?? null,
        address: raw.meta.token.address ?? null,
      }
    : null;

  return { points, metaToken };
}

/**
 * Normalizes a raw CoinGecko `/onchain/networks/solana/tokens/{addr}/info` payload.
 * Exported for deterministic schema & field-parsing tests.
 */
export function parseTokenInfoResponse(rawPayload: unknown): TokenInfoResult {
  const raw = tokenInfoResponseSchema.parse(rawPayload);
  const a = raw.data.attributes;
  return {
    address: a.address,
    name: a.name ?? null,
    symbol: a.symbol ?? null,
    decimals: a.decimals ?? null,
    imageUrl: a.image_url ?? null,
    bannerImageUrl: a.banner_image_url ?? null,
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    websites: a.websites ?? [],
    discordUrl: a.discord_url ?? null,
    telegramHandle: a.telegram_handle ?? null,
    twitterHandle: a.twitter_handle ?? null,
    description: a.description ?? null,
    gtScore: a.gt_score ?? null,
    gtScoreDetails: a.gt_score_details
      ? {
          pool: a.gt_score_details.pool ?? null,
          transaction: a.gt_score_details.transaction ?? null,
          creation: a.gt_score_details.creation ?? null,
          info: a.gt_score_details.info ?? null,
          holders: a.gt_score_details.holders ?? null,
        }
      : null,
    gtVerified: a.gt_verified ?? null,
    categories: a.categories ?? [],
    gtCategoryIds: a.gt_category_ids ?? [],
    holders: a.holders
      ? {
          count: a.holders.count ?? null,
          distributionPercentage: a.holders.distribution_percentage
            ? {
                top10: a.holders.distribution_percentage.top_10 ?? null,
                rank11To20: a.holders.distribution_percentage["11_20"] ?? null,
                rank21To40: a.holders.distribution_percentage["21_40"] ?? null,
                rest: a.holders.distribution_percentage.rest ?? null,
              }
            : null,
          lastUpdated: a.holders.last_updated ?? null,
        }
      : null,
    mintAuthority: a.mint_authority ?? null,
    freezeAuthority: a.freeze_authority ?? null,
    developerHoldingPercentage: a.developer_holding_percentage ?? null,
  };
}

/**
 * 4. GET /onchain/networks/solana/tokens/{addr}/info
 */
export async function getTokenInfo(
  tokenAddress: string,
  options?: { bypassCache?: boolean }
): Promise<TokenInfoResult> {
  const pathPrefix = "/onchain/networks/solana/tokens";
  const addr = assertSolanaAddress(tokenAddress, "token address", `${pathPrefix}/{addr}/info`);

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}/info`,
    ttlMs: CACHE_TTL_MS.TOKEN_INFO,
    schema: tokenInfoResponseSchema,
    bypassCache: options?.bypassCache,
  });

  return parseTokenInfoResponse(raw);
}

/**
 * 5. GET /onchain/networks/solana/tokens/{addr}?include=top_pools
 */
export async function getTokenOverview(
  tokenAddress: string,
  options?: { bypassCache?: boolean }
): Promise<TokenOverviewResult> {
  const pathPrefix = "/onchain/networks/solana/tokens";
  const addr = assertSolanaAddress(tokenAddress, "token address", `${pathPrefix}/{addr}`);

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}`,
    query: { include: "top_pools" },
    ttlMs: CACHE_TTL_MS.TOKEN_OVERVIEW,
    schema: tokenOverviewResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const a = raw.data.attributes;
  const topPoolIds = (raw.data.relationships?.top_pools?.data ?? []).map((p) => p.id);

  const topPools: IncludedPoolSummary[] = [];
  for (const item of raw.included ?? []) {
    if (item.type !== "pool") continue;
    const parsedPool = includedPoolItemSchema.safeParse(item);
    if (!parsedPool.success) continue;
    const p = parsedPool.data;
    const pa = p.attributes;
    const poolAddress = pa.address ?? stripNetworkPrefix(p.id) ?? p.id;
    topPools.push({
      id: p.id,
      poolAddress,
      name: pa.name ?? null,
      dexId: p.relationships?.dex?.data?.id ?? null,
      baseTokenAddress: stripNetworkPrefix(p.relationships?.base_token?.data?.id),
      quoteTokenAddress: stripNetworkPrefix(p.relationships?.quote_token?.data?.id),
      poolCreatedAt: pa.pool_created_at ?? null,
      baseTokenPriceUsd: pa.base_token_price_usd ?? null,
      quoteTokenPriceUsd: pa.quote_token_price_usd ?? null,
      fdvUsd: pa.fdv_usd ?? null,
      marketCapUsd: pa.market_cap_usd ?? null,
      reserveInUsd: pa.reserve_in_usd ?? pa.total_reserve_in_usd ?? null,
      volume24hUsd: pa.volume_usd.h24 ?? null,
      priceChangePercentage24h: pa.price_change_percentage.h24 ?? null,
    });
  }

  return {
    address: a.address,
    name: a.name ?? null,
    symbol: a.symbol ?? null,
    decimals: a.decimals ?? null,
    imageUrl: a.image_url ?? null,
    coingeckoCoinId: a.coingecko_coin_id ?? null,
    totalSupply: a.total_supply ?? null,
    normalizedTotalSupply: a.normalized_total_supply ?? null,
    priceUsd: a.price_usd ?? null,
    fdvUsd: a.fdv_usd ?? null,
    marketCapUsd: a.market_cap_usd ?? null,
    totalReserveInUsd: a.total_reserve_in_usd ?? null,
    volume24hUsd: a.volume_usd.h24 ?? null,
    topPoolIds,
    topPools,
  };
}

/**
 * 6. GET /onchain/networks/solana/pools/{pool}?include_volume_breakdown=true&include_composition=true
 */
export async function getPoolDetail(
  poolAddress: string,
  options?: { bypassCache?: boolean }
): Promise<PoolDetailResult> {
  const pathPrefix = "/onchain/networks/solana/pools";
  const addr = assertSolanaAddress(poolAddress, "pool address", `${pathPrefix}/{pool}`);

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}`,
    query: {
      include_volume_breakdown: true,
      include_composition: true,
    },
    ttlMs: CACHE_TTL_MS.POOL_DETAIL,
    schema: poolDetailResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const a = raw.data.attributes;
  const rel = raw.data.relationships;

  const baseTokenBalance =
    a.base_token_balance ?? a.composition?.base_token_balance ?? null;
  const quoteTokenBalance =
    a.quote_token_balance ?? a.composition?.quote_token_balance ?? null;
  const baseTokenPriceUsd = a.base_token_price_usd ?? null;
  const quoteTokenPriceUsd = a.quote_token_price_usd ?? null;

  const derivedBaseLiquidityUsd =
    baseTokenBalance !== null && baseTokenPriceUsd !== null
      ? baseTokenBalance * baseTokenPriceUsd
      : null;
  const derivedQuoteLiquidityUsd =
    quoteTokenBalance !== null && quoteTokenPriceUsd !== null
      ? quoteTokenBalance * quoteTokenPriceUsd
      : null;

  const baseTokenLiquidityUsd =
    a.base_token_liquidity_usd ??
    a.composition?.base_token_liquidity_usd ??
    a.composition?.base_token_reserve_in_usd ??
    derivedBaseLiquidityUsd;
  const quoteTokenLiquidityUsd =
    a.quote_token_liquidity_usd ??
    a.composition?.quote_token_liquidity_usd ??
    a.composition?.quote_token_reserve_in_usd ??
    derivedQuoteLiquidityUsd;

  return {
    id: raw.data.id,
    address: a.address ?? stripNetworkPrefix(raw.data.id) ?? addr,
    name: a.name ?? null,
    dexId: rel?.dex?.data?.id ?? null,
    baseTokenAddress: stripNetworkPrefix(rel?.base_token?.data?.id),
    quoteTokenAddress: stripNetworkPrefix(rel?.quote_token?.data?.id),
    poolCreatedAt: a.pool_created_at ?? null,
    baseTokenPriceUsd,
    quoteTokenPriceUsd,
    baseTokenBalance,
    quoteTokenBalance,
    baseTokenLiquidityUsd,
    quoteTokenLiquidityUsd,
    reserveInUsd: a.reserve_in_usd ?? a.total_reserve_in_usd ?? null,
    fdvUsd: a.fdv_usd ?? null,
    marketCapUsd: a.market_cap_usd ?? null,
    lockedLiquidityPercentage: a.locked_liquidity_percentage ?? null,
    volumeUsd: a.volume_usd,
    buyVolumeUsd: a.buy_volume_usd,
    sellVolumeUsd: a.sell_volume_usd,
    netBuyVolumeUsd: a.net_buy_volume_usd,
    priceChangePercentage: a.price_change_percentage,
    transactions: a.transactions,
  };
}

/**
 * 7. GET /onchain/wallets/{addr}/pnl?networks=solana (supports optional pagination via &page=N)
 */
export async function getWalletPnl(
  walletAddress: string,
  options?: {
    networks?: string;
    page?: number;
    bypassCache?: boolean;
  }
): Promise<WalletPnlResult> {
  const pathPrefix = "/onchain/wallets";
  const addr = assertSolanaAddress(walletAddress, "wallet address", `${pathPrefix}/{addr}/pnl`);
  const page =
    options?.page !== undefined && Number.isFinite(options.page) && options.page > 1
      ? Math.trunc(options.page)
      : undefined;

  const raw = await fetchCoinGeckoJson({
    path: `${pathPrefix}/${encodeURIComponent(addr)}/pnl`,
    query: {
      networks: options?.networks ?? "solana",
      page,
    },
    ttlMs: CACHE_TTL_MS.WALLET_PNL,
    schema: walletPnlResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const a = raw.data.attributes;
  return {
    walletAddress: a.wallet_address ?? addr,
    totalRealizedPnlUsd: a.total_realized_pnl_usd ?? null,
    totalUnrealizedPnlUsd: a.total_unrealized_pnl_usd ?? null,
    totalTokens: a.total_tokens ?? a.token_stats.length,
    networks: a.networks.map((n) => ({
      network: n.network,
      realizedPnlUsd: n.realized_pnl_usd ?? null,
      unrealizedPnlUsd: n.unrealized_pnl_usd ?? null,
      tokens: n.tokens ?? null,
    })),
    tokenStats: a.token_stats.map((t) => ({
      network: t.network,
      address: t.address,
      name: t.name ?? null,
      symbol: t.symbol ?? null,
      decimals: t.decimals ?? null,
      realizedPnlUsd: t.realized_pnl_usd ?? null,
      unrealizedPnlUsd: t.unrealized_pnl_usd ?? null,
      averageBuyPriceUsd: t.average_buy_price_usd ?? null,
      averageSellPriceUsd: t.average_sell_price_usd ?? null,
      totalBuyCount: t.total_buy_count ?? 0,
      totalSellCount: t.total_sell_count ?? 0,
      totalBuyTokenAmount: t.total_buy_token_amount ?? 0,
      totalSellTokenAmount: t.total_sell_token_amount ?? 0,
      totalBuyUsd: t.total_buy_usd ?? 0,
      totalSellUsd: t.total_sell_usd ?? 0,
    })),
  };
}

/**
 * 8. GET /onchain/pools/megafilter?networks=solana&checks=good_gt_score
 */
export async function getMegafilterPools(options?: {
  networks?: string;
  checks?: string;
  include?: string;
  sort?: string;
  page?: number;
  minReserveUsd?: number;
  minH24VolumeUsd?: number;
  bypassCache?: boolean;
}): Promise<MegafilterPoolsResult> {
  const raw = await fetchCoinGeckoJson({
    path: "/onchain/pools/megafilter",
    query: {
      networks: options?.networks ?? "solana",
      checks: options?.checks ?? "good_gt_score",
      include: options?.include ?? "base_token,dex",
      sort: options?.sort,
      page: options?.page,
      reserve_in_usd_min: options?.minReserveUsd,
      h24_volume_usd_min: options?.minH24VolumeUsd,
    },
    ttlMs: CACHE_TTL_MS.MEGAFILTER,
    schema: megafilterResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const { tokensById, dexNamesById } = indexIncludedResources(raw.included);

  const pools: MegafilterPoolRecord[] = raw.data.map((item) => {
    const a = item.attributes;
    const rel = item.relationships;
    const baseTokenId = rel?.base_token?.data?.id ?? null;
    const dexId = rel?.dex?.data?.id ?? null;
    return {
      id: item.id,
      poolAddress: a.address ?? stripNetworkPrefix(item.id) ?? item.id,
      name: a.name ?? null,
      dexId,
      dexName: dexId ? dexNamesById.get(dexId) ?? null : null,
      baseTokenAddress: stripNetworkPrefix(baseTokenId),
      quoteTokenAddress: stripNetworkPrefix(rel?.quote_token?.data?.id),
      baseToken: baseTokenId ? tokensById.get(baseTokenId) ?? null : null,
      poolCreatedAt: a.pool_created_at ?? null,
      baseTokenPriceUsd: a.base_token_price_usd ?? null,
      quoteTokenPriceUsd: a.quote_token_price_usd ?? null,
      fdvUsd: a.fdv_usd ?? null,
      marketCapUsd: a.market_cap_usd ?? null,
      reserveInUsd: a.reserve_in_usd ?? a.total_reserve_in_usd ?? null,
      lockedLiquidityPercentage: a.locked_liquidity_percentage ?? null,
      volumeUsd: a.volume_usd,
      priceChangePercentage: a.price_change_percentage,
      lastTradeTimestamp: a.last_trade_timestamp ?? null,
      gtScore: a.gt_score ?? null,
    };
  });

  return { pools };
}

/**
 * 9. GET /onchain/search/pools?query={q}&network=solana&include=base_token,dex
 */
export async function searchSolanaPools(
  query: string,
  options?: {
    page?: number;
    bypassCache?: boolean;
  }
): Promise<PoolSearchResult> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { query: "", pools: [] };
  }

  const raw = await fetchCoinGeckoJson({
    path: "/onchain/search/pools",
    query: {
      query: trimmed,
      network: "solana",
      include: "base_token,dex",
      page: options?.page,
    },
    ttlMs: CACHE_TTL_MS.SEARCH_POOLS,
    schema: searchPoolsResponseSchema,
    bypassCache: options?.bypassCache,
  });

  const { tokensById, dexNamesById } = indexIncludedResources(raw.included);

  const pools: PoolSearchRecord[] = raw.data.map((item) => {
    const a = item.attributes;
    const rel = item.relationships;
    const baseTokenId = rel?.base_token?.data?.id ?? null;
    const dexId = rel?.dex?.data?.id ?? null;
    return {
      id: item.id,
      poolAddress: a.address ?? stripNetworkPrefix(item.id) ?? item.id,
      name: a.name ?? null,
      dexId,
      dexName: dexId ? dexNamesById.get(dexId) ?? null : null,
      baseTokenAddress: stripNetworkPrefix(baseTokenId),
      quoteTokenAddress: stripNetworkPrefix(rel?.quote_token?.data?.id),
      baseToken: baseTokenId ? tokensById.get(baseTokenId) ?? null : null,
      poolCreatedAt: a.pool_created_at ?? null,
      baseTokenPriceUsd: a.base_token_price_usd ?? null,
      quoteTokenPriceUsd: a.quote_token_price_usd ?? null,
      fdvUsd: a.fdv_usd ?? null,
      marketCapUsd: a.market_cap_usd ?? null,
      reserveInUsd: a.reserve_in_usd ?? a.total_reserve_in_usd ?? null,
      volume24hUsd: a.volume_usd.h24 ?? a.h24_volume_usd ?? null,
      priceChangePercentage24h: a.price_change_percentage.h24 ?? null,
    };
  });

  return { query: trimmed, pools };
}

export function isCoinGeckoApiKeyConfigured(): boolean {
  return Boolean(process.env.COINGECKO_API_KEY?.trim());
}
