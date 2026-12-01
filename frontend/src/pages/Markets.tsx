/** All markets: search + category chips, league-grouped rows. */
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTrade } from "../App";
import { FmtIcon, MarketRow } from "../components/MarketCards";
import { ISearch } from "../components/icons";
import { Banner, Chips, FooterNote, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";
import { groupByLeague } from "./Home";

type Cat = "sports" | "politics" | "economy" | "culture";
const CATS: { id: Cat; label: string }[] = [{ id: "sports", label: "Sports" }, { id: "politics", label: "Politics" }, { id: "economy", label: "Economy" }, { id: "culture", label: "Culture" }];

export default function Markets() {
  const [sp, setSp] = useSearchParams();
  const cat = (CATS.find((c) => c.id === sp.get("c"))?.id ?? "sports") as Cat;
  const [q, setQ] = useState("");
  const now = useNow();
  const trade = useTrade();
  const showAll = sp.get("all") === "1";
  const r = usePoll(`mk:${cat}:${showAll}`, () => api.markets(cat, 200, showAll).then((x) => x.markets), 20000);
  const ms = (r.data ?? []).filter((m) => !q.trim() || m.question.toLowerCase().includes(q.trim().toLowerCase()) || (m.extra.league || "").toLowerCase().includes(q.trim().toLowerCase()));
  const groups = useMemo(() => groupByLeague(ms), [ms]);
  const pick = (m: Market, side: "YES" | "NO") => trade({ market: m, side });
  return (
    <div className="page2">
      <label className="search">
        <ISearch size={18} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search teams, players, markets" aria-label="Search markets" autoFocus />
      </label>
      <Chips label="Categories" items={CATS} value={cat} onChange={(c) => setSp({ c, ...(showAll ? { all: "1" } : {}) }, { replace: true })} />
      <SectionHeader title={CATS.find((c) => c.id === cat)!.label} right={<FmtIcon />} />
      <label className="row t2" style={{ gap: 8, fontSize: 13, fontWeight: 700, margin: "-4px 0 8px" }}>
        <input type="checkbox" checked={showAll} onChange={(e) => setSp({ c: cat, ...(e.target.checked ? { all: "1" } : {}) }, { replace: true })} />
        Show all (including markets with no trades yet)
      </label>
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load markets.</Banner>
        : !r.data ? <div className="list"><Skel h={68} /><Skel h={68} /><Skel h={68} /></div>
          : !ms.length ? <div className="empty2">{showAll ? "Nothing matches." : "No traded markets here yet. Tick Show all to see every market."}</div>
            : groups.map(([lg, xs]) => (
              <div key={lg}><div className="league-h">{lg}</div>
                <div className="list">{xs.map((m) => <MarketRow key={m.id} m={m} now={now} onPick={pick} hideLeague />)}</div></div>
            ))}
      <FooterNote />
    </div>
  );
}
