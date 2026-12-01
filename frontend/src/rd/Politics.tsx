/** Politics & world hub. Questions verbatim from World; no editorialising. */
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PolCard } from "./cards";
import { IBack } from "./icons";
import { hub, useCached, useNow, type HubEvent } from "./lib";
import { Banner, Chips, FmtToggle, FooterNote, SectionHeader, Skel } from "./ui";

type Sub = "all" | "elections" | "geopolitics" | "economy" | "policy" | "africa";
const SUBS: { id: Sub; label: string }[] = [
  { id: "all", label: "All" }, { id: "elections", label: "Elections" }, { id: "geopolitics", label: "Geopolitics" },
  { id: "economy", label: "Economy" }, { id: "policy", label: "Policy" }, { id: "africa", label: "Africa" },
];
const AFRICA = ["africa", "nigeria", "kenya", "ghana", "south-africa", "egypt", "ethiopia", "morocco", "senegal", "uganda", "tanzania", "cameroon"];
const MATCH: Record<Exclude<Sub, "all">, (t: string[]) => boolean> = {
  elections: (t) => t.some((x) => /election|primar|nominee|mayor|parliament|presiden/.test(x)),
  geopolitics: (t) => t.some((x) => /geopolitic|war|ukraine|russia|israel|iran|gaza|china|taiwan|middle-east|nato|world/.test(x)),
  economy: (t) => t.some((x) => /econom|fed|inflation|rates|recession|gdp|tariff|finance|business/.test(x)),
  policy: (t) => t.some((x) => /policy|congress|senate|supreme-court|executive|bill|law|trump|courts|immigration/.test(x)),
  africa: (t) => t.some((x) => AFRICA.includes(x)),
};
const GROUPS: [string, (t: string[]) => boolean][] = [
  ["Africa", MATCH.africa],
  ["United States", (t) => t.some((x) => /united-states|us-|trump|congress|senate|white-house|supreme-court/.test(x))],
  ["Europe", (t) => t.some((x) => /europe|uk|france|french|germany|spain|italy|poland|eu\b|ukraine|russia/.test(x))],
  ["Middle East", (t) => t.some((x) => /middle-east|israel|iran|gaza|saudi|turkey|syria/.test(x))],
  ["Asia & Pacific", (t) => t.some((x) => /asia|china|taiwan|japan|korea|india|australia|philippines/.test(x))],
  ["Americas", (t) => t.some((x) => /canada|mexico|brazil|argentina|colombia|chile|venezuela|latin/.test(x))],
  ["Economy", MATCH.economy],
];

function uniq(...lists: (HubEvent[] | null)[]): HubEvent[] {
  const seen = new Set<string>(); const out: HubEvent[] = [];
  for (const l of lists) for (const e of l || []) if (!seen.has(e.id)) { seen.add(e.id); out.push(e); }
  return out;
}

export default function RdPolitics() {
  const nav = useNavigate();
  const now = useNow(60000);
  const [sub, setSub] = useState<Sub>("all");
  const main = useCached("events:politics:60", () => hub.events("politics", "volume24hr", 60).then((r) => r.events));
  const soon = useCached("events:politics:soon", () => hub.events("politics", "endDate", 12).then((r) => r.events));
  const africa = useCached("events:africa", () => hub.events("africa", "volume24hr", 20).then((r) => r.events).catch(() => []));
  const geo = useCached("events:geopolitics", () => hub.events("geopolitics", "volume24hr", 20).then((r) => r.events).catch(() => []));
  const econ = useCached("events:economy", () => hub.events("economy", "volume24hr", 20).then((r) => r.events).catch(() => []));

  const all = useMemo(() => uniq(main.data, geo.data, africa.data, econ.data), [main.data, geo.data, africa.data, econ.data]);
  const list = sub === "all" ? all : all.filter((e) => MATCH[sub](e.tags));
  const grouped = useMemo(() => {
    const out: [string, HubEvent[]][] = [];
    const used = new Set<string>();
    for (const [name, f] of GROUPS) {
      const xs = list.filter((e) => !used.has(e.id) && f(e.tags));
      xs.forEach((e) => used.add(e.id));
      if (xs.length) out.push([name, xs]);
    }
    const rest = list.filter((e) => !used.has(e.id));
    if (rest.length) out.push(["World", rest]);
    return out;
  }, [list]);
  const ending = (soon.data || []).filter((e) => sub === "all" || MATCH[sub](e.tags));

  return (
    <div className="page2">
      <button className="back2" onClick={() => (history.length > 1 ? nav(-1) : nav("/"))}><IBack size={18} />Back</button>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1 className="h1" style={{ margin: "2px 0 0" }}>Politics &amp; world</h1>
        <FmtToggle />
      </div>
      <Chips label="Topics" items={SUBS} value={sub} onChange={setSub} />

      <SectionHeader title="Ending soon" />
      {!soon.data ? <div className="hcar"><Skel h={170} r={16} /><Skel h={170} r={16} /></div>
        : ending.length ? <div className="hcar">{ending.map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>
          : <div className="empty2">Nothing ending soon here.</div>}

      {main.err && !main.data ? <div style={{ marginTop: 18 }}><Banner onRetry={main.reload}>Couldn't load prices</Banner></div>
        : !main.data ? <div className="pcards" style={{ marginTop: 22 }}>{[0, 1, 2].map((i) => <Skel key={i} h={150} r={16} />)}</div>
          : !list.length ? <div className="empty2" style={{ marginTop: 22 }}>No open markets in this topic right now.</div>
            : grouped.map(([name, evs]) => (
              <section key={name} aria-label={name}>
                <SectionHeader title={name} />
                <div className="pcards">{evs.slice(0, 12).map((e) => <PolCard key={e.id} ev={e} now={now} />)}</div>
              </section>
            ))}
      <FooterNote />
    </div>
  );
}
