// Share cards (1200x630) for calls and friend-vs-friend challenges.
// GET /og/c/:id -> /api/og?kind=call&id=…    GET /og/x/:slug -> /api/og?kind=fvf&id=…
import { ImageResponse } from "@vercel/og";
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const font = (f) => readFileSync(join(process.cwd(), "api/_fonts", f));
const FONTS = [
  { name: "Inter", data: font("Inter-SemiBold.ttf"), weight: 600, style: "normal" },
  { name: "Inter", data: font("Inter-ExtraBold.ttf"), weight: 800, style: "normal" },
  { name: "Fraunces", data: font("Fraunces-wordmark.woff"), weight: 700, style: "normal" },
];
const C = { bg: "#F4EEE2", card: "#FDFBF6", ink: "#1F1B16", ink2: "#4A4239", ink3: "#6E6253", line: "#E3D8C5",
  yes: "#2F6B4F", yesTint: "#E3EDE3", no: "#B4532A", noTint: "#F7E4D8", dot: "#B0476A", plum: "#4B3A6E" };

// h("div", {style}, ...children) with display:flex by default (satori needs it on multi-child nodes)
const h = (type, style = {}, ...children) =>
  React.createElement(type, { style: type === "span" ? style : { display: "flex", ...style } }, ...children.filter((c) => c !== null && c !== undefined && c !== false));

const who = (u) => (u ? (u.handle ? `@${u.handle}` : `${u.wallet.slice(0, 4)}…${u.wallet.slice(-4)}`) : "someone");
const cents = (p) => `${Math.round(p * 1000) / 10}¢`;
const usd = (v) => `$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function frame(body, footer) {
  return h("div", { width: 1200, height: 630, flexDirection: "column", background: C.bg, padding: "40px 52px", fontFamily: "Inter" },
    h("div", { alignItems: "baseline", justifyContent: "space-between" },
      h("div", { fontFamily: "Fraunces", fontSize: 54, color: C.ink, letterSpacing: -2 }, "pally", h("span", { color: C.dot }, ".")),
      h("div", { fontSize: 24, color: C.ink3, fontWeight: 600 }, "World markets on Solana")),
    h("div", { flex: 1, marginTop: 20, background: C.card, border: `2px solid ${C.line}`, borderRadius: 30, padding: "30px 40px" }, body),
    h("div", { marginTop: 16, fontSize: 24, color: C.ink2, fontWeight: 600 }, footer));
}

function callCard(c) {
  const yes = c.side === "YES";
  const settled = c.status === "won" || c.status === "lost";
  const initial = (c.user?.handle || c.user?.wallet || "?")[0].toUpperCase();
  const stats = [`${usd(c.amount)} @ ${cents(c.price)}`];
  if (c.price_to_beat) stats.push(`To beat ${usd(c.price_to_beat)}`);
  if (c.copies + c.fades > 0) stats.push(`${c.copies} copied · ${c.fades} faded`);
  return frame(
    h("div", { flexDirection: "column", flex: 1 },
      h("div", { alignItems: "center", gap: 18 },
        h("div", { width: 52, height: 52, borderRadius: 26, background: C.plum, color: "#fff", fontSize: 26, fontWeight: 800, alignItems: "center", justifyContent: "center" }, initial),
        h("div", { fontSize: 30, fontWeight: 800, color: C.ink }, who(c.user)),
        h("div", { fontSize: 26, color: C.ink3, fontWeight: 600 }, "called")),
      h("div", { alignItems: "center", gap: 24, marginTop: 18 },
        h("div", { padding: "6px 28px", borderRadius: 18, background: yes ? C.yesTint : C.noTint, color: yes ? C.yes : C.no, fontSize: 60, fontWeight: 800, letterSpacing: -2 }, c.outcome_label.toUpperCase()),
        settled ? h("div", { fontSize: 40, fontWeight: 800, color: c.status === "won" ? C.yes : C.no }, c.status === "won" ? "WON" : "LOST") : null),
      h("div", { fontSize: 38, fontWeight: 800, color: C.ink, marginTop: 18, lineHeight: 1.15 }, clip(c.question, 80)),
      h("div", { gap: 34, marginTop: "auto", fontSize: 26, color: C.ink2, fontWeight: 600 },
        ...stats.map((s) => h("div", {}, s)),
        c.pnl != null ? h("div", { color: c.pnl >= 0 ? C.yes : C.no }, `${c.pnl >= 0 ? "+" : "−"}${usd(Math.abs(c.pnl))}`) : null)),
    settled ? `${who(c.user)} ${c.status === "won" ? "called it" : "missed this one"} · pally` : "Copy it or fade it on pally");
}

function seat(name, side, color) {
  return h("div", { flexDirection: "column", alignItems: "center", gap: 10, width: 360 },
    h("div", { width: 96, height: 96, borderRadius: 48, background: color, color: "#fff", fontSize: 48, fontWeight: 800, alignItems: "center", justifyContent: "center" }, name === "Open seat" ? "?" : name.replace("@", "")[0]?.toUpperCase() || "?"),
    h("div", { fontSize: 34, fontWeight: 800, color: C.ink }, clip(name, 18)),
    h("div", { fontSize: 28, fontWeight: 800, color }, side === "YES" ? "Yes / Up" : "No / Down"));
}

function fvfCard(f) {
  const other = f.creator.side === "YES" ? "NO" : "YES";
  const oppSide = f.opponent?.side ?? other;
  return frame(
    h("div", { flexDirection: "column", flex: 1, alignItems: "center" },
      h("div", { fontSize: 24, fontWeight: 800, color: C.ink3, letterSpacing: 3 }, `FRIEND VS FRIEND · ${usd(f.stake)}`),
      h("div", { fontSize: 36, fontWeight: 800, color: C.ink, marginTop: 10, textAlign: "center", lineHeight: 1.15 }, clip(f.question, 70)),
      h("div", { alignItems: "center", justifyContent: "center", marginTop: "auto", gap: 30 },
        seat(who(f.creator), f.creator.side, f.creator.side === "YES" ? C.yes : C.no),
        h("div", { fontSize: 54, fontWeight: 800, color: C.ink3 }, "VS"),
        seat(f.opponent ? who(f.opponent) : "Open seat", oppSide, oppSide === "YES" ? C.yes : C.no))),
    f.opponent ? "Pick a side and back your friend on pally" : "Open seat. Take the other side on pally");
}

const fallback = () => frame(h("div", { fontSize: 56, fontWeight: 800, color: C.ink, alignItems: "center" }, "Social prediction markets on Solana"), "Call it, copy it, fade it.");

export async function GET(req) {
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind");
  const id = (url.searchParams.get("id") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  let el = fallback();
  try {
    if (id && (kind === "call" || kind === "fvf")) {
      const r = await fetch(`${url.origin}/api/${kind === "call" ? "calls" : "fvf"}/${id}`, { headers: { accept: "application/json" } });
      if (r.ok) el = kind === "call" ? callCard(await r.json()) : fvfCard(await r.json());
    }
  } catch {
    // generic card
  }
  return new ImageResponse(el, { width: 1200, height: 630, fonts: FONTS,
    headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=600" } });
}
