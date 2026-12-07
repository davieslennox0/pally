/** Positions tab: leveraged contracts and offers (devnet) and spot World positions (mainnet). */
import { Positions } from "../components/Positions";
import { LevPositions } from "../lev/LevHub";
import { useAuth } from "../lib/wallet";

export default function PositionsPage() {
  const { wallet, connect } = useAuth();
  if (!wallet) return (
    <div className="page2" style={{ textAlign: "center", paddingTop: 40 }}>
      <h1 className="h1">Your positions</h1>
      <p className="t2">Connect to see your leveraged contracts and World positions.</p>
      <button className="cta" onClick={connect}>Connect</button>
    </div>
  );
  return (
    <div className="page2">
      <h1 className="h1" style={{ marginTop: 14 }}>Positions</h1>
      <LevPositions wallet={wallet} compact />
      <Positions wallet={wallet} />
    </div>
  );
}
