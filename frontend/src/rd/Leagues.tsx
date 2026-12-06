/** Every league World runs, grouped by sport, with logos and how many markets are open. */
import { Link } from "react-router-dom";
import { IBack } from "./icons";
import { hub, useCached, type League } from "./lib";
import { Banner, Skel } from "./ui";

export default function Leagues() {
  const r = useCached("leagues", () => hub.leagues());
  const bySport = new Map<string, League[]>();
  for (const l of r.data ?? []) bySport.set(l.sport, [...(bySport.get(l.sport) || []), l]);
  const order = [...bySport.entries()].sort((a, b) => Math.min(...a[1].map((x) => x.rank)) - Math.min(...b[1].map((x) => x.rank)) || b[1].length - a[1].length);
  return (
    <div className="page2">
      <Link to="/markets" className="back2"><IBack size={18} /> Markets</Link>
      <h1 className="h1" style={{ marginTop: 4 }}>All leagues</h1>
      {r.err && !r.data ? <Banner onRetry={r.reload}>Couldn't load leagues.</Banner>
        : !r.data ? <div className="lg-grid">{Array.from({ length: 9 }).map((_, i) => <Skel key={i} h={108} r={14} />)}</div>
          : order.map(([sport, ls]) => (
            <section key={sport} aria-label={sport}>
              <div className="set-h">{sport}</div>
              <div className="lg-grid">
                {ls.map((l) => (
                  <Link key={l.name} to={`/markets?l=${encodeURIComponent(l.name)}`} className={`lg-card ${l.open ? "" : "empty"}`}>
                    {l.logo ? <img src={l.logo} alt="" width={40} height={40} loading="lazy" /> : <span style={{ height: 40 }} />}
                    <b>{l.name}</b>
                    <small>{l.open ? `${l.open} markets` : "Nothing open now"}</small>
                  </Link>
                ))}
              </div>
            </section>
          ))}
      <p className="t3" style={{ fontSize: 12, marginTop: 16 }}>Markets by World on Solana.</p>
    </div>
  );
}
