/** Withdraw USDC, CASH or SOL to any Solana address. The server builds the transfer, your wallet signs it. */
import { Buffer } from "buffer";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/wallet";
import { Sheet } from "./ui";

type Tok = "usdc" | "cash" | "sol";
const LABEL: Record<Tok, string> = { usdc: "USDC", cash: "CASH", sol: "SOL" };

export function WithdrawSheet({ open, onClose, bal, onDone }: {
  open: boolean; onClose: () => void; bal: { usdc: number; cash: number; sol: number } | null; onDone: () => void;
}) {
  const { signTransaction, signedIn, signIn } = useAuth();
  const [tok, setTok] = useState<Tok>("usdc");
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  useEffect(() => { if (open) { setErr(null); setSig(null); } }, [open]);

  const have = bal ? (tok === "sol" ? Math.max(0, bal.sol - 0.003) : bal[tok]) : 0;
  const n = Number(amt);
  const okAddr = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(to.trim());
  const ok = okAddr && n > 0 && n <= have + 1e-9 && !busy;

  async function send() {
    setErr(null);
    if (!signedIn) { await signIn(); return; }
    if (!signTransaction) { setErr("This wallet can't sign transactions."); return; }
    setBusy(true);
    try {
      const { transaction } = await api.withdrawBuild(tok, to.trim(), n);
      const signed = await signTransaction(new Uint8Array(Buffer.from(transaction, "base64")));
      const { signature } = await api.withdrawSend(Buffer.from(signed).toString("base64"));
      setSig(signature); setAmt(""); onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't send.");
    } finally { setBusy(false); }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Withdraw">
      {sig ? (
        <div className="col" style={{ gap: 12, textAlign: "center" }}>
          <b style={{ fontSize: 18 }}>Sent</b>
          <a className="link2" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">View on Solscan</a>
          <button className="cta" onClick={onClose}>Done</button>
        </div>
      ) : (
        <div className="col" style={{ gap: 14 }}>
          <div className="seg3" role="tablist" aria-label="Token">
            {(["usdc", "cash", "sol"] as Tok[]).map((t) => <button key={t} role="tab" aria-selected={tok === t} className={tok === t ? "on" : ""} onClick={() => setTok(t)}>{LABEL[t]}</button>)}
          </div>
          <label className="col" style={{ gap: 6 }}><span className="t3" style={{ fontSize: 13 }}>To (Solana address)</span>
            <input className="inp" value={to} onChange={(e) => setTo(e.target.value)} placeholder="Paste a Solana address" autoComplete="off" spellCheck={false} />
          </label>
          <label className="col" style={{ gap: 6 }}>
            <span className="row between"><span className="t3" style={{ fontSize: 13 }}>Amount</span>
              <button className="link2" style={{ fontSize: 13 }} onClick={() => setAmt(String(Math.floor(have * (tok === "sol" ? 1e4 : 100)) / (tok === "sol" ? 1e4 : 100)))}>
                Max {tok === "sol" ? have.toFixed(4) : have.toFixed(2)}</button></span>
            <input className="inp tnum" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" />
          </label>
          {to && !okAddr && <div className="note warn">That doesn't look like a Solana address.</div>}
          {n > have + 1e-9 && <div className="note warn">More than you have.</div>}
          {err && <div className="note warn">{err}</div>}
          <p className="t3" style={{ fontSize: 12, margin: 0 }}>Mainnet. Check the address: transfers can't be reversed. Network fee is paid in SOL.</p>
          <button className="cta" disabled={!ok} onClick={() => void send()}>{busy ? "Confirm in your wallet…" : `Withdraw ${amt || ""} ${LABEL[tok]}`}</button>
        </div>
      )}
    </Sheet>
  );
}
