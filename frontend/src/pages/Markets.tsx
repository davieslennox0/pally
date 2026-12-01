import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTrade } from "../App";
import { MarketCard, UpDownCard } from "../components/MarketCards";
import { ISearch } from "../components/icons";
import { Banner, Chips, FooterNote, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";

type Cat = "all" | "crypto" | "sports" | "politics" | "culture";
const CATS: { id: Cat; label: string }[] = [
  { id: "all", label: "All" }, { id: "crypto", label: "Crypto" }, { id: "sports", label: "Sports" },
  { id: "politics", label: "Politics" }, { id: "culture", label: "Culture" },
];

export default function Markets() {
  const [sp, setSp] = useSearchParams();
  const cat = (CATS.find((c) => c.id === sp.get("c"))?.id ?? "all") as Cat;
  const [q, setQ] = useState("");
  const now = useNow();
  const live = useLivePrices();
  const trade = useTrade();
  const r = usePoll(`mk:${cat}`, () => api.markets(cat, 200).then((x) => x.markets), 10000);
  const ms = (r.data ?? []).filter((m) => !q.trim() || m.question.toLowerCase().includes(q.trim().toLowerCase()));
  const pick = (m: (typeof ms)[number], side: "YES" | "NO") => trade({ market: m, side });
  return (
    <div className="page2">
      <label className="search">
        <ISearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search World markets" aria-label="Search markets" />
      </label>
      <Chips label="Categories" items={CATS} value={cat} onChange={(c) => setSp(c === "all" ? {} : { c }, { replace: true })} />
      <div style={{ height: 12 }} />
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load markets.</Banner>
        : !r.data ? <div className="pcards"><Skel h={140} r={16} /><Skel h={140} r={16} /><Skel h={140} r={16} /></div>
          : !ms.length ? <div className="empty2">Nothing open here right now.</div>
            : <div className="pcards">{ms.map((m) => m.extra.updown_asset
              ? <UpDownCard key={m.id} m={m} live={live[m.extra.updown_asset]} now={now} onPick={pick} />
              : <MarketCard key={m.id} m={m} now={now} onPick={pick} />)}</div>}
      <FooterNote />
    </div>
  );
}
