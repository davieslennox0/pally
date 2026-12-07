import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { CallCard } from "../components/Calls";
import { IBack } from "../components/icons";
import { Banner, Skel } from "../components/ui";
import { api } from "../lib/api";
import { useNow, who } from "../lib/format";
import { usePoll } from "../lib/hooks";
import { useCopyFade } from "./Feed";

export default function CallPage() {
  const { id = "" } = useParams();
  const [sp] = useSearchParams();
  const now = useNow();
  const cf = useCopyFade();
  const r = usePoll(`call:${id}`, () => api.call(id), 15000);
  const [copied, setCopied] = useState(false);
  const c = r.data;

  async function share() {
    const url = `${location.origin}/c/${id}`;   // share link (server adds the preview card, then opens /app/c/:id)
    const text = c ? `${who(c.user)} says ${c.outcome_label} on "${c.question}". Copy or fade?` : "Copy or fade?";
    if (navigator.share) { await navigator.share({ title: "Pally call", text, url }).catch(() => undefined); return; }
    await navigator.clipboard.writeText(`${text} ${url}`);
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="page2">
      <Link to="/calls" className="back2"><IBack size={18} /> Calls</Link>
      {sp.get("new") && <div className="note" style={{ marginTop: 0 }}>Your call is live. Share it so friends can copy or fade it.</div>}
      {r.err && !c ? <Banner onRetry={r.reload}>{r.err}</Banner> : !c ? <Skel h={180} r={16} /> : (
        <>
          <CallCard c={c} now={now} onCopy={(x) => cf(x, "copy")} onFade={(x) => cf(x, "fade")} />
          <img src={`/og/c/${c.id}`} alt="Share card for this call" width={1200} height={630} loading="lazy" style={{ width: "100%", height: "auto", aspectRatio: "1200 / 630", borderRadius: 14, marginTop: 12, border: "1px solid var(--line)", background: "var(--surface-2)" }} />
          <button className="cta" style={{ marginTop: 12 }} onClick={share}>{copied ? "Link copied" : "Share call"}</button>
          <Link to={`/m/${c.market_id}`} className="cta2" style={{ marginTop: 8 }}>Open market</Link>
        </>
      )}
    </div>
  );
}
