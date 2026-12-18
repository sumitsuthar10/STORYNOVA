"""Run the production static site without launching any Python API."""

import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

base = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(base / "backend"), str(base / "backend/tests")]
with tempfile.TemporaryDirectory() as tmp:
    os.environ.update(MANGA_HOME=tmp, FIXTURES=tmp, DEVICE_TEST="1")
    from app.audio import PROBE
    from test_core import comic

    os.environ["DEVICE_FFPROBE"] = str(PROBE)

    comic().save(Path(tmp) / "ridge.pdf")
    with wave.open(str(Path(tmp) / "take.wav"), "wb") as f:
        f.setparams((1, 2, 16000, 0, "NONE", ""))
        f.writeframes(
            b"".join(
                struct.pack("<h", int(3200 * math.sin(i * 0.18))) for i in range(64000)
            )
        )
    build = "build:device"
    if "--accounts" in sys.argv:
        build = "build:public"
        os.environ.update(PUBLIC_TEST="1", DATA_DIR=tmp, PORT="13030", PUBLIC_ORIGIN="")
    for command in [["run", build], ["test"]]:
        subprocess.run(
            [shutil.which("npm"), *command], cwd=base / "frontend", check=True
        )
