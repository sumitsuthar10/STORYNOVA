import { useEffect, useRef, useState } from "react";
import {
  Upload,
  ArrowLeft,
  ArrowRight,
  Scissors,
  Trash2,
  Plus,
} from "lucide-react";
import { source, uid, Draft, Track, Panel, Page } from "./api";
import WaveSurfer from "wavesurfer.js";

export function Pick({
  label,
  value,
  options,
  on,
}: {
  label: string;
  value: string | number;
  options: (number | string)[];
  on: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label || "Sort"}
        value={value}
        onChange={(e) => on(e.target.value)}
      >
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
}
export function Drop({
  label,
  accept,
  on,
  multi = false,
}: {
  label: string;
  accept: string;
  on: (f: File[]) => void;
  multi?: boolean;
}) {
  const [over, hover] = useState(false);
  return (
    <label
      tabIndex={0}
      role="button"
      aria-label={label}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.currentTarget.control?.click();
        }
      }}
      className={"drop " + (over ? "chosen" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
      }}
      onDragLeave={() => hover(false)}
      onDrop={(e) => {
        e.preventDefault();
        hover(false);
        if (e.currentTarget.control?.matches(":disabled")) return;
        on(Array.from(e.dataTransfer.files).slice(0, multi ? undefined : 1));
      }}
    >
      <Upload />
      <b>{label}</b>
      <span>Drop here or click to browse</span>
      <small>
        {accept.replaceAll(".", "").replaceAll(",", " · ").toUpperCase()}
      </small>
      <input
        hidden
        type="file"
        accept={accept}
        multiple={multi}
        onChange={(e) => {
          if (e.target.files?.length) on(Array.from(e.target.files));
          e.target.value = "";
        }}
      />
    </label>
  );
}
export const audioTypes = ".wav,.mp3,.m4a,.aac,.flac";
export function Sound({
  id,
  a,
  set,
}: {
  id: string;
  a: Track;
  set: (a: Track) => void;
}) {
  const container = useRef<HTMLDivElement>(null),
    ref = useRef<WaveSurfer | null>(null);
  const [play, toggle] = useState(false);
  useEffect(() => {
    const w = WaveSurfer.create({
      container: container.current!,
      height: 65,
      waveColor: "#9074cc",
      progressColor: "#bb96ff",
      barWidth: 2,
      ...(a.peaks?.length ? { peaks: [a.peaks], duration: a.length } : {}),
      url: source(id, a.file),
    });
    ref.current = w;
    w.on("play", () => toggle(true));
    w.on("pause", () => toggle(false));
    w.on("error", () => toggle(false));
    return () => w.destroy();
  }, [a.file, id]);
  return (
    <article>
      <b>{a.name}</b> · {a.length.toFixed(2)} s<div ref={container} />
      <div className="row">
        <button onClick={() => ref.current?.playPause()}>
          {play ? "Pause" : "Play recording"}
        </button>
        <label>
          Trim start (s)
          <input
            type="number"
            step=".1"
            min={0}
            max={a.length - 0.1}
            value={a.trim}
            onChange={(e) => set({ ...a, trim: +e.target.value })}
          />
        </label>
        <label>
          Volume
          <input
            type="range"
            min={0}
            max={2}
            step=".01"
            value={a.volume}
            onChange={(e) => set({ ...a, volume: +e.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={a.mute}
            onChange={(e) => set({ ...a, mute: e.target.checked })}
          />{" "}
          Mute
        </label>
      </div>
    </article>
  );
}
export function Crop({ id, panel }: { id: string; panel: Panel }) {
  const [x, y, w, h] = panel.box;
  return (
    <div
      className="crop"
      style={{
        backgroundImage: 'url("' + source(id, panel.page, true) + '")',
        backgroundSize: 100 / w + "% " + 100 / h + "%",
        backgroundPosition:
          (w === 1 ? 0 : (x / (1 - w)) * 100) +
          "% " +
          (h === 1 ? 0 : (y / (1 - h)) * 100) +
          "%",
      }}
    />
  );
}
export function Panels({
  d,
  id,
  change,
}: {
  d: Draft;
  id: string;
  change: (patch: Partial<Draft>) => void;
}) {
  const [sel, select] = useState(0),
    [page, choose] = useState(""),
    [draw, setDraw] = useState(false);
  const current = d.panels[sel],
    p = d.pages.find((x) => x.file === (page || current?.page)) || d.pages[0];
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<number[] | null>(null);
  function show(i: number) {
    select(i);
    choose("");
    setDraw(false);
  }
  function update(panels: Panel[], i: number) {
    const clips = d.clips.filter((c) => panels.some((x) => x.id === c.panel));
    if (
      clips.length < d.clips.length &&
      !confirm("This removes the corresponding timeline shots. Continue?")
    )
      return;
    change({ panels, clips });
    show(Math.min(i, panels.length - 1));
  }
  function move(from: number, to: number) {
    if (!d.panels[from] || !d.panels[to]) return;
    const ps = [...d.panels];
    ps.splice(to, 0, ...ps.splice(from, 1));
    update(ps, to);
  }
  useEffect(() => {
    if (!p || !canvas.current) return;
    const el = canvas.current,
      ctx = el.getContext("2d")!,
      im = new Image();
    im.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(p.width, p.height));
      el.width = p.width * scale;
      el.height = p.height * scale;
      ctx.drawImage(im, 0, 0, el.width, el.height);
      d.panels.forEach((a, i) => {
        if (a.page !== p.file) return;
        const [x, y, w, h] = a.box.map(
          (n, k) => n * (k % 2 ? el.height : el.width),
        );
        ctx.lineWidth = Math.max(2, el.width * 0.005);
        ctx.strokeStyle = i === sel ? "#b491ff" : "#37dfce";
        ctx.strokeRect(x, y, w, h);
        ctx.fillStyle = ctx.strokeStyle;
        let n = Math.max(18, el.width / 22);
        ctx.fillRect(x, y, n, n);
        ctx.fillStyle = "#10101a";
        ctx.font = "bold " + n * 0.6 + "px sans-serif";
        ctx.fillText(String(i + 1), x + 3, y + n * 0.72);
      });
    };
    im.src = source(id, p.file);
    return () => {
      im.onload = null;
    };
  }, [d.panels, p, sel, id]);
  if (!p) return null;
  function point(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height].map(
      (n) => Math.max(0, Math.min(1, n)),
    );
  }
  const adjacent = d.panels[sel + 1];
  function split(vertical: boolean) {
    const [x, y, w, h] = current.box;
    const first: Panel = {
      ...current,
      box: vertical ? [x, y, w / 2, h] : [x, y, w, h / 2],
    };
    const second: Panel = {
      ...current,
      id: uid(),
      box: vertical ? [x + w / 2, y, w / 2, h] : [x, y + h / 2, w, h / 2],
    };
    update(
      d.panels.flatMap((a) => (a === current ? [first, second] : [a])),
      sel,
    );
  }
  return (
    <div>
      <div className="row">
        <h3>{d.panels.length} panels</h3>
        <select
          aria-label="Source page"
          value={p.file}
          onChange={(e) => {
            choose(e.target.value);
            select(d.panels.findIndex((a) => a.page === e.target.value));
          }}
        >
          {d.pages.map((a, i) => (
            <option key={a.file} value={a.file}>
              {i + 1}. {a.name}
            </option>
          ))}
        </select>
      </div>
      <div className="panelGrid">
        <canvas
          aria-label="Draw panel boundaries"
          ref={canvas}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = point(e);
          }}
          onPointerUp={(e) => {
            if (!drag.current) return;
            const [x, y] = drag.current,
              [u, v] = point(e);
            drag.current = null;
            if (Math.abs(u - x) < 0.01 || Math.abs(v - y) < 0.01) {
              const i = d.panels.findIndex((a) => {
                const [l, t, w, h] = a.box;
                return (
                  a.page === p.file &&
                  x >= l &&
                  x <= l + w &&
                  y >= t &&
                  y <= t + h
                );
              });
              if (i >= 0) show(i);
              return;
            }
            const panel: Panel = {
              id: draw || !current ? uid() : current.id,
              page: p.file,
              box: [
                Math.min(x, u),
                Math.min(y, v),
                Math.abs(u - x),
                Math.abs(v - y),
              ],
            };
            if (draw || !current) update([...d.panels, panel], d.panels.length);
            else
              update(
                d.panels.map((a) => (a === current ? panel : a)),
                sel,
              );
          }}
        />
        <div>
          <p>
            {draw
              ? "Drag a new box on the page."
              : "Click a panel to select it. Drag a rectangle to replace its crop."}
          </p>
          <div className="row">
            <button
              className={draw ? "chosen" : ""}
              onClick={() => setDraw(!draw)}
            >
              <Plus /> Draw new
            </button>
            <button
              onClick={() => {
                const ps = d.panels.filter((a) => a.page !== p.file);
                ps.splice(Math.max(0, sel), 0, {
                  id: uid(),
                  page: p.file,
                  box: [0, 0, 1, 1],
                });
                update(ps, Math.max(0, sel));
              }}
            >
              Restore page
            </button>
          </div>
          {current && (
            <>
              <h3>Panel {sel + 1}</h3>
              <div className="row">
                <button onClick={() => split(true)}>
                  <Scissors /> Split left/right
                </button>
                <button onClick={() => split(false)}>Split top/bottom</button>
                <button
                  disabled={adjacent?.page !== p.file}
                  onClick={() => {
                    const [a, b, c, e] = current.box,
                      [x, y, w, h] = adjacent.box,
                      l = Math.min(a, x),
                      t = Math.min(b, y);
                    const merged: Panel = {
                      ...current,
                      box: [
                        l,
                        t,
                        Math.max(a + c, x + w) - l,
                        Math.max(b + e, y + h) - t,
                      ],
                    };
                    update(
                      d.panels
                        .filter((q) => q !== adjacent)
                        .map((q) => (q === current ? merged : q)),
                      sel,
                    );
                  }}
                >
                  Merge next
                </button>
                <button
                  aria-label="Delete panel"
                  onClick={() =>
                    update(
                      d.panels.filter((q) => q !== current),
                      Math.max(0, sel - 1),
                    )
                  }
                >
                  <Trash2 />
                </button>
              </div>
              <div className="row">
                <button disabled={!sel} onClick={() => move(sel, sel - 1)}>
                  <ArrowLeft /> Earlier
                </button>
                <button disabled={!adjacent} onClick={() => move(sel, sel + 1)}>
                  Later <ArrowRight />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="rail">
        {d.panels.map((a, i) => (
          <button
            key={a.id}
            className={i === sel ? "chosen" : ""}
            draggable
            onClick={() => show(i)}
            onDragStart={(e) => e.dataTransfer.setData("text/plain", String(i))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              move(+e.dataTransfer.getData("text/plain"), i);
            }}
          >
            <Crop id={id} panel={a} />
            {i + 1}
          </button>
        ))}
      </div>
    </div>
  );
}
