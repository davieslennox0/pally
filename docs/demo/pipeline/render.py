"""MannyFi render method: drive demo.html frame by frame (setT) in headless Chrome, stream JPEGs into ffmpeg with the voice.
  python render.py preview H 5 30 60     -> rec/preview_H_*.png
  python render.py video H|V [fps]       -> out/pally-demo-horizontal.mp4 | out/pally-demo-vertical.mp4"""
import asyncio, base64, json, os, pathlib, subprocess, sys, tempfile, urllib.request
import websockets

HERE = pathlib.Path(__file__).resolve().parent
OUT = HERE / "out"; OUT.mkdir(exist_ok=True)
TL = json.loads((HERE / "timeline.json").read_text())
CHROME = os.environ["CHROME"]
PORT = 9360 + (os.getpid() % 30)


async def main(mode, layout, args):
    proc = subprocess.Popen([CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--hide-scrollbars",
                             f"--remote-debugging-port={PORT}", f"--user-data-dir={tempfile.mkdtemp()}", "about:blank"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(60):
            try:
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{PORT}/json", timeout=2)); break
            except Exception:
                await asyncio.sleep(0.5)
        url = next(t["webSocketDebuggerUrl"] for t in tabs if t["type"] == "page")
        async with websockets.connect(url, max_size=200_000_000) as ws:
            n = 0

            async def send(m, **p):
                nonlocal n; n += 1; i = n
                await ws.send(json.dumps({"id": i, "method": m, "params": p}))
                while True:
                    r = json.loads(await ws.recv())
                    if r.get("id") == i:
                        return r.get("result", r)

            async def ev(e):
                r = await send("Runtime.evaluate", expression=e, returnByValue=True, awaitPromise=True)
                if "exceptionDetails" in r:
                    raise SystemExit(f"page error: {r['exceptionDetails']}")
                return r.get("result", {}).get("value")
            w, h = (1280, 720) if layout == "H" else (720, 1280)
            await send("Page.enable"); await send("Runtime.enable")
            await send("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1.5, mobile=False)
            await send("Page.navigate", url=f"http://127.0.0.1:8080/video/demo.html?layout={layout}")
            for _ in range(120):
                if await ev("window.ready === true && document.fonts.status === 'loaded'"):
                    break
                await asyncio.sleep(0.25)
            else:
                raise SystemExit("page never became ready")
            if mode == "preview":
                for t in map(float, args):
                    await ev(f"setT({t})"); await asyncio.sleep(0.1)
                    s = await send("Page.captureScreenshot", format="png")
                    (HERE / "rec" / f"preview_{layout}_{t:05.1f}.png").write_bytes(base64.b64decode(s["data"]))
                    print("preview", layout, t, flush=True)
                return
            fps = int(args[0]) if args else 30
            total = int(round(TL["total"] * fps))
            name = "pally-demo-horizontal.mp4" if layout == "H" else "pally-demo-vertical.mp4"
            cmd = ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(fps), "-f", "image2pipe", "-c:v", "mjpeg", "-i", "-",
                   "-i", str(HERE / "narration_norm.wav"),
                   "-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "medium",
                   "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                   "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", f"{TL['total']:.3f}", "-movflags", "+faststart", str(OUT / name)]
            enc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
            for k in range(total):
                await ev(f"setT({k / fps})")
                shot = await send("Page.captureScreenshot", format="jpeg", quality=94)
                enc.stdin.write(base64.b64decode(shot["data"]))
                if k % 300 == 0:
                    print(f"{layout} frame {k}/{total}", flush=True)
            enc.stdin.close()
            if enc.wait() != 0:
                raise SystemExit("ffmpeg failed")
            print("done", OUT / name, flush=True)
    finally:
        proc.terminate()

asyncio.run(main(sys.argv[1], sys.argv[2], sys.argv[3:]))
