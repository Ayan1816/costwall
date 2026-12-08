import { z } from "zod";
import {
  Connection,
  PublicKey,
  SystemProgram,
  type AccountInfo,
} from "@solana/web3.js";
import {
  KNOWN_SOLANA_LP_AUTHORITIES,
  type OnchainAccountExclusion,
} from "./costwall-math";

export const DEFAULT_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";
export const DEFAULT_RPC_TIMEOUT_MS = 2_500;
export const MAX_ACCOUNTS_PER_RPC_BATCH = 100;

export const SYSTEM_PROGRAM_ID = SystemProgram.programId.toBase58();
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const SPL_TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export const KNOWN_DEX_AMM_PROGRAM_IDS = new Set<string>([
  // Raydium AMM V4
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8",
  // Raydium CPMM
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
  // Raydium CLMM
  "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK",
  // Orca Whirlpool
  "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc",
  // Meteora DLMM
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  // Meteora Dynamic AMM Pools
  "Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB",
  // Meteora DAMM v2
  "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
  // Pump.fun Bonding Curve
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P",
  // PumpSwap AMM
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA",
  // Phoenix DEX
  "PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY",
  // OpenBook V2
  "opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb",
  // Lifinity V2
  "2wT8Yq49kHgDzXuPxZSaeLaH1qbmGXtEyPy64bL7aD3c",
  // Jupiter Perps
  "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu",
]);

export type OnchainAccountKind =
  | "HUMAN_WALLET"
  | "HUMAN_WALLET_ATA"
  | "KNOWN_LP_POOL"
  | "DEX_POOL_ACCOUNT"
  | "LP_TOKEN_VAULT"
  | "PDA_TOKEN_VAULT"
  | "OFF_CURVE_PDA"
  | "PROGRAM_ACCOUNT"
  | "PROGRAM_OWNED_ACCOUNT"
  | "INVALID_ADDRESS";

export interface OnchainAccountClassification {
  address: string;
  isValid: boolean;
  isOnCurve: boolean | null;
  kind: OnchainAccountKind;
  ownerProgram: string | null;
  tokenAccountOwner: string | null;
  exclusion: OnchainAccountExclusion | null;
}

export interface OnchainHolderClassificationResult {
  accounts: Record<string, OnchainAccountClassification>;
  exclusions: Map<string, OnchainAccountExclusion>;
  rpcAttempted: boolean;
  rpcSucceeded: boolean;
  rpcError: string | null;
  checkedCount: number;
  offCurveCount: number;
  lpPoolCount: number;
  programVaultCount: number;
}

export interface ClassifyHolderAccountsOptions {
  /** Maximum time to wait for Solana RPC `getMultipleAccountsInfo` before falling back to offline PDA/pool rules. */
  timeoutMs?: number;
  /** Skip network RPC calls and classify using only PublicKey.isOnCurve + known pool/LP lists. */
  skipRpc?: boolean;
  /** Max addresses per batched RPC call (Solana limit is 100). */
  batchSize?: number;
  /** Optional dependency-injected account fetcher for deterministic unit testing. */
  fetchAccounts?: (
    pubkeys: PublicKey[]
  ) => Promise<Array<AccountInfo<Buffer | Uint8Array> | null>>;
}

const connectionCache = new Map<string, Connection>();

export function getSolanaRpcUrl(): string {
  const serverRpc = process.env.SOLANA_RPC_URL?.trim();
  if (serverRpc && serverRpc.length > 0) {
    return serverRpc;
  }
  const publicRpc = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
  if (publicRpc && publicRpc.length > 0) {
    return publicRpc;
  }
  return DEFAULT_SOLANA_RPC_URL;
}

/**
 * Strips query strings and auth credentials from a Solana RPC URL before
 * exposing it in client-facing provenance payloads so private server-only
 * SOLANA_RPC_URL API keys are never leaked.
 */
export function sanitizeSolanaRpcUrlForDisplay(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.origin;
  } catch {
    return DEFAULT_SOLANA_RPC_URL;
  }
}

export function getSolanaConnection(rpcUrl?: string): Connection {
  const url = rpcUrl?.trim() || getSolanaRpcUrl();
  let conn = connectionCache.get(url);
  if (!conn) {
    conn = new Connection(url, {
      commitment: "confirmed",
      disableRetryOnRateLimit: true,
    });
    connectionCache.set(url, conn);
  }
  return conn;
}

const BASE58_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export function parseSolanaPublicKey(address: string): PublicKey | null {
  const trimmed = address.trim();
  if (!BASE58_REGEX.test(trimmed)) return null;
  try {
    const pubkey = new PublicKey(trimmed);
    // Ensure round-trip canonical base58 representation matches exact input
    return pubkey.toBase58() === trimmed ? pubkey : null;
  } catch {
    return null;
  }
}

export function isValidSolanaPublicKey(address: string): boolean {
  return parseSolanaPublicKey(address) !== null;
}

/**
 * Shared canonical Solana base58 address validator used across API routes,
 * App Router pages (`/token/[address]`, `/embed/[address]`), and Proxy.
 */
export const solanaMintAddressSchema = z
  .string()
  .trim()
  .min(32, "Solana mint address must be at least 32 characters")
  .max(44, "Solana mint address must be at most 44 characters")
  .regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "Invalid Solana base58 mint address")
  .refine((val) => parseSolanaPublicKey(val) !== null, {
    message: "Invalid Solana base58 mint address",
  });

export function parseSolanaMintAddress(raw: string): string | null {
  const parsed = solanaMintAddressSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function isOnCurveSolanaAddress(address: string): boolean | null {
  const pubkey = parseSolanaPublicKey(address);
  if (!pubkey) return null;
  try {
    return PublicKey.isOnCurve(pubkey.toBytes());
  } catch {
    return null;
  }
}

export function solscanAccountUrl(address: string): string {
  return `https://solscan.io/account/${encodeURIComponent(address.trim())}`;
}

export function solscanTokenUrl(address: string): string {
  return `https://solscan.io/token/${encodeURIComponent(address.trim())}`;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Solana RPC timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function classifySingleRpcAccount(params: {
  address: string;
  isOnCurve: boolean;
  accountInfo: AccountInfo<Buffer | Uint8Array> | null;
  knownPoolSet: Set<string>;
}): OnchainAccountClassification {
  const { address, isOnCurve, accountInfo, knownPoolSet } = params;

  if (!accountInfo) {
    if (!isOnCurve) {
      return {
        address,
        isValid: true,
        isOnCurve: false,
        kind: "OFF_CURVE_PDA",
        ownerProgram: null,
        tokenAccountOwner: null,
        exclusion: {
          reason: "VAULT_OR_PROGRAM",
          matchedRule: "onchain:off_curve_pda",
        },
      };
    }
    return {
      address,
      isValid: true,
      isOnCurve: true,
      kind: "HUMAN_WALLET",
      ownerProgram: null,
      tokenAccountOwner: null,
      exclusion: null,
    };
  }

  const ownerProgram = accountInfo.owner.toBase58();

  if (accountInfo.executable) {
    return {
      address,
      isValid: true,
      isOnCurve,
      kind: "PROGRAM_ACCOUNT",
      ownerProgram,
      tokenAccountOwner: null,
      exclusion: {
        reason: "VAULT_OR_PROGRAM",
        matchedRule: "rpc:executable_program",
      },
    };
  }

  if (KNOWN_DEX_AMM_PROGRAM_IDS.has(ownerProgram)) {
    return {
      address,
      isValid: true,
      isOnCurve,
      kind: "DEX_POOL_ACCOUNT",
      ownerProgram,
      tokenAccountOwner: null,
      exclusion: {
        reason: "LP_POOL",
        matchedRule: `rpc:dex_program_owner:${ownerProgram}`,
      },
    };
  }

  // SPL Token / Token-2022 accounts store the 32-byte owner authority at offset 32..64
  if (
    ownerProgram === SPL_TOKEN_PROGRAM_ID ||
    ownerProgram === SPL_TOKEN_2022_PROGRAM_ID
  ) {
    const rawData = accountInfo.data;
    if (rawData && rawData.length >= 64) {
      try {
        const tokenOwnerPubkey = new PublicKey(rawData.subarray(32, 64));
        const tokenAccountOwner = tokenOwnerPubkey.toBase58();
        const ownerOnCurve = PublicKey.isOnCurve(tokenOwnerPubkey.toBytes());

        if (
          knownPoolSet.has(tokenAccountOwner) ||
          KNOWN_SOLANA_LP_AUTHORITIES.has(tokenAccountOwner)
        ) {
          return {
            address,
            isValid: true,
            isOnCurve,
            kind: "LP_TOKEN_VAULT",
            ownerProgram,
            tokenAccountOwner,
            exclusion: {
              reason: "LP_POOL",
              matchedRule: "rpc:spl_vault_lp_authority",
            },
          };
        }

        if (!ownerOnCurve) {
          return {
            address,
            isValid: true,
            isOnCurve,
            kind: "PDA_TOKEN_VAULT",
            ownerProgram,
            tokenAccountOwner,
            exclusion: {
              reason: "VAULT_OR_PROGRAM",
              matchedRule: "rpc:spl_vault_pda_owner",
            },
          };
        }

        // SPL Associated Token Account owned by an on-curve human wallet
        return {
          address,
          isValid: true,
          isOnCurve,
          kind: "HUMAN_WALLET_ATA",
          ownerProgram,
          tokenAccountOwner,
          exclusion: null,
        };
      } catch {
        // Fall through to non-wallet program classification if bytes cannot be parsed
      }
    }

    return {
      address,
      isValid: true,
      isOnCurve,
      kind: "PROGRAM_OWNED_ACCOUNT",
      ownerProgram,
      tokenAccountOwner: null,
      exclusion: {
        reason: "VAULT_OR_PROGRAM",
        matchedRule: "rpc:spl_non_wallet_account",
      },
    };
  }

  if (ownerProgram !== SYSTEM_PROGRAM_ID) {
    return {
      address,
      isValid: true,
      isOnCurve,
      kind: "PROGRAM_OWNED_ACCOUNT",
      ownerProgram,
      tokenAccountOwner: null,
      exclusion: {
        reason: "VAULT_OR_PROGRAM",
        matchedRule: `rpc:program_owner:${ownerProgram}`,
      },
    };
  }

  if (!isOnCurve) {
    return {
      address,
      isValid: true,
      isOnCurve: false,
      kind: "OFF_CURVE_PDA",
      ownerProgram,
      tokenAccountOwner: null,
      exclusion: {
        reason: "VAULT_OR_PROGRAM",
        matchedRule: "onchain:off_curve_pda",
      },
    };
  }

  return {
    address,
    isValid: true,
    isOnCurve: true,
    kind: "HUMAN_WALLET",
    ownerProgram,
    tokenAccountOwner: null,
    exclusion: null,
  };
}

/**
 * Classifies Solana holder addresses by combining:
 * 1. Known pool addresses & Solana AMM/LP authorities
 * 2. Ed25519 curve verification (`PublicKey.isOnCurve`) to detect off-curve PDAs
 * 3. Safe batched `getMultipleAccountsInfo` RPC inspection with a short timeout
 *    so slow or rate-limited public Solana RPC never blocks API responses.
 */
export async function classifyHolderAccountsOnchain(
  addresses: string[],
  knownPoolAddresses: string[] = [],
  options: ClassifyHolderAccountsOptions = {}
): Promise<OnchainHolderClassificationResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const skipRpc = options.skipRpc ?? false;
  const batchSize = Math.min(
    Math.max(Math.trunc(options.batchSize ?? MAX_ACCOUNTS_PER_RPC_BATCH), 1),
    MAX_ACCOUNTS_PER_RPC_BATCH
  );

  const knownPoolSet = new Set<string>();
  for (const addr of knownPoolAddresses) {
    const trimmed = addr?.trim();
    if (trimmed) knownPoolSet.add(trimmed);
  }

  const accounts: Record<string, OnchainAccountClassification> = {};
  const exclusions = new Map<string, OnchainAccountExclusion>();
  const pendingRpc: Array<{ address: string; pubkey: PublicKey; isOnCurve: boolean }> = [];

  const uniqueAddresses = Array.from(
    new Set(addresses.map((a) => a.trim()).filter((a) => a.length > 0))
  );

  for (const address of uniqueAddresses) {
    const pubkey = parseSolanaPublicKey(address);
    if (!pubkey) {
      const classification: OnchainAccountClassification = {
        address,
        isValid: false,
        isOnCurve: null,
        kind: "INVALID_ADDRESS",
        ownerProgram: null,
        tokenAccountOwner: null,
        exclusion: {
          reason: "VAULT_OR_PROGRAM",
          matchedRule: "onchain:invalid_solana_address",
        },
      };
      accounts[address] = classification;
      exclusions.set(address, classification.exclusion!);
      continue;
    }

    const isOnCurve = PublicKey.isOnCurve(pubkey.toBytes());

    if (knownPoolSet.has(address)) {
      const classification: OnchainAccountClassification = {
        address,
        isValid: true,
        isOnCurve,
        kind: "KNOWN_LP_POOL",
        ownerProgram: null,
        tokenAccountOwner: null,
        exclusion: {
          reason: "LP_POOL",
          matchedRule: "onchain:known_pool_address",
        },
      };
      accounts[address] = classification;
      exclusions.set(address, classification.exclusion!);
      continue;
    }

    if (KNOWN_SOLANA_LP_AUTHORITIES.has(address)) {
      const classification: OnchainAccountClassification = {
        address,
        isValid: true,
        isOnCurve,
        kind: "KNOWN_LP_POOL",
        ownerProgram: null,
        tokenAccountOwner: null,
        exclusion: {
          reason: "LP_POOL",
          matchedRule: "onchain:known_solana_lp_authority",
        },
      };
      accounts[address] = classification;
      exclusions.set(address, classification.exclusion!);
      continue;
    }

    pendingRpc.push({ address, pubkey, isOnCurve });
  }

  let rpcAttempted = false;
  let rpcSucceeded = false;
  let rpcError: string | null = null;
  let fetchedInfos: Array<AccountInfo<Buffer | Uint8Array> | null> | null = null;

  if (!skipRpc && pendingRpc.length > 0) {
    rpcAttempted = true;
    const fetcher =
      options.fetchAccounts ??
      ((pubkeys: PublicKey[]) =>
        getSolanaConnection().getMultipleAccountsInfo(pubkeys, "confirmed"));

    try {
      const allResults: Array<AccountInfo<Buffer | Uint8Array> | null> = [];
      const startedAt = Date.now();

      for (let i = 0; i < pendingRpc.length; i += batchSize) {
        const remainingMs = timeoutMs - (Date.now() - startedAt);
        if (remainingMs <= 0) {
          throw new Error(`Solana RPC timed out after ${timeoutMs}ms`);
        }
        const slice = pendingRpc.slice(i, i + batchSize);
        const batchInfos = await withTimeout(
          fetcher(slice.map((item) => item.pubkey)),
          remainingMs
        );
        if (batchInfos.length !== slice.length) {
          throw new Error("Solana RPC returned mismatched account count");
        }
        allResults.push(...batchInfos);
      }

      fetchedInfos = allResults;
      rpcSucceeded = true;
    } catch (err) {
      rpcError = err instanceof Error ? err.message : "Solana RPC lookup failed";
      fetchedInfos = null;
      rpcSucceeded = false;
    }
  }

  for (let i = 0; i < pendingRpc.length; i++) {
    const item = pendingRpc[i];
    const accountInfo = fetchedInfos ? fetchedInfos[i] : null;
    const classification = classifySingleRpcAccount({
      address: item.address,
      isOnCurve: item.isOnCurve,
      accountInfo,
      knownPoolSet,
    });
    accounts[item.address] = classification;
    if (classification.exclusion) {
      exclusions.set(item.address, classification.exclusion);
    }
  }

  let offCurveCount = 0;
  let lpPoolCount = 0;
  let programVaultCount = 0;

  for (const item of Object.values(accounts)) {
    if (item.isOnCurve === false) offCurveCount += 1;
    if (item.exclusion?.reason === "LP_POOL") lpPoolCount += 1;
    if (item.exclusion?.reason === "VAULT_OR_PROGRAM") programVaultCount += 1;
  }

  return {
    accounts,
    exclusions,
    rpcAttempted,
    rpcSucceeded,
    rpcError,
    checkedCount: uniqueAddresses.length,
    offCurveCount,
    lpPoolCount,
    programVaultCount,
  };
}

/**
 * Best-effort live SPL token balance lookup for a wallet + mint on Solana mainnet.
 * Never throws or blocks beyond `timeoutMs` — returns `null` if RPC is unavailable.
 */
export async function getWalletSplTokenBalance(
  walletAddress: string,
  mintAddress: string,
  timeoutMs = DEFAULT_RPC_TIMEOUT_MS
): Promise<number | null> {
  const walletPubkey = parseSolanaPublicKey(walletAddress);
  const mintPubkey = parseSolanaPublicKey(mintAddress);
  if (!walletPubkey || !mintPubkey) return null;

  try {
    const conn = getSolanaConnection();
    const res = await withTimeout(
      conn.getParsedTokenAccountsByOwner(walletPubkey, { mint: mintPubkey }, "confirmed"),
      timeoutMs
    );

    let totalUiAmount = 0;
    for (const { account } of res.value) {
      const parsed = account.data?.parsed as
        | { info?: { tokenAmount?: { uiAmount?: number | null; uiAmountString?: string } } }
        | undefined;
      const uiAmount = parsed?.info?.tokenAmount?.uiAmount;
      if (typeof uiAmount === "number" && Number.isFinite(uiAmount)) {
        totalUiAmount += uiAmount;
      } else if (parsed?.info?.tokenAmount?.uiAmountString) {
        const fallback = Number(parsed.info.tokenAmount.uiAmountString);
        if (Number.isFinite(fallback)) totalUiAmount += fallback;
      }
    }

    return totalUiAmount;
  } catch {
    return null;
  }
}
