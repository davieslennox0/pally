/** Sign-in: email (Privy embedded Solana wallet) or an external Solana wallet (wallet-adapter, Wallet Standard:
 *  Phantom, Solflare, Backpack…). Either way the wallet signs a nonce message and the server issues a session. */
import { WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider, useWalletModal } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, session } from "./api";
import { usePrivyApi } from "./privy-ctx";
import type { AppConfig, User } from "./types";

const PrivyLayer = lazy(() => import("./privy"));

interface Auth {
  config: AppConfig | null;
  user: User | null;
  wallet: string | null;
  via: "email" | "wallet" | null;
  email: string | null;
  signedIn: boolean;
  busy: boolean;
  error: string | null;
  chooser: boolean;
  closeChooser: () => void;
  connect: () => void;            // opens the login chooser (email / wallet) or the wallet list
  loginEmail: () => void;
  connectWallet: () => void;
  signIn: () => Promise<boolean>;
  signOut: () => Promise<void>;
  refreshMe: () => Promise<void>;
  signTransaction: ((tx: Uint8Array) => Promise<Uint8Array>) | null;
}

const Ctx = createContext<Auth | null>(null);

const isMobile = () => /android|iphone|ipad|ipod/i.test(navigator.userAgent);
const hasInjected = () => !!(window as unknown as { solana?: unknown; phantom?: unknown }).solana || !!(window as unknown as { phantom?: unknown }).phantom;

/** Mobile browsers have no extension: open this page inside Phantom's in-app browser instead. */
export const phantomBrowseUrl = () =>
  `https://phantom.app/ul/browse/${encodeURIComponent(location.href)}?ref=${encodeURIComponent(location.origin)}`;

function AuthInner({ config, children }: { config: AppConfig | null; children: ReactNode }) {
  const ad = useWallet();
  const { setVisible } = useWalletModal();
  const privy = usePrivyApi();
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [chooser, setChooser] = useState(false);
  const adWallet = ad.publicKey?.toBase58() ?? null;
  const emailWallet = privy?.address ?? null;
  const via: Auth["via"] = adWallet ? "wallet" : emailWallet ? "email" : null;
  const wallet = adWallet ?? emailWallet;

  const refreshMe = useCallback(async () => {
    if (!session.get()) { setUser(null); return; }
    try { setUser(await api.me()); } catch { setUser(null); }
  }, []);
  useEffect(() => { void refreshMe(); }, [refreshMe]);

  // A session belongs to one wallet: switching wallets drops it.
  useEffect(() => { if (user && wallet && user.wallet !== wallet) { session.set(null); setUser(null); } }, [wallet, user]);

  const sign = useMemo(() => {
    if (via === "wallet" && ad.signMessage) return ad.signMessage;
    if (via === "email" && privy) return privy.signMessage;
    return null;
  }, [via, ad.signMessage, privy]);

  const signIn = useCallback(async () => {
    if (!wallet || !sign) { setChooser(true); return false; }
    setBusy(true); setError(null);
    try {
      const n = await api.nonce(wallet);
      const sig = await sign(new TextEncoder().encode(n.message));
      const r = await api.verify({ wallet, token: n.token, message: n.message, signature: btoa(String.fromCharCode(...sig)) });
      session.set(r.session); setUser(r.user);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
      return false;
    } finally { setBusy(false); }
  }, [wallet, sign]);

  // Email login: once Privy hands back the embedded wallet, sign in to Pally without another tap.
  const autoTried = useRef<string | null>(null);
  useEffect(() => {
    if (via === "email" && emailWallet && !user && !busy && autoTried.current !== emailWallet) {
      autoTried.current = emailWallet;
      void signIn();
    }
  }, [via, emailWallet, user, busy, signIn]);

  const connectWallet = useCallback(() => {
    setChooser(false);
    if (isMobile() && !hasInjected()) { location.href = phantomBrowseUrl(); return; }
    setVisible(true);
  }, [setVisible]);
  const loginEmail = useCallback(() => { setChooser(false); privy?.login(); }, [privy]);
  const connect = useCallback(() => (privy ? setChooser(true) : connectWallet()), [privy, connectWallet]);

  const signOut = useCallback(async () => {
    session.set(null); setUser(null); autoTried.current = null;
    await ad.disconnect().catch(() => undefined);
    if (privy?.authenticated) await privy.logout().catch(() => undefined);
  }, [ad, privy]);

  const signTransaction = useMemo(() => {
    if (via === "email" && privy) return privy.signTransaction;
    if (via === "wallet" && ad.signTransaction) {
      const st = ad.signTransaction;
      return async (bytes: Uint8Array) => {
        const { VersionedTransaction } = await import("@solana/web3.js");
        return (await st(VersionedTransaction.deserialize(bytes))).serialize();
      };
    }
    return null;
  }, [via, privy, ad.signTransaction]);

  const connected = via === "wallet" ? ad.connected : via === "email";
  const value = useMemo<Auth>(() => ({
    config, user, wallet, via, email: privy?.email ?? null, signedIn: !!user && connected, busy, error,
    chooser, closeChooser: () => setChooser(false), connect, loginEmail, connectWallet, signIn, signOut, refreshMe, signTransaction,
  }), [config, user, wallet, via, privy, connected, busy, error, chooser, connect, loginEmail, connectWallet, signIn, signOut, refreshMe, signTransaction]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Wallet Standard wallets register themselves; no per-wallet adapters needed.
  const wallets = useMemo(() => [], []);
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => { api.config().then(setConfig).catch(() => undefined); }, []);
  const inner = <AuthInner config={config}>{children}</AuthInner>;
  return (
    <WalletProvider wallets={wallets} autoConnect>
      <WalletModalProvider>
        {config?.privy_app_id
          ? <Suspense fallback={inner}><PrivyLayer appId={config.privy_app_id}>{inner}</PrivyLayer></Suspense>
          : inner}
      </WalletModalProvider>
    </WalletProvider>
  );
}

/** Demo-video builds only (VITE_DEMO_WALLET=1, never deployed): a devnet keypair from localStorage acts as the
 *  connected wallet so real devnet transactions can be signed on camera. Compiled out of normal builds. */
const DEMO = import.meta.env.VITE_DEMO_WALLET === "1";
function useDemo(v: Auth): Auth {
  return useMemo(() => {
    const raw = localStorage.getItem("pally_demo_secret");
    if (!raw) return v;
    const secret = Uint8Array.from(JSON.parse(raw) as number[]);
    const pub = localStorage.getItem("pally_demo_pubkey");
    if (!pub) return v;
    const signTransaction = async (bytes: Uint8Array) => {
      const { Keypair, VersionedTransaction } = await import("@solana/web3.js");
      const tx = VersionedTransaction.deserialize(bytes);
      tx.sign([Keypair.fromSecretKey(secret)]);
      return tx.serialize();
    };
    return { ...v, wallet: pub, via: "wallet", signTransaction };
  }, [v]);
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return DEMO ? useDemo(v) : v;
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
