"""Optional integration test with a local English recording and two original text panels."""

import os
from pathlib import Path

import pytest
from app.audio import import_sound, speech_model, transcribe
from app.store import Draft, Page, Panel
from app.timing import generate
from PIL import Image, ImageDraw, ImageFont


@pytest.mark.skipif(
    not os.environ.get("SYNC_TEST_WAV"),
    reason="Set SYNC_TEST_WAV to the local Whisper tiny 0.wav test recording",
)
def test_recorded_sync(tmp_path, monkeypatch):
    monkeypatch.delenv("MANGA_WHISPER")
    assert speech_model()
    name = "c" * 32 + ".jpg"
    page = Image.new("RGB", (1100, 800), "white")
    draw = ImageDraw.Draw(page)
    font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 60)
    for y, text in [(100, "The squalid quarter"), (500, "After early nightfall")]:
        draw.ellipse((5, y - 90, 1090, y + 250), outline="black", width=4)
        draw.text((210, y), text, font=font, fill="black")
    page.save(tmp_path / name)
    d = Draft(
        language="English",
        pages=[Page(file=name, name="test", width=1100, height=800)],
        panels=[Panel(page=name, box=(0, y, 1, 0.5)) for y in (0, 0.5)],
        script="After early nightfall the yellow lamps would light up here and there. The squalid quarter of the brothels.",
    )
    import_sound(Path(os.environ["SYNC_TEST_WAV"]), "voice.wav", d, tmp_path, "voice")
    transcribe(d, tmp_path, tmp_path)
    generate(d, tmp_path, lambda *args: None)
    print(d.timing, [(c.match, c.seconds) for c in d.clips])
    assert [c.panel for c in d.clips] == [d.panels[1].id, d.panels[0].id]
    assert 3.4 < d.clips[0].seconds < 4.6
    assert d.clips[0].seconds == d.captions[1].start
    assert sum(c.seconds for c in d.clips) == pytest.approx(d.voice.length)
