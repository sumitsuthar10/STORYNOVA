"""Isolated production build and Chrome smoke test. No user projects or models."""

import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave
from pathlib import Path

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base / "backend/tests"))
sys.path.insert(0, str(base / "backend"))
with tempfile.TemporaryDirectory() as tmp:
    os.environ.update(
        MANGA_HOME=tmp,
        WEB_PORT="13030",
        API_PORT="18030",
        NEXT_PUBLIC_API_PORT="18030",
        FIXTURES=tmp,
        NEXT_TELEMETRY_DISABLED="1",
    )
    for key in ("MANGA_TOKEN", "MANGA_HOST", "MANGA_WHISPER"):
        os.environ.pop(key, None)
    os.environ["MANGA_WHISPER"] = "off"
    from test_core import comic

    comic().save(Path(tmp) / "ridge.pdf")
    with wave.open(str(Path(tmp) / "take.wav"), "wb") as f:
        f.setparams((1, 2, 16000, 0, "NONE", ""))
        f.writeframes(
            b"".join(
                struct.pack("<h", int(3200 * math.sin(i * 0.18))) for i in range(64000)
            )
        )
    npm = shutil.which("npm")
    if "--skip-build" not in sys.argv:
        subprocess.run([npm, "run", "build"], cwd=base / "frontend", check=True)
    children = []
    try:
        for folder, cmd in [
            (
                "backend",
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "app.main:app",
                    "--port",
                    "18030",
                    "--no-access-log",
                ],
            ),
            (
                "frontend",
                [
                    shutil.which("node"),
                    "node_modules/next/dist/bin/next",
                    "start",
                    "--hostname",
                    "127.0.0.1",
                    "--port",
                    "13030",
                ],
            ),
        ]:
            children.append(subprocess.Popen(cmd, cwd=base / folder))
        for _ in range(60):
            if any(p.poll() != None for p in children):
                sys.exit("Test port unavailable")
            try:
                for address in ["18030/api/health", "13030/"]:
                    urllib.request.urlopen(
                        "http://127.0.0.1:" + address, timeout=3
                    ).close()
                break
            except OSError:
                time.sleep(0.5)
        else:
            sys.exit("Test startup timed out")
        subprocess.run([npm, "test"], cwd=base / "frontend", check=True)
        assert not list((Path(tmp) / "scratch").iterdir())
    finally:
        for p in children:
            if p.poll() is None:
                p.terminate()
            p.wait(timeout=10)
