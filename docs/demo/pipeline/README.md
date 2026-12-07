# Pally demo video pipeline

Voice first, then picture (the MannyFi method): the narration is generated and measured, the real app is recorded
with every tap paced to those timings, and the final video is rendered frame by frame from a two-column layout
(caption left, phone right; stacked for vertical).

1. `narration.py`: the script. `show` = caption, `say` = what the voice reads, `src`/`zoom` = which recorded moment each line plays.
2. `tts.py`: Kokoro (`af_heart`, 1.10x) speaks each line and writes `timeline.json` + `narration.wav`.
3. `serve.py`: serves a `VITE_DEMO_WALLET=1` build of `frontend/` on :8080 and proxies `/api` to the live backend.
   That build adds a devnet-only demo wallet and the labelled `/app/demo-social` example page; neither exists in normal builds.
4. `record.py`: records the real app at 390x844@2x (Chrome screencast) and performs each step on the voice's timings.
   Run `python -m scripts.demo_settle <demo wallet>` on the server alongside it: once the contract is faded it sets the
   devnet keeper price override to the band edge, then removes it after settlement.
5. `demo.html` + `render.py`: `python render.py video H|V 30` renders 1920x1080 / 1080x1920 with `narration_norm.wav`
   (narration loudness-normalised to -14 LUFS with ffmpeg loudnorm). Copy `frontend/src/styles/tokens.css` next to `demo.html` first.

Leverage is devnet with test USDC (pUSDC) and unaudited. The S8 social shot uses sample data, labelled "Example" on screen.
