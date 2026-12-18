import json
import os
import sys
from pathlib import Path

if __name__ == "__main__":
    os.environ["HF_HUB_OFFLINE"] = "1"
    from faster_whisper import WhisperModel

    folder, audio, lang = sys.argv[1:]
    device = os.getenv("MANGA_DEVICE", "cpu")
    model = WhisperModel(
        folder,
        local_files_only=True,
        device=device,
        cpu_threads=3,
        compute_type="int8" if device == "cpu" else "default",
    )
    import wave

    import numpy as np

    rows = []
    # Bound PCM and feature memory for long chapters on 8 GB machines.
    with wave.open(audio, "rb") as wav:
        while wav.tell() < wav.getnframes():
            offset = wav.tell() / wav.getframerate()
            chunk = wav.readframes(300 * wav.getframerate())
            if not chunk:
                break
            samples = np.frombuffer(chunk, dtype="<i2").astype(np.float32) / 32768
            segments, _ = model.transcribe(
                samples,
                language=None if lang == "auto" else lang,
                word_timestamps=True,
                beam_size=2,
                condition_on_previous_text=False,
            )
            for segment in segments:
                if not segment.text.strip() or segment.end <= segment.start:
                    continue
                words = [w for w in segment.words or [] if w.word.strip()]
                rows.append(
                    dict(
                        start=offset + segment.start,
                        end=offset + segment.end,
                        text=" ".join(w.word.strip() for w in words)
                        if words
                        else segment.text.strip(),
                        wordStarts=[
                            offset + w.start for w in words for _ in w.word.split()
                        ],
                    )
                )
    Path("speech.json").write_text(json.dumps(rows), "utf8")
