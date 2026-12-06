/** Up/Down: World's 5-minute (and 15m / 1h) crypto markets on their own page. */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTrade } from "../App";
import { MarketRow, UpDownCard } from "../components/MarketCards";
import { Banner, Chips, FooterNote, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow, usd, windowLabel } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";

const MAIN = ["BTC", "ETH", "SOL"];
const MORE = ["XRP", "HYPE"];

export default function UpDown() {
  const now = useNow();
  const trade = useTrade();
  const live = useLivePrices();
  const [sp, setSp] = useSearchParams();
  const r = usePoll("ud-page", () => api.markets("crypto", 100).then((x) => x.markets), 10000);
  const all = useMemo(() => (r.data ?? []).filter((m) => m.extra.updown_asset && m.end_date && new Date(m.end_date).getTime() > now), [r.data, now]);
  const [more, setMore] = useState(() => MORE.includes(sp.get("a") || ""));
  const assets = [...MAIN, ...(more ? MORE : [])].filter((a) => all.some((m) => m.extra.updown_asset === a));
  const asset = sp.get("a") && assets.includes(sp.get("a")!) ? sp.get("a")! : assets[0] ?? "BTC";
  const mine = all.filter((m) => m.extra.updown_asset === asset);
  const windows = [...new Set(mine.map((m) => windowLabel(m) || "?"))].sort((a, b) => toMin(a) - toMin(b));
  const win = sp.get("w") && windows.includes(sp.get("w")!) ? sp.get("w")! : windows[0];
  const list = mine.filter((m) => (windowLabel(m) || "?") === win).sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1));
  const hero = list[0];
  const pick = (m: Market, side: "YES" | "NO") => trade({ market: m, side });
  const lp = live[asset];

  return (
    <div className="page2">
      <h1 className="h1" style={{ marginTop: 14 }}>Up or Down</h1>
      <p className="t2" style={{ margin: "-6px 0 4px", fontSize: 14 }}>Will {asset} finish the window above the price it opened at? {lp ? <>Now <b className="tnum">{usd(lp.price)}</b>.</> : null}</p>
      <div className="row" style={{ gap: 8 }}>
        <div className="grow"><Chips label="Asset" items={(assets.length ? assets : MAIN).map((a) => ({ id: a, label: a }))} value={asset} onChange={(a) => setSp({ a }, { replace: true })} /></div>
        {!more && <button className="sec-a" style={{ marginTop: 12 }} onClick={() => setMore(true)}>Open more</button>}
      </div>
      {windows.length > 1 && <Chips label="Window" items={windows.map((w) => ({ id: w, label: w }))} value={win} onChange={(w) => setSp({ a: asset, w }, { replace: true })} />}
      <div style={{ height: 12 }} />
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load markets.</Banner>
        : !r.data ? <Skel h={280} r={20} />
          : !hero ? <div className="empty2">No {asset} windows open right now.</div>
            : <UpDownCard m={hero} live={lp} now={now} onPick={pick} />}
      {list.length > 1 && (
        <>
          <SectionHeader title="Also open" />
          <div className="list">{list.slice(1).map((m) => <MarketRow key={m.id} m={{ ...m, question: `${m.extra.updown_asset} ${windowLabel(m)} · to beat ${usd(m.extra.price_to_beat)}` }} now={now} onPick={pick} hideLeague />)}</div>
        </>
      )}
      <div className="note" style={{ marginTop: 16 }}>Price to beat is set by World when the window opens. The live price is Pyth on Solana. World resolves each window and pays winners automatically (in CASH, World's dollar stablecoin).</div>
      <FooterNote />
    </div>
  );
}

function toMin(w: string) {
  const n = parseInt(w, 10);
  return w.endsWith("h") ? n * 60 : n || 999;
}
