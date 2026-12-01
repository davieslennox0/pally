"""Auth, profiles, follows, calls, copy/fade, leaderboard, friend-vs-friend."""
from __future__ import annotations

import logging
import re
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..adapters.dflow import active_adapter
from ..adapters.world_chain import world_chain
from ..db import get_db
from ..deps import check_signature, current_user, issue_session, make_nonce, optional_user, valid_wallet
from ..models import Call, Copy, Follow, Fvf, FvfSpectator, User
from ..ratelimit import check

router = APIRouter(prefix="/api")
log = logging.getLogger("pally.social")
HANDLE_RE = re.compile(r"^[a-z0-9_]{3,20}$")


# ------------------------------------------------------------------ auth
@router.get("/auth/nonce")
def nonce(wallet: str) -> dict:
    if not valid_wallet(wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    token, message = make_nonce(wallet)
    return {"token": token, "message": message}


class VerifyIn(BaseModel):
    wallet: str
    token: str
    message: str
    signature: str


@router.post("/auth/verify")
def verify(body: VerifyIn, db: Session = Depends(get_db)) -> dict:
    check(f"verify:{body.wallet}", 10, 60)
    if not valid_wallet(body.wallet):
        raise HTTPException(400, "That isn't a Solana wallet address.")
    check_signature(body.wallet, body.token, body.message, body.signature)
    u = db.scalar(select(User).where(User.wallet == body.wallet))
    if not u:
        u = User(wallet=body.wallet)
        db.add(u)
        db.commit()
    return {"session": issue_session(u.wallet), "user": user_out(u, db)}


# ------------------------------------------------------------------ users
def stats(db: Session, uid: int) -> dict:
    rows = db.execute(select(Call.status, func.count(), func.coalesce(func.sum(Call.pnl), 0.0))
                      .where(Call.user_id == uid).group_by(Call.status)).all()
    by = {s: (n, p) for s, n, p in rows}
    won, lost = by.get("won", (0, 0))[0], by.get("lost", (0, 0))[0]
    return {"calls": sum(n for n, _ in by.values()), "open": by.get("open", (0, 0))[0], "won": won, "lost": lost,
            "win_rate": round(won / (won + lost), 3) if won + lost else None,
            "pnl": round(sum(p for _, p in by.values()), 2)}


def user_out(u: User, db: Session | None = None, me: User | None = None) -> dict:
    out = {"id": u.id, "handle": u.handle, "wallet": u.wallet, "created_at": u.created_at.isoformat()}
    if db is not None:
        out["stats"] = stats(db, u.id)
        out["followers"] = db.scalar(select(func.count()).select_from(Follow).where(Follow.followee_id == u.id))
        out["following"] = db.scalar(select(func.count()).select_from(Follow).where(Follow.follower_id == u.id))
        if me:
            out["you_follow"] = bool(db.scalar(select(Follow.id).where(Follow.follower_id == me.id, Follow.followee_id == u.id)))
    return out


@router.get("/me")
def me(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return user_out(user, db)


class HandleIn(BaseModel):
    handle: str


@router.post("/me/handle")
def set_handle(body: HandleIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    h = body.handle.strip().lstrip("@").lower()
    if not HANDLE_RE.match(h):
        raise HTTPException(400, "3–20 letters, numbers or _.")
    if db.scalar(select(User.id).where(User.handle == h, User.id != user.id)):
        raise HTTPException(409, "That handle is taken.")
    user.handle = h
    db.add(user)
    db.commit()
    return user_out(user, db)


def _user_by(db: Session, key: str) -> User:
    k = key.lstrip("@").lower()
    u = db.scalar(select(User).where((User.handle == k) | (User.wallet == key)))
    if not u:
        raise HTTPException(404, "No one by that name.")
    return u


@router.get("/users/{key}")
async def profile(key: str, db: Session = Depends(get_db), me: User | None = Depends(optional_user)) -> dict:
    u = _user_by(db, key)
    await settle_due(db, user_id=u.id)
    calls = db.scalars(select(Call).where(Call.user_id == u.id).order_by(Call.created_at.desc()).limit(50)).all()
    return {"user": user_out(u, db, me), "calls": [call_out(c, u, db) for c in calls]}


@router.post("/follow/{key}")
def follow(key: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    t = _user_by(db, key)
    if t.id == user.id:
        raise HTTPException(400, "You can't follow yourself.")
    f = db.scalar(select(Follow).where(Follow.follower_id == user.id, Follow.followee_id == t.id))
    if f:
        db.delete(f)
    else:
        db.add(Follow(follower_id=user.id, followee_id=t.id))
    db.commit()
    return {"following": not f}


# ------------------------------------------------------------------ calls
def call_out(c: Call, u: User | None, db: Session) -> dict:
    n = dict(db.execute(select(Copy.mode, func.count()).where(Copy.call_id == c.id).group_by(Copy.mode)).all())
    return {"id": c.id, "market_id": c.market_id, "side": c.side, "amount": c.amount, "price": c.price,
            "tx_sig": c.tx_sig, "status": c.status, "pnl": c.pnl, "question": c.question,
            "outcome_label": c.outcome_label, "end_date": c.end_date, "price_to_beat": c.price_to_beat,
            "created_at": c.created_at.isoformat(), "copies": n.get("copy", 0), "fades": n.get("fade", 0),
            "user": {"handle": u.handle, "wallet": u.wallet} if u else None}


class CallIn(BaseModel):
    market_id: str
    side: str = Field(pattern="^(YES|NO)$")
    amount: float = Field(gt=0, le=100_000)
    price: float = Field(gt=0, lt=1)
    tx_sig: str | None = Field(None, max_length=100)


@router.post("/calls")
async def post_call(body: CallIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    check(f"call:{user.id}", 20, 60)
    m = await active_adapter().get_market(body.market_id)
    if not m or not m.accepting_orders:
        raise HTTPException(404, "This market isn't open.")
    o = next(o for o in m.outcomes if o.side == body.side)
    c = Call(user_id=user.id, market_id=m.id, side=body.side, amount=body.amount, price=body.price, tx_sig=body.tx_sig,
             question=m.question, outcome_label=o.label, outcome_mint=o.asset_id, end_date=m.end_date,
             price_to_beat=m.extra.get("price_to_beat"))
    db.add(c)
    db.commit()
    return call_out(c, user, db)


@router.get("/calls/{call_id}")
def get_call(call_id: int, db: Session = Depends(get_db)) -> dict:
    c = db.get(Call, call_id)
    if not c:
        raise HTTPException(404, "Call not found.")
    return call_out(c, db.get(User, c.user_id), db)


class CopyIn(BaseModel):
    mode: str = Field(pattern="^(copy|fade)$")
    amount: float = Field(gt=0, le=100_000)
    tx_sig: str | None = Field(None, max_length=100)


@router.post("/calls/{call_id}/copy")
def copy_call(call_id: int, body: CopyIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Records a copy (same side) or fade (other side) of a call. The trade itself is signed in the user's wallet."""
    c = db.get(Call, call_id)
    if not c or c.status != "open":
        raise HTTPException(404, "This call is closed.")
    if c.user_id == user.id:
        raise HTTPException(400, "That's your own call.")
    db.add(Copy(call_id=c.id, user_id=user.id, mode=body.mode, amount=body.amount, tx_sig=body.tx_sig))
    db.commit()
    return {"ok": True, "side": c.side if body.mode == "copy" else ("NO" if c.side == "YES" else "YES")}


@router.get("/feed")
async def feed(limit: int = Query(40, le=100), db: Session = Depends(get_db), me: User | None = Depends(optional_user)) -> dict:
    """Stories row = latest call per followed user (or everyone if you follow no one); feed = recent calls."""
    await settle_due(db)
    q = select(Call, User).join(User, User.id == Call.user_id).order_by(Call.created_at.desc())
    followed: list[int] = []
    if me:
        followed = list(db.scalars(select(Follow.followee_id).where(Follow.follower_id == me.id)))
    rows = db.execute(q.limit(limit)).all()
    story_rows = db.execute(q.where(Call.user_id.in_(followed)).limit(100)).all() if followed else rows
    seen: set[int] = set()
    stories = []
    for c, u in story_rows:
        if c.user_id not in seen and c.status == "open":
            seen.add(c.user_id)
            stories.append(call_out(c, u, db))
    return {"stories": stories[:20], "calls": [call_out(c, u, db) for c, u in rows]}


# ------------------------------------------------------------------ leaderboard
@router.get("/leaderboard")
def leaderboard(by: str = Query("pnl", pattern="^(pnl|accuracy)$"), db: Session = Depends(get_db)) -> dict:
    rows = db.execute(
        select(User, func.coalesce(func.sum(Call.pnl), 0.0).label("pnl"),
               func.count(Call.id).filter(Call.status == "won").label("won"),
               func.count(Call.id).filter(Call.status.in_(["won", "lost"])).label("settled"))
        .join(Call, Call.user_id == User.id).group_by(User.id)
    ).all()
    out =[{"user": {"handle": u.handle, "wallet": u.wallet}, "pnl": round(p, 2), "won": w, "settled": s,
            "accuracy": round(w / s, 3) if s else None} for u, p, w, s in rows if s]
    out.sort(key=(lambda r: -r["pnl"]) if by == "pnl" else (lambda r: (-(r["accuracy"] or 0), -r["settled"])))
    return {"by": by, "rows": out[:50]}


# ------------------------------------------------------------------ FvF
class FvfIn(BaseModel):
    market_id: str
    side: str = Field(pattern="^(YES|NO)$")
    stake: float = Field(gt=0, le=10_000)
    opponent: str | None = None      # handle or wallet; only they can accept when set


def fvf_out(f: Fvf, db: Session) -> dict:
    c, o = db.get(User, f.creator_id), db.get(User, f.opponent_id) if f.opponent_id else None
    specs = db.execute(select(FvfSpectator.side, func.count()).where(FvfSpectator.fvf_id == f.id).group_by(FvfSpectator.side)).all()
    return {"slug": f.share_slug, "market_id": f.market_id, "question": f.question, "stake": f.stake, "status": f.status,
            "creator": {"handle": c.handle, "wallet": c.wallet, "side": f.creator_side},
            "opponent": ({"handle": o.handle, "wallet": o.wallet, "side": "NO" if f.creator_side == "YES" else "YES",
                          "accepted": f.status != "open"} if o else None),
            "spectators": dict(specs), "created_at": f.created_at.isoformat()}


@router.post("/fvf")
async def create_fvf(body: FvfIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    check(f"fvf:{user.id}", 10, 60)
    m = await active_adapter().get_market(body.market_id)
    if not m or not m.accepting_orders:
        raise HTTPException(404, "This market isn't open.")
    opp = _user_by(db, body.opponent) if body.opponent else None
    if opp and opp.id == user.id:
        raise HTTPException(400, "Pick someone else.")
    f = Fvf(market_id=m.id, creator_id=user.id, creator_side=body.side, stake=body.stake,
            share_slug=secrets.token_urlsafe(6), question=m.question, opponent_id=opp.id if opp else None)
    db.add(f)
    db.commit()
    return fvf_out(f, db)


@router.get("/fvf/{slug}")
def get_fvf(slug: str, db: Session = Depends(get_db)) -> dict:
    f = db.scalar(select(Fvf).where(Fvf.share_slug == slug))
    if not f:
        raise HTTPException(404, "Challenge not found.")
    return fvf_out(f, db)


@router.post("/fvf/{slug}/accept")
def accept_fvf(slug: str, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    f = db.scalar(select(Fvf).where(Fvf.share_slug == slug))
    if not f or f.status != "open":
        raise HTTPException(409, "This challenge isn't open.")
    if f.creator_id == user.id:
        raise HTTPException(400, "You can't accept your own challenge.")
    if f.opponent_id and f.opponent_id != user.id:
        raise HTTPException(403, "This challenge was sent to someone else.")
    f.opponent_id, f.status = user.id, "matched"
    db.commit()
    return fvf_out(f, db)


class SpectateIn(BaseModel):
    side: str = Field(pattern="^(YES|NO)$")


@router.post("/fvf/{slug}/join")
def join_fvf(slug: str, body: SpectateIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    f = db.scalar(select(Fvf).where(Fvf.share_slug == slug))
    if not f:
        raise HTTPException(404, "Challenge not found.")
    if not db.scalar(select(FvfSpectator.id).where(FvfSpectator.fvf_id == f.id, FvfSpectator.user_id == user.id)):
        db.add(FvfSpectator(fvf_id=f.id, user_id=user.id, side=body.side))
        db.commit()
    return fvf_out(f, db)


# ------------------------------------------------------------------ settlement
async def settle_due(db: Session, user_id: int | None = None, max_markets: int = 3) -> None:
    """Settle open calls whose market has closed, from World's on-chain determine_outcome.
    Bounded per request; markets not yet resolved are retried later."""
    now = datetime.now(timezone.utc).isoformat()
    q = select(Call).where(Call.status == "open", Call.end_date.is_not(None), Call.end_date < now)
    if user_id:
        q = q.where(Call.user_id == user_id)
    due = db.scalars(q.limit(200)).all()
    for mid in list(dict.fromkeys(c.market_id for c in due))[:max_markets]:
        try:
            winner = await world_chain.resolution(mid)
        except Exception as e:  # noqa: BLE001
            log.warning("resolution %s failed: %s", mid, e)
            continue
        if not winner:
            continue
        for c in (c for c in due if c.market_id == mid):
            won = c.side == winner
            c.status = "won" if won else "lost"
            c.pnl = round(c.amount / c.price - c.amount, 4) if won else -c.amount
            # Fades/copies settle with the call's own outcome on the opposite / same side.
        db.commit()


@router.get("/fvf")
def list_fvf(db: Session = Depends(get_db), me: User | None = Depends(optional_user)) -> dict:
    """FvF hub: open challenges anyone can accept, and the signed-in user's own."""
    open_ = db.scalars(select(Fvf).where(Fvf.status == "open").order_by(Fvf.created_at.desc()).limit(30)).all()
    mine = db.scalars(select(Fvf).where((Fvf.creator_id == me.id) | (Fvf.opponent_id == me.id))
                      .order_by(Fvf.created_at.desc()).limit(30)).all() if me else []
    return {"open": [fvf_out(f, db) for f in open_], "mine": [fvf_out(f, db) for f in mine]}


@router.get("/me/following")
def following(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(User).join(Follow, Follow.followee_id == User.id).where(Follow.follower_id == user.id)).all()
    return {"users": [{"handle": u.handle, "wallet": u.wallet} for u in rows]}
