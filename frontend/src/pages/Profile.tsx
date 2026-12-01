import { useParams } from "react-router-dom";
import { CallCard } from "../components/Calls";
import { Avatar, Banner, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { pct, shortAddr, signed, useNow, who } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Call, User } from "../lib/types";
import { useAuth, useRequireAuth } from "../lib/wallet";
import { useCopyFade } from "./Feed";

export function ProfileView({ user, calls, onFollow, self }: { user: User; calls: Call[]; onFollow?: () => void; self?: boolean }) {
  const now = useNow();
  const cf = useCopyFade();
  const s = user.stats;
  return (
    <>
      <div className="hero2" style={{ textAlign: "center" }}>
        <div style={{ display: "grid", placeItems: "center" }}><Avatar name={who(user)} size={64} /></div>
        <h1 className="h1" style={{ margin: "10px 0 2px" }}>{who(user)}</h1>
        <div className="t3 tnum" style={{ fontSize: 12 }}>{shortAddr(user.wallet)}</div>
        <div className="hero2-stats">
          <span><b className="tnum">{s?.open ?? 0}</b>open</span>
          <span><b className="tnum">{pct(s?.win_rate)}</b>win rate</span>
          <span><b className={`tnum ${(s?.pnl ?? 0) >= 0 ? "gain" : "loss"}`}>{signed(s?.pnl ?? 0)}</b>PnL (CASH)</span>
          <span><b className="tnum">{user.followers ?? 0}</b>followers</span>
        </div>
        {!self && onFollow && <button className={`rd-btn ${user.you_follow ? "line" : "ink"}`} style={{ marginTop: 14 }} onClick={onFollow}>{user.you_follow ? "Following" : "Follow"}</button>}
      </div>
      <SectionHeader title="Calls" />
      {!calls.length ? <div className="empty2">No calls yet.</div>
        : <div className="pcards">{calls.map((c) => <CallCard key={c.id} c={c} now={now} onCopy={self ? undefined : (x) => cf(x, "copy")} onFade={self ? undefined : (x) => cf(x, "fade")} />)}</div>}
    </>
  );
}

export default function Profile() {
  const { key = "" } = useParams();
  const { user: me } = useAuth();
  const requireAuth = useRequireAuth();
  const r = usePoll(`u:${key}`, () => api.user(key), 20000);
  async function follow() { if (await requireAuth()) { await api.follow(key).catch(() => undefined); void r.reload(); } }
  return (
    <div className="page2">
      {r.err && !r.data ? <Banner onRetry={r.reload}>{r.err}</Banner> : !r.data ? <Skel h={220} r={20} />
        : <ProfileView user={r.data.user} calls={r.data.calls} onFollow={follow} self={me?.id === r.data.user.id} />}
    </div>
  );
}
