import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { IX } from "./icons";

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet2-wrap" role="dialog" aria-modal="true" aria-label={title}>
      <button className="sheet2-scrim" aria-label="Close" onClick={onClose} />
      <div className="sheet2">
        <div className="sheet2-h"><h2>{title}</h2><button className="icon44" aria-label="Close" onClick={onClose}><IX size={20} /></button></div>
        <div className="sheet2-b">{children}</div>
      </div>
    </div>
  );
}

export function SectionHeader({ title, live, right }: { title: string; live?: boolean; right?: ReactNode }) {
  return <div className="sec-h"><h2>{live && <i className="live-dot" aria-hidden />}{title}</h2>{right}</div>;
}

export function Chips<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips-x" role="tablist" aria-label={label}>
      {items.map((c) => <button key={c.id} role="tab" aria-selected={value === c.id} className={value === c.id ? "on" : ""} onClick={() => onChange(c.id)}>{c.label}</button>)}
    </div>
  );
}

export const Skel = ({ h, r = 12 }: { h: number; r?: number }) => <span className="skel" style={{ height: h, borderRadius: r, width: "100%" }} aria-hidden />;

export function Banner({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return <div className="banner-x" role="alert">{children}{onRetry && <button className="sec-a" onClick={onRetry}>Retry</button>}</div>;
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4, background: `linear-gradient(135deg, hsl(${h} 70% 58%), hsl(${(h + 70) % 360} 70% 48%))` }} aria-hidden>
      {name.replace(/^@/, "").slice(0, 1).toUpperCase()}
    </span>
  );
}

/** Kept for call sites; the notice is now the one-time Agree popup (Disclaimer). */
export function FooterNote() {
  return null;
}

const AGREED = "pally_agreed_v1";

/** First-visit notice. Tapping Agree hides it for good on this device. */
export function Disclaimer() {
  const [show, setShow] = useState(() => { try { return localStorage.getItem(AGREED) !== "1"; } catch { return false; } });
  if (!show) return null;
  const agree = () => { try { localStorage.setItem(AGREED, "1"); } catch { /* private mode */ } setShow(false); };
  return (
    <div className="sheet2-wrap" role="dialog" aria-modal="true" aria-label="Before you start">
      <div className="sheet2-scrim" />
      <div className="sheet2" style={{ padding: "22px 20px calc(20px + var(--safe-b, 0px))" }}>
        <span className="mark" style={{ minHeight: 0 }}>pally<i>.</i></span>
        <p className="t2" style={{ fontSize: 15, lineHeight: 1.5, margin: "12px 0 18px" }}>
          Markets by World on Solana. Pay in USDC; winnings settle in CASH, World's dollar stablecoin (1 CASH = $1). Pally never holds your keys.
        </p>
        <p className="t2" style={{ fontSize: 14, lineHeight: 1.5, margin: "-6px 0 18px" }}>
          Leverage (up to 5x, person against person) runs on Solana devnet with free test dollars (pUSDC). <Link to="/how" className="link2" onClick={agree}>How it works</Link>
        </p>
        <button className="cta" onClick={agree}>Agree</button>
      </div>
    </div>
  );
}
