import { createContext, useContext } from "react";

export interface PrivyApi {
  ready: boolean;
  authenticated: boolean;
  email: string | null;
  address: string | null;
  login: () => void;
  logout: () => Promise<void>;
  signMessage: (message: Uint8Array) => Promise<Uint8Array>;
  signTransaction: (tx: Uint8Array) => Promise<Uint8Array>;
}

/** null = email login not configured (no Privy app id) or still loading. */
export const PrivyCtx = createContext<PrivyApi | null>(null);
export const usePrivyApi = () => useContext(PrivyCtx);
