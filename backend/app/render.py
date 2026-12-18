import math
import random

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageOps

from .audio import FF, encoders, probe, run
from .store import space
from .sound_design import cues, styled_voice


TRANSITIONS = {
    "Crossfade": "fade",
    "Slide left": "smoothleft",
    "Slide right": "smoothright",
    "Slide up": "smoothup",
    "Slide down": "smoothdown",
    "Wipe left": "wipeleft",
    "Wipe right": "wiperight",
    "Diagonal wipe": "diagtl",
    "Circle reveal": "circleopen",
    "Split open": "vertopen",
    "Zoom in": "zoomin",
    "Pixelate": "pixelize",
    "Dissolve": "dissolve",
    "Horizontal blur": "hblur",
    "Page slices": "hlslice",
}


def stamp(t, fmt):
    units = 100 if fmt == "ass" else 1000
    s, x = divmod(round(t * units), units)
    if fmt == "ass":
        return f"{s // 3600}:{s // 60 % 60:02}:{s % 60:02}.{x:02}"
    return (
        f"{s // 3600:02}:{s // 60 % 60:02}:{s % 60:02}"
        + ("," if fmt == "srt" else ".")
        + f"{x:03}"
    )


def safe(s):
    return (
        s.replace("\\", "／")
        .replace("{", "(")
        .replace("}", ")")
        .replace("\r", "")
        .replace("\n", r"\N")
    )


def subtitles(d, fmt="ass", offset=0, end=999999, clip=None, w=640, h=360):
    if fmt != "ass":
        return ("WEBVTT\n\n" if fmt == "vtt" else "") + "\n\n".join(
            f"{i + 1}\n{stamp(t.start, fmt)} --> {stamp(t.end, fmt)}\n{t.text}"
            for i, t in enumerate(d.captions)
        )
    W = round(360 * w / h)
    rgb = d.color
    color = "&H00" + rgb[5:7] + rgb[3:5] + rgb[1:3]
    align = {"Bottom": 2, "Top": 8, "Center": 5}[d.position]
    text = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: 360
ScaledBorderAndShadow: yes
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{d.font},{d.fontSize},{color},&H00FFFFFF,&H30101010,&H70101010,-1,0,0,0,100,100,0,0,{3 if d.boxed else 1},1.5,0.6,{align},12,12,30,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""

    def event(a, b, body, layer=1):
        return f"Dialogue: {layer},{stamp(a, 'ass')},{stamp(b, 'ass')},Default,,0,0,0,,{body}\n"

    if d.burn or not clip:
        for t in d.captions:
            if t.end > offset and t.start < end:
                text += event(
                    max(0, t.start - offset), min(t.end, end) - offset, safe(t.text)
                )
    if clip:
        if clip.overlay:
            text += event(0, end - offset, r"{\an8\fs24}" + safe(clip.overlay), 2)
        if clip.effect == "Drifting fog" and d.intensity:
            rng = random.Random(clip.id)
            for j in range(9):
                x, y = rng.randint(-190, W), rng.randint(145, 335)
                delta = round((90 + j * 9) * d.intensity / 100)
                text += event(
                    0,
                    end - offset,
                    rf"{{\an7\move({x},{y},{x + delta},{y - 24})\bord0\shad0\blur28\alpha&HD8&\p1}}m 0 22 b 35 -8 176 -12 225 24 b 185 45 35 52 0 22",
                    0,
                )
        if clip.effect in ["Snow", "Rain", "Dust"] and d.intensity:
            rng = random.Random(clip.id)
            for _ in range(d.intensity):
                x, y = rng.randint(0, W), rng.randint(-150, 350)
                dy = {"Rain": 430, "Snow": 190, "Dust": -65}[clip.effect]
                text += event(
                    0,
                    end - offset,
                    rf"{{\an7\move({x},{y},{x + 20},{y + dy})\bord0\shad0\alpha&H72&\p1}}m 0 0 l 1 0 1 {9 if clip.effect == 'Rain' else 1} 0 1",
                    0,
                )
    return text


def dimensions(d, preview):
    n = 480 if preview else d.size
    return {
        "16:9": (round(n * 8 / 9) * 2, n),
        "9:16": (n, round(n * 8 / 9) * 2),
        "1:1": (n, n),
        "4:5": (n, round(n * 0.625) * 2),
    }[d.ratio]


def frame(panel, c, d, folder, w, h):
    with Image.open(folder / panel.page) as page:
        x, y, b, a = panel.box
        im = page.crop(
            (
                round(page.width * x),
                round(page.height * y),
                round(page.width * (x + b)),
                round(page.height * (y + a)),
            )
        ).convert("RGB")
    if min(im.size) < 1:
        raise ValueError("Panel is too small")
    # Keep the complete illustration readable with a blurred backdrop.
    sw, sh = w, h
    if c.motion in ["Up", "Down"] and im.height / im.width > h / w:
        sh = min(h * 4, int(w * im.height / im.width))
    base = (
        ImageOps.fit(im, (max(1, sw // 8), max(1, sh // 8)))
        .filter(ImageFilter.GaussianBlur(5))
        .resize((sw, sh))
    )
    base = ImageEnhance.Brightness(base).enhance(0.44)
    im = ImageOps.contain(im, (sw, sh))
    base.paste(im, ((sw - im.width) // 2, (sh - im.height) // 2))
    if c.effect == "Speed lines":
        pen = ImageDraw.Draw(base, "RGBA")
        for i in range(d.intensity):
            angle = i * 2.39996
            pen.line(
                [
                    (sw * (0.5 + r * math.cos(angle)), sh * (0.5 + r * math.sin(angle)))
                    for r in [0.34, 0.77]
                ],
                fill=(255, 255, 255, 126),
                width=2,
            )
    if c.effect == "Sepia":
        tinted = ImageOps.colorize(
            ImageOps.grayscale(base), "#26142a", "#ffe7b6", mid="#ad7451"
        )
        base = Image.blend(base, tinted, d.intensity / 100)
    if c.effect == "Glow" and d.intensity:
        radius = max(3, int(min(sw, sh) * 0.12))
        flare = (
            Image.radial_gradient("L")
            .resize((2 * radius, 2 * radius))
            .point(lambda n: int((255 - n) ** 2 / 255 * d.intensity / 100))
        )
        pos = (round(c.focus[0] * sw) - radius, round(c.focus[1] * sh) - radius)
        base.paste("#ff5a12", (*pos, pos[0] + 2 * radius, pos[1] + 2 * radius), flare)
        base.paste(
            "#fff2ae",
            (*pos, pos[0] + 2 * radius, pos[1] + 2 * radius),
            flare.point(lambda n: min(255, max(0, n - 90) * 3)),
        )
    if c.effect == "Fog":
        base = Image.blend(
            base, Image.new("RGB", base.size, "#d0d2ed"), d.intensity * 0.0035
        )
    return base


def filters(c, d, w, h, n, scroll, *, freeze=False, fade_out=True):
    # Hold the previous camera position during a blend, without its subtitles.
    frame_index = str(n - 1) if freeze else "on"
    scroll_index = str(n - 1) if freeze else "n"
    t = f"({frame_index}/{max(1, n - 1)})"
    power = d.intensity / 100
    k = round(0.22 * power, 4)
    z = str(c.zoom)
    x, y = map(str, c.focus)
    if c.motion in ["Zoom in", "Focus"]:
        z += f"+{k}*{t}"
    elif c.motion == "Zoom out":
        z += f"+{k}*(1-{t})"
    elif c.motion != "Still":
        z += f"+{k}"
        if c.motion == "Shake":
            x = f"0.5+{0.18 * power}*sin({frame_index}*1.2)"
            y = f"0.5+{0.18 * power}*cos({frame_index}*.85)"
        if c.motion == "Left":
            x = f"1-{t}"
        if c.motion == "Right":
            x = t
        if c.motion == "Down":
            y = t
        if c.motion == "Up":
            y = f"1-{t}"
    # zoompan's crop keeps the input ratio; crop tall art dynamically before zooming.
    vf = []
    if scroll > h:
        vf = [
            f"crop={w}:{h}:0:'(ih-oh)*{('1-' if c.motion == 'Up' else '')}({scroll_index}/{max(1, n - 1)})'"
        ]
    vf.extend(
        [
            f"zoompan=z='{z}':x='(iw-iw/zoom)*({x})':y='(ih-ih/zoom)*({y})':d={1 if scroll > h else n}:s={w}x{h}:fps={d.fps}",
            f"eq=brightness={c.brightness}:contrast={c.contrast}:saturation={c.saturation}",
        ]
    )
    if c.effect == "Vignette":
        vf.append(f"vignette={power * 0.8}")
    if c.effect == "Bars":
        vf.extend(
            [
                "drawbox=y=0:w=iw:h=ih/12:c=black:t=fill",
                "drawbox=y=ih-ih/12:w=iw:h=ih/12:c=black:t=fill",
            ]
        )
    if not freeze and c.transition in ("Fade", "Flash"):
        span = min(c.transitionSeconds * 0.55, n / d.fps / 3)
        vf.append(
            f"fade=in:d={span}:c={'white' if c.transition == 'Flash' else 'black'}"
        )
        if fade_out:
            vf.append(f"fade=out:st={n / d.fps - span}:d={span}")
    vf.extend(["setsar=1", "format=yuv420p"])
    return ",".join(vf)


def shot_inputs(d, i, w, h, n, height, previous):
    c = d.clips[i]
    following = d.clips[i + 1].transition if i + 1 < len(d.clips) else None
    current = filters(c, d, w, h, n, height, fade_out=following not in TRANSITIONS)
    inputs = ["-loop", "1", "-framerate", d.fps] if height > h else []
    inputs += ["-i", "still.jpg"]
    finish = "subtitles=scene.ass,format=yuv420p"
    if c.transition not in TRANSITIONS:
        return [*inputs, "-vf", current + "," + finish]
    # Blend inside the incoming shot. No overlap is subtracted from the timeline.
    span = min(c.transitionSeconds, (n - 1) / d.fps)
    if span <= 0:
        return [*inputs, "-vf", current + "," + finish]
    if i:
        old_n, old_height = previous
        inputs += ["-i", "previous.jpg"]
        last = filters(d.clips[i - 1], d, w, h, old_n, old_height, freeze=True)
        source = f"[1:v]{last},trim=end_frame=1,tpad=stop_mode=clone:stop_duration={span + 0.1}"
    else:
        source = f"color=black:size={w}x{h}:rate={d.fps}:duration={span + 0.1}"
    graph = (
        f"{source},format=yuv444p[old];[0:v]{current},format=yuv444p[new];"
        f"[old][new]xfade=transition={TRANSITIONS[c.transition]}:duration={span}:offset=0,{finish}"
    )
    return [*inputs, "-filter_complex_threads", 2, "-filter_complex", graph]


def mix(d, folder, duration, narration=None, sounds=None):
    inputs = []
    fx = []
    names = []
    for role, track in [("voice", d.voice), ("music", d.music)] + [
        ("sound", t) for t in d.sounds
    ]:
        if not track or track.mute:
            continue
        if role == "music":
            inputs += ["-stream_loop", "-1"]
        processed = role == "voice" and narration is not None
        if processed:
            inputs += ["-f", "s16le", "-ar", "48000", "-ac", "1"]
        inputs += ["-i", narration if processed else folder / track.file]
        name = f"a{len(names)}"
        chain = f"[{1 + len(names)}:a]atrim=start={0 if processed else track.trim}:duration={duration},asetpts=PTS-STARTPTS"
        if role == "voice" and d.normalize:
            chain += ",loudnorm=I=-16:TP=-1.5:LRA=9"
        chain += f",aresample=48000,volume={track.volume},adelay={round(track.start * 1000)}:all=1,apad,atrim=duration={duration}"
        if role == "music":
            chain += f",afade=in:d=0.4,afade=out:st={max(0, duration - 0.5)}:d=0.5"
        fx.append(chain + f"[{name}]")
        names.append(name)
        if role == "music" and d.duck and len(names) == 2:
            fx.extend(
                [
                    "[a0]asplit=2[voice][side]",
                    "[a1][side]sidechaincompress=threshold=0.035:ratio=6:attack=15:release=300[bg]",
                ]
            )
            names = ["voice", "bg"]
    if sounds:
        inputs += ["-i", sounds]
        fx.append(
            f"[{len(names) + 1}:a]aresample=48000,aformat=channel_layouts=stereo[cues]"
        )
        names.append("cues")
    if not names:
        return [
            "-f",
            "lavfi",
            "-i",
            "anullsrc=r=48000:cl=stereo",
            "-map",
            "0:v",
            "-map",
            "1:a",
        ]
    fx.append(
        "".join(f"[{name}]" for name in names)
        + f"amix=inputs={len(names)}:normalize=0,alimiter=limit=0.95[out]"
    )
    return inputs + ["-filter_complex", ";".join(fx), "-map", "0:v", "-map", "[out]"]


def render(d, folder, out, work, tick, preview=False, codec="h264"):
    if not d.clips:
        raise ValueError("Create the timeline first")
    w, h = dimensions(d, preview)
    duration = sum(c.seconds for c in d.clips)
    space(int(duration * max(1_000_000, w * h * 1.3)))
    choices = [
        e
        for e in encoders()
        if e.startswith(codec) or e == ("libx264" if codec == "h264" else "libx265")
    ]
    if not choices:
        raise ValueError("No compatible encoder found")

    def ff(args, p, msg):
        tick(p, msg)
        run(
            [FF, "-v", "error", "-nostdin", "-y", *map(str, args)],
            cwd=work,
            timeout=5400,
            check=lambda: tick(p, msg),
        )

    panel = {p.id: p for p in d.panels}
    for fmt in ["srt", "vtt", "ass"]:
        (out / ("captions." + fmt)).write_text(
            subtitles(d, fmt, w=w, h=h), encoding="utf8"
        )
    for encoder in choices:
        try:
            elapsed = 0
            frames = 0
            entries = []
            previous = None
            for i, c in enumerate(d.clips):
                space()
                name = f"part{i}.mp4"
                end = elapsed + c.seconds
                n = max(1, round(end * d.fps) - frames)
                frames += n
                im = frame(panel[c.panel], c, d, folder, w, h)
                if i and c.transition in TRANSITIONS:
                    (work / "still.jpg").replace(work / "previous.jpg")
                im.save(work / "still.jpg", quality=96)
                (work / "scene.ass").write_text(
                    subtitles(d, "ass", elapsed, end, c, w, h), "utf8"
                )
                inputs = shot_inputs(d, i, w, h, n, im.height, previous)
                previous = (n, im.height)
                rate = 1500 if preview else max(2500, round(w * h * 0.0035))
                ff(
                    [
                        *inputs,
                        "-frames:v",
                        n,
                        "-c:v",
                        encoder,
                        "-b:v",
                        f"{rate}k",
                        "-threads",
                        3,
                        "-an",
                        name,
                    ],
                    int(elapsed / duration * 89),
                    f"Panel {i + 1} of {len(d.clips)} · {encoder}",
                )
                entries.append("file " + name)
                elapsed = end
            break
        except ValueError:
            if encoder == choices[-1]:
                raise
    narration = styled_voice(d, folder, work, tick)
    sounds = cues(d, work, tick)
    (work / "parts.txt").write_text("\n".join(entries))
    ff(
        [
            "-f",
            "concat",
            "-safe",
            1,
            "-i",
            "parts.txt",
            *mix(d, folder, duration, narration, sounds),
            "-t",
            duration,
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            out / "video.mp4",
        ],
        92,
        "Mixing narration and music",
    )
    data = probe(out / "video.mp4")
    video = next(t for t in data["streams"] if t["codec_type"] == "video")
    audio = next(t for t in data["streams"] if t["codec_type"] == "audio")
    if (video["width"], video["height"], video["codec_name"], audio["codec_name"]) != (
        w,
        h,
        codec,
        "aac",
    ) or any(abs(float(t["duration"]) - duration) > 0.2 for t in [video, audio]):
        raise ValueError("Output verification failed")
    return dict(
        encoder=encoder,
        width=w,
        height=h,
        seconds=duration,
        files=[
            "video.mp4",
            "captions.srt",
            "captions.ass",
            "captions.vtt",
        ],
    )
