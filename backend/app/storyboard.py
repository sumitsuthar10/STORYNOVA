"""Parse optional panel directions without including them in the spoken text."""

import json
import re
from pathlib import Path

RECIPES = json.loads(
    (
        Path(__file__).resolve().parents[2] / "frontend/components/scene-styles.json"
    ).read_text("utf8")
)
HEAD = re.compile(r"(?im)^[ \t#]*panel\s+(\d+)\b[ \t:—–-]*(.*)$")
VOICE = re.compile(
    r"(?ims)^[ \t]*(?:voiceover|narration)\s*:\s*(.*?)(?=^[ \t]*(?:editing|voice|tone|sound)\s*:|\Z)"
)


def preset(notes):
    for name in RECIPES:
        if name.lower() in notes:
            return name
    for pattern, name in [
        ("sepia|flashback|memory", "Flashback"),
        ("heartbeat|fog|slow zoom", "Dark Arrival"),
        ("speed lines|action burst", "Action Burst"),
        ("glow|shake|bass impact", "Power Reveal"),
        ("rain", "Quiet Rain"),
    ]:
        if re.search(pattern, notes):
            return name
    return None


def parse(script):
    clean = script.replace("**", "").replace("\r", "")
    headers = list(HEAD.finditer(clean))
    if not headers or not VOICE.search(clean):
        return script, []
    spoken = []
    directions = []
    for i, h in enumerate(headers):
        block = clean[
            h.end() : headers[i + 1].start() if i + 1 < len(headers) else len(clean)
        ]
        line = VOICE.search(block)
        body = line[1].strip(' \n“”"') if line else ""
        if not body:
            raise ValueError(f"Panel {h[1]} needs a Voiceover line")
        spoken.append(f"[PANEL {h[1]}] {body}")
        notes = block[line.end() :].casefold()
        style = preset(notes)
        options = dict(RECIPES[style]) if style else {}
        if re.search(r"\b(?:silent|no sound|no cue)\b", notes):
            options["cue"] = "None"
        for tone in ["Original", "Powerful", "Bright", "Warm", "Distant", "Deep"]:
            if re.search(r"\b(?:voice|tone):[^\n]*\b" + tone.lower() + r"\b", notes):
                options["tone"] = tone
        directions.append(dict(sceneName=h[2].strip()[:100], **options))
    return "\n".join(spoken), directions
