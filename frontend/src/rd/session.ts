/** useSession() over Pally wallet sign-in. */
import { useAuth } from "../lib/wallet";

export function useSession() {
  const a = useAuth();
  return { authenticated: a.signedIn, ready: true, login: a.connect, me: a.user, config: a.config };
}
