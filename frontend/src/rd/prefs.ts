/** theme (System/Dark/Light), price format (Odds/¢), currency (₦/$).
 * Persisted in localStorage and, when logged in, in the profile (/api/me/prefs). One store, many subscribers. */
import { useEffect, useState } from "react";

export type ThemePref = "system" | "dark" | "light";
export type PriceFmt = "odds" | "cents";
export type Currency = "NGN" | "USD";
export type CardStyle = "team" | "colour" | "classic";
interface Prefs { theme: ThemePref; price_format: PriceFmt; currency: Currency; pro_mode: boolean; card_style: CardStyle }

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};

let state: Prefs = {
  theme: (ls.get("pally_theme") as ThemePref) || "light",
  price_format: (ls.get("pally_price_fmt") as PriceFmt) || "cents",
  currency: (ls.get("pally_currency") as Currency) || "USD",
  pro_mode: ls.get("pally_pro") === "1",
  card_style: (ls.get("pally_card_style") as CardStyle) || "team",
};
let fx: number | null = null;
const subs = new Set<(p: Prefs) => void>();
const emit = () => subs.forEach((f) => f(state));

function applyTheme(t: ThemePref) {
  const dark = t === "dark" || (t === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0F0F14" : "#F4EEE2");
}

/** Called once by the shell: geo defaults (Odds + ₦ in NG; Odds in GH/KE), then the profile if logged in. */
export function initPrefs(country: string | null | undefined, authenticated: boolean) {
  const c = (country || "").toUpperCase();
  if (!ls.get("pally_price_fmt")) state = { ...state, price_format: ["NG", "GH", "KE"].includes(c) ? "odds" : "cents" };
  if (!ls.get("pally_currency")) state = { ...state, currency: ["NG", "GH"].includes(c) ? "NGN" : "USD" };
  applyTheme(state.theme);
  document.documentElement.classList.toggle("pro", state.pro_mode);
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => state.theme === "system" && applyTheme("system"));
  emit();
  void authenticated;
}

function persistLocal() {
  ls.set("pally_theme", state.theme); ls.set("pally_price_fmt", state.price_format); ls.set("pally_currency", state.currency); ls.set("pally_pro", state.pro_mode ? "1" : "0"); ls.set("pally_card_style", state.card_style);
}

export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K], authenticated: boolean) {
  state = { ...state, [k]: v };
  persistLocal();
  if (k === "theme") applyTheme(v as ThemePref);
  if (k === "pro_mode") document.documentElement.classList.toggle("pro", !!v);
  emit();
  void authenticated;
}

export function usePrefs(): Prefs & { fx: number | null } {
  const [p, setP] = useState(state);
  useEffect(() => { subs.add(setP); setP(state); return () => { subs.delete(setP); }; }, []);
  return { ...p, fx };
}

/** §4.10: odds = 1/p (2 dp; < 1¢ → "99+"); ¢ = cents with up to 1 decimal. */
export function formatPrice(p: number | null | undefined, fmt: PriceFmt): string {
  if (p == null || !isFinite(p) || p <= 0) return "—";
  if (fmt === "odds") return p < 0.01 ? "99+" : (1 / p).toFixed(2);
  const c = Math.round(p * 1000) / 10;
  return `${c % 1 === 0 ? c.toFixed(0) : c.toFixed(1)}¢`;
}

/** Money in the display currency. ₦ is an estimate from the live rate ("≈"); trades settle in USDC/pUSD. */
export function formatMoney(usd: number | null | undefined, cur: Currency, rate: number | null, opts: { approx?: boolean; dp?: number } = {}): string {
  if (usd == null || !isFinite(usd)) return cur === "NGN" ? "₦—" : "$—";
  if (cur === "NGN" && rate) {
    const n = usd * rate;
    return `${opts.approx === false ? "" : "≈"}₦${n.toLocaleString("en-NG", { maximumFractionDigits: opts.dp ?? (n >= 100 ? 0 : 2), minimumFractionDigits: opts.dp ?? (n >= 100 ? 0 : 2) })}`;
  }
  return `$${usd.toLocaleString("en-US", { maximumFractionDigits: opts.dp ?? 2, minimumFractionDigits: opts.dp ?? 2 })}`;
}

export function compactUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${Math.round(v / 1e3)}K`;
  return `$${Math.round(v)}`;
}
