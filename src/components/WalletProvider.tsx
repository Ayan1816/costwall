"use client";

import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import {
  ConnectionProvider,
  WalletProvider as SolanaWalletProvider,
} from "@solana/wallet-adapter-react";
import {
  WalletModalProvider,
  WalletMultiButton,
} from "@solana/wallet-adapter-react-ui";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";

const DEFAULT_SOLANA_RPC_ENDPOINT = "https://api.mainnet-beta.solana.com";

const emptySubscribe = () => () => {};

function useIsHydrated(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

export interface WalletProviderProps {
  children: ReactNode;
}

export function WalletProvider({ children }: WalletProviderProps) {
  const endpoint = useMemo(() => {
    const configured = process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim();
    return configured && configured.length > 0
      ? configured
      : DEFAULT_SOLANA_RPC_ENDPOINT;
  }, []);

  const wallets = useMemo(
    () => [new PhantomWalletAdapter(), new SolflareWalletAdapter()],
    []
  );

  return (
    <ConnectionProvider endpoint={endpoint}>
      <SolanaWalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>{children}</WalletModalProvider>
      </SolanaWalletProvider>
    </ConnectionProvider>
  );
}

export interface ConnectWalletButtonProps {
  className?: string;
}

export function ConnectWalletButton({ className }: ConnectWalletButtonProps) {
  const hydrated = useIsHydrated();

  if (!hydrated) {
    return (
      <button
        type="button"
        disabled
        aria-label="Connect Solana Wallet"
        className={`inline-flex h-9 items-center justify-center rounded-[3px] border border-[#28313E] bg-[#10141B] px-3.5 font-mono text-xs font-medium tracking-[0.02em] text-[#F4F1EA] opacity-75 ${
          className ?? ""
        }`}
      >
        Select Wallet
      </button>
    );
  }

  return (
    <div className={className}>
      <WalletMultiButton />
    </div>
  );
}

export default WalletProvider;
