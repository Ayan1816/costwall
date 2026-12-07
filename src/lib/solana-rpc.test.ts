import { describe, expect, it, vi } from "vitest";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  type AccountInfo,
} from "@solana/web3.js";
import {
  classifyHolderAccountsOnchain,
  DEFAULT_SOLANA_RPC_URL,
  getSolanaRpcUrl,
  isOnCurveSolanaAddress,
  isValidSolanaPublicKey,
  KNOWN_DEX_AMM_PROGRAM_IDS,
  parseSolanaPublicKey,
  sanitizeSolanaRpcUrlForDisplay,
  SPL_TOKEN_PROGRAM_ID,
} from "./solana-rpc";
import {
  analyzeCostWall,
  KNOWN_SOLANA_LP_AUTHORITIES,
} from "./costwall-math";
import type { TokenHolderRecord } from "./coingecko-types";

function makeSplTokenAccountData(mint: PublicKey, owner: PublicKey): Buffer {
  // Standard SPL Token Account layout: mint (0..32), owner (32..64), amount (64..72), total 165 bytes
  const buf = Buffer.alloc(165);
  Buffer.from(mint.toBytes()).copy(buf, 0);
  Buffer.from(owner.toBytes()).copy(buf, 32);
  return buf;
}

function makeAccountInfo(params: {
  owner: string | PublicKey;
  data?: Buffer;
  executable?: boolean;
}): AccountInfo<Buffer> {
  return {
    data: params.data ?? Buffer.alloc(0),
    executable: params.executable ?? false,
    lamports: 2_039_280,
    owner:
      typeof params.owner === "string"
        ? new PublicKey(params.owner)
        : params.owner,
    rentEpoch: 0,
  };
}

describe("Solana address validation & curve detection", () => {
  it("validates genuine on-curve Solana public keys and rejects malformed addresses", () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const usdcMint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

    expect(isValidSolanaPublicKey(wallet)).toBe(true);
    expect(isValidSolanaPublicKey(usdcMint)).toBe(true);
    expect(parseSolanaPublicKey(wallet)?.toBase58()).toBe(wallet);
    expect(isOnCurveSolanaAddress(wallet)).toBe(true);

    // Invalid inputs
    expect(isValidSolanaPublicKey("")).toBe(false);
    expect(isValidSolanaPublicKey("   ")).toBe(false);
    expect(isValidSolanaPublicKey("0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640")).toBe(false);
    expect(isValidSolanaPublicKey("0OIlInvalidBase58Chars1111111111111111111")).toBe(false);
    expect(isValidSolanaPublicKey("short")).toBe(false);
    expect(isOnCurveSolanaAddress("not-a-solana-address")).toBeNull();
  });

  it("accurately distinguishes off-curve PDAs from on-curve human wallets", () => {
    const programId = new PublicKey("675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8");
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("costwall_lp_vault")],
      programId
    );
    const wallet = Keypair.generate().publicKey;

    expect(isValidSolanaPublicKey(pda.toBase58())).toBe(true);
    expect(isOnCurveSolanaAddress(pda.toBase58())).toBe(false);
    expect(isOnCurveSolanaAddress(wallet.toBase58())).toBe(true);
  });
});

describe("classifyHolderAccountsOnchain — offline PDA & known-pool classification", () => {
  it("separates known pools, known LP authorities, and off-curve PDAs from real wallets without RPC", async () => {
    const knownPool = Keypair.generate().publicKey.toBase58();
    const raydiumAuth = Array.from(KNOWN_SOLANA_LP_AUTHORITIES)[0];
    const [offCurvePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("bonding_curve_seed")],
      new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P")
    );
    const realWhale = Keypair.generate().publicKey.toBase58();

    const result = await classifyHolderAccountsOnchain(
      [knownPool, raydiumAuth, offCurvePda.toBase58(), realWhale, "bad-address"],
      [knownPool],
      { skipRpc: true }
    );

    expect(result.rpcAttempted).toBe(false);
    expect(result.rpcSucceeded).toBe(false);

    expect(result.accounts[knownPool].kind).toBe("KNOWN_LP_POOL");
    expect(result.exclusions.get(knownPool)?.reason).toBe("LP_POOL");

    expect(result.accounts[raydiumAuth].kind).toBe("KNOWN_LP_POOL");
    expect(result.exclusions.get(raydiumAuth)?.reason).toBe("LP_POOL");

    expect(result.accounts[offCurvePda.toBase58()].kind).toBe("OFF_CURVE_PDA");
    expect(result.accounts[offCurvePda.toBase58()].isOnCurve).toBe(false);
    expect(result.exclusions.get(offCurvePda.toBase58())?.reason).toBe("VAULT_OR_PROGRAM");

    expect(result.accounts[realWhale].kind).toBe("HUMAN_WALLET");
    expect(result.exclusions.has(realWhale)).toBe(false);

    expect(result.accounts["bad-address"].kind).toBe("INVALID_ADDRESS");
    expect(result.exclusions.has("bad-address")).toBe(true);
  });
});

describe("classifyHolderAccountsOnchain — batched RPC inspection & timeout fallback", () => {
  it("classifies DEX pools, LP SPL vaults, PDA vaults, executable programs, and human ATAs via getMultipleAccountsInfo", async () => {
    const mint = Keypair.generate().publicKey;
    const humanWallet = Keypair.generate().publicKey;
    const dexPoolAccount = Keypair.generate().publicKey;
    const executableProg = Keypair.generate().publicKey;
    const customProgramOwned = Keypair.generate().publicKey;
    const raydiumProgram = new PublicKey(Array.from(KNOWN_DEX_AMM_PROGRAM_IDS)[0]);
    const customProgram = Keypair.generate().publicKey;
    const raydiumAuth = new PublicKey(Array.from(KNOWN_SOLANA_LP_AUTHORITIES)[0]);

    // Derive realistic off-curve SPL token accounts (ATAs / vaults)
    const [humanAta] = PublicKey.findProgramAddressSync(
      [Buffer.from("human_ata")],
      new PublicKey(SPL_TOKEN_PROGRAM_ID)
    );
    const [lpVaultTokenAccount] = PublicKey.findProgramAddressSync(
      [Buffer.from("lp_vault_ata")],
      new PublicKey(SPL_TOKEN_PROGRAM_ID)
    );
    const [pdaAuthority] = PublicKey.findProgramAddressSync(
      [Buffer.from("treasury_pda")],
      customProgram
    );
    const [pdaVaultTokenAccount] = PublicKey.findProgramAddressSync(
      [Buffer.from("pda_vault_ata")],
      new PublicKey(SPL_TOKEN_PROGRAM_ID)
    );

    const mockLedger = new Map<string, AccountInfo<Buffer> | null>([
      [humanWallet.toBase58(), makeAccountInfo({ owner: SystemProgram.programId })],
      [dexPoolAccount.toBase58(), makeAccountInfo({ owner: raydiumProgram })],
      [
        executableProg.toBase58(),
        makeAccountInfo({ owner: SystemProgram.programId, executable: true }),
      ],
      [customProgramOwned.toBase58(), makeAccountInfo({ owner: customProgram })],
      [
        humanAta.toBase58(),
        makeAccountInfo({
          owner: SPL_TOKEN_PROGRAM_ID,
          data: makeSplTokenAccountData(mint, humanWallet),
        }),
      ],
      [
        lpVaultTokenAccount.toBase58(),
        makeAccountInfo({
          owner: SPL_TOKEN_PROGRAM_ID,
          data: makeSplTokenAccountData(mint, raydiumAuth),
        }),
      ],
      [
        pdaVaultTokenAccount.toBase58(),
        makeAccountInfo({
          owner: SPL_TOKEN_PROGRAM_ID,
          data: makeSplTokenAccountData(mint, pdaAuthority),
        }),
      ],
    ]);

    const fetchAccounts = vi.fn(async (pubkeys: PublicKey[]) =>
      pubkeys.map((pk) => mockLedger.get(pk.toBase58()) ?? null)
    );

    const result = await classifyHolderAccountsOnchain(
      [
        humanWallet.toBase58(),
        dexPoolAccount.toBase58(),
        executableProg.toBase58(),
        customProgramOwned.toBase58(),
        humanAta.toBase58(),
        lpVaultTokenAccount.toBase58(),
        pdaVaultTokenAccount.toBase58(),
      ],
      [],
      {
        batchSize: 3, // verifies multi-batch chunking
        fetchAccounts,
      }
    );

    expect(result.rpcAttempted).toBe(true);
    expect(result.rpcSucceeded).toBe(true);
    expect(result.rpcError).toBeNull();
    // 7 addresses with batchSize 3 => 3 batched RPC calls (3 + 3 + 1)
    expect(fetchAccounts).toHaveBeenCalledTimes(3);

    // Kept human wallet & human wallet's ATA
    expect(result.accounts[humanWallet.toBase58()].kind).toBe("HUMAN_WALLET");
    expect(result.exclusions.has(humanWallet.toBase58())).toBe(false);

    expect(result.accounts[humanAta.toBase58()].kind).toBe("HUMAN_WALLET_ATA");
    expect(result.accounts[humanAta.toBase58()].tokenAccountOwner).toBe(
      humanWallet.toBase58()
    );
    expect(result.exclusions.has(humanAta.toBase58())).toBe(false);

    // Excluded non-human accounts
    expect(result.accounts[dexPoolAccount.toBase58()].kind).toBe("DEX_POOL_ACCOUNT");
    expect(result.exclusions.get(dexPoolAccount.toBase58())?.reason).toBe("LP_POOL");

    expect(result.accounts[lpVaultTokenAccount.toBase58()].kind).toBe("LP_TOKEN_VAULT");
    expect(result.exclusions.get(lpVaultTokenAccount.toBase58())?.reason).toBe("LP_POOL");

    expect(result.accounts[pdaVaultTokenAccount.toBase58()].kind).toBe("PDA_TOKEN_VAULT");
    expect(result.exclusions.get(pdaVaultTokenAccount.toBase58())?.reason).toBe(
      "VAULT_OR_PROGRAM"
    );

    expect(result.accounts[executableProg.toBase58()].kind).toBe("PROGRAM_ACCOUNT");
    expect(result.exclusions.get(executableProg.toBase58())?.reason).toBe(
      "VAULT_OR_PROGRAM"
    );

    expect(result.accounts[customProgramOwned.toBase58()].kind).toBe(
      "PROGRAM_OWNED_ACCOUNT"
    );
    expect(result.exclusions.get(customProgramOwned.toBase58())?.reason).toBe(
      "VAULT_OR_PROGRAM"
    );
  });

  it("falls back cleanly to offline PDA/pool classification when RPC times out", async () => {
    const wallet = Keypair.generate().publicKey.toBase58();
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from("slow_rpc_pda")],
      new PublicKey("whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc")
    );

    const slowFetcher = async (): Promise<Array<AccountInfo<Buffer> | null>> => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      return [null, null];
    };

    const result = await classifyHolderAccountsOnchain(
      [wallet, pda.toBase58()],
      [],
      {
        timeoutMs: 30,
        fetchAccounts: slowFetcher,
      }
    );

    expect(result.rpcAttempted).toBe(true);
    expect(result.rpcSucceeded).toBe(false);
    expect(result.rpcError).toMatch(/timed out/i);

    // Offline fallback still protects whale math by excluding the off-curve PDA
    expect(result.accounts[wallet].kind).toBe("HUMAN_WALLET");
    expect(result.exclusions.has(wallet)).toBe(false);
    expect(result.accounts[pda.toBase58()].kind).toBe("OFF_CURVE_PDA");
    expect(result.exclusions.get(pda.toBase58())?.reason).toBe("VAULT_OR_PROGRAM");
  });

  it("integrates onchain PDA/LP exclusions seamlessly into analyzeCostWall", async () => {
    const whale = Keypair.generate().publicKey.toBase58();
    const [pdaVault] = PublicKey.findProgramAddressSync(
      [Buffer.from("amm_vault_seed")],
      new PublicKey("LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo")
    );

    const onchainClass = await classifyHolderAccountsOnchain(
      [whale, pdaVault.toBase58()],
      [],
      { skipRpc: true }
    );

    const holders: TokenHolderRecord[] = [
      {
        rank: 1,
        address: pdaVault.toBase58(),
        label: null, // Unlabeled by CoinGecko — caught purely by onchain off-curve PDA check!
        amount: 5_000_000,
        percentage: 25.0,
        valueUsd: 5_000_000,
        averageBuyPriceUsd: 0.1,
        totalBuyCount: 1,
        totalSellCount: 0,
        unrealizedPnlUsd: null,
        unrealizedPnlPercentage: null,
        realizedPnlUsd: null,
        realizedPnlPercentage: null,
        explorerUrl: null,
      },
      {
        rank: 2,
        address: whale,
        label: null,
        amount: 1_000_000,
        percentage: 5.0,
        valueUsd: 1_000_000,
        averageBuyPriceUsd: 0.5,
        totalBuyCount: 4,
        totalSellCount: 1,
        unrealizedPnlUsd: null,
        unrealizedPnlPercentage: null,
        realizedPnlUsd: null,
        realizedPnlPercentage: null,
        explorerUrl: null,
      },
    ];

    const analysis = analyzeCostWall({
      currentPriceUsd: 1.0,
      holders,
      onchainExclusions: onchainClass.exclusions,
    });

    expect(analysis.pricedWhales).toHaveLength(1);
    expect(analysis.pricedWhales[0].address).toBe(whale);
    expect(analysis.filter.excluded).toHaveLength(1);
    expect(analysis.filter.excluded[0].holder.address).toBe(pdaVault.toBase58());
    expect(analysis.filter.excluded[0].reason).toBe("VAULT_OR_PROGRAM");
    expect(analysis.profitOverhangSupplyPct).toBeCloseTo(5.0, 6);
    expect(analysis.weightedWhaleCostBasisUsd).toBeCloseTo(0.5, 6);
  });

  it("prefers server-only SOLANA_RPC_URL over NEXT_PUBLIC_SOLANA_RPC_URL and sanitizes credentials for display", () => {
    const prevServer = process.env.SOLANA_RPC_URL;
    const prevPublic = process.env.NEXT_PUBLIC_SOLANA_RPC_URL;

    try {
      process.env.SOLANA_RPC_URL = "https://mainnet.helius-rpc.com/?api-key=secret-key";
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL = "https://public.example-rpc.com";
      expect(getSolanaRpcUrl()).toBe("https://mainnet.helius-rpc.com/?api-key=secret-key");
      expect(sanitizeSolanaRpcUrlForDisplay(getSolanaRpcUrl())).toBe(
        "https://mainnet.helius-rpc.com"
      );

      delete process.env.SOLANA_RPC_URL;
      expect(getSolanaRpcUrl()).toBe("https://public.example-rpc.com");

      delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
      expect(getSolanaRpcUrl()).toBe(DEFAULT_SOLANA_RPC_URL);
    } finally {
      if (prevServer !== undefined) process.env.SOLANA_RPC_URL = prevServer;
      else delete process.env.SOLANA_RPC_URL;
      if (prevPublic !== undefined) process.env.NEXT_PUBLIC_SOLANA_RPC_URL = prevPublic;
      else delete process.env.NEXT_PUBLIC_SOLANA_RPC_URL;
    }
  });
});
