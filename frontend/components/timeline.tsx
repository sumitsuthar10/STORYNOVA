import { SceneControls } from "./scenes";
import { useRef, useState, useEffect } from "react";
import {
  Scissors,
  Copy,
  Trash2,
  Plus,
  Minus,
  Play,
  Pause,
  Lock,
  Unlock,
  ArrowRight,
} from "lucide-react";
import {
  deviceMode,
  Draft,
  Clip,
  useEditor,
  source,
  uid,
  time,
  total,
} from "./api";
import { Pick, Crop, Sound } from "./widgets";

export function Timeline({
  id,
  d,
  edit,
  player,
  go,
}: {
  id: string;
  d: Draft;
  edit: (p: Partial<Draft>) => void;
  player: React.ReactElement | null;
  go: (n: number) => void;
}) {
  const { index, select, zoom: density, scale } = useEditor();
  const i = Math.min(index, d.clips.length - 1),
    c = d.clips[i],
    panel = d.panels.find((p) => p.id === c.panel)!;
  const [pos, seek] = useState(() =>
      d.clips.slice(0, i).reduce((t, c) => t + c.seconds, 0),
    ),
    [locked, lock] = useState(false),
    [snap, toggle] = useState(true),
    [showVideo, video] = useState(!!player);
  const scroll = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setAvailable(entry.contentRect.width),
    );
    observer.observe(scroll.current!);
    return () => observer.disconnect();
  }, []);
  const zoom = Math.max(density, (available - 2) / total(d));
  const length = total(d),
    start = d.clips.slice(0, i).reduce((a, b) => a + b.seconds, 0);
  const vid = useRef<HTMLVideoElement | null>(null),
    wrap = useRef<HTMLDivElement>(null);
  const ends: number[] = [];
  for (const clip of d.clips) ends.push((ends.at(-1) || 0) + clip.seconds);
  useEffect(() => {
    if (pos < start || pos >= ends[i]) seek(start);
  }, [i, start, c.seconds]);
  function focus(n: number) {
    const t = Math.max(0, Math.min(n, length));
    seek(t);
    const k = ends.findIndex((e) => e > t);
    select(k < 0 ? ends.length - 1 : k);
  }
  function jump(n: number) {
    focus(n);
    if (vid.current) vid.current.currentTime = n;
  }
  useEffect(() => {
    video(!!player);
  }, [player?.key]);
  useEffect(() => {
    const v = wrap.current?.querySelector("video") || null;
    vid.current = v;
    if (!v) return;
    const update = () => focus(v.currentTime);
    v.addEventListener("timeupdate", update);
    return () => v.removeEventListener("timeupdate", update);
  }, [showVideo, player, d.clips]);
  function patch(changes: Partial<Clip>) {
    if (!locked) {
      edit({ clips: d.clips.map((x) => (x === c ? { ...x, ...changes } : x)) });
      video(false);
    }
  }
  function split() {
    const first =
      pos - start >= 0.1 && ends[i] - pos >= 0.1 ? pos - start : c.seconds / 2;
    edit({
      clips: d.clips.flatMap((x) =>
        x === c
          ? [
              {
                ...c,
                seconds: first,
                sourceEnd:
                  c.sourceStart == null
                    ? undefined
                    : c.sourceStart + first * (d.pace ?? 1),
              },
              {
                ...c,
                id: uid(),
                sourceStart:
                  c.sourceStart == null
                    ? undefined
                    : c.sourceStart + first * (d.pace ?? 1),
                seconds: c.seconds - first,
              },
            ]
          : [x],
      ),
    });
  }
  function drop(e: React.DragEvent, k: number) {
    e.preventDefault();
    if (locked) return;
    const key = e.dataTransfer.getData("text/plain");
    const from = d.clips.findIndex((a) => a.id === key);
    const clips = [...d.clips];
    if (from >= 0) clips.splice(k, 0, ...clips.splice(from, 1));
    else if (d.panels.some((p) => p.id === key))
      clips[k] = { ...clips[k], panel: key, match: "Manual selection" };
    else return;
    edit({ clips });
    select(k);
    video(false);
  }
  const pixels = length * zoom;
  return (
    <>
      <div className="editgrid">
        <article className="library">
          <h3>Panels · {d.panels.length}</h3>
          <p>Drag onto a shot to replace its art.</p>
          <div>
            {d.panels.map((p, k) => (
              <button
                key={p.id}
                disabled={locked}
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/plain", p.id)}
                onClick={() =>
                  patch({ panel: p.id, match: "Manual selection" })
                }
                className={p.id === c.panel ? "chosen" : ""}
              >
                <Crop id={id} panel={p} />
                {k + 1}
              </button>
            ))}
          </div>
          <button onClick={() => go(0)}>
            Edit panels <ArrowRight />
          </button>
        </article>
        <article className="monitor">
          <div className="row">
            <b>
              {showVideo && player
                ? "Last render"
                : "Shot " + (i + 1) + " · framing"}
            </b>
            {player && (
              <button onClick={() => video(!showVideo)}>
                {showVideo ? "Edit framing" : "Play last render"}
              </button>
            )}
          </div>
          <div ref={wrap}>
            {player && showVideo ? (
              player
            ) : (
              <>
                <div
                  className="screen"
                  style={
                    {
                      aspectRatio: d.ratio.replace(":", "/"),
                      "--canvasRatio": d.ratio.replace(":", "/"),
                    } as React.CSSProperties
                  }
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    patch({
                      focus: [
                        (e.clientX - r.x) / r.width,
                        (e.clientY - r.y) / r.height,
                      ],
                    });
                  }}
                >
                  <div
                    className="stageImage"
                    style={{
                      aspectRatio:
                        (d.pages.find((p) => p.file === panel.page)!.width *
                          panel.box[2]) /
                        (d.pages.find((p) => p.file === panel.page)!.height *
                          panel.box[3]),
                      transform: "scale(" + c.zoom + ")",
                      transformOrigin: c.focus
                        .map((v) => v * 100 + "%")
                        .join(" "),
                      filter:
                        "brightness(" +
                        (1 + c.brightness) +
                        ") contrast(" +
                        c.contrast +
                        ") saturate(" +
                        c.saturation +
                        ")",
                    }}
                  >
                    <img
                      alt="Panel crop"
                      src={source(id, panel.page)}
                      style={{
                        width: 100 / panel.box[2] + "%",
                        left: (-100 * panel.box[0]) / panel.box[2] + "%",
                        top: (-100 * panel.box[1]) / panel.box[3] + "%",
                      }}
                    />
                  </div>
                  {c.overlay && <strong>{c.overlay}</strong>}
                  {d.burn && (
                    <span style={{ color: d.color }}>
                      {
                        d.captions.find((a) => a.start <= pos && a.end > pos)
                          ?.text
                      }
                    </span>
                  )}
                </div>
                <p>
                  Click to set a zoom focus. Use Preview for motion, audio and
                  final framing.
                </p>
              </>
            )}
          </div>
          <div className="row">
            {showVideo && player && (
              <button
                title="Play or pause"
                onClick={() => {
                  const v = vid.current;
                  if (v) {
                    if (v.paused) v.play();
                    else v.pause();
                  }
                }}
              >
                <Play />
                <Pause />
              </button>
            )}
            <span>
              {time(pos)} / {time(length)}
            </span>
            <input
              aria-label="Timeline position"
              type="range"
              min={0}
              max={length}
              step=".01"
              value={Math.min(pos, length)}
              onChange={(e) => jump(+e.target.value)}
            />
          </div>
        </article>
        <article className="props">
          <h3>
            Shot {i + 1} · Panel {d.panels.indexOf(panel) + 1}
          </h3>
          {c.cue && c.cue !== "None" && (c.cueReview || c.cueEstimated) && (
            <small>
              {c.cueReview
                ? c.cue + " plays at the start of this shot."
                : c.cue + " timing is estimated from the narration."}
            </small>
          )}
          {c.confidence != null && (
            <small className={c.confidence < 0.75 ? "warn" : ""}>
              {Math.round(c.confidence * 100)}% words matched
              {c.confidence < 0.75 ? " · Check narration" : ""}
            </small>
          )}
          {c.match && (
            <p
              className={
                /Estimated|Possible|Visual/.test(c.match) ? "warn" : ""
              }
            >
              {c.match}
            </p>
          )}
          <small>
            {start.toFixed(2)}–{ends[i].toFixed(2)} s ·{" "}
            {d.captions
              .filter((x) => x.start < ends[i] - 0.001 && x.end > start + 0.001)
              .map((x) => x.text)
              .join(" ")
              .slice(0, 180)}
          </small>
          <Pick
            label="Canvas"
            value={d.ratio}
            options={["16:9", "9:16", "1:1", "4:5"]}
            on={(ratio) => edit({ ratio })}
          />
          <fieldset disabled={locked}>
            <SceneControls c={c} change={patch} voice={!!d.voice} />
            {c.effect === "Glow" && (
              <small>
                Click the image to position the glow. Use Preview to check it.
              </small>
            )}
            <label>
              Duration (seconds)
              <input
                type="number"
                min=".1"
                step=".1"
                value={+c.seconds.toFixed(3)}
                onChange={(e) =>
                  patch({ seconds: Math.max(0.1, +e.target.value) })
                }
              />
            </label>
            <Pick
              label="Motion"
              options={[
                "Still",
                "Zoom in",
                "Zoom out",
                "Focus",
                "Left",
                "Right",
                "Up",
                "Down",
                "Shake",
              ]}
              value={c.motion}
              on={(motion) => patch({ motion })}
            />
            <Pick
              label="Transition"
              value={c.transition}
              options={[
                "Cut",
                "Fade",
                "Flash",
                "Crossfade",
                "Slide left",
                "Slide right",
                "Slide up",
                "Slide down",
                "Wipe left",
                "Wipe right",
                "Diagonal wipe",
                "Circle reveal",
                "Split open",
                "Zoom in",
                "Pixelate",
                "Dissolve",
                "Horizontal blur",
                "Page slices",
              ]}
              on={(transition) => patch({ transition })}
            />
            {c.transition !== "Cut" && (
              <label>
                Transition duration · {(c.transitionSeconds ?? 0.4).toFixed(1)}{" "}
                s
                <input
                  aria-label="Transition duration"
                  type="range"
                  min=".1"
                  max="1.5"
                  step=".1"
                  value={c.transitionSeconds ?? 0.4}
                  onChange={(e) =>
                    patch({ transitionSeconds: +e.target.value })
                  }
                />
                <small>
                  {c.transition === "Flash"
                    ? "Flashes white."
                    : c.transition === "Fade"
                      ? "Fades from black."
                      : i === 0
                        ? "Opens from black."
                        : "Blends from the previous shot."}{" "}
                  Short shots limit the duration.
                </small>
              </label>
            )}
            {d.clips.length > 1 && (
              <button
                onClick={() => {
                  edit({
                    clips: d.clips.map((shot) => ({
                      ...shot,
                      transition: c.transition,
                      transitionSeconds: c.transitionSeconds ?? 0.4,
                    })),
                  });
                  video(false);
                }}
              >
                Apply transition to all shots
              </button>
            )}
            <Pick
              label="Effect"
              value={c.effect}
              options={[
                "None",
                "Vignette",
                "Snow",
                "Rain",
                "Fog",
                "Drifting fog",
                "Glow",
                "Sepia",
                "Speed lines",
                "Dust",
                "Bars",
              ]}
              on={(effect) => patch({ effect })}
            />
            <label>
              Commentary overlay
              <input
                value={c.overlay}
                maxLength={150}
                placeholder="Add text"
                onChange={(e) => patch({ overlay: e.target.value })}
              />
            </label>
            {(["zoom", "brightness", "contrast", "saturation"] as const).map(
              (k) => (
                <label key={k}>
                  {k} · {c[k]}
                  <input
                    type="range"
                    min={k === "brightness" ? -0.5 : k === "zoom" ? 1 : 0}
                    max={k === "brightness" ? 0.5 : k === "zoom" ? 3 : 2}
                    step=".05"
                    value={c[k]}
                    onChange={(e) => patch({ [k]: +e.target.value })}
                  />
                </label>
              ),
            )}
            <button
              onClick={() =>
                patch({
                  tone: "Original",
                  cue: "None",
                  cueVolume: 0.25,
                  brightness: 0,
                  contrast: 1,
                  saturation: 1,
                  zoom: 1,
                  focus: [0.5, 0.5],
                  motion: "Still",
                  effect: "None",
                  transition: "Cut",
                  transitionSeconds: 0.4,
                })
              }
            >
              Reset effects
            </button>
          </fieldset>
        </article>
      </div>
      <article className="tracks">
        <div className="row">
          <h3>Timeline</h3>
          {deviceMode && (
            <button
              aria-pressed={!!d.linked}
              className={d.linked ? "chosen" : ""}
              disabled={!!d.timingLocked}
              onClick={() => edit({ linked: !d.linked })}
            >
              {d.linked ? "Linked" : "Unlinked"}
            </button>
          )}
          <button title="Lock visual track" onClick={() => lock(!locked)}>
            {locked ? <Lock /> : <Unlock />}
          </button>
          <button onClick={split} disabled={locked || c.seconds < 0.2}>
            <Scissors /> Split
          </button>
          <button
            title="Duplicate shot"
            disabled={locked}
            onClick={() =>
              edit({
                clips: d.clips.flatMap((x) =>
                  x === c ? [x, { ...x, id: uid() }] : [x],
                ),
              })
            }
          >
            <Copy />
          </button>
          <button
            title="Delete shot"
            disabled={locked || d.clips.length === 1}
            onClick={() => {
              edit({ clips: d.clips.filter((x) => x !== c) });
              select(Math.max(0, i - 1));
            }}
          >
            <Trash2 />
          </button>
          <label>
            <input
              type="checkbox"
              checked={snap}
              onChange={() => toggle(!snap)}
            />{" "}
            Snap
          </label>
          <button
            title="Zoom out"
            onClick={() => scale(Math.max(4, density / 1.5))}
          >
            <Minus />
          </button>
          <button
            title="Zoom in"
            onClick={() => scale(Math.min(2000, zoom * 1.5))}
          >
            <Plus />
          </button>
        </div>
        <div className="scroll" ref={scroll}>
          <div className="lanes" style={{ width: pixels }}>
            <div
              className="timeRuler"
              onClick={(e) =>
                jump(
                  (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                    zoom,
                )
              }
            >
              {Array.from(
                { length: Math.ceil(length / Math.ceil(70 / zoom)) },
                (_, i) => (
                  <span
                    key={i}
                    style={{ left: i * Math.ceil(70 / zoom) * zoom }}
                  >
                    {time(i * Math.ceil(70 / zoom))}
                  </span>
                ),
              )}
            </div>
            <div className="shots">
              {d.clips.map((a, k) => (
                <div
                  key={a.id}
                  style={{ width: a.seconds * zoom }}
                  className={i === k ? "picked" : ""}
                  draggable={!locked}
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", a.id)
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => drop(e, k)}
                >
                  <button
                    title={"Shot " + (k + 1)}
                    onClick={() => jump(ends[k] - a.seconds + 0.001)}
                  >
                    {Array.from(
                      {
                        length: Math.min(
                          12,
                          Math.max(1, Math.round((a.seconds * zoom) / 90)),
                        ),
                      },
                      (_, tile) => (
                        <Crop
                          key={tile}
                          id={id}
                          panel={d.panels.find((p) => p.id === a.panel)!}
                        />
                      ),
                    )}
                    <b>
                      {k + 1} · {a.seconds.toFixed(1)}s
                    </b>
                  </button>
                  <i
                    title="Drag to resize"
                    draggable
                    onDragStart={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onPointerDown={(e) => {
                      if (locked) return;
                      const x = e.clientX;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      e.currentTarget.onpointerup = (up) => {
                        const seconds = a.seconds + (up.clientX - x) / zoom;
                        edit({
                          clips: d.clips.map((b) =>
                            b === a
                              ? {
                                  ...b,
                                  seconds: Math.max(
                                    0.1,
                                    snap
                                      ? Math.round(seconds * 10) / 10
                                      : seconds,
                                  ),
                                }
                              : b,
                          ),
                        });
                      };
                    }}
                  />
                </div>
              ))}
            </div>
            {d.clips.some((x) => x.overlay) && (
              <div className="lane">
                {d.clips.map((x) => (
                  <span key={x.id} style={{ width: x.seconds * zoom }}>
                    {x.overlay}
                  </span>
                ))}
              </div>
            )}
            {d.voice && (
              <button
                className="audioLane"
                style={{
                  width: d.linked
                    ? pixels
                    : Math.min(
                        pixels,
                        ((d.voice.length - d.voice.trim) / (d.pace ?? 1)) *
                          zoom,
                      ),
                  marginLeft: d.linked ? 0 : d.voice.start * zoom,
                }}
                onClick={() => go(5)}
              >
                <svg
                  className="audioPeaks"
                  viewBox="0 0 1600 40"
                  preserveAspectRatio="none"
                  aria-hidden
                >
                  <path
                    stroke="currentColor"
                    d={d.voice.peaks
                      ?.map((_, j, peaks) => {
                        const track = d.voice!,
                          t =
                            ((j + 0.5) / peaks.length) *
                            (d.linked
                              ? length
                              : (track.length - track.trim) / (d.pace ?? 1));
                        const k = d.linked
                          ? ends.findIndex((end) => end > t)
                          : -1;
                        const src =
                          k < 0
                            ? track.trim + t * (d.pace ?? 1)
                            : (d.clips[k].sourceStart ?? track.trim) +
                              (t - (ends[k - 1] || 0)) * (d.pace ?? 1);
                        const p =
                          src >= (d.clips[k]?.sourceEnd ?? Infinity)
                            ? 0
                            : peaks[
                                Math.floor((src / track.length) * peaks.length)
                              ] || 0;
                        return (
                          "M" +
                          (j * 1600) / peaks.length +
                          " " +
                          (20 - p * 20) +
                          "v" +
                          p * 40
                        );
                      })
                      .join("")}
                  />
                </svg>
                <span>Narration · {d.voice.name}</span>
              </button>
            )}
            {d.music && (
              <button className="audioLane music" onClick={() => go(5)}>
                Music · {d.music.name}
              </button>
            )}
            {d.sounds.map((x) => (
              <button
                className="audioLane fx"
                style={{ marginLeft: x.start * zoom, width: x.length * zoom }}
                key={x.file}
                onClick={() => go(5)}
              >
                FX · {x.name}
              </button>
            ))}
            <div className="lane">
              {d.captions.map((a, k) => (
                <button
                  key={k}
                  style={{
                    position: "absolute",
                    left: a.start * zoom,
                    width: (a.end - a.start) * zoom,
                  }}
                  onClick={() => go(6)}
                >
                  {a.text}
                </button>
              ))}
            </div>
            <i className="head" style={{ left: pos * zoom }} />
          </div>
        </div>
        {d.voice && (
          <details>
            <summary>Narration waveform</summary>
            <Sound id={id} a={d.voice} set={(voice) => edit({ voice })} />
          </details>
        )}
        <p>
          Drag shots to reorder. Drag the right edge to change duration.
          {d.linked
            ? "Linked moves include narration and captions."
            : "Captions and audio keep their timestamps."}
        </p>
      </article>
    </>
  );
}
