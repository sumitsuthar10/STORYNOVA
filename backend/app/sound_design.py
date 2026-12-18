"""Offline narration processing and sample-accurate panel cues."""

import shutil
import wave

import numpy as np

from .audio import FF, run
from .store import space

TONES = {
    "Original": (1, "anull"),
    "Deep": (0.87, "bass=g=4:f=135,acompressor=threshold=0.15:ratio=2:makeup=1.4"),
    "Powerful": (
        0.95,
        "bass=g=3:f=150,treble=g=2,acompressor=threshold=0.12:ratio=3:makeup=1.6",
    ),
    "Warm": (1, "bass=g=2:f=180,lowpass=f=8000"),
    "Bright": (1.055, "highpass=f=100,treble=g=3"),
    "Distant": (1, "highpass=f=350,lowpass=f=3400,aecho=0.8:0.8:65:0.25"),
}


def styled_voice(d, folder, work, tick):
    voice = d.voice
    if not voice or voice.mute:
        return None
    groups = []
    for clip in d.clips:
        if groups and groups[-1][0] == clip.tone:
            groups[-1][1] += clip.seconds
        else:
            groups.append([clip.tone, clip.seconds])
    if d.pace == 1 and all(t == "Original" for t, _ in groups):
        return None
    # Seek only the relevant interval per tone. Merge adjacent shots of the
    # same tone so a continuous sentence is processed without seams.
    rate = 48000
    space(int(sum(c.seconds for c in d.clips) * rate * 4))
    dest = work / "narration.pcm"
    chunk = work / "phrase.pcm"
    elapsed = 0
    with dest.open("wb") as output:
        for i, (tone, length) in enumerate(groups):

            def check():
                tick(89, "Processing voice %d of %d" % (i + 1, len(groups)))

            check()
            start = max(0, elapsed - voice.start)
            elapsed += length
            stop = max(0, elapsed - voice.start)
            count = round(stop * rate) - round(start * rate)
            offset = voice.trim + start * d.pace
            if count <= 0:
                continue
            if offset >= voice.length:
                break
            pitch, eq = TONES[tone]
            filters = [
                f"aresample={rate}",
                f"asetrate={round(rate * pitch)}",
                f"aresample={rate}",
                f"atempo={d.pace / pitch}",
                eq,
                "apad",
                f"atrim=end_sample={count}",
            ]
            if len(groups) > 1:
                filters.extend(
                    [
                        "afade=in:d=0.005",
                        f"afade=out:st={max(0, count / rate - 0.005)}:d=0.005",
                    ]
                )
            run(
                [
                    FF,
                    "-v",
                    "error",
                    "-nostdin",
                    "-y",
                    "-ss",
                    str(offset),
                    "-t",
                    str(min(voice.length - offset, length * d.pace)),
                    "-i",
                    folder / voice.file,
                    "-af",
                    ",".join(filters),
                    "-ac",
                    "1",
                    "-f",
                    "s16le",
                    chunk,
                ],
                check=check,
                timeout=1800,
            )
            with chunk.open("rb") as src:
                shutil.copyfileobj(src, output)
            chunk.unlink()
    return dest if dest.stat().st_size else None


def cues(d, work, tick):
    if not any(c.cue != "None" and c.cueVolume for c in d.clips):
        return None
    path = work / "cues.wav"
    rate = 16000
    elapsed = 0
    space(int(sum(c.seconds for c in d.clips) * rate * 2))
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        for c in d.clips:
            start = round(elapsed * rate)
            elapsed += c.seconds
            n = round(elapsed * rate) - start
            for j in range(0, n, rate * 5):
                tick(91, "Adding panel sounds")
                t = np.arange(j, min(n, j + 5 * rate)) / rate
                y = np.zeros_like(t)
                if c.cue == "Heartbeat":
                    for delay, hz, amp in [(0, 68, 0.8), (0.19, 85, 0.52)]:
                        u = np.maximum(t % 0.93 - delay, 0)
                        y += amp * np.sin(2 * np.pi * hz * u) * np.exp(-18 * u)
                elif c.cue == "Bass impact":
                    y = np.sin(
                        2 * np.pi * (48 * t + 6 * (1 - np.exp(-22 * t)))
                    ) * np.exp(-5 * t)
                elif c.cue == "Chime":
                    y = (
                        0.65 * np.sin(2 * np.pi * 660 * t)
                        + 0.25 * np.sin(2 * np.pi * 990 * t)
                    ) * np.exp(-3 * t)
                envelope = np.clip(np.minimum(t, n / rate - t) / 0.008, 0, 1)
                wav.writeframesraw(
                    (y * envelope * c.cueVolume * 24576).astype("<i2").tobytes()
                )
    return path
