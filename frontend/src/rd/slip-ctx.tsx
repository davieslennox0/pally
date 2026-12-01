/** Price buttons: a tap opens the trade sheet on that World market. */
import { useTrade } from "../App";
import { api } from "../lib/api";

export interface SlipLeg {
  gameKey: string; marketId: string; outcomeId: string; label: string; price: number;
  game: string; title: string; legId?: string; conditionId?: string; endDate?: string | null; image?: string | null;
}

export function useSlip() {
  const trade = useTrade();
  return {
    has: (_m: string, _o: string) => false,
    toggle: (leg: SlipLeg) => {
      void api.market(leg.marketId).then((m) => trade({ market: m, side: leg.outcomeId === "NO" ? "NO" : "YES" })).catch(() => undefined);
    },
  };
}
