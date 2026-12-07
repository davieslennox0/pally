"""Records the real app (DEMO_WALLET build, devnet) at 390x844 @2x with Chrome's screencast, performing each step
paced by the voice timings in timeline.json. Writes rec/frames/*.jpg, rec/frames.json [(file, t)], rec/marks.json
{name: {t, rect}}. Real taps (with a small tap ripple), smooth scrolls, real devnet signing with the demo key."""
import asyncio, base64, json, os, pathlib, subprocess, sys, time, urllib.request
import websockets

HERE = pathlib.Path(__file__).resolve().parent
REC = HERE / "rec"; FR = REC / "frames"
FR.mkdir(parents=True, exist_ok=True)
for f in FR.glob("*.jpg"):
    f.unlink()
TL = json.loads((HERE / "timeline.json").read_text())
L = {sc["id"]: [l["dur"] for l in sc["lines"]] for sc in TL["scenes"]}
GAP = 0.4
def D(s, i): return L[s][i] + GAP

SITE = "http://127.0.0.1:8080"
CHROME = os.environ["CHROME"]
SECRET = json.loads(os.environ["DEMO_SECRET"]); PUB = os.environ["DEMO_PUB"]
MARKET_Q = os.environ.get("DEMO_MARKET", "Paris Saint-Germain")
PORT = 9350

HELPERS = r"""
(() => {
  if (window.__demo) return; window.__demo = true;
  const st = document.createElement('style');
  st.textContent = `.__rip{position:fixed;z-index:2147483647;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;
    background:rgba(60,40,110,.28);pointer-events:none;animation:__r .5s ease-out forwards}
    @keyframes __r{from{transform:scale(.4);opacity:1}to{transform:scale(1.4);opacity:0}}
    ::-webkit-scrollbar{display:none}`;
  document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st));
  document.addEventListener('pointerdown', e => { const d = document.createElement('div'); d.className='__rip';
    d.style.left=e.clientX+'px'; d.style.top=e.clientY+'px'; document.body.appendChild(d); setTimeout(()=>d.remove(),600); }, true);
  window.__vis = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  window.__byText = (txt, sel='*') => { const xs=[...document.querySelectorAll(sel)].filter(e=>__vis(e) && (e.innerText||'').trim().includes(txt));
    xs.sort((a,b)=>(a.innerText||'').length-(b.innerText||'').length); return xs[0]||null; };
  window.__rect = el => { if(!el) return null; const r = el.getBoundingClientRect(); return {x:r.left,y:r.top,w:r.width,h:r.height}; };
  window.__ease = t => t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;
  window.__scrollTo = (y, ms=1200, box=null) => new Promise(res => { const el = box || document.scrollingElement;
    const y0 = el.scrollTop, t0 = performance.now(); const f = n => { const k = Math.min(1,(n-t0)/ms);
    el.scrollTop = y0 + (y-y0)*__ease(k); k<1 ? requestAnimationFrame(f) : res(); }; requestAnimationFrame(f); });
  window.__scrollToEl = (el, ms=1200, off=90) => __scrollTo(el.getBoundingClientRect().top + scrollY - off, ms);
})();
"""


class CDP:
    def __init__(self, ws):
        self.ws, self.n, self.fut, self.frames = ws, 0, {}, []

    async def reader(self):
        async for raw in self.ws:
            m = json.loads(raw)
            if "id" in m and m["id"] in self.fut:
                self.fut.pop(m["id"]).set_result(m.get("result", m))
            elif m.get("method") == "Page.screencastFrame":
                p = m["params"]; k = len(self.frames)
                (FR / f"{k:06d}.jpg").write_bytes(base64.b64decode(p["data"]))
                self.frames.append((f"{k:06d}.jpg", p["metadata"]["timestamp"]))
                asyncio.ensure_future(self.send("Page.screencastFrameAck", sessionId=p["sessionId"]))

    async def send(self, method, **params):
        self.n += 1; i = self.n
        fut = asyncio.get_event_loop().create_future(); self.fut[i] = fut
        await self.ws.send(json.dumps({"id": i, "method": method, "params": params}))
        return await fut

    async def js(self, expr):
        r = await self.send("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=True)
        if "exceptionDetails" in r:
            raise RuntimeError(f"js error: {expr[:80]} -> {r['exceptionDetails'].get('text')}")
        return r.get("result", {}).get("value")


async def main():
    proc = subprocess.Popen([CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars",
                             f"--remote-debugging-port={PORT}", "--user-data-dir=/tmp/pdemo/chrome-rec", "--window-size=390,844",
                             "--force-device-scale-factor=2", "about:blank"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    marks = {}
    try:
        for _ in range(60):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)); break
            except Exception:
                await asyncio.sleep(0.5)
        url = next(t["webSocketDebuggerUrl"] for t in tabs if t["type"] == "page")
        async with websockets.connect(url, max_size=200_000_000) as ws:
            c = CDP(ws); rd = asyncio.ensure_future(c.reader())
            await c.send("Page.enable"); await c.send("Runtime.enable")
            await c.send("Emulation.setDeviceMetricsOverride", width=390, height=844, deviceScaleFactor=2, mobile=True)
            await c.send("Emulation.setUserAgentOverride", userAgent="Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1")
            await c.send("Page.addScriptToEvaluateOnNewDocument", source=HELPERS)

            async def goto(u, wait_text=None, t=25):
                await c.send("Page.navigate", url=u)
                await settle(wait_text, t)

            async def settle(wait_text=None, t=25):
                end = time.time() + t
                while time.time() < end:
                    ok = await c.js("document.readyState==='complete' && !document.body.innerText.includes('Loading…') && document.body.innerText.trim().length>80")
                    if ok and (not wait_text or await c.js(f"document.body.innerText.includes({json.dumps(wait_text)})")):
                        break
                    await asyncio.sleep(0.3)
                await c.js(HELPERS)

            async def mark(name, el_js=None):
                rect = await c.js(f"__rect({el_js})") if el_js else None
                marks[name] = {"t": time.time(), "rect": rect}
                print(f"mark {name:12s} {time.strftime('%H:%M:%S')} {rect}", flush=True)

            async def rect_mark(name, el_js):
                marks[name] = {"t": time.time(), "rect": await c.js(f"__rect({el_js})")}

            async def tap(el_js, scroll=True):
                if scroll:
                    await c.js(f"(async()=>{{const e={el_js}; const r=e.getBoundingClientRect(); if(r.top<70||r.bottom>780) await __scrollToEl(e,700,250);}})()")
                r = await c.js(f"__rect({el_js})")
                if not r:
                    raise RuntimeError(f"tap target missing: {el_js}")
                x, y = r["x"] + r["w"] / 2, r["y"] + r["h"] / 2
                await c.send("Input.dispatchMouseEvent", type="mouseMoved", x=x, y=y)
                await c.send("Input.dispatchMouseEvent", type="mousePressed", x=x, y=y, button="left", clickCount=1)
                await asyncio.sleep(0.09)
                await c.send("Input.dispatchMouseEvent", type="mouseReleased", x=x, y=y, button="left", clickCount=1)

            async def hold_until(t0, secs):
                d = t0 + secs - time.time()
                if d > 0:
                    await asyncio.sleep(d)

            async def wait_js(expr, t=90, every=0.5):
                end = time.time() + t
                while time.time() < end:
                    v = await c.js(expr)
                    if v:
                        return v
                    await asyncio.sleep(every)
                raise RuntimeError(f"timed out waiting: {expr[:90]}")

            # session setup (not recorded)
            await goto(SITE + "/app/how")
            await c.js(f"""localStorage.setItem('pally_agreed_v1','1'); localStorage.setItem('pally_theme','light');
                localStorage.setItem('pally_demo_secret', {json.dumps(json.dumps(SECRET))}); localStorage.setItem('pally_demo_pubkey', {json.dumps(PUB)});
                localStorage.setItem('pally_tutorial_done:{PUB}','1');""")
            await goto(SITE + "/", "Open contracts")
            await asyncio.sleep(2.5)
            await c.send("Page.startScreencast", format="jpeg", quality=88, maxWidth=780, maxHeight=1688, everyNthFrame=1)
            await asyncio.sleep(0.8)

            # S1/S2 landing
            await mark("land"); t0 = time.time()
            await hold_until(t0, max(D("s1", 1), D("s1", 2), D("s2", 0)) + 0.3)
            await mark("how"); t0 = time.time()
            await c.js("__scrollToEl(document.querySelector('#how'), 1500, 70)")
            await hold_until(t0, D("s2", 1))
            await mark("band", "document.querySelector('#how svg') || document.querySelector('#how')")
            await asyncio.sleep(D("s2", 2) + D("s2", 3))

            # S3 launch -> markets
            await c.js("__scrollTo(0, 500)"); await asyncio.sleep(0.8)
            await mark("launch"); await asyncio.sleep(0.6); t0 = time.time()
            await tap("document.querySelector('header a[href=\"/app\"]')", scroll=False)
            await settle("Markets")
            await asyncio.sleep(0.6)
            await c.js("__scrollTo(520, 2200)")
            await hold_until(t0, D("s3", 0))

            # S4 open the market, long 3x $5, preview, sign
            card = f"[...document.querySelectorAll('.lev-card')].find(e=>e.innerText.includes({json.dumps(MARKET_Q)}))"
            await c.js("__scrollTo(0, 10)"); await asyncio.sleep(0.3)
            await c.js(f"(()=>{{const e={card}; e.scrollIntoView({{inline:'center',block:'center'}});}})()"); await asyncio.sleep(0.8)
            await mark("open"); await asyncio.sleep(0.6); t0 = time.time()
            await tap(f"{card}.querySelector('.lc-top')", scroll=False)
            await settle("Leverage")
            await hold_until(t0, D("s4", 0) - 0.3)
            await mark("setup"); t0 = time.time(); await asyncio.sleep(0.3)
            await c.js("__scrollToEl(document.querySelector('section.lev'), 900, 64)"); await asyncio.sleep(1.0)
            await tap("document.querySelector('section.lev .seg-side button.long')"); await asyncio.sleep(0.9)
            await tap("[...document.querySelectorAll('section.lev [aria-label=\"Leverage\"] button')].find(b=>b.innerText.trim()==='3x')"); await asyncio.sleep(0.9)
            await tap("[...document.querySelectorAll('section.lev [aria-label=\"Margin\"] button')].find(b=>b.innerText.trim()==='$5')"); await asyncio.sleep(0.6)
            await c.js("(async()=>{const b=document.querySelector('section.lev .band'); const r=b.getBoundingClientRect(); if(r.bottom>760) await __scrollToEl(b,600,330);})()")
            await hold_until(t0, D("s4", 1))
            await mark("preview", "document.querySelector('section.lev .band')"); await asyncio.sleep(D("s4", 2))
            await mark("stats", "document.querySelector('section.lev .lev-stats')"); await asyncio.sleep(D("s4", 3))
            await mark("sign"); await asyncio.sleep(0.6); t0 = time.time()
            await tap("document.querySelector('section.lev button.cta')")
            await wait_js("document.body.innerText.includes('Offer live')", 90)
            contract = await c.js("(document.querySelector('a[href*=\"/o/\"]')||{}).getAttribute?.('href')?.split('/o/')[1]")
            print("contract", contract, flush=True)
            await hold_until(t0, D("s4", 4))

            # S5 track -> faded
            await mark("track"); await asyncio.sleep(0.6)
            await tap("[...document.querySelectorAll('a')].find(a=>a.innerText.trim()==='Track it')")
            await settle("Contract")
            await wait_js("[...document.querySelectorAll('a')].some(a=>a.innerText.trim()==='faded')", 120)
            await asyncio.sleep(0.3)
            await mark("faded"); await asyncio.sleep(D("s5", 1))

            # S6 positions
            await mark("pos"); await asyncio.sleep(0.6)
            await tap("[...document.querySelectorAll('.nav a')].find(a=>a.innerText.includes('Positions'))", scroll=False)
            await settle("Positions")
            pos = f"[...document.querySelectorAll('.pos')].find(e=>e.querySelector('a[href*=\"{contract}\"]'))"
            await wait_js(f"!!{pos}", 30)
            await c.js(f"__scrollToEl({pos}, 700, 120)"); await asyncio.sleep(0.8)
            await rect_mark("posband", f"{pos}.querySelector('.band') || {pos}")
            await asyncio.sleep(max(0.5, D("s6", 0) - 2.0))

            # S7 nudge -> keeper settles -> share card -> explorer
            await mark("nudge", f"{pos}.querySelector('.band') || {pos}")
            await asyncio.sleep(D("s7", 0))
            sig = None
            for _ in range(150):   # the VPS helper sets the override; the keeper settles within ~5s
                o = json.load(urllib.request.urlopen(f"{SITE}/api/devnet/offer/{contract}", timeout=20))
                if o.get("state") == "settled" and o.get("settlement"):
                    sig = o["settlement"]["sig"]; break
                await asyncio.sleep(1.0)
            if not sig:
                raise RuntimeError("never settled")
            print("settle sig", sig, flush=True)
            try:
                await wait_js(f"!({pos}) || /settled|won|lost|\\+\\$/i.test(({pos}||{{}}).innerText||'')", 20)
            except RuntimeError:
                print("positions card didn't show the settlement yet; continuing", flush=True)
            await mark("settled"); await asyncio.sleep(D("s7", 1))
            await mark("share"); await asyncio.sleep(0.6)
            await c.send("Page.navigate", url=f"{SITE}/app/o/{contract}")
            await settle("in ·")
            await asyncio.sleep(0.4)
            await rect_mark("payout", "document.querySelector('.share-card')")
            await asyncio.sleep(max(0.5, D("s7", 2) - 1.2))
            await c.send("Page.navigate", url=f"https://explorer.solana.com/tx/{sig}?cluster=devnet")
            for _ in range(60):
                if await c.js("document.body && /Success|Finalized|Confirmed/.test(document.body.innerText)"):
                    break
                await asyncio.sleep(0.5)
            await c.js(HELPERS); await asyncio.sleep(1.2)
            await mark("explorer"); await asyncio.sleep(0.3)
            await rect_mark("explorer_ok", "__byText('Success') || __byText('Finalized') || document.body")
            await asyncio.sleep(D("s7", 3))

            # S8 social (labelled example page, demo build only)
            await goto(SITE + "/app/demo-social", "Example")
            await asyncio.sleep(0.5)
            await mark("social", "document.querySelector('#demo-call')"); await asyncio.sleep(D("s8", 0))
            await mark("stale"); t0 = time.time()
            await c.js("__scrollToEl(document.querySelector('#demo-stale'), 900, 200)"); await asyncio.sleep(1.0)
            await rect_mark("stalebtn", "document.querySelector('#demo-stale')")
            await hold_until(t0, D("s8", 1))

            # S9 /how
            await goto(SITE + "/app/how", "What you")
            await asyncio.sleep(0.5)
            await mark("how2"); t0 = time.time()
            await c.js("__scrollTo(420, 7000)")
            await hold_until(t0, D("s9", 0) + D("s9", 1))
            await mark("caps"); t0 = time.time()
            await c.js("__scrollToEl(__byText('Caps are set','li'), 1200, 260)")
            await hold_until(t0, D("s9", 2) + D("s9", 3))
            await mark("trust"); await asyncio.sleep(0.3)
            await c.js("__scrollToEl(__byText('keeper reports','li'), 900, 140)"); await asyncio.sleep(1.0)
            await rect_mark("trust", "document.querySelector('ul.trust')")
            await asyncio.sleep(D("s9", 4))

            # S10 landing: why Solana
            await goto(SITE + "/", "Open contracts")
            await c.js("(()=>{const h=[...document.querySelectorAll('h2')].find(h=>h.innerText.startsWith('Why Solana')); scrollTo(0, h.getBoundingClientRect().top+scrollY-500);})()")
            await asyncio.sleep(0.8)
            await mark("why"); t0 = time.time()
            await c.js("__scrollToEl([...document.querySelectorAll('h2')].find(h=>h.innerText.startsWith('Why Solana')), 1500, 80)")
            await hold_until(t0, D("s10", 0) + D("s10", 1) + D("s10", 2))

            await c.send("Page.stopScreencast"); await asyncio.sleep(0.5)
            rd.cancel()
    finally:
        proc.terminate()
        (REC / "marks.json").write_text(json.dumps(marks, indent=1))
        (REC / "frames.json").write_text(json.dumps(c.frames if 'c' in dir() else []))
        print("frames", len(c.frames) if 'c' in dir() else 0, "marks", len(marks))

asyncio.run(main())
