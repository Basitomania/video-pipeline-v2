#!/usr/bin/env python3
"""Music bed from real tracks, mixed under the narration, mastered to -14 LUFS for YouTube.

Tracks go in projects/<p>/music/ (mp3, wav, m4a, aac, flac or ogg), e.g. from the YouTube Audio Library.
Without music.json each chapter gets the next track in name order. With it, cues pick the track per
chapter (or from a time in seconds), where in the track to start, and a level trim:

    { "cues": [
        { "at": "C1", "file": "Tense Hour.mp3", "offset": 4.0, "gain_db": 0 },
        { "at": "C2", "file": "Slow Burn.mp3" },
        { "at": 300.5, "file": "Resolution.mp3" }
      ],
      "volume_db": -3,
      "credits": ["Tense Hour - Artist (YouTube Audio Library)"] }

"volume_db" moves the whole bed up or down (negative is quieter); "gain_db" trims one cue.

The bed: each track is level-matched, looped with a crossfade when it is shorter than its section,
crossfaded into the next section's track, faded in at the start and out at the end. It sits about 10 dB
under the speech and ducks a further 12 dB while the narrator talks (about 22 dB under the voice, the usual
documentary range), so it comes up in the pauses.

    python tools/assemble/music.py --voice projects/p/audio/voice.wav --music-dir projects/p/music \
        --duration 400.5 --chapters '[{"id":"C1","start":0},{"id":"C2","start":120.3}]' --out mix.wav
"""
import argparse, json, os, subprocess, sys, tempfile
import numpy as np

SR = 48000
VOICE_OFFSET, VOICE_GAIN = 0.25, 0.95   # as the earlier mixer placed the narration
BED_UNDER_SPEECH_DB = -10.0             # bed level (unducked) relative to the speech
DUCK_DB = -12.0                         # extra dip while the narrator talks
SECTION_XF, LOOP_XF = 4.0, 3.0          # crossfades, seconds
AUDIO_EXT = (".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg")


def decode(path):
    """Any audio file to 48 kHz stereo float32, via ffmpeg."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"],
                         check=True, stdout=subprocess.PIPE).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def rms_db(x):
    """Loudness of the audible part (ignores near-silence), in dBFS."""
    m = np.abs(x).max(axis=1) if x.ndim > 1 else np.abs(x)
    win = int(0.4 * SR)
    n = len(m) // win
    if n == 0:
        return -120.0
    blocks = (x[: n * win] ** 2).reshape(n, win, -1).mean(axis=(1, 2))
    db = 10 * np.log10(blocks + 1e-12)
    loud = db[db > db.max() - 30]
    return float(10 * np.log10(np.mean(10 ** (loud / 10))))


def eq_power(n):
    t = np.linspace(0, np.pi / 2, n)
    return np.cos(t)[:, None], np.sin(t)[:, None]


def fill(track, n):
    """Exactly n samples of the track, looping with a crossfade if it is too short."""
    out = track[:n].copy()
    xf = int(LOOP_XF * SR)
    while len(out) < n:
        if len(track) <= 2 * xf:
            out = np.concatenate([out, track])
            continue
        fo, fi = eq_power(xf)
        tail = out[-xf:] * fo + track[:xf] * fi
        out = np.concatenate([out[:-xf], tail, track[xf:]])
    return out[:n]


def voice_envelope(voice, total_n):
    """1 where the narrator is silent, falling to DUCK_DB while speaking; quick dip, slower swell back."""
    env = np.ones(total_n)
    level = np.abs(voice).max(axis=1)
    win = int(0.05 * SR)
    level = np.sqrt(np.convolve(level ** 2, np.ones(win) / win, mode="same"))
    active = (level > 0.01).astype(np.float64)
    # Hold through short gaps between words, so the bed does not pump.
    hold = int(0.25 * SR)
    active = (np.convolve(active, np.ones(hold), mode="same") > 0).astype(np.float64)
    # Attack about 120 ms, release about 400 ms (one-pole smoothing, done in blocks for speed).
    a_att, a_rel = np.exp(-1 / (0.12 * SR / 64)), np.exp(-1 / (0.4 * SR / 64))
    blocks = active[: len(active) // 64 * 64].reshape(-1, 64).max(axis=1)
    sm = np.empty_like(blocks)
    s = 0.0
    for i, v in enumerate(blocks):
        a = a_att if v > s else a_rel
        s = a * s + (1 - a) * v
        sm[i] = s
    duck = 10 ** (DUCK_DB / 20)
    g = 1 - sm * (1 - duck)
    g = np.repeat(g, 64)
    env[: len(g)] = g[:total_n]
    return env


def plan_cues(music_dir, chapters, duration):
    files = sorted(f for f in os.listdir(music_dir) if f.lower().endswith(AUDIO_EXT))
    cfg_path = os.path.join(music_dir, "music.json")
    cfg = json.load(open(cfg_path)) if os.path.exists(cfg_path) else {}
    starts = {c["id"]: float(c["start"]) for c in chapters}
    if cfg.get("cues"):
        cues = []
        for c in cfg["cues"]:
            at = c["at"]
            t = float(at) if isinstance(at, (int, float)) else starts.get(at)
            if t is None:
                sys.exit(f"music.json: unknown chapter {at!r}")
            if c["file"] not in files:
                sys.exit(f"music.json: {c['file']!r} is not in {music_dir}")
            cues.append({"t": t, "file": c["file"], "offset": float(c.get("offset", 0)), "gain_db": float(c.get("gain_db", 0))})
    else:
        if not files:
            sys.exit(f"no audio files in {music_dir}")
        cues = [{"t": float(c["start"]), "file": files[i % len(files)], "offset": 0.0, "gain_db": 0.0} for i, c in enumerate(chapters)] \
            or [{"t": 0.0, "file": files[0], "offset": 0.0, "gain_db": 0.0}]
    cues.sort(key=lambda c: c["t"])
    cues[0]["t"] = 0.0
    return [c for c in cues if c["t"] < duration], cfg.get("credits", []), float(cfg.get("volume_db", 0))


def build(voice_path, music_dir, duration, chapters, out):
    voice = decode(voice_path)
    duration = max(duration, VOICE_OFFSET + len(voice) / SR + 0.6)
    total_n = int(duration * SR)
    v = np.zeros((total_n, 2))
    v0 = int(VOICE_OFFSET * SR)
    v[v0 : v0 + len(voice)] = voice[: total_n - v0] * VOICE_GAIN

    cues, credits, volume_db = plan_cues(music_dir, chapters, duration)
    speech_db = rms_db(v)
    if speech_db < -60:  # no narration: level the bed against a typical speech level instead
        speech_db = -20.0
    target_db = speech_db + BED_UNDER_SPEECH_DB + volume_db
    bed = np.zeros((total_n, 2))
    xf = int(SECTION_XF * SR)
    cache = {}
    for i, c in enumerate(cues):
        tr = cache.get(c["file"])
        if tr is None:
            tr = cache[c["file"]] = decode(os.path.join(music_dir, c["file"]))
        tr = tr[int(c["offset"] * SR):]
        tr = tr * 10 ** ((target_db - rms_db(tr) + c["gain_db"]) / 20)
        s = int(c["t"] * SR)
        e = int(cues[i + 1]["t"] * SR) if i + 1 < len(cues) else total_n
        s0 = max(0, s - xf // 2)            # section with half a crossfade either side
        e0 = min(total_n, e + xf // 2) if i + 1 < len(cues) else total_n
        seg = fill(tr, e0 - s0)
        if i > 0:                            # fade in over the crossfade
            seg[:xf] *= eq_power(xf)[1][: len(seg[:xf])]
        if i + 1 < len(cues):                # fade out over the crossfade
            seg[-xf:] *= eq_power(xf)[0][-len(seg[-xf:]):]
        bed[s0:e0] += seg
    fin, fout = int(1.5 * SR), int(4.0 * SR)
    bed[:fin] *= np.linspace(0, 1, fin)[:, None]
    bed[-fout:] *= np.linspace(1, 0, fout)[:, None]
    bed *= voice_envelope(v, total_n)[:, None]

    master = v + bed
    peak = np.abs(master).max()
    if peak > 0.96:
        master *= 0.92 / peak
    with tempfile.NamedTemporaryFile(suffix=".f32", delete=False) as tf:
        tf.write(master.astype(np.float32).tobytes())
        pre = tf.name
    try:
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", pre,
                        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", out], check=True)
    finally:
        os.unlink(pre)
    return {"cues": [{k: c[k] for k in ("t", "file")} for c in cues], "speech_db": round(speech_db, 1),
            "bed_target_db": round(target_db, 1), "duration": round(duration, 2), "credits": credits}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Music bed from real tracks under the narration, mastered to -14 LUFS")
    p.add_argument("--voice", required=True)
    p.add_argument("--music-dir", required=True)
    p.add_argument("--duration", type=float, required=True)
    p.add_argument("--chapters", default="[]", help='JSON list of {"id", "start"}')
    p.add_argument("--out", required=True)
    a = p.parse_args()
    print(json.dumps(build(a.voice, a.music_dir, a.duration, json.loads(a.chapters), a.out)))
