import functools
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import imageio_ffmpeg

from .store import Caption, Track, uid

FF = shutil.which("ffmpeg") or imageio_ffmpeg.get_ffmpeg_exe()
PROBE = shutil.which("ffprobe") or next(
    (
        str(p)
        for p in (
            Path(__file__).resolve().parents[2]
            / "frontend/node_modules/@ffprobe-installer"
        ).glob("*/ffprobe*")
        if p.name in ["ffprobe", "ffprobe.exe"]
    ),
    None,
)


def run(args, cwd=None, timeout=300, check=None):
    if not args[0]:
        raise ValueError("Install FFmpeg and FFprobe first")
    with (
        tempfile.TemporaryFile() as log,
        subprocess.Popen(
            args, cwd=cwd, stdout=subprocess.PIPE, stderr=log, stdin=subprocess.DEVNULL
        ) as p,
    ):
        import time

        deadline = time.monotonic() + timeout
        try:
            while True:
                try:
                    data = p.communicate(timeout=0.5)[0]
                    break
                except subprocess.TimeoutExpired:
                    if check:
                        check()
                    if time.monotonic() > deadline:
                        raise ValueError("Processing timed out")
        finally:
            if p.poll() is None:
                p.kill()
                p.wait()
        log.seek(max(0, log.tell() - 250000))
        err = log.read().decode(errors="replace")
        if p.returncode:
            raise ValueError(err[-550:] or "Media process failed")
        return data.decode(errors="replace"), err


def probe(path):
    return json.loads(
        run(
            [
                PROBE,
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                "mov,mp3,wav,flac,aac",
                "-show_streams",
                "-show_format",
                "-of",
                "json",
                path,
            ]
        )[0]
    )


@functools.lru_cache
def encoders():
    found = []
    for name in [
        "h264_videotoolbox",
        "h264_nvenc",
        "libx264",
        "hevc_videotoolbox",
        "hevc_nvenc",
        "libx265",
    ]:
        try:
            run(
                [
                    FF,
                    "-loglevel",
                    "error",
                    "-f",
                    "lavfi",
                    "-i",
                    "color=size=640x480",
                    "-frames:v",
                    "2",
                    "-c:v",
                    name,
                    "-f",
                    "null",
                    "-",
                ],
                timeout=15,
            )
            found.append(name)
        except (OSError, ValueError):
            pass
    return found


def waveform(path, length):
    import numpy as np

    step = max(1, math.ceil(length * 2000 / 1600))
    with tempfile.TemporaryFile() as f:
        subprocess.run(
            [
                FF,
                "-v",
                "error",
                "-nostdin",
                "-i",
                path,
                "-ac",
                "1",
                "-ar",
                "2000",
                "-f",
                "s16le",
                "-",
            ],
            stdout=f,
            timeout=600,
            check=True,
        )
        f.seek(0)
        peaks = []
        while block := f.read(step * 2):
            peaks.append(
                round(
                    float(
                        np.abs(np.frombuffer(block, dtype="<i2").astype(np.int32)).max()
                    )
                    / 32768,
                    4,
                )
            )
        return peaks


def import_sound(src, name, d, out, role):
    if Path(name).suffix.lower() not in [".wav", ".mp3", ".flac", ".m4a", ".aac"]:
        raise ValueError("Use WAV, MP3, M4A, AAC or FLAC")
    data = probe(src)
    if (
        not any(t["codec_type"] == "audio" for t in data["streams"])
        or not 0 < float(data["format"]["duration"]) <= 21600
    ):
        raise ValueError("Expected audio up to 6 hours")
    file = uid() + ".m4a"
    _, log = run(
        [
            FF,
            "-hide_banner",
            "-nostats",
            "-protocol_whitelist",
            "file",
            "-format_whitelist",
            "mov,mp3,wav,flac,aac",
            "-i",
            src,
            "-vn",
            "-af",
            "silencedetect=n=-38dB:d=0.35",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            out / file,
        ],
        timeout=1800,
    )
    track = Track(
        file=file, name=name, length=float(probe(out / file)["format"]["duration"])
    )
    track.peaks = waveform(out / file, track.length)
    if role == "voice":
        d.voice = track
        d.transcript = []
        d.pauses = [
            (float(a) + float(b)) / 2
            for a, b in re.findall(
                r"silence_start: ([\d.]+).*?silence_end: ([\d.]+)", log, re.S
            )
        ]
    elif role == "music":
        track.volume = 0.15
        d.music = track
    else:
        d.sounds.append(track)


def speech_model():
    """Only use a configured local path or an already cached compatible snapshot."""
    from importlib.util import find_spec

    configured = os.getenv("MANGA_WHISPER")
    if configured is not None:
        if configured in ("", "off"):
            return None
        path = Path(configured).expanduser().resolve()
        return path if path.exists() else None
    if not find_spec("faster_whisper"):
        return None
    cache = Path.home() / ".cache/huggingface/hub"
    for model in (
        "Systran--faster-whisper-base",
        "Systran--faster-whisper-small",
        "deepdml--faster-whisper-large-v3-turbo-ct2",
    ):
        for path in sorted((cache / ("models--" + model) / "snapshots").glob("*")):
            if all(
                (path / f).is_file()
                for f in ("model.bin", "tokenizer.json", "config.json")
            ):
                return path
    return None


def transcribe(d, folder, out, check=None):
    if not d.voice:
        raise ValueError("Add narration first")
    model = speech_model()
    if not model or not Path(model).exists():
        raise ValueError(
            "Choose an installed local Whisper model in MANGA_WHISPER and restart. Script timing works without one."
        )
    wav = out / "speech.wav"
    run(
        [
            FF,
            "-v",
            "error",
            "-i",
            folder / d.voice.file,
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            wav,
        ]
    )
    lang = {"English": "en", "Hindi": "hi"}.get(d.language, "auto")
    if Path(model).is_dir():
        import sys

        run(
            [
                sys.executable,
                Path(__file__).with_name("whisper_worker.py"),
                model,
                wav,
                lang,
            ],
            cwd=out,
            timeout=7200,
            check=check,
        )
        rows = json.loads((out / "speech.json").read_text("utf8"))
    else:
        cli = shutil.which("whisper-cli")
        if not cli:
            raise ValueError("Install whisper-cli for this model")
        run(
            [cli, "-m", model, "-l", lang, "-f", wav, "-oj", "-of", "speech"],
            cwd=out,
            timeout=7200,
            check=check,
        )
        rows = [
            dict(
                start=t["offsets"]["from"] / 1000,
                end=t["offsets"]["to"] / 1000,
                text=t["text"].strip(),
            )
            for t in json.loads((out / "speech.json").read_text("utf8"))[
                "transcription"
            ]
            if t["text"].strip()
        ]
    if not rows:
        raise ValueError("No speech detected")
    d.transcript = [Caption(**x) for x in rows]
    if not d.script.strip():
        d.script = "\n".join(x.text for x in d.transcript)
