import { useState } from "react";
import { Link } from "react-router-dom";
import { Avatar, Banner, Chips, Skel } from "../components/ui";
import { api } from "../lib/api";
import { pct, signed, who } from "../lib/format";
import { usePoll } from "../lib/hooks";

type By = "pnl" | "accuracy";

export default function Leaders() {
  const [by, setBy] = useState<By>("pnl");
  const r = usePoll(`lb:${by}`, () => api.leaderboard(by).then((x) => x.rows), 30000);
  return (
    <div className="page2">
      <h1 className="h1" style={{ marginTop: 16 }}>Top callers</h1>
      <Chips label="Rank by" items={[{ id: "pnl" as By, label: "PnL" }, { id: "accuracy" as By, label: "Accuracy" }]} value={by} onChange={setBy} />
      <div style={{ height: 12 }} />
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load the leaderboard.</Banner>
        : !r.data ? <Skel h={240} r={16} />
          : !r.data.length ? <div className="empty2">No settled calls yet. Rankings start when the first calls settle.</div>
            : <div className="list">{r.data.map((x, i) => (
              <Link key={x.user.wallet} to={`/u/${x.user.handle || x.user.wallet}`} className="mrow">
                <b className="tnum" style={{ width: 22, color: "var(--text-3)" }}>{i + 1}</b>
                <Avatar name={who(x.user)} size={34} />
                <span className="grow" style={{ fontWeight: 700 }}>{who(x.user)}<span className="t3" style={{ display: "block", fontSize: 12, fontWeight: 500 }}>{x.won}/{x.settled} won · {pct(x.accuracy)}</span></span>
                <b className={`tnum ${x.pnl >= 0 ? "gain" : "loss"}`}>{signed(x.pnl)}</b>
              </Link>))}</div>}
    </div>
  );
}
