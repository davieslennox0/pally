import { useState } from "react";
import { api } from "../lib/api";
import { usePoll } from "../lib/hooks";
import { phantomBrowseUrl, useAuth } from "../lib/wallet";
import { ProfileView } from "./Profile";
import { WithdrawSheet } from "../components/WithdrawSheet";
import { ICheck, ICopy } from "../components/icons";
import { Link } from "react-router-dom";

function ThemeRow() {
  const [t, setT] = useState(() => localStorage.getItem("pally_theme") || "light");
  const set = (v: string) => {
    localStorage.setItem("pally_theme", v); setT(v);
    document.documentElement.setAttribute("data-theme", v === "system" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : v);
  };
  return (
    <div className="set-row"><b>Theme</b>
      <div className="seg3">{["dark", "light", "system"].map((v) => <button key={v} className={t === v ? "on" : ""} onClick={() => set(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div>
    </div>
  );
}

export default function Me() {
  const { wallet, user, signedIn, connect, signIn, signOut, busy, error, refreshMe, config, via, email } = useAuth();
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [wd, setWd] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => { if (!wallet) return; await navigator.clipboard.writeText(wallet).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const prof = usePoll(`me:${user?.id}`, () => (user ? api.user(user.handle || user.wallet) : Promise.resolve(null)));
  const bal = usePoll(`bal:${wallet}`, () => (wallet ? api.balance(wallet) : Promise.resolve(null)), 20000);

  async function save() {
    setMsg(null);
    try { await api.setHandle(handle); await refreshMe(); setMsg("Saved."); void prof.reload(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't save."); }
  }

  if (!wallet) return (
    <div className="page2" style={{ textAlign: "center", paddingTop: 40 }}>
      <h1 className="h1">Make calls with friends</h1>
      <p className="t2">Log in with your email, or connect a Solana wallet (Phantom, Solflare, Backpack). Pally never holds your keys.</p>
      <button className="cta" onClick={connect}>Log in</button>
      <a className="cta2" style={{ marginTop: 10 }} href={phantomBrowseUrl()}>Open in Phantom app</a>
      <div className="set-card" style={{ marginTop: 24, textAlign: "left" }}><ThemeRow /></div>
    </div>
  );

  return (
    <div className="page2">
      {!signedIn ? (
        <div style={{ textAlign: "center", paddingTop: 24 }}>
          <h1 className="h1">Sign in</h1>
          <p className="t2">Sign a message to prove this wallet is yours. It's free and sends no transaction.</p>
          {config && !config.sign_in && <div className="note warn">Sign-in isn't configured on this server yet.</div>}
          {error && <div className="note warn">{error}</div>}
          <button className="cta" onClick={() => void signIn()} disabled={busy}>{busy ? "Check your wallet…" : "Sign in with wallet"}</button>
        </div>
      ) : (
        <>
          {prof.data && <ProfileView user={prof.data.user} calls={prof.data.calls} self />}
          <h2 className="set-h">Handle</h2>
          <div className="row" style={{ gap: 8 }}>
            <input className="inp" placeholder={user?.handle ? `@${user.handle}` : "pick a handle"} value={handle} onChange={(e) => setHandle(e.target.value)} />
            <button className="rd-btn ink" onClick={save} disabled={handle.trim().length < 3}>Save</button>
          </div>
          {msg && <div className="note">{msg}</div>}
        </>
      )}
      <Link to="/positions" className="cta2">Your positions</Link>
      <h2 className="set-h">Wallet</h2>
      <div className="set-card">
        <div className="set-row"><b>Your wallet<small className="tnum">{wallet.slice(0, 6)}…{wallet.slice(-6)}</small></b>
          <button className="wal-copy" onClick={() => void copy()} aria-label="Copy wallet address">{copied ? <><ICheck size={16} />Copied</> : <><ICopy size={16} />Copy</>}</button></div>
        <button className="set-row" onClick={() => setWd(true)}><b>Withdraw<small>Send USDC, CASH or SOL to any Solana address</small></b><span className="link2">Send</span></button>
        <button className="set-row" onClick={() => window.dispatchEvent(new Event("pally:deposit"))}><b>Add money in naira<small>Bank transfer, USDC to your wallet</small></b><span className="link2">Add</span></button>
        <div className="set-row"><b>USDC<small>What you pay with</small></b><span className="tnum" style={{ fontWeight: 800 }}>{bal.data ? `$${bal.data.usdc.toFixed(2)}` : "—"}</span></div>
        <div className="set-row"><b>CASH<small>Winnings from World markets (1 CASH = $1)</small></b><span className="tnum" style={{ fontWeight: 800 }}>{bal.data ? `$${bal.data.cash.toFixed(2)}` : "—"}</span></div>
        <a className="set-row" href={`https://jup.ag/swap/${config?.cash_mint ?? ""}-USDC`} target="_blank" rel="noreferrer"><b>Swap CASH to USDC<small>On Jupiter</small></b><span className="link2">Open</span></a>
        <a className="set-row" href="https://jup.ag/swap/SOL-USDC" target="_blank" rel="noreferrer"><b>Get USDC<small>Swap SOL to USDC on Jupiter</small></b><span className="link2">Open</span></a>
        <ThemeRow />
        <div className="set-row"><b>Logged in with<small>{via === "email" ? email || "Email" : "Solana wallet"}</small></b><button className="wal-copy" onClick={() => void copy()} aria-label="Copy wallet address"><ICopy size={14} />{wallet.slice(0, 4)}…{wallet.slice(-4)}</button></div>
        <button className="set-row" onClick={() => void signOut()}><b>Log out</b></button>
      </div>
      <WithdrawSheet open={wd} onClose={() => setWd(false)} bal={bal.data} onDone={() => void bal.reload()} />
    </div>
  );
}
