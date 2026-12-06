/** Redesign component kit: price button, crest, section header, chips, Odds/¢ toggle, sheet, states. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSession } from "./session";
import { ILock, IX } from "./icons";
import { formatPrice, setPref, usePrefs } from "./prefs";
import { useSlip, type SlipLeg } from "./slip-ctx";
import { crestOf } from "./teams";

/** §4.5. Tapping adds the leg to the slip (or removes / swaps it). Flashes on price change without moving. */
export function PriceButton({ leg, size = "md", label, locked, bare }: { leg: SlipLeg | null; size?: "lg" | "md" | "row"; label: string; locked?: boolean; bare?: boolean }) {
  const { price_format } = usePrefs();
  const slip = useSlip();
  const prev = useRef<number | null>(leg?.price ?? null);
  const [flash, setFlash] = useState<"" | "up" | "down">("");
  useEffect(() => {
    const p = leg?.price ?? null;
    if (prev.current != null && p != null && p !== prev.current) {
      setFlash(p > prev.current ? "up" : "down");
      const t = setTimeout(() => setFlash(""), 600);
      prev.current = p;
      return () => clearTimeout(t);
    }
    prev.current = p;
  }, [leg?.price]);
  const off = locked || !leg;                                         // closed / unavailable -> lock
  const noTrade = !off && (leg!.price == null || leg!.price <= 0 || leg!.price >= 1);   // open, no trade yet
  const on = !!leg && slip.has(leg.marketId, leg.outcomeId);
  const price = off || noTrade ? "—" : formatPrice(leg!.price, price_format);
  return (
    <button type="button" className={`pb pb-${size} ${on ? "on" : ""} ${flash ? `flash-${flash}` : ""}`} disabled={off}
      aria-pressed={on} aria-label={off ? `${label} unavailable` : `${label} ${price}${on ? ", in slip, tap to remove" : ", add to slip"}`}
      onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (leg) slip.toggle(leg); }}>
      {!bare && <span className="pb-l">{label}</span>}
      <span className="pb-p tnum">{off ? <ILock size={14} /> : price}</span>
    </button>
  );
}

/** Team logo from the market data; falls back to a monogram crest if there's none or it fails. */
export function TeamCrest({ name, size = 28, logo }: { name: string; size?: number; logo?: string | null }) {
  const [broken, setBroken] = useState(false);
  if (logo && !broken) {
    return <span className="crest crest-img" style={{ width: size, height: size }} aria-hidden>
      <img src={logo} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBroken(true)} /></span>;
  }
  const c = crestOf(name);
  return <span className="crest" style={{ width: size, height: size, background: c.color, fontSize: size >= 44 ? 14 : 9 }} aria-hidden>{c.code}</span>;
}

export function SectionHeader({ title, live, action, onAction, right, delayed }: { title: string; live?: boolean; action?: string; onAction?: () => void; right?: ReactNode; delayed?: boolean }) {
  return (
    <div className="sec-h">
      <h2>{live && <i className="live-dot" aria-hidden />}{title}{delayed && <span className="delayed">delayed</span>}</h2>
      <div className="row" style={{ gap: 8 }}>{right}{action && <button className="sec-a" onClick={onAction}>{action}</button>}</div>
    </div>
  );
}

export function Chips<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string; icon?: string | null }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="chips-x" role="tablist" aria-label={label}>
      {items.map((c) => <button key={c.id} role="tab" aria-selected={value === c.id} className={value === c.id ? "on" : ""} onClick={() => onChange(c.id)}>
        {c.icon && <img className="chip-ic" src={c.icon} alt="" width={18} height={18} loading="lazy" />}{c.label}</button>)}
    </div>
  );
}

/** League heading with its logo. */
export function LeagueHead({ name, logo }: { name: string; logo?: string | null }) {
  return <div className="league-h">{logo && <img className="league-ic" src={logo} alt="" width={16} height={16} loading="lazy" />}{name}</div>;
}

/** Compact Odds/¢ toggle for section headers (): one 44px button that flips the format. */
export function FmtIcon() {
  const { price_format } = usePrefs();
  const { authenticated } = useSession();
  const next = price_format === "odds" ? "cents" : "odds";
  return (
    <button className="fmt-icon tnum" aria-label={`Price format: ${price_format === "odds" ? "odds" : "cents"}. Switch to ${next === "odds" ? "odds" : "cents"}`}
      onClick={() => setPref("price_format", next, authenticated)}>{price_format === "odds" ? "1.85" : "54¢"}</button>
  );
}

/** §4.10 global Odds | ¢ toggle. */
export function FmtToggle() {
  const { price_format } = usePrefs();
  const { authenticated } = useSession();
  return (
    <div className="seg-sm" role="radiogroup" aria-label="Price format">
      {(["odds", "cents"] as const).map((f) => (
        <button key={f} role="radio" aria-checked={price_format === f} className={price_format === f ? "on" : ""} onClick={() => setPref("price_format", f, authenticated)}>{f === "odds" ? "Odds" : "¢"}</button>
      ))}
    </div>
  );
}

export function Banner({ children, onRetry }: { children: ReactNode; onRetry?: () => void }) {
  return <div className="banner-x" role="alert">{children}{onRetry && <button className="sec-a" onClick={onRetry}>Retry</button>}</div>;
}

export function Skel({ h, r, w }: { h: number; r?: number; w?: number | string }) {
  return <span className="skel" style={{ height: h, borderRadius: r ?? 12, width: w ?? "100%" }} aria-hidden />;
}

/** Bottom sheet: --surface, radius 24 top, --scrim, slides up 220ms (instant under reduced motion). */
export function Sheet2({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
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

export function FooterNote() {
  return null;   // Pally shows this once, as the Agree popup
}
