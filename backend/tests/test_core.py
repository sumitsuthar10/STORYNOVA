import io
import zipfile

import pytest
from app.imports import detect, extract, selected
from app.store import Draft
from PIL import Image, ImageDraw


def comic():
    im = Image.new("RGB", (900, 600), "white")
    a = ImageDraw.Draw(im)
    for x, color in [(10, "#5e318a"), (460, "#242343")]:
        a.rectangle((x, 20, x + 430, 580), fill=color)
        a.ellipse((x + 120, 90, x + 310, 280), fill="#f7ebe0")
        a.polygon([(x, 580), (x + 180, 200), (x + 400, 580)], fill="black")
    return im


def test_import(tmp_path):
    im = comic()
    assert len(detect(im, "Western")) == 2
    assert detect(im, "Manga")[0][0] > 0.45
    im.save(tmp_path / "sample.pdf")
    d = Draft()
    extract(tmp_path / "sample.pdf", "test.pdf", "1", d, tmp_path, lambda *a: None)
    assert len(d.panels) == 2
    assert selected("1-2,4", 4) == [0, 1, 3]
    for name in ("../page.png", "page.png"):
        b = io.BytesIO()
        im.save(b, "PNG")
        with zipfile.ZipFile(tmp_path / "comic.cbz", "w") as z:
            z.writestr(name, b.getvalue())

        def load():
            extract(
                tmp_path / "comic.cbz",
                "book.cbz",
                "",
                Draft(),
                tmp_path,
                lambda *a: None,
            )

        if ".." in name:
            with pytest.raises(ValueError):
                load()
        else:
            load()


def test_timing():
    from app.store import Draft, Page, Panel, Track
    from app.timing import generate

    d = Draft(
        pages=[Page(file="a" * 32 + ".jpg", name="p1", width=900, height=600)],
        script="[SCENE 01]\n[PANEL 02]\nHello.\n[SCENE 02]\n[PANEL 01]\nअब चलो।",
        voice=Track(name="take", file="b" * 32 + ".m4a", length=6),
        panels=[Panel(page="a" * 32 + ".jpg") for i in range(2)],
    )
    generate(d)
    assert d.clips[0].panel == d.panels[1].id and d.captions[0].end == 2
    assert sum(c.seconds for c in d.clips) == 6


def test_render(tmp_path, monkeypatch):
    import math
    import struct
    import wave

    from app.audio import import_sound
    from app.render import render
    from app.timing import generate

    comic().save(tmp_path / "art.pdf")
    d = Draft(script="The moon rises. A stranger arrives.", size=480)
    extract(tmp_path / "art.pdf", "art.pdf", "", d, tmp_path, lambda *a: None)
    with wave.open(str(tmp_path / "input.wav"), "wb") as f:
        f.setparams((1, 2, 16000, 0, "NONE", ""))
        f.writeframes(
            b"".join(
                struct.pack("<h", int(5000 * math.sin(i * 0.1))) for i in range(48000)
            )
        )
    for role in ["voice", "music", "sound"]:
        import_sound(tmp_path / "input.wav", "take.wav", d, tmp_path, role)
    generate(d)
    assert len(d.captions) == 2
    assert render(d, tmp_path, tmp_path, tmp_path, lambda *a: None)[
        "seconds"
    ] == pytest.approx(3, abs=0.1)
    monkeypatch.setattr("app.render.encoders", lambda: ["h264_unavailable", "libx264"])
    d.ratio = "9:16"
    result = render(d, tmp_path, tmp_path, tmp_path, lambda *a: None)
    assert result["encoder"] == "libx264" and result["height"] > result["width"]


def test_dialogue_and_voice(tmp_path, monkeypatch):
    from app.store import Caption, Page, Panel, Track
    from app.timing import generate

    name = "c" * 32 + ".jpg"
    d = Draft(
        pages=[Page(file=name, name="a", width=900, height=600)],
        panels=[Panel(page=name) for _ in range(2)],
        script="Launch the rocket! Open the gates.",
        voice=Track(file="d" * 32 + ".m4a", name="take", length=7, trim=0.5, start=1),
        transcript=[
            Caption(
                start=0.5,
                end=7,
                text="launch the rocket open the gates",
                wordStarts=[0.5, 0.9, 1.4, 4.6, 4.9, 5.4],
            )
        ],
    )
    monkeypatch.setattr(
        "app.timing.inspect_panels",
        lambda *args: [("OPEN THE GATES", ""), ("LAUNCH THE ROCKET", "")],
    )
    generate(d, tmp_path, lambda *args: None)
    assert [c.panel for c in d.clips] == [d.panels[1].id, d.panels[0].id]
    assert d.clips[0].seconds == pytest.approx(5.1)
    assert d.captions[1].start == pytest.approx(5.1)
    assert sum(c.seconds for c in d.clips) == pytest.approx(7.5)
    d.script = "[PANEL 1] Launch the rocket! [PANEL 2] Open the gates."
    generate(d, tmp_path, lambda *args: None)
    assert d.clips[0].panel == d.panels[0].id
    assert d.clips[1].match == "Script marker"


def test_ambiguous_dialogue():
    from app.matching import match_lines

    assert not match_lines(
        [(0, "Open the gates!")], [("Open the gates", ""), ("Open the gates", "")]
    )
    assert not match_lines([(0, "Open the gates!")], [("A flower", "")])


def test_transitions(tmp_path):
    import subprocess
    from app.audio import FF, probe
    from app.render import render, TRANSITIONS
    from app.store import Clip, Page, Panel

    name = "a" * 32 + ".jpg"
    im = Image.new("RGB", (960, 480), "red")
    im.paste("blue", (480, 0, 960, 480))
    im.save(tmp_path / name)
    panels = [Panel(page=name, box=(x, 0, 0.5, 1)) for x in (0, 0.5)]
    styles = ["Crossfade", *TRANSITIONS, "Fade", "Flash", "Cut"]
    clips = [
        Clip(
            panel=panels[i % 2].id,
            seconds=0.6,
            transition=style,
            transitionSeconds=0.4,
            motion=["Still", "Shake", "Up", "Down"][i % 4],
        )
        for i, style in enumerate(styles)
    ]
    d = Draft(
        size=480,
        fps=30,
        ratio="1:1",
        pages=[Page(file=name, width=960, height=480, name="colors")],
        panels=panels,
        clips=clips,
    )
    render(d, tmp_path, tmp_path, tmp_path, lambda *args: None)
    video = tmp_path / "video.mp4"
    stream = next(x for x in probe(video)["streams"] if x["codec_type"] == "video")
    assert int(stream["nb_frames"]) == len(styles) * 18
    pixels = subprocess.check_output(
        [
            FF,
            "-v",
            "error",
            "-i",
            str(video),
            "-vf",
            "scale=1:1:flags=area",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    red, _, blue = pixels[24 * 3 : 25 * 3]
    assert 65 < red < 190 and 65 < blue < 190


def test_panel_sound_and_looks(tmp_path):
    import wave, math, struct
    import numpy as np
    from app.audio import import_sound
    from app.render import render
    from app.timing import generate
    from app.sound_design import styled_voice, cues

    d = Draft(
        size=480,
        pace=0.9,
        script="[PANEL 1] The valley sleeps. [PANEL 2] Fire rises. [PANEL 1] I remember.",
    )
    comic().save(tmp_path / "art.pdf")
    tick = lambda *args: None
    extract(tmp_path / "art.pdf", "test.pdf", "", d, tmp_path, tick)
    with wave.open(str(tmp_path / "take.wav"), "wb") as w:
        w.setparams((1, 2, 16000, 0, "NONE", ""))
        w.writeframes(
            b"".join(
                struct.pack("<h", round(6500 * math.sin(2 * math.pi * 220 * i / 16000)))
                for i in range(43200)
            )
        )
    import_sound(tmp_path / "take.wav", "take.wav", d, tmp_path, "voice")
    generate(d)
    for c, tone, effect, cue in zip(
        d.clips,
        ["Deep", "Powerful", "Warm"],
        ["Drifting fog", "Glow", "Sepia"],
        ["Heartbeat", "Bass impact", "Chime"],
    ):
        c.tone = tone
        c.effect = effect
        c.cue = cue
    assert d.captions[-1].end == pytest.approx(3, abs=0.04)
    samples = np.fromfile(styled_voice(d, tmp_path, tmp_path, tick), dtype="<i2")
    assert len(samples) == round(d.captions[-1].end * 48000)
    assert np.argmax(abs(np.fft.rfft(samples[:48000]))) == pytest.approx(191, abs=3)
    with wave.open(str(cues(d, tmp_path, tick)), "rb") as f:
        assert np.max(np.abs(np.frombuffer(f.readframes(8000), dtype="<i2"))) > 500
    assert render(d, tmp_path, tmp_path, tmp_path, tick, preview=True)[
        "seconds"
    ] == pytest.approx(3, abs=0.04)


def test_storyboard_script():
    from app.store import Page, Panel
    from app.timing import generate

    f = "a" * 32 + ".jpg"
    d = Draft(
        pages=[Page(file=f, name="test", width=300, height=500)],
        panels=[Panel(page=f) for i in range(3)],
        script="""Style: Dark
**Panel 1 — The return**
00:00–00:05
**Voiceover:** “The valley fell silent.”
Editing: Slow zoom, drifting fog, heartbeat sound.

Panel 3 — The tower
Voiceover: "It glowed."
Editing: Eye glow, shake and bass impact.

Panel 2 — The past
Voiceover: "Years earlier."
Editing: Sepia, slow pan. No sound.
Tone: Distant""",
    )
    generate(d)
    assert [c.tone for c in d.clips] == ["Deep", "Powerful", "Distant"]
    assert [c.cue for c in d.clips] == ["Heartbeat", "Bass impact", "None"]
    assert d.clips[1].panel == d.panels[2].id
    assert d.clips[2].effect == "Sepia"
    assert [c.text for c in d.captions] == [
        "The valley fell silent.",
        "It glowed.",
        "Years earlier.",
    ]


def test_panel_directions():
    from app.store import Page, Panel, PanelDirection, Track
    from app.timing import generate

    d = Draft(
        pages=[Page(file="a" * 32 + ".jpg", name="p1", width=900, height=600)],
        panels=[Panel(page="a" * 32 + ".jpg") for _ in range(2)],
        voice=Track(name="take", file="b" * 32 + ".m4a", length=4),
    )
    plan = [
        PanelDirection(
            number=2,
            voice="The moon rises.",
            subtitle="Night",
            start=0,
            end=1.5,
            options={"cue": "Heartbeat"},
        ),
        PanelDirection(
            number=1,
            voice="A light.",
            subtitle="Dawn",
            start=1.5,
            end=4,
            options={"effect": "Sepia"},
        ),
    ]
    generate(d, plan=plan)
    assert [c.panel for c in d.clips] == [d.panels[1].id, d.panels[0].id]
    assert d.clips[0].cue == "Heartbeat" and d.clips[1].effect == "Sepia"
    assert [(c.start, c.end, c.text) for c in d.captions] == [
        (0, 1.5, "Night"),
        (1.5, 4, "Dawn"),
    ]
    assert d.clips[0].seconds == 1.5 and d.clips[1].voiceText == "A light."
    with pytest.raises(ValueError, match="consecutive"):
        generate(d, plan=plan[::-1])
    generate(d, plan=[r.model_copy(update={"start": None, "end": None}) for r in plan])
    assert d.captions[1].start == d.clips[0].seconds
    assert d.captions[1].text == "Dawn" and d.captions[1].end == 4
