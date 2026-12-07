/** Buy or sell a World outcome. Buy: pay USDC (swapped into World's CASH collateral inside the same transaction).
 *  Sell: outcome shares back to USDC. Quote preview always; placing orders is behind TRADING_ENABLED.
 *  Order flow: server builds the unsigned tx -> balance checks -> this wallet signs -> server relays -> wait for
 *  on-chain confirmation -> only then the call is posted with its transaction. */
import { Buffer } from "buffer";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { cash, cents, usd } from "../lib/format";
import type { Call, Market, Quote, Side } from "../lib/types";
import { useAuth, useRequireAuth } from "../lib/wallet";
import { Sheet } from "./ui";
import { MainnetPill } from "../lev/ui";

const STAKES = [1, 5, 10, 25];
const MIN_SOL = 0.006;    // network fees + new token accounts

export interface TradeIntent {
  market: Market; side: Side;
  from?: { call: Call; mode: "copy" | "fade" };
  sell?: { shares: number };          // present = sell mode for an existing position
}

type Stage = "" | "building" | "signing" | "sending" | "confirming" | "posting";
const STAGE_TEXT: Record<Stage, string> = { "": "", building: "Preparing order…", signing: "Check your wallet…", sending: "Sending to Solana…", confirming: "Confirming on Solana…", posting: "Posting your call…" };

async function waitConfirmed(sig: string, ms = 75000): Promise<"confirmed" | "failed" | "timeout"> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const s = await api.txStatus(sig).catch(() => ({ status: "pending" as const }));
    if (s.status === "confirmed") return "confirmed";
    if (s.status === "failed") return "failed";
    await new Promise((r) => setTimeout(r, 2000));
  }
  return "timeout";
}

export function TradeSheet({ intent, onClose }: { intent: TradeIntent | null; onClose: () => void }) {
  const { config, signTransaction, wallet, user } = useAuth();
  const requireAuth = useRequireAuth();
  const nav = useNavigate();
  const [side, setSide] = useState<Side>("YES");
  const [amount, setAmount] = useState(5);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [stage, setStage] = useState<Stage>("");
  const [busyCall, setBusyCall] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [need, setNeed] = useState<null | "usdc" | "sol">(null);
  const m = intent?.market;
  const selling = !!intent?.sell;

  useEffect(() => {
    if (!intent) return;
    setSide(intent.side); setErr(null); setNeed(null); setStage("");
    setAmount(intent.sell ? Math.floor(intent.sell.shares * 100) / 100 : intent.from?.call.amount && intent.from.call.amount <= 100 ? intent.from.call.amount : 5);
  }, [intent]);

  useEffect(() => {
    if (!m || !(amount > 0)) { setQuote(null); return; }
    let live = true;
    const t = setTimeout(() => api.quote(m.id, side, amount, selling ? "sell" : "buy").then((q) => live && setQuote(q)).catch(() => live && setQuote(null)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [m, side, amount, selling]);

  if (!intent || !m) return null;
  const o = m.outcomes.find((x) => x.side === side)!;
  const trading = !!config?.trading_enabled || !!user?.can_trade;
  const price = quote?.avg_price ?? o.price ?? null;
  const ud = m.extra.updown_asset;
  const busy = stage !== "" || busyCall;

  async function record(txSig: string | null) {
    const p = price ?? 0.5;
    const call = await api.postCall({ market_id: m!.id, side, amount, price: Math.min(Math.max(p, 0.01), 0.99), tx_sig: txSig });
    if (intent!.from) await api.copy(intent!.from.call.id, intent!.from.mode, amount, txSig).catch(() => undefined);
    onClose();
    nav(`/c/${call.id}?new=1`);
  }

  async function place() {
    setErr(null); setNeed(null);
    if (!(await requireAuth())) return;
    if (!signTransaction || !wallet) { setErr("This wallet can't sign transactions."); return; }
    try {
      setStage("building");
      const bal = await api.balance(wallet).catch(() => null);
      if (bal) {
        if (bal.sol < MIN_SOL) { setNeed("sol"); setStage(""); return; }
        if (!selling && bal.usdc < amount) { setNeed("usdc"); setStage(""); return; }
      }
      const ord = await api.order(m!.id, side, amount, selling ? "sell" : "buy");
      setStage("signing");
      const signed = await signTransaction(new Uint8Array(Buffer.from(ord.transaction, "base64")));
      setStage("sending");
      const { signature } = await api.submit(Buffer.from(signed).toString("base64"));
      setStage("confirming");
      const result = await waitConfirmed(signature);
      if (result === "failed") { setErr("The transaction failed on Solana. Nothing was spent except the network fee. Try again."); setStage(""); return; }
      if (result === "timeout") { setErr(`Still confirming. Check your wallet history (tx ${signature.slice(0, 8)}…) before trying again.`); setStage(""); return; }
      if (selling) { setStage(""); onClose(); nav("/me?sold=1"); return; }
      setStage("posting");
      await record(signature);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Order failed.";
      setErr(/reject|denied|cancel/i.test(msg) ? "You cancelled in your wallet. Nothing was sent." : msg);
    } finally { setStage(""); }
  }

  async function callOnly() {
    setErr(null);
    if (!(await requireAuth())) return;
    setBusyCall(true);
    try { await record(null); } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't post the call."); } finally { setBusyCall(false); }
  }

  const title = selling ? `Sell ${o.label}` : intent.from ? `${intent.from.mode === "copy" ? "Copy" : "Fade"} this call` : "Make your call";
  return (
    <Sheet open onClose={onClose} title={title}>
      <div style={{ margin: "-4px 0 8px" }}><MainnetPill /></div>
      <p className="t2" style={{ margin: "2px 0 12px", fontWeight: 700 }}>{m.question}{ud ? ` · ${usd(m.extra.price_to_beat)} to beat` : ""}</p>
      {!selling && (
        <div className="pgrid n2">
          {m.outcomes.map((x) => (
            <button key={x.side} className={`side-btn ${x.side === "YES" ? "yes" : "no"} big ${side === x.side ? "sel" : "dim"}`} onClick={() => setSide(x.side)} aria-pressed={side === x.side}>
              <span>{x.label}</span><b className="tnum">{cents(x.price)}</b>
            </button>
          ))}
        </div>
      )}
      {selling ? (
        <div className="stakes">{[0.25, 0.5, 1].map((f) => <button key={f} className={Math.abs(amount - intent.sell!.shares * f) < 0.01 ? "on" : ""} onClick={() => setAmount(Math.floor(intent.sell!.shares * f * 100) / 100)}>{f === 1 ? "All" : `${f * 100}%`}</button>)}</div>
      ) : (
        <div className="stakes">{STAKES.map((s) => <button key={s} className={amount === s ? "on" : ""} onClick={() => setAmount(s)}>${s}</button>)}</div>
      )}
      <label className="t3" style={{ fontSize: 12, fontWeight: 700 }}>{selling ? `Shares to sell (you have ${intent.sell!.shares.toFixed(2)})` : "Amount (USDC)"}
        <input className="inp tnum" inputMode="decimal" value={Number.isFinite(amount) ? amount : ""} onChange={(e) => setAmount(parseFloat(e.target.value.replace(",", ".")) || 0)} />
      </label>
      <div style={{ marginTop: 10 }}>
        <div className="kv2"><span className="t3">Avg price</span><b className="tnum">{cents(price)}</b></div>
        {selling ? (
          <div className="kv2"><span className="t3">You get</span><b className="win tnum">{quote?.usdc_out != null ? `${cash(quote.usdc_out)} USDC` : "—"}</b></div>
        ) : (
          <>
            <div className="kv2"><span className="t3">Shares</span><b className="tnum">{quote?.shares != null ? quote.shares.toFixed(2) : "—"}</b></div>
            <div className="kv2"><span className="t3">Pays if {o.label}</span><b className="win tnum">{quote?.payout_if_win != null ? cash(quote.payout_if_win) : "—"}</b></div>
            <div className="t3" style={{ fontSize: 11, marginTop: -2 }}>Paid in CASH, World's dollar stablecoin (1 CASH = $1). Swap to USDC any time from Me.</div>
          </>
        )}
        {quote?.note && <div className="note">{quote.note}</div>}
      </div>
      {need === "sol" && <div className="note warn" role="alert">Your wallet needs a little SOL for Solana network fees (about {MIN_SOL} SOL). Send some to your wallet, or swap from USDC on Jupiter, then try again.</div>}
      {need === "usdc" && (
        <div className="note warn" role="alert">Not enough USDC for this order.{" "}
          <button className="link2" onClick={() => window.dispatchEvent(new Event("pally:deposit"))}>Add money in naira</button></div>
      )}
      {err && <div className="note warn" role="alert">{err}</div>}
      {trading ? (
        <button className="cta" disabled={busy || !(amount > 0) || (selling && amount > intent.sell!.shares + 1e-6)} onClick={place}>
          {stage ? STAGE_TEXT[stage] : selling ? `Sell ${amount} ${o.label}` : `Buy ${o.label} · $${amount} USDC`}</button>
      ) : selling ? (
        <button className="cta" disabled>Sell · Trading opens soon</button>
      ) : (
        <>
          <button className="cta" disabled aria-describedby="trading-soon">Place · Trading opens soon</button>
          <p id="trading-soon" className="t3" style={{ fontSize: 12, textAlign: "center", margin: "8px 0 10px" }}>Orders go live once World trading is switched on. You can post your call now.</p>
          <button className="cta2" disabled={busy || !(amount > 0)} onClick={callOnly}>{busyCall ? "Posting…" : `Post call: ${o.label} (no trade)`}</button>
        </>
      )}
    </Sheet>
  );
}
