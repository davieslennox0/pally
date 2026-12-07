/** Shared leverage UI: network pills, band bar, the sign-and-send hook. */
import { useCallback, useState } from "react";
import { useAuth } from "../lib/wallet";
import { c, signAndSend, type LevRow, type LevSide } from "./api";

export function DevnetPill() {
  return <span className="net-pill dev" title="Solana devnet with Pally test dollars (pUSDC). No real money.">DEVNET · pUSDC</span>;
}

export function MainnetPill() {
  return <span className="net-pill main" title="Solana mainnet, real USDC">MAINNET · USDC</span>;
}

/** Band bar: lower edge → upper edge, entry tick, mark dot. The side's winning direction is tinted. */
export function BandBar({ r, side, mark }: { r: Pick<LevRow, "lower_bps" | "upper_bps" | "entry_bps">; side: LevSide; mark?: number | null }) {
  const span = Math.max(1, r.upper_bps - r.lower_bps);
  const at = (v: number) => `${Math.min(100, Math.max(0, ((v - r.lower_bps) / span) * 100))}%`;
  const entry = at(r.entry_bps);
  return (
    <div className="band" aria-label={`Band ${c(r.lower_bps)} to ${c(r.upper_bps)}, entry ${c(r.entry_bps)}${mark != null ? `, now ${c(mark)}` : ""}`}>
      <div className="band-track">
        <span className={`band-fill ${side === "long" ? "up" : "down"}`} style={side === "long" ? { left: entry, right: 0 } : { left: 0, width: entry }} />
        <span className="band-entry" style={{ left: entry }} />
        {mark != null && <span className="band-mark" style={{ left: at(mark) }} />}
      </div>
      <div className="band-lbl tnum"><span>{c(r.lower_bps)}</span><span>entry {c(r.entry_bps)}{mark != null ? ` · now ${c(mark)}` : ""}</span><span>{c(r.upper_bps)}</span></div>
    </div>
  );
}

type Stage = "" | "building" | "signing" | "confirming";
export const STAGE: Record<Stage, string> = { "": "", building: "Preparing…", signing: "Check your wallet…", confirming: "Confirming on devnet…" };

/** Build (server) → sign (wallet) → relay + confirm. Returns the signature, or null on error (err is set). */
export function useLevTx() {
  const { wallet, signTransaction, connect } = useAuth();
  const [stage, setStage] = useState<Stage>("");
  const [err, setErr] = useState<string | null>(null);
  const run = useCallback(async (build: (wallet: string) => Promise<{ tx: string }>) => {
    setErr(null);
    if (!wallet || !signTransaction) { connect(); return null; }
    try {
      setStage("building");
      const { tx } = await build(wallet);
      setStage("signing");
      const sig = await signAndSend(tx, async (b) => { const s = await signTransaction(b); setStage("confirming"); return s; });
      return sig;
    } catch (e) {
      const m = e instanceof Error ? e.message : "Something went wrong.";
      setErr(/reject|denied|cancel/i.test(m) ? "You cancelled in your wallet." : m);
      return null;
    } finally { setStage(""); }
  }, [wallet, signTransaction, connect]);
  return { run, stage, busy: stage !== "", err, setErr };
}
