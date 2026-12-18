import type { Clip, Draft, Panel } from "../api";
type Context = CanvasRenderingContext2D;
export function paint(
  x: Context,
  img: ImageBitmap,
  p: Panel,
  c: Clip,
  d: Draft,
  t: number,
) {
  const { width: w, height: h } = x.canvas,
    [sx, sy, b, a] = p.box;
  const iw = img.width * b,
    ih = img.height * a,
    k = t / c.seconds,
    v = d.intensity / 100;
  const tall = ["Up", "Down"].includes(c.motion) && ih / iw > h / w;
  const scale = tall ? w / iw : Math.min(w / iw, h / ih);
  const zoom =
    c.zoom +
    0.22 *
      v *
      (c.motion === "Still"
        ? 0
        : c.motion === "Zoom out"
          ? 1 - k
          : ["Focus", "Zoom in"].includes(c.motion)
            ? k
            : 1);
  const W = iw * scale * zoom,
    H = ih * scale * zoom;
  let [u, y] = c.focus;
  if (c.motion === "Left") u = 1 - k;
  if (c.motion === "Right") u = k;
  if (c.motion === "Down") y = k;
  if (c.motion === "Up") y = 1 - k;
  if (c.motion === "Shake") {
    u += 0.17 * v * Math.sin(38 * t);
    y += 0.17 * v * Math.cos(23 * t);
  }
  x.save();
  x.fillStyle = "#101017";
  x.fillRect(0, 0, w, h);
  const dx = (w - W) * (W > w ? u : 0.5),
    dy = (h - H) * (H > h ? y : 0.5);
  x.filter =
    "brightness(" +
    (1 + c.brightness) +
    ") contrast(" +
    c.contrast +
    ") saturate(" +
    c.saturation +
    ")" +
    (c.effect === "Sepia" ? " sepia(" + v + ")" : "");
  x.drawImage(img, img.width * sx, img.height * sy, iw, ih, dx, dy, W, H);
  x.filter = "none";
  if (c.effect === "Vignette" || c.effect === "Glow") {
    const glow = c.effect === "Glow",
      cx = glow ? u * w : w / 2,
      cy = glow ? y * h : h / 2;
    const g = x.createRadialGradient(
      cx,
      cy,
      0,
      cx,
      cy,
      glow ? 0.14 * h : 0.6 * Math.max(w, h),
    );
    g.addColorStop(0, glow ? "#fff1a6" : "transparent");
    g.addColorStop(0.38, glow ? "#ff601680" : "transparent");
    g.addColorStop(1, glow ? "transparent" : "black");
    x.globalAlpha = v;
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  }
  if (["Snow", "Rain", "Dust", "Speed lines"].includes(c.effect)) {
    x.fillStyle = "white";
    x.globalAlpha = 0.5;
    for (let j = 0; j < d.intensity; j++) {
      const px = ((j * 0.618) % 1) * w,
        py =
          ((j * 0.377 +
            t *
              (c.effect === "Rain" ? 0.85 : c.effect === "Snow" ? 0.2 : -0.06) +
            22000) %
            1) *
          h;
      if (c.effect === "Speed lines") {
        x.save();
        x.translate(w / 2, h / 2);
        x.rotate(j * 2.4);
        x.fillRect(w * 0.34, 0, w, h * 0.002);
        x.restore();
      } else
        x.fillRect(
          px,
          py,
          h * 0.003,
          c.effect === "Rain" ? h * 0.04 : h * 0.004,
        );
    }
  }
  if (c.effect.includes("fog") || c.effect === "Fog") {
    x.globalAlpha = v * 0.42;
    for (let i = 0; i < 6; i++) {
      const cx = ((i * 0.37 + k * 0.25) % 1) * w,
        cy = (0.4 + 0.1 * i) * h;
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, w * 0.38);
      g.addColorStop(0, "#dccfff");
      g.addColorStop(1, "transparent");
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
    }
  }
  if (c.effect === "Bars") {
    x.fillStyle = "black";
    x.fillRect(0, 0, w, h / 12);
    x.fillRect(0, (h * 11) / 12, w, h / 12);
  }
  x.restore();
}
export function transition(
  x: Context,
  prev: HTMLCanvasElement,
  art: HTMLCanvasElement,
  c: Clip,
  t: number,
) {
  const { width: w, height: h } = art,
    z = Math.min(1, t / Math.min(c.seconds * 0.8, c.transitionSeconds ?? 0.4)),
    type = c.transition;
  if (z >= 1 || type === "Cut") {
    x.drawImage(art, 0, 0);
    return;
  }
  x.save();
  if (["Fade", "Flash"].includes(type)) {
    x.fillStyle = type === "Flash" ? "white" : "black";
    x.fillRect(0, 0, w, h);
  } else x.drawImage(prev, 0, 0);
  if (type.startsWith("Slide")) {
    const dx = type.endsWith("left") ? w : type.endsWith("right") ? -w : 0;
    const dy = type.endsWith("up") ? h : type.endsWith("down") ? -h : 0;
    x.drawImage(prev, -dx * z, -dy * z);
    x.translate(dx * (1 - z), dy * (1 - z));
  } else if (type === "Zoom in") {
    x.globalAlpha = z;
    x.translate((w * (1 - z)) / 2, (h * (1 - z)) / 2);
    x.scale(z, z);
  } else if (type === "Horizontal blur") {
    x.filter = "blur(" + (1 - z) * 14 + "px)";
    x.globalAlpha = z;
  } else if (type === "Pixelate") {
    const tmp = document.createElement("canvas");
    tmp.width = Math.max(1, Math.round(w / (1 + 30 * (1 - z))));
    tmp.height = Math.max(1, Math.round(h / (1 + 30 * (1 - z))));
    tmp.getContext("2d")!.drawImage(art, 0, 0, tmp.width, tmp.height);
    x.imageSmoothingEnabled = false;
    x.globalAlpha = z;
    x.drawImage(tmp, 0, 0, w, h);
    x.restore();
    return;
  } else if (
    [
      "Wipe left",
      "Wipe right",
      "Diagonal wipe",
      "Circle reveal",
      "Split open",
      "Page slices",
      "Dissolve",
    ].includes(type)
  ) {
    x.beginPath();
    if (type === "Circle reveal")
      x.arc(w / 2, h / 2, (z * Math.hypot(w, h)) / 2, 0, Math.PI * 2);
    else if (type === "Diagonal wipe") {
      x.moveTo(0, 0);
      x.lineTo(2 * w * z, 0);
      x.lineTo(0, 2 * h * z);
    } else if (type === "Split open") x.rect(((1 - z) * w) / 2, 0, w * z, h);
    else if (type === "Page slices") {
      for (let i = 0; i < 10; i++)
        x.rect(i % 2 ? 0 : w * (1 - z), (i * h) / 10, w * z, h / 10 + 1);
    } else if (type === "Dissolve") {
      for (let i = 0; i < 1600; i++)
        if ((i * 613) % 1600 < z * 1600)
          x.rect(
            ((i % 40) * w) / 40,
            (Math.floor(i / 40) * h) / 40,
            w / 40 + 1,
            h / 40 + 1,
          );
    } else x.rect(type === "Wipe left" ? w * (1 - z) : 0, 0, w * z, h);
    x.clip();
  } else x.globalAlpha = z;
  x.drawImage(art, 0, 0);
  x.restore();
}
export function caption(x: Context, c: Clip, d: Draft, t: number) {
  const { width: w, height: h } = x.canvas;
  const font = Math.min((h * d.fontSize) / 360, w * 0.065);
  x.save();
  x.textAlign = "center";
  x.textBaseline = "middle";
  x.font = "bold " + font + "px " + JSON.stringify(d.font) + ", sans-serif";
  const text = (s: string, y: number, active = -1) => {
    let offset = 0;
    const lines = [""];
    for (const word of s.split(/\s+/)) {
      const last = lines.at(-1)!;
      if (last && x.measureText(last + " " + word).width > w * 0.87)
        lines.push(word);
      else lines[lines.length - 1] = (last + " " + word).trim();
    }
    const top = Math.max(
      font,
      Math.min(
        h - lines.length * font * 1.2,
        h * y - (lines.length - 1) * font * 0.6,
      ),
    );
    lines.forEach((line, i) => {
      const py = top + font * i * 1.2;
      if (d.boxed) {
        const a = Math.min(w * 0.92, x.measureText(line).width + font);
        x.fillStyle = "#000b";
        x.fillRect((w - a) / 2, py - font * 0.6, a, font * 1.2);
      }
      x.strokeStyle = "black";
      x.lineWidth = font * 0.09;
      x.strokeText(line, w / 2, py, w * 0.9);
      x.fillStyle = d.color;
      x.fillText(line, w / 2, py, w * 0.9);
      const words = line.split(" "),
        j = active - offset;
      if (j >= 0 && j < words.length) {
        const before = j ? words.slice(0, j).join(" ") + " " : "";
        x.fillStyle = "#ffda55";
        x.fillText(
          words[j],
          w / 2 -
            x.measureText(line).width / 2 +
            x.measureText(before).width +
            x.measureText(words[j]).width / 2,
          py,
        );
      }
      offset += words.length;
    });
  };
  if (c.overlay) text(c.overlay, 0.08);
  const line = d.burn && d.captions.find((a) => a.start <= t && a.end > t);
  if (line)
    text(
      line.text,
      d.position === "Bottom" ? 0.88 : d.position === "Top" ? 0.12 : 0.5,
      d.karaoke && line.words?.map((w) => w.text).join(" ") === line.text
        ? line.words?.findIndex((w) => w.start <= t && t < w.end)
        : -1,
    );
  x.restore();
}
