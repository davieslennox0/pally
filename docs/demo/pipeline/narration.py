"""Pally demo voice-over (approved script with edits). Read aloud by an upbeat presenter.
`show` = caption on screen (revealed word by word as spoken); `say` = what the voice reads (spelled for pronunciation).
`src` = (recorder mark, offset seconds): where the phone footage for this line starts.
`zoom` = recorder mark whose element rect the phone gently zooms into during this line.
`card` = full-frame title card instead of the phone ("open" or "close")."""

SCENES = [
    {"id": "s1", "badge": "", "head": "Leverage on\nprediction markets", "lines": [
        {"card": "open", "show": "Prediction markets on Solana have no leverage.",
         "say": "Prediction markets on Solana have no leverage."},
        {"card": "open", "show": "If you're right and the price moves from 60¢ to 70¢, you make a little.",
         "say": "If you're right, and the price moves from sixty to seventy cents, you make a little."},
        {"src": ("land", 0.0), "show": "Pally adds leverage, on top of World's markets.",
         "say": "Pally adds leverage, on top of World's markets."},
    ]},
    {"id": "s2", "badge": "1", "head": "Open\nPally", "lines": [
        {"src": ("land", 0.0), "show": "This is Pally. Go 2–5x, long or short, on any World market, or fade your friends.",
         "say": "This is Pally. Go two to five ex, long or short, on any World market, or fade your friends."},
        {"src": ("how", -0.3), "show": "Here's the idea. Your position lives inside a band around the live price.",
         "say": "Here's the idea. Your position lives inside a band, around the live price."},
        {"src": ("band", 0.0), "zoom": "band", "show": "Reach the top edge, and you win up to what you put in. Reach the bottom, and you lose it.",
         "say": "Reach the top edge, and you win up to what you put in. Reach the bottom, and you lose it."},
        {"src": ("band", 0.0), "zoom": "band", "show": "Your max win equals your max loss.",
         "say": "Your max win equals your max loss."},
    ]},
    {"id": "s3", "badge": "2", "head": "Live\nmarkets", "lines": [
        {"src": ("launch", -0.6), "show": "Tap Launch app. Every market here comes live from World, with real prices.",
         "say": "Tap Launch app. Every market here comes live from World, with real prices."},
    ]},
    {"id": "s4", "badge": "3", "head": "Go long\n3x", "lines": [
        {"src": ("open", -0.6), "show": "Let's open one.", "say": "Let's open one."},
        {"src": ("setup", -0.3), "show": "On the Leverage tab, I go long, 3x, with five test dollars, at the live price.",
         "say": "On the Leverage tab, I go long, three ex, with five test dollars, at the live price."},
        {"src": ("preview", 0.0), "zoom": "preview", "show": "The preview shows the whole band: lower edge, entry, upper edge.",
         "say": "The preview shows the whole band: lower edge, entry, upper edge."},
        {"src": ("stats", 0.0), "zoom": "stats", "show": "I can win five dollars, or lose five. Nothing more.",
         "say": "I can win five dollars, or lose five. Nothing more."},
        {"src": ("sign", -0.6), "show": "One signature, and it's posted.", "say": "One signature, and it's posted."},
    ]},
    {"id": "s5", "badge": "4", "head": "Faded\n& locked", "lines": [
        {"src": ("track", -0.6), "show": "Every long needs a short.", "say": "Every long needs a short."},
        {"src": ("faded", -1.2), "program": True,
         "show": "Moments later, Pally House takes the other side, and both margins are locked in an escrow program on Solana.",
         "say": "Moments later, Pally House takes the other side, and both margins are locked in an escrow program, on Solana."},
    ]},
    {"id": "s6", "badge": "5", "head": "Watch\nthe band", "lines": [
        {"src": ("pos", -0.6), "zoom": "posband", "show": "In Positions, the band bar tracks the live price as it moves.",
         "say": "In Positions, the band bar tracks the live price, as it moves."},
    ]},
    {"id": "s7", "badge": "6", "head": "Settled\non-chain", "lines": [
        {"src": ("nudge", 0.0), "zoom": "posband", "show": "For this demo, we nudge the devnet price to the edge.",
         "say": "For this demo, we nudge the dev net price to the edge."},
        {"src": ("share", -0.6), "show": "The keeper sees it, and settles the contract.",
         "say": "The keeper sees it, and settles the contract."},
        {"src": ("payout", -0.2), "end": ("payout", 1.4), "zoom": "payout", "show": "The winner gets both margins, straight to their wallet.",
         "say": "The winner gets both margins, straight to their wallet."},
        {"src": ("explorer", -0.3), "show": "And here's the transaction, on the Solana explorer.",
         "say": "And here's the transaction, on the Solana explorer."},
    ]},
    {"id": "s8", "badge": "7", "head": "Copy\nor fade", "lines": [
        {"src": ("social", 0.0), "zoom": "callcard",
         "show": "It's social, too. Post a call, and your friends can copy it, taking the same side, or fade it, taking the other.",
         "say": "It's social, too. Post a call, and your friends can copy it, taking the same side. Or fade it, taking the other."},
        {"src": ("stale", -0.3), "zoom": "stalebtn",
         "show": "And if the price has moved since an offer was made, that offer is hidden, and can't be taken.",
         "say": "And if the price has moved since an offer was made, that offer is hidden, and can't be taken."},
    ]},
    {"id": "s9", "badge": "8", "head": "Fully\ncollateralized", "lines": [
        {"src": ("how2", -0.3),
         "show": "Every contract is fully collateralized. Both sides lock their whole loss up front, so there's no liquidation engine, and no bad debt.",
         "say": "Every contract is fully collateralized. Both sides lock their whole loss up front, so there's no liquidation engine, and no bad debt."},
        {"src": ("how2", 0.0), "show": "The band edges are the liquidations, already paid for.",
         "say": "The band edges are the liquidations, already paid for."},
        {"src": ("caps", -0.3), "show": "Caps limit the size of every contract.", "say": "Caps limit the size of every contract."},
        {"src": ("caps", 0.0), "show": "An admin can pause new offers, but never touch your funds.",
         "say": "An admin can pause new offers, but never touch your funds."},
        {"src": ("trust", -0.3), "zoom": "trust",
         "show": "And the How it works page spells out exactly what you're trusting: the keeper, and the upgrade key.",
         "say": "And the How it works page spells out exactly what you're trusting: the keeper, and the upgrade key."},
    ]},
    {"id": "s10", "badge": "9", "head": "Why\nSolana", "fine": "Devnet · test USDC · unaudited · not financial advice", "lines": [
        {"src": ("why", -0.3), "show": "Solana makes it fast and cheap to settle every contract on-chain.",
         "say": "Solana makes it fast, and cheap, to settle every contract on chain."},
        {"src": ("why", 0.0), "show": "Leverage runs on devnet today, with test dollars, and it isn't audited yet.",
         "say": "Leverage runs on dev net today, with test dollars, and it isn't audited yet."},
        {"src": ("why", 0.0), "show": "Markets and prices come live from World on mainnet.",
         "say": "Markets and prices come live from World, on main net."},
        {"card": "close", "show": "Try it at pally-alpha.vercel.app", "say": "Try it at Pally alpha dot Ver sell dot app."},
    ]},
]

LEAD = 0.25     # silence before the first line of a scene
GAP = 0.40      # pause between lines in a scene
TAIL = 0.25     # pause after a scene's last line   (TAIL + LEAD = 0.5s between scenes)
END_HOLD = 1.6  # closing card holds this long after the last word
