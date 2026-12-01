/** FvF hub: your challenges and open ones anyone can take. Start one from any market. */
import { Link } from "react-router-dom";
import { ISwords } from "../components/icons";
import { Avatar, Banner, SectionHeader, Skel } from "../components/ui";
import { api } from "../lib/api";
import { who } from "../lib/format";
import { usePoll } from "../lib/hooks";
import type { Fvf } from "../lib/types";
import { useAuth } from "../lib/wallet";

export const fvfLabel = (s: string) => ({ open: "OPEN", matched: "ON", yes_won: "YES WON", no_won: "NO WON", closed: "CLOSED" } as Record<string, string>)[s] ?? s.toUpperCase();

function Row({ f }: { f: Fvf }) {
  return (
    <Link to={`/x/${f.slug}`} className="mrow">
      <Avatar name={who(f.creator)} size={34} />
      <div className="mrow-l">
        <span className="mrow-meta">{who(f.creator)} vs {f.opponent ? who(f.opponent) : "open seat"} · ${f.stake}</span>
        <span className="mrow-q clamp2">{f.question}</span>
      </div>
      <span className={`tag ${f.status === "open" ? "yes" : "no"}`}>{fvfLabel(f.status)}</span>
    </Link>
  );
}

export default function FvfHub() {
  const { signedIn } = useAuth();
  const r = usePoll(`fvfs:${signedIn}`, () => api.fvfs(), 15000);
  return (
    <div className="page2">
      <div className="row" style={{ gap: 8, marginTop: 16 }}><ISwords size={22} /><h1 className="h1" style={{ margin: 0 }}>Friend vs friend</h1></div>
      <p className="t2" style={{ fontSize: 14 }}>Pick a side on any market and dare a friend to take the other. Spectators can back either side.</p>
      <Link to="/markets" className="cta">Start a challenge</Link>
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load challenges.</Banner> : !r.data ? <Skel h={160} r={16} /> : (
        <>
          {signedIn && <><SectionHeader title="Yours" />{r.data.mine.length ? <div className="list">{r.data.mine.map((f) => <Row key={f.slug} f={f} />)}</div> : <div className="empty2">No challenges yet.</div>}</>}
          <SectionHeader title="Open challenges" />
          {r.data.open.length ? <div className="list">{r.data.open.map((f) => <Row key={f.slug} f={f} />)}</div> : <div className="empty2">No open challenges right now.</div>}
        </>
      )}
    </div>
  );
}
