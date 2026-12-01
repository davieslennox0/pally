/** Email login (Privy) with an embedded Solana wallet. Loaded only when the server config carries a Privy app id.
 *  The embedded wallet signs the same sign-in message external wallets do, so the backend auth is unchanged. */
import { PrivyProvider, useLogin, usePrivy } from "@privy-io/react-auth";
import { useSignMessage, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { useMemo, type ReactNode } from "react";
import { PrivyCtx, type PrivyApi } from "./privy-ctx";

function Bridge({ children }: { children: ReactNode }) {
  const { ready, authenticated, logout, user } = usePrivy();
  const { login } = useLogin();
  const { wallets } = useWallets();
  const { signMessage } = useSignMessage();
  const { signTransaction } = useSignTransaction();
  // The embedded wallet Privy created for this email (external wallets go through wallet-adapter instead).
  const wallet = wallets.find((w) => w.standardWallet?.name?.toLowerCase().includes("privy")) ?? wallets[0];
  const api = useMemo<PrivyApi>(() => ({
    ready, authenticated,
    email: user?.email?.address ?? null,
    address: authenticated && wallet ? wallet.address : null,
    login: () => login({ loginMethods: ["email"] }),
    logout: async () => { await logout(); },
    signMessage: async (message: Uint8Array) => {
      if (!wallet) throw new Error("Your email wallet isn't ready yet.");
      return (await signMessage({ message, wallet })).signature;
    },
    signTransaction: async (tx: Uint8Array) => {
      if (!wallet) throw new Error("Your email wallet isn't ready yet.");
      return (await signTransaction({ transaction: tx, wallet })).signedTransaction;
    },
  }), [ready, authenticated, user, wallet, login, logout, signMessage, signTransaction]);
  return <PrivyCtx.Provider value={api}>{children}</PrivyCtx.Provider>;
}

export default function PrivyLayer({ appId, children }: { appId: string; children: ReactNode }) {
  return (
    <PrivyProvider
      appId={appId}
      config={{
        loginMethods: ["email"],
        appearance: {
          theme: "light",
          accentColor: "#4B3A6E",
          logo: `${window.location.origin}/icon.svg`,
          landingHeader: "Log in to Pally",
          loginMessage: "Call it, copy it, or fade it.",
          showWalletLoginFirst: false,
        },
        embeddedWallets: {
          ethereum: { createOnLogin: "off" },
          solana: { createOnLogin: "users-without-wallets" },
          // Every transaction follows Pally's own confirm sheet (side, market, amount).
          showWalletUIs: false,
        },
      }}
    >
      <Bridge>{children}</Bridge>
    </PrivyProvider>
  );
}
