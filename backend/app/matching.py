"""Local panel evidence. Never send source images or dialogue to a service."""

import json
import re
import shutil
import subprocess
import sys
import unicodedata
from collections import defaultdict
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

VISION = Path(sys.prefix) / "bin/storynova-vision"
STOP = set(
    "the and for but from was were with this that have has are had will would his her she him they their you your our into then there here what when who why how that just can like out its some about नहीं है की और तो एक वह".split()
)


def normalize(word):
    return "".join(
        c
        for c in unicodedata.normalize("NFKC", word).casefold()
        if c.isalnum() or unicodedata.category(c).startswith("M")
    )


def terms(text):
    return {
        t
        for part in re.split(r"[\s_.,!?।:;“”/—-]+", text)
        if len(t := normalize(part)) > 2 and t not in STOP
    }


@lru_cache(maxsize=3000)
def read_crop(path, box, engine):
    with TemporaryDirectory() as tmp:
        crop = Path(tmp) / "panel.png"
        with Image.open(path) as page:
            x, y, w, h = box
            W, H = page.size
            panel = page.crop(
                (int(x * W), int(y * H), round((x + w) * W), round((y + h) * H))
            )
            panel.thumbnail((1800, 2600))
            panel.save(crop)
        if engine == str(VISION):
            result = json.loads(
                subprocess.check_output(
                    [engine, crop], timeout=30, stderr=subprocess.DEVNULL
                )
            )
            return result["text"][:4000], " ".join(result["tags"])
        return subprocess.check_output(
            [engine, crop, "stdout", "--psm", "11"],
            timeout=30,
            stderr=subprocess.DEVNULL,
        ).decode()[:4000], ""


def inspect_panels(d, folder, tick):
    engine = str(VISION) if VISION.is_file() else shutil.which("tesseract")
    if not engine:
        return []
    evidence = []
    failures = 0
    for i, p in enumerate(d.panels):
        tick(
            30 + int(65 * i / len(d.panels)),
            f"Reading panel {i + 1} of {len(d.panels)}",
        )
        try:
            evidence.append(read_crop(folder / p.page, p.box, engine))
        except (OSError, ValueError, subprocess.SubprocessError):
            evidence.append(("", ""))
            failures += 1
            if failures == min(3, len(d.panels)) and failures == len(evidence):
                return []
    return evidence


def match_lines(lines, evidence):
    # Score distinctive dialogue more highly than coarse image classifications.
    index = defaultdict(list)
    for k, (text, tags) in enumerate(evidence):
        dialogue = terms(text)
        for word in dialogue:
            index[word].append((k, True))
        for word in terms(tags) - dialogue:
            index[word].append((k, False))
    matches = {}
    for i, (_, line) in enumerate(lines):
        candidates = defaultdict(list)
        for word in sorted(terms(line)):
            hits = index.get(word, [])
            if len(hits) > max(4, len(evidence) * 0.2):
                continue
            for k, ocr in hits:
                candidates[k].append((word, ocr))
        ranked = []
        for k, overlap in candidates.items():
            speech = [w for w, ocr in overlap if ocr]
            score = sum(
                (2 if ocr else 1) / len(index[word]) ** 0.5 for word, ocr in overlap
            )
            if (
                len(speech) >= 2
                or any(len(w) >= 6 and len(index[w]) == 1 for w in speech)
                or (not speech and score >= 1)
            ):
                ranked.append((score, k, speech))
        ranked.sort(reverse=True)
        if not ranked or (len(ranked) > 1 and ranked[0][0] < ranked[1][0] * 1.2):
            continue
        _, k, speech = ranked[0]
        reason = (
            "Dialogue"
            if len(speech) >= 2
            else "Possible text"
            if speech
            else "Visual clue"
        )
        matches[i] = (
            k,
            reason + " · " + ", ".join(speech or [w for w, _ in candidates[k]])[:120],
        )
    return matches
