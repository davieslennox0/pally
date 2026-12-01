import { useNavigate } from "react-router-dom";
import { useTrade } from "../App";
import { Stories } from "../components/Calls";
import { MarketCard, UpDownCard } from "../components/MarketCards";
import { Banner, FooterNote, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { useLivePrices, usePoll } from "../lib/hooks";
import type { Market } from "../lib/types";

const ORDER = ["BTC", "ETH", "SOL", "XRP", "HYPE"];

export default function Home() {
  const now = useNow();
  const nav = useNavigate();
  const trade = useTrade();
  const live = useLivePrices();
  const markets = usePoll("home", () => api.markets("all", 80).then((r) => r.markets), 10000);
  const feed = usePoll("feed", () => api.feed(), 15000);
  const ms = markets.data ?? [];
  const updown = ms.filter((m) => m.extra.updown_asset && m.end_date && new Date(m.end_date).getTime() > now)
    .sort((a, b) => (a.end_date! < b.end_date! ? -1 : 1) || ORDER.indexOf(a.extra.updown_asset!) - ORDER.indexOf(b.extra.updown_asset!));
  // One hero per asset: the window closing soonest.
  const heroes: Market[] = [];
  for (const m of updown) if (!heroes.some((h) => h.extra.updown_asset === m.extra.updown_asset)) heroes.push(m);
  heroes.sort((a, b) => ORDER.indexOf(a.extra.updown_asset!) - ORDER.indexOf(b.extra.updown_asset!));
  const rest = ms.filter((m) => !m.extra.updown_asset).slice(0, 8);
  const pick = (m: Market, side: "YES" | "NO") => trade({ market: m, side });

  return (
    <div className="page2">
      <Stories calls={feed.data?.stories ?? []} onOpen={(c) => nav(`/c/${c.id}`)} />
      <SectionHeader title="Up or Down" live />
      {markets.err && !markets.data ? <Banner onRetry={markets.reload}>Couldn't load markets.</Banner>
        : !markets.data ? <div className="hcar"><Skel h={250} r={20} /><Skel h={250} r={20} /></div>
          : !heroes.length ? <div className="empty2">No Up/Down windows open right now.</div>
            : <div className="hcar">{heroes.map((m) => <UpDownCard key={m.id} m={m} live={live[m.extra.updown_asset!]} now={now} onPick={pick} />)}</div>}
      {rest.length > 0 && (
        <>
          <SectionHeader title="Trending on World" right={<button className="sec-a" onClick={() => nav("/markets")}>All markets</button>} />
          <div className="pcards">{rest.map((m) => <MarketCard key={m.id} m={m} now={now} onPick={pick} />)}</div>
        </>
      )}
      <FooterNote />
    </div>
  );
}
