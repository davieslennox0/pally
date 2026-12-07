import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, Route, Routes } from "react-router-dom";
import { ICards, IHome, ISearch, ITrend, IUser } from "./components/icons";
import { Tutorial } from "./lev/Strip";
import { TradeSheet, type TradeIntent } from "./components/TradeSheet";
import { Disclaimer } from "./components/ui";
import { DepositSheet } from "./components/DepositSheet";
import { LoginChooser } from "./components/LoginChooser";
import { IPlus } from "./components/icons";
import { shortAddr } from "./lib/format";
import { useAuth } from "./lib/wallet";
import MarketsHome from "./lev/MarketsHome";

const Markets = lazy(() => import("./rd/Markets"));
const Politics = lazy(() => import("./rd/Politics"));
const Leagues = lazy(() => import("./rd/Leagues"));
const UpDown = lazy(() => import("./pages/UpDown"));
const MarketPage = lazy(() => import("./pages/MarketPage"));
const Feed = lazy(() => import("./pages/Feed"));
// Demo-video build only; compiled out of normal builds.
const DemoSocial = import.meta.env.VITE_DEMO_WALLET === "1" ? lazy(() => import("./lev/DemoSocial")) : null;
const CallPage = lazy(() => import("./pages/CallPage"));
const Leaders = lazy(() => import("./pages/Leaders"));
const Me = lazy(() => import("./pages/Me"));
const Profile = lazy(() => import("./pages/Profile"));
const FvfPage = lazy(() => import("./pages/FvfPage"));
const FvfHub = lazy(() => import("./pages/FvfHub"));
const GamePage = lazy(() => import("./rd/Game"));
const EventPage = lazy(() => import("./pages/EventPage"));
const OfferPage = lazy(() => import("./lev/OfferPage"));
const How = lazy(() => import("./lev/How"));
const PositionsPage = lazy(() => import("./pages/PositionsPage"));

const TradeCtx = createContext<(i: TradeIntent) => void>(() => undefined);
export const useTrade = () => useContext(TradeCtx);

function TopBar() {
  const { wallet, user, connect, signIn, signedIn, busy } = useAuth();
  return (
    <header className="hdr">
      <Link to="/" className="mark" aria-label="Pally markets">pally<i>.</i></Link>
      <span style={{ flex: 1 }} />
      <Link to="/markets" className="icon44" aria-label="Search markets" style={{ marginRight: 4 }}><ISearch size={20} /></Link>
      {!wallet ? <button className="bal-login" onClick={connect}>Log in</button>
        : !signedIn ? <button className="bal-login" onClick={() => void signIn()} disabled={busy}>{busy ? "Signing…" : "Sign in"}</button>
          : <div className="bal"><Link to="/me" className="bal-amt">{user?.handle ? `@${user.handle}` : shortAddr(wallet)}</Link>
              <button className="bal-plus" aria-label="Add money" onClick={() => window.dispatchEvent(new Event("pally:deposit"))}><IPlus size={18} /></button></div>}
    </header>
  );
}

function Nav() {
  const items: [string, string, ReactNode][] = [
    ["/", "Markets", <IHome key="h" />], ["/positions", "Positions", <ITrend key="p" />], ["/calls", "Calls", <ICards key="c" />],
    ["/me", "Me", <IUser key="u" />],
  ];
  return (
    <div className="nav"><nav aria-label="Main">
      {items.map(([to, label, icon]) => <NavLink key={to} to={to} end={to === "/"}>{icon}<span>{label}</span></NavLink>)}
    </nav></div>
  );
}

function Shell() {
  const [intent, setIntent] = useState<TradeIntent | null>(null);
  return (
    <TradeCtx.Provider value={setIntent}>
      <div className="rd-app">
        <TopBar />
        <Suspense fallback={<div className="page2"><div className="empty2">Loading…</div></div>}><Outlet /></Suspense>
        <Nav />
        <TradeSheet intent={intent} onClose={() => setIntent(null)} />
        <Disclaimer />
        <DepositHost />
        <LoginChooser />
        <Tutorial />
      </div>
    </TradeCtx.Provider>
  );
}

function DepositHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => { const f = () => setOpen(true); window.addEventListener("pally:deposit", f); return () => window.removeEventListener("pally:deposit", f); }, []);
  return <DepositSheet open={open} onClose={() => setOpen(false)} />;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<MarketsHome />} />
        <Route path="markets" element={<Markets />} />
        <Route path="politics" element={<Politics />} />
        <Route path="leagues" element={<Leagues />} />
        <Route path="updown" element={<UpDown />} />
        <Route path="m/:id" element={<MarketPage />} />
        <Route path="calls" element={<Feed />} />
        {DemoSocial && <Route path="demo-social" element={<DemoSocial />} />}
        <Route path="c/:id" element={<CallPage />} />
        <Route path="leaders" element={<Leaders />} />
        <Route path="me" element={<Me />} />
        <Route path="u/:key" element={<Profile />} />
        <Route path="x/:slug" element={<FvfPage />} />
        <Route path="fvf" element={<FvfHub />} />
        <Route path="g/:key" element={<GamePage />} />
        <Route path="e/:id" element={<EventPage />} />
        <Route path="lev" element={<Navigate to="/positions" replace />} />
        <Route path="o/:contract" element={<OfferPage />} />
        <Route path="how" element={<How />} />
        <Route path="positions" element={<PositionsPage />} />
        <Route path="*" element={<div className="page2"><div className="empty2">Nothing here. <Link to="/" className="link2">Go home</Link></div></div>} />
      </Route>
    </Routes>
  );
}
