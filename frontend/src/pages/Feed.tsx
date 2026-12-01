import { useNavigate } from "react-router-dom";
import { useTrade } from "../App";
import { CallCard, Stories } from "../components/Calls";
import { Banner, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Call } from "../lib/types";

/** Copy = same side, Fade = the other side. Opens the trade sheet on the call's market. */
export function useCopyFade() {
  const trade = useTrade();
  return async (c: Call, mode: "copy" | "fade") => {
    const m = await api.market(c.market_id).catch(() => null);
    if (!m) { alert("This market has closed."); return; }
    const side = mode === "copy" ? c.side : c.side === "YES" ? "NO" : "YES";
    trade({ market: m, side, from: { call: c, mode } });
  };
}

export default function Feed() {
  const now = useNow();
  const nav = useNavigate();
  const cf = useCopyFade();
  const f = usePoll("feed", () => api.feed(), 10000);
  return (
    <div className="page2">
      <Stories calls={f.data?.stories ?? []} onOpen={(c) => nav(`/c/${c.id}`)} />
      <SectionHeader title="Latest calls" />
      {f.err && !f.data ? <Banner onRetry={f.reload}>Couldn't load calls.</Banner>
        : !f.data ? <div className="pcards"><Skel h={150} r={16} /><Skel h={150} r={16} /></div>
          : !f.data.calls.length ? <div className="empty2">No calls yet. Pick a market and make the first one.</div>
            : <div className="pcards">{f.data.calls.map((c) => <CallCard key={c.id} c={c} now={now} onCopy={(x) => cf(x, "copy")} onFade={(x) => cf(x, "fade")} />)}</div>}
    </div>
  );
}
