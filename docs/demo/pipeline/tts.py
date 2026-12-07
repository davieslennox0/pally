"""MannyFi method: speak each line with Kokoro (af_heart, 1.10x), measure it, and write
timeline.json (scene/line timings that drive the recording and the render) and narration.wav (one continuous track)."""
import json, os, pathlib, wave
import numpy as np
from kokoro_onnx import Kokoro
from narration import END_HOLD, GAP, LEAD, SCENES, TAIL

HERE = pathlib.Path(__file__).resolve().parent
MODELS = pathlib.Path(os.environ.get("KOKORO_DIR", "/tmp/pdemo/models"))
VOICE, SPEED = os.environ.get("KOKORO_VOICE", "af_heart"), float(os.environ.get("KOKORO_SPEED", "1.10"))
OUT = HERE / "audio"; OUT.mkdir(exist_ok=True)
kokoro = Kokoro(str(MODELS / "kokoro-v1.0.onnx"), str(MODELS / "voices-v1.0.bin"))


def speak(text):
    audio, sr = kokoro.create(text, voice=VOICE, speed=SPEED, lang="en-us")
    a = np.asarray(audio, dtype=np.float32)
    # trim Kokoro's own leading/trailing silence so the measured gaps are the real gaps
    idx = np.where(np.abs(a) > 0.01)[0]
    if len(idx):
        a = a[max(0, idx[0] - int(0.03 * sr)): idx[-1] + int(0.06 * sr)]
    return (np.clip(a, -1, 1) * 32767).astype(np.int16), sr


t, scenes, clips, SR = 0.0, [], [], 24000
for sc in SCENES:
    a, cur, lines = t, t + LEAD, []
    for ln in sc["lines"]:
        pcm, SR = speak(ln["say"])
        dur = len(pcm) / SR
        lines.append({**{k: v for k, v in ln.items() if k != "say"}, "a": round(cur, 3), "b": round(cur + dur, 3), "dur": round(dur, 3)})
        clips.append((cur, pcm))
        cur += dur + GAP
    b = cur - GAP + TAIL
    scenes.append({k: v for k, v in sc.items() if k != "lines"} | {"a": round(a, 3), "b": round(b, 3), "lines": lines})
    t = b

voice_end = scenes[-1]["lines"][-1]["b"]
total = round(voice_end + END_HOLD, 3)
scenes[-1]["b"] = total
track = np.zeros(int(total * SR) + 1, dtype=np.int16)
for start, pcm in clips:
    i = int(start * SR)
    track[i:i + len(pcm)] = pcm
with wave.open(str(HERE / "narration.wav"), "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(track.tobytes())
(HERE / "timeline.json").write_text(json.dumps({"total": total, "voice_end": voice_end, "scenes": scenes}, indent=1))
print(f"voice {VOICE} {SPEED}x  voice_end {voice_end:.1f}s  total {total:.1f}s")
for sc in scenes:
    print(sc["id"], f"{sc['a']:6.1f}-{sc['b']:6.1f}", " | ".join(f"{l['dur']:.1f}" for l in sc["lines"]))
