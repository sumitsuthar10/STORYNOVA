import difflib
import re
from bisect import bisect_left

from .matching import inspect_panels, match_lines, normalize
from .store import Caption, Clip
from .storyboard import parse


def sections(script, n):
    groups = []
    for section in re.split(r"\[SCENE\s+\d+\]|(?=\[PANEL\s+\d+)", script, flags=re.I):
        pattern = r"\[PANEL\s+(\d+)(?:\s*-\s*(\d+))?\]"
        ref = re.search(pattern, section, re.I)
        body = re.sub(pattern, "", section, flags=re.I).strip()
        if not body:
            continue
        if ref:
            a, b = int(ref[1]), int(ref[2] or ref[1])
            if not 1 <= a <= b <= n:
                raise ValueError(f"Panel range {a}-{b} outside 1–{n}")
            ids = list(range(a - 1, b))
        else:
            ids = []
        groups.append((body, ids))
    if any(ids for body, ids in groups) and not all(ids for body, ids in groups):
        raise ValueError("Add a [PANEL 01-02] range to each marked scene")
    return groups


def segment(body):
    for phrase in re.split(r"(?<=[.!?।。])\s+|\n+", body):
        words = phrase.split()
        for i in range(0, len(words), 12):
            yield " ".join(words[i : i + 12])


def align(d, plan=None):
    if plan:
        if len(plan) > 3000 or any(r.number > len(d.panels) for r in plan):
            raise ValueError("Check panel numbers in Style.")
        groups = [(r.voice, [r.number - 1]) for r in plan]
        directions = [
            dict(sceneName=r.name, voiceText=r.voice, **r.options) for r in plan
        ]
        if any(r.start is not None for r in plan):
            marks = [0.0]
            for r in plan:
                if r.start != marks[-1] or r.end is None or r.end - r.start < 0.099999:
                    raise ValueError(
                        "Use consecutive panel time ranges starting at zero."
                    )
                marks.append(r.end)
            d.captions = [
                Caption(start=r.start, end=r.end, text=r.subtitle) for r in plan
            ]
            d.timing = "Pasted timing"
            return groups, [(i, r.voice) for i, r in enumerate(plan)], marks, directions
    else:
        script, directions = parse(d.script)
        groups = sections(script, len(d.panels))
    if not groups and d.transcript:
        groups = [(s.text, []) for s in d.transcript]
    if not groups:
        raise ValueError("Paste a script or transcribe narration")
    lines = (
        [(i, r.voice) for i, r in enumerate(plan)]
        if plan
        else [(i, line) for i, (text, _) in enumerate(groups) for line in segment(text)]
    )
    if not lines:
        raise ValueError("No narration text found")
    duration = (
        (d.voice.length - d.voice.trim) / d.pace + d.voice.start
        if d.voice
        else max(3, sum(len(t.split()) for _, t in lines) / 2.45, len(d.panels) * 2.5)
    )
    if duration < len(lines) * 0.1:
        raise ValueError("Audio too short for this many panels or captions")
    words = []
    offsets = []
    for _, line in lines:
        offsets.append(len(words))
        words += [normalize(word) for word in line.split()]
    pace = d.pace if d.voice else 1
    trim = d.voice.trim - d.voice.start * pace if d.voice else 0
    tokens = []
    times = []
    for t in d.transcript:
        parts = t.text.lower().split()
        for i, w in enumerate(parts):
            when = (
                t.wordStarts[i]
                if len(t.wordStarts) == len(parts)
                else t.start + i * (t.end - t.start) / len(parts)
            )
            if 0 <= (when - trim) / pace < duration and normalize(w):
                tokens.append(normalize(w))
                times.append((when - trim) / pace)
    anchors = {}
    if tokens and len(words) < 15000:
        for a, b, n in difflib.SequenceMatcher(
            None, words, tokens
        ).get_matching_blocks():
            if n == 1 and (len(words[a]) < 4 or len(words) > 30):
                continue
            for k in range(n):
                anchors[a + k] = times[b + k]
    keys = sorted(anchors)
    boundaries = [0.0]
    for i, pos in enumerate(offsets[1:], 1):
        target = duration * pos / len(words)
        if pos in anchors:
            target = anchors[pos]
        else:
            # Interpolate omitted or paraphrased speech between adjacent matches.

            k = bisect_left(keys, pos)
            a = keys[k - 1] if k else 0
            b = keys[k] if k < len(keys) else len(words)
            target = anchors.get(a, 0) + (
                anchors.get(b, duration) - anchors.get(a, 0)
            ) * (pos - a) / max(1, b - a)
        if pos not in anchors and d.pauses:
            pause = (
                min(d.pauses, key=lambda p: abs((p - trim) / pace - target)) - trim
            ) / pace
            if abs(pause - target) < 0.7:
                target = pause
        boundaries.append(
            min(duration - (len(lines) - i) * 0.1, max(boundaries[-1] + 0.1, target))
        )
    boundaries.append(duration)
    d.captions = [
        Caption(
            start=boundaries[i],
            end=boundaries[i + 1],
            text=plan[i].subtitle if plan else t,
        )
        for i, (_, t) in enumerate(lines)
    ]
    d.timing = (
        (
            f"{len(anchors)}/{len(words)} words aligned · "
            + (
                "word timestamps"
                if any(t.wordStarts for t in d.transcript)
                else "segment estimates"
            )
        )
        if anchors
        else ("Estimated from script and pauses" if d.voice else "Silent draft")
    )
    return groups, lines, boundaries, directions


def generate(d, folder=None, tick=None, plan=None):
    if not d.panels:
        raise ValueError("Import at least one page")
    groups, lines, marks, directions = align(d, plan)
    clips = []
    evidence = (
        inspect_panels(d, folder, tick)
        if folder and not groups[0][1] and d.autoMatch
        else []
    )
    matches = match_lines(lines, evidence)
    fallback = "Estimated · reading order"

    def distribute(ids, start, end, reason=fallback):
        count = len(ids)
        if not count:
            return
        if end - start < count * 0.1 - 1e-6:
            raise ValueError("Too many panels for a short scene")
        for k, index in enumerate(ids):
            seconds = max(0.1, (end - start) / count)
            i = len(clips)
            motion, trans, effect = {
                "Cinematic": (["Zoom in", "Right", "Zoom out"][i % 3], "Fade", "Dust"),
                "Clean": ("Still", "Cut", "None"),
                "Emotional": ("Zoom out", "Fade", "None"),
                "Horror": ("Zoom in", "Fade", "Fog"),
                "Comedy": ("Focus", "Cut", "None"),
                "Action": ("Shake" if i % 2 == 0 else "Left", "Flash", "Speed lines"),
                "Shorts": ("Zoom in", "Cut", "None"),
                "Manhwa": ("Down", "Fade", "None"),
            }[d.style]
            clips.append(
                Clip(
                    panel=d.panels[index].id,
                    match=reason,
                    seconds=seconds,
                    motion=motion,
                    transition=trans if seconds > 0.5 else "Cut",
                    effect=effect,
                    brightness=-0.16
                    if d.style == "Horror"
                    else 0.05
                    if d.style == "Emotional"
                    else 0,
                )
            )

    if groups[0][1]:
        for i, (_, ids) in enumerate(groups):
            offsets = [j for j, (g, _) in enumerate(lines) if g == i]
            distribute(ids, marks[offsets[0]], marks[offsets[-1] + 1], "Script marker")
        d.timing += " · Script panel numbers"
    elif matches:
        fixed = sorted(matches)
        d.timing += f" · {len(matches)}/{len(lines)} lines linked by panel clues"
        for i in range(len(lines)):
            if i in matches:
                k, reason = matches[i]
            else:
                j = bisect_left(fixed, i)
                left = fixed[j - 1] if j else -1
                right = fixed[j] if j < len(fixed) else len(lines)
                lo = matches[left][0] if j else -1
                hi = matches[right][0] if right < len(lines) else len(d.panels)
                k = max(
                    0,
                    min(
                        len(d.panels) - 1,
                        round(lo + (hi - lo) * (i - left) / (right - left)),
                    ),
                )
                reason = fallback
            distribute([k], marks[i], marks[i + 1], reason)
    else:
        d.timing += (
            " · Reading order"
            if not d.autoMatch
            else (
                " · No clear panel matches, using reading order"
                if evidence
                else " · Panel reader unavailable, using reading order"
            )
        )
        n = len(d.panels)
        m = len(lines)
        if n >= m:
            for i in range(m):
                ids = range(round(i * n / m), round((i + 1) * n / m))
                count = max(1, int((marks[i + 1] - marks[i] + 1e-6) / 0.1))
                if len(ids) > count:
                    ids = [ids[int(k * len(ids) / count)] for k in range(count)]
                distribute(
                    ids,
                    marks[i],
                    marks[i + 1],
                )
        else:
            for i in range(n):
                distribute([i], marks[round(i * m / n)], marks[round((i + 1) * m / n)])
    if directions:
        if len(directions) != len(clips):
            raise ValueError("Use one panel heading per voiceover.")
        clips = [
            Clip(**{**c.model_dump(), **options})
            for c, options in zip(clips, directions)
        ]
    d.clips = clips
    if d.style == "Shorts":
        d.ratio = "9:16"
        d.fontSize = 23
