/** Add money in naira: amount → rate, fee, "You get $X USDC" → deposit → status tracker. Demo mode is labelled. */
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useRequireAuth } from "../lib/wallet";
import { Sheet } from "./ui";

const PRESETS = [5000, 10000, 20000, 50000];
const STEPS: [string, string][] = [["awaiting_payment", "Waiting for your transfer"], ["payment_received", "Naira received"],
  ["sending_usdc", "Sending USDC to your wallet"], ["completed", "USDC in your wallet"]];
const naira = (v: number) => `₦${Math.round(v).toLocaleString("en-NG")}`;

type Q = Awaited<ReturnType<typeof api.rampQuote>>;
type D = Awaited<ReturnType<typeof api.rampDeposit>>;

export function DepositSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const requireAuth = useRequireAuth();
  const [ngn, setNgn] = useState(10000);
  const [q, setQ] = useState<Q | null>(null);
  const [dep, setDep] = useState<D | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (open) { setDep(null); setErr(null); } }, [open]);
  useEffect(() => {
    if (!open || !(ngn > 0)) return;
    let live = true;
    const t = setTimeout(() => api.rampQuote(ngn).then((x) => live && setQ(x)).catch(() => live && setQ(null)), 250);
    return () => { live = false; clearTimeout(t); };
  }, [open, ngn]);
  useEffect(() => {
    if (!dep || ["completed", "failed", "expired"].includes(dep.status)) return;
    const t = setInterval(() => api.rampDeposit(dep.id).then(setDep).catch(() => undefined), 3000);
    return () => clearInterval(t);
  }, [dep]);

  async function go() {
    setErr(null);
    if (!(await requireAuth())) return;
    setBusy(true);
    try {
      const r = await api.rampStart(ngn);
      setDep(r.deposit);
      if (r.next.type === "redirect" && r.next.url) window.open(r.next.url, "_blank", "noopener");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't start the deposit."); }
    finally { setBusy(false); }
  }

  const demo = q?.demo ?? true;
  const inRange = q ? ngn >= q.min_ngn && ngn <= q.max_ngn : true;
  return (
    <Sheet open={open} onClose={onClose} title="Add money">
      {demo && <div className="demo-badge" role="note">Demo deposit · no real money moves</div>}
      {!dep ? (
        <>
          <label className="t3" style={{ fontSize: 12, fontWeight: 700 }}>You pay (naira)
            <input className="inp tnum" inputMode="numeric" value={ngn ? ngn.toLocaleString("en-NG") : ""}
              onChange={(e) => setNgn(parseInt(e.target.value.replace(/[^0-9]/g, ""), 10) || 0)} style={{ fontSize: 22, height: 54, fontWeight: 800 }} />
          </label>
          <div className="stakes">{PRESETS.map((p) => <button key={p} className={ngn === p ? "on" : ""} onClick={() => setNgn(p)}>{naira(p)}</button>)}</div>
          <div style={{ marginTop: 6 }}>
            {q?.priced_by_provider ? (
              <div className="note">Fonbnk shows the exact rate and fee on the next screen before you pay.</div>
            ) : (
              <>
                <div className="kv2"><span className="t3">Rate</span><b className="tnum">{q ? `${naira(q.rate)} = $1` : "—"}</b></div>
                <div className="kv2"><span className="t3">Fee</span><b className="tnum">{q ? naira(q.fee_ngn) : "—"}</b></div>
                <div className="kv2"><span className="t3">You get</span><b className="win tnum">{q ? `$${q.usdc_out.toFixed(2)} USDC` : "—"}</b></div>
              </>
            )}
            {q && !inRange && <div className="note warn">Deposits are {naira(q.min_ngn)} to {naira(q.max_ngn)}.</div>}
          </div>
          {err && <div className="note warn" role="alert">{err}</div>}
          <button className="cta" disabled={busy || !q || !inRange} onClick={go}>{busy ? "Starting…" : demo ? `Start demo deposit · ${naira(ngn)}` : `Continue to pay ${naira(ngn)}`}</button>
          <p className="t3" style={{ fontSize: 12, textAlign: "center", margin: "10px 0 0" }}>Bank transfer in naira via Fonbnk. USDC lands in your Solana wallet.</p>
        </>
      ) : (
        <>
          <div className="kv2"><span className="t3">Deposit</span><b className="tnum">{naira(dep.ngn_amount)}</b></div>
          <div className="kv2"><span className="t3">You get</span><b className="win tnum">${dep.usdc_out.toFixed(2)} USDC</b></div>
          <ol className="ramp-steps" aria-label="Deposit status">
            {STEPS.map(([k, label], i) => {
              const at = STEPS.findIndex(([s]) => s === dep.status);
              const state = dep.status === "failed" || dep.status === "expired" ? (i === 0 ? "bad" : "todo") : i < at ? "done" : i === at ? (k === "completed" ? "done" : "now") : "todo";
              return <li key={k} className={state}><i aria-hidden />{label}</li>;
            })}
          </ol>
          {(dep.status === "failed" || dep.status === "expired") && <div className="note warn">This deposit {dep.status === "failed" ? "failed" : "expired"}. No USDC was sent.</div>}
          {dep.demo && dep.status === "awaiting_payment" && <div className="note">Demo: in a real deposit you'd see Fonbnk's bank details here and send the transfer from your bank app.</div>}
          <button className="cta2" style={{ marginTop: 12 }} onClick={onClose}>{dep.status === "completed" ? "Done" : "Close (it keeps going)"}</button>
        </>
      )}
    </Sheet>
  );
}
