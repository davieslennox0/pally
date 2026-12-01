/** Buy YES/NO, paid in USDC (DFlow swaps USDC into World's CASH collateral in the same transaction). Quote preview always; placing the order is behind TRADING_ENABLED.
 *  Order flow (when live): server builds an unsigned tx via DFlow -> this wallet signs -> server relays it. */
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { Buffer } from "buffer";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { cash, cents, usd } from "../lib/format";
import type { Call, Market, Quote, Side } from "../lib/types";
import { useAuth, useRequireAuth } from "../lib/wallet";
import { Sheet } from "./ui";

const STAKES = [1, 5, 10, 25];

export interface TradeIntent { market: Market; side: Side; from?: { call: Call; mode: "copy" | "fade" } }

export function TradeSheet({ intent, onClose }: { intent: TradeIntent | null; onClose: () => void }) {
  const { config } = useAuth();
  const requireAuth = useRequireAuth();
  const { signTransaction } = useWallet();
  const nav = useNavigate();
  const [side, setSide] = useState<Side>("YES");
  const [amount, setAmount] = useState(5);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState<"" | "trade" | "call">("");
  const [err, setErr] = useState<string | null>(null);
  const m = intent?.market;

  useEffect(() => { if (intent) { setSide(intent.side); setErr(null); setAmount(intent.from?.call.amount && intent.from.call.amount <= 100 ? intent.from.call.amount : 5); } }, [intent]);

  useEffect(() => {
    if (!m || !(amount > 0)) { setQuote(null); return; }
    let live = true;
    const t = setTimeout(() => api.quote(m.id, side, amount).then((q) => live && setQuote(q)).catch(() => live && setQuote(null)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [m, side, amount]);

  if (!intent || !m) return null;
  const o = m.outcomes.find((x) => x.side === side)!;
  const trading = !!config?.trading_enabled;
  const price = quote?.avg_price ?? o.price ?? null;
  const ud = m.extra.updown_asset;

  async function record(txSig: string | null) {
    const p = price ?? 0.5;
    const call = await api.postCall({ market_id: m!.id, side, amount, price: Math.min(Math.max(p, 0.01), 0.99), tx_sig: txSig });
    if (intent!.from) await api.copy(intent!.from.call.id, intent!.from.mode, amount, txSig).catch(() => undefined);
    onClose();
    nav(`/c/${call.id}?new=1`);
  }

  async function place() {
    setErr(null);
    if (!(await requireAuth())) return;
    if (!signTransaction) { setErr("This wallet can't sign transactions."); return; }
    setBusy("trade");
    try {
      const o = await api.order(m!.id, side, amount);
      const tx = VersionedTransaction.deserialize(Buffer.from(o.transaction, "base64"));
      const signed = await signTransaction(tx);
      const { signature } = await api.submit(Buffer.from(signed.serialize()).toString("base64"));
      await record(signature);
    } catch (e) { setErr(e instanceof Error ? e.message : "Order failed."); } finally { setBusy(""); }
  }

  async function callOnly() {
    setErr(null);
    if (!(await requireAuth())) return;
    setBusy("call");
    try { await record(null); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't post the call."); } finally { setBusy(""); }
  }

  const title = intent.from ? `${intent.from.mode === "copy" ? "Copy" : "Fade"} this call` : "Make your call";
  return (
    <Sheet open onClose={onClose} title={title}>
      <p className="t2" style={{ margin: "2px 0 12px", fontWeight: 700 }}>{m.question}{ud ? ` · ${usd(m.extra.price_to_beat)} to beat` : ""}</p>
      <div className="pgrid n2">
        {m.outcomes.map((x) => (
          <button key={x.side} className={`side-btn ${x.side === "YES" ? "yes" : "no"} big ${side === x.side ? "sel" : "dim"}`} onClick={() => setSide(x.side)} aria-pressed={side === x.side}>
            <span>{x.label}</span><b className="tnum">{cents(x.price)}</b>
          </button>
        ))}
      </div>
      <div className="stakes">{STAKES.map((s) => <button key={s} className={amount === s ? "on" : ""} onClick={() => setAmount(s)}>${s}</button>)}</div>
      <label className="t3" style={{ fontSize: 12, fontWeight: 700 }}>Amount (USDC)
        <input className="inp tnum" inputMode="decimal" value={Number.isFinite(amount) ? amount : ""} onChange={(e) => setAmount(parseFloat(e.target.value.replace(",", ".")) || 0)} />
      </label>
      <div style={{ marginTop: 10 }}>
        <div className="kv2"><span className="t3">Avg price</span><b className="tnum">{cents(price)}</b></div>
        <div className="kv2"><span className="t3">Shares</span><b className="tnum">{quote?.shares != null ? quote.shares.toFixed(2) : "—"}</b></div>
        <div className="kv2"><span className="t3">Pays if {o.label}</span><b className="win tnum">{quote?.payout_if_win != null ? cash(quote.payout_if_win) : "—"}</b></div>
        <div className="t3" style={{ fontSize: 11, marginTop: -2 }}>Paid in CASH, World's dollar stablecoin (1 CASH = $1). Swap to USDC any time from Me.</div>
        {quote?.note && <div className="note">{quote.note}</div>}
      </div>
      {err && <div className="note warn" role="alert">{err}</div>}
      {trading ? (
        <button className="cta" disabled={!!busy || !(amount > 0)} onClick={place}>{busy === "trade" ? "Check your wallet…" : `Buy ${o.label} · $${amount} USDC`}</button>
      ) : (
        <>
          <button className="cta" disabled aria-describedby="trading-soon">Place · Trading opens soon</button>
          <p id="trading-soon" className="t3" style={{ fontSize: 12, textAlign: "center", margin: "8px 0 10px" }}>Orders go live once World trading is switched on. You can post your call now.</p>
          <button className="cta2" disabled={!!busy || !(amount > 0)} onClick={callOnly}>{busy === "call" ? "Posting…" : `Post call: ${o.label} (no trade)`}</button>
        </>
      )}
    </Sheet>
  );
}
