/** Log in: email (embedded Solana wallet, no app needed) or an existing Solana wallet. */
import { useAuth } from "../lib/wallet";
import { Sheet } from "./ui";

export function LoginChooser() {
  const { chooser, closeChooser, loginEmail, connectWallet } = useAuth();
  return (
    <Sheet open={chooser} onClose={closeChooser} title="Log in to Pally">
      <p className="t2" style={{ margin: "0 0 14px", fontSize: 14 }}>Use your email and Pally sets up a Solana wallet for you. Already have one? Connect it.</p>
      <button className="cta" onClick={loginEmail}>Continue with email</button>
      <button className="cta2" style={{ marginTop: 10 }} onClick={connectWallet}>Connect a Solana wallet</button>
      <p className="t3" style={{ fontSize: 12, textAlign: "center", margin: "12px 0 0" }}>Phantom, Solflare or Backpack. Pally never holds your keys.</p>
    </Sheet>
  );
}
