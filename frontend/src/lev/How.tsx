/** /how — leverage in four cards, the trust assumptions in plain words, and the program. */
import { Link } from "react-router-dom";
import { explorerAddr, PROGRAM_ID } from "./api";
import { BandBar, DevnetPill } from "./ui";

const CARDS = [
  { n: 1, t: "Pick a side", b: "Long if you think a World price goes up, Short if you think it goes down. Choose 2x to 5x and how much to put in ($5 to $20). Your entry is always the live price." },
  { n: 2, t: "Your band", b: "Leverage gives your position a band around the entry. At 3x from 50¢ the band is 33¢ to 67¢. Inside the band you gain or lose 3 times the price move. You can never lose more than you put in." },
  { n: 3, t: "Someone fades you", b: "Your offer goes on the book. A friend, anyone, or Pally House (our bot) takes the other side by fading it. Their money and yours sit in the same on-chain vault. Offers last 15 minutes, and stale ones can't be faded." },
  { n: 4, t: "Edge or resolution settles it", b: "When the price touches either edge of the band, the market resolves, or the contract expires, the vault pays both sides automatically. Hit your winning edge and you take the whole pot." },
];

const TRUST = [
  "Money sits in the program's vault, not with Pally. The vault can only pay the two people in the contract (plus rounding dust, which goes to the treasury).",
  "A Pally keeper reports World's price to settle contracts. The program checks that the price fits the reason (a band edge, 0¢/100¢ for a resolution, past expiry), but it can't prove the number itself is real.",
  "Resolutions also come from the keeper today. Checking World's result on-chain is on the roadmap.",
  "Pally can pause new offers. Pausing never blocks settling or cancelling, so money can always get out.",
  "Pally holds the program's upgrade key on devnet, so it could change the program. Mainnet would need a timelock or a multisig.",
  "Pally House is a bot run by Pally with its own test money. It quotes both sides and fades offers after 10 to 30 seconds, so friends get first chance.",
  "If you close your pUSDC token account, payouts to you wait until you open it again.",
  "This runs on Solana devnet with pUSDC, a test dollar with no value. Spot trading on World markets is on mainnet with real USDC.",
];

export default function How() {
  return (
    <div className="page2">
      <div className="row between" style={{ marginTop: 8 }}><h1 className="h1" style={{ margin: 0 }}>How leverage works</h1><DevnetPill /></div>
      <div className="col" style={{ gap: 10, marginTop: 14 }}>
        {CARDS.map((k) => (
          <article key={k.n} className="rd-card how-card">
            <span className="how-n">{k.n}</span>
            <div><b>{k.t}</b><p className="t2">{k.b}</p>{k.n === 2 && <BandBar r={{ lower_bps: 3334, upper_bps: 6666, entry_bps: 5000 }} side="long" mark={5600} />}</div>
          </article>
        ))}
      </div>
      <h2 className="set-h">What you're trusting</h2>
      <ul className="trust">{TRUST.map((t) => <li key={t}>{t}</li>)}</ul>
      <div className="set-card" style={{ marginTop: 14 }}>
        <a className="set-row" href={explorerAddr(PROGRAM_ID)} target="_blank" rel="noreferrer"><b>Program<small className="tnum">{PROGRAM_ID.slice(0, 8)}…{PROGRAM_ID.slice(-6)} on devnet</small></b><span className="link2">Explorer</span></a>
        <Link className="set-row" to="/lev"><b>Offer book<small>Every offer you can fade right now</small></b><span className="link2">Open</span></Link>
      </div>
    </div>
  );
}
