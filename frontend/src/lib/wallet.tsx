/** Solana wallet connect (wallet-adapter, Wallet Standard: Phantom, Solflare, Backpack…) + sign-in by message signature. */
import { WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, useWalletModal } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, session } from "./api";
import type { AppConfig, User } from "./types";

interface Auth {
  config: AppConfig | null;
  user: User | null;
  wallet: string | null;
  signedIn: boolean;
  busy: boolean;
  error: string | null;
  connect: () => void;
  signIn: () => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
}

const Ctx = createContext<Auth | null>(null);

const isMobile = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);
const hasInjected = () => !!(window as unknown as { solana?: unknown; phantom?: unknown }).solana || !!(window as unknown as { phantom?: unknown }).phantom;

/** Mobile browsers have no extension: open this page inside Phantom's in-app browser instead. */
export const phantomBrowseUrl = () =>
  `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`;

function AuthInner({ children }: { children: ReactNode }) {
  const { publicKey, signMessage, disconnect, connected } = useWallet();
  const { setVisible } = useWalletModal();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wallet = publicKey?.toBase58() ?? null;

  useEffect(() => { api.config().then(setConfig).catch(() => undefined); }, []);

  const refreshMe = useCallback(async () => {
    if (!session.get()) { setUser(null); return; }
    try { setUser(await api.me()); } catch { setUser(null); }
  }, []);
  useEffect(() => { void refreshMe(); }, [refreshMe]);

  // A session belongs to one wallet: switching wallets drops it.
  useEffect(() => { if (user && wallet && user.wallet !== wallet) { session.set(null); setUser(null); } }, [wallet, user]);

  const signIn = useCallback(async () => {
    if (!wallet || !signMessage) { setVisible(true); return false; }
    setBusy(true); setError(null);
    try {
      const n = await api.nonce(wallet);
      const sig = await signMessage(new TextEncoder().encode(n.message));
      const r = await api.verify({ wallet, token: n.token, message: n.message, signature: btoa(String.fromCharCode(...sig)) });
      session.set(r.session); setUser(r.user);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      return false;
    } finally { setBusy(false); }
  }, [wallet, signMessage, setVisible]);

  const connect = useCallback(() => {
    if (isMobile() && !hasInjected()) { location.href = phantomBrowseUrl(); return; }
    setVisible(true);
  }, [setVisible]);

  const signOut = useCallback(async () => { session.set(null); setUser(null); await disconnect().catch(() => undefined); }, [disconnect]);

  const value = useMemo<Auth>(() => ({ config, user, wallet, signedIn: !!user && connected, busy, error, connect, signIn, signOut, refreshMe }),
    [config, user, wallet, connected, busy, error, connect, signIn, signOut, refreshMe]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Wallet Standard wallets register themselves; no per-wallet adapters needed.
  const wallets = useMemo(() => [], []);
  return (
    <WalletProvider wallets={wallets} autoConnect>
      <WalletModalProvider>
        <AuthInner>{children}</AuthInner>
      </WalletModalProvider>
    </WalletProvider>
  );
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/** Ensures the user is connected and signed in; returns false if they backed out. */
export function useRequireAuth() {
  const a = useAuth();
  return useCallback(async () => {
    if (a.signedIn) return true;
    if (!a.wallet) { a.connect(); return false; }
    return a.signIn();
  }, [a]);
}
