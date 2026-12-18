import { ScriptDesk } from "./script-desk";
import { panelPlan } from "./panel-plan";
import { PanelBox } from "./panel-box";
import { Storyboard, tones } from "./scenes";
import { useEffect, useState, useRef, useMemo } from "react";
import {
  Zap,
  Heart,
  Eclipse,
  Smile,
  Image as Picture,
  ArrowDown,
  Smartphone,
  Film,
  Undo2,
  Redo2,
  ArrowRight,
  ArrowLeft,
  Clapperboard,
  Download,
  Play,
  Check,
  Scissors,
  Music2,
  FileText,
  Layers,
  Subtitles,
  LoaderCircle,
  Mic,
} from "lucide-react";
import {
  api,
  deviceMode,
  Project,
  Draft,
  Job,
  follow,
  output,
  time,
  bytes,
  total,
  presets,
  useEditor,
} from "./api";
import { Button } from "./ui/button";
import { Pick, Drop, Sound, Panels, audioTypes } from "./widgets";
import { Timeline } from "./timeline";

const stages = [
  "Pages",
  "Narration",
  "Script",
  "Style",
  "Timeline",
  "Audio mix",
  "Subtitles",
  "Export",
];
const icons = [
  Layers,
  Mic,
  FileText,
  Clapperboard,
  Scissors,
  Music2,
  Subtitles,
  Download,
];
const styleIcons = [
  Film,
  Zap,
  Heart,
  Eclipse,
  Smile,
  Picture,
  ArrowDown,
  Smartphone,
];
const descriptions = [
  "Soft fades and alternating camera moves",
  "Shake, flashes and speed lines",
  "Gentle zooms with lifted shadows",
  "Low light and fog",
  "Punchy close-ups and cuts",
  "Unobstructed artwork, no animation",
  "Scroll down long vertical pages",
  "Vertical framing and larger captions",
];
export function Editor({ id }: { id: string }) {
  const base = "projects/" + id;
  const [initial, load] = useState<Project>();
  useEffect(() => {
    api<Project>(base).then(load);
  }, [base]);
  return initial ? (
    <Workspace initial={initial} />
  ) : (
    <p>Opening your project…</p>
  );
}
function Workspace({ initial }: { initial: Project }) {
  const id = initial.id,
    base = "projects/" + id;
  const [d, set] = useState(initial.data),
    [step, go] = useState(() =>
      initial.data.clips.length
        ? 4
        : (initial.data.script || initial.data.panelNotes) &&
            initial.data.panels.length
          ? 3
          : initial.data.voice
            ? 2
            : 0,
    );
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);
  const plan = useMemo(
    () => panelPlan(d),
    [d.panelNotes, d.script, d.panels, d.pace, d.voice, d.usePanelTimes],
  );
  const [board, showBoard] = useState(false);
  const [status, label] = useState("Saved"),
    [busy, wait] = useState(""),
    [job, progress] = useState<Job>(),
    [movie, watch] = useState<Job>(),
    [pages, range] = useState(""),
    [codec, encode] = useState("h264"),
    [whisper, available] = useState(false),
    [issue, warn] = useState("");
  useEffect(() => {
    if (!deviceMode || !busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);
  const rev = useRef(initial.revision),
    current = useRef(d),
    saved = useRef(d),
    pending = useRef<Promise<void> | null>(null),
    undo = useRef<Draft[]>([]),
    redo = useRef<Draft[]>([]);
  const { select } = useEditor();
  function edit(patch: Partial<Draft>, remember = true) {
    if (remember) {
      undo.current = [...undo.current.slice(-39), current.current];
      redo.current = [];
    }
    const next = { ...current.current, ...patch };
    current.current = next;
    set(next);
    label("Saving…");
  }
  function replay(back: boolean) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (!from.current.length || busy) return;
    to.current.push(current.current);
    edit(from.current.pop()!, false);
  }
  async function save() {
    if (pending.current) return pending.current;
    pending.current = (async () => {
      while (current.current !== saved.current) {
        const target = current.current;
        const p = await api<Project>(
          base + "?revision=" + rev.current,
          "PATCH",
          target,
        );
        saved.current = target;
        rev.current = p.revision;
      }
      label("Saved");
    })();
    try {
      await pending.current;
    } catch (e) {
      label("Save failed · retry");
      throw e;
    } finally {
      pending.current = null;
    }
  }
  async function reload() {
    const p = await api<Project>(base);
    rev.current = p.revision;
    current.current = saved.current = p.data;
    set(p.data);
    label("Saved");
  }
  useEffect(() => {
    const task = setTimeout(() => save().catch((e) => warn(e.message)), 600);
    function protect(e: BeforeUnloadEvent) {
      if (current.current !== saved.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", protect);
    return () => {
      clearTimeout(task);
      window.removeEventListener("beforeunload", protect);
    };
  }, [d]);
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (!e.metaKey && !e.ctrlKey) return;
      if (e.key === "s") {
        e.preventDefault();
        save();
      }
      if (
        e.key.toLowerCase() === "z" &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement
        )
      ) {
        e.preventDefault();
        replay(!e.shiftKey);
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  useEffect(() => {
    api<{ whisper: boolean }>("system/info").then((x) => available(x.whisper));
    api<Job[]>("jobs").then(async (jobs) => {
      const recent = jobs.filter((j) => j.project === id);
      watch(recent.find((j) => j.result.files));
      const active = recent.find((j) =>
        ["queued", "running"].includes(j.state),
      );
      if (active) {
        wait("Resuming job");
        try {
          const done = await follow(active, progress);
          await reload();
          if (done.result.files) watch(done);
        } finally {
          wait("");
          progress(undefined);
        }
      }
    });
  }, [id]);
  async function run(kind: string, files?: File[], role = "art") {
    if (busy) return;
    const building = ["generate-timeline", "align-script"].includes(kind);
    if (building && plan.error) {
      warn(plan.error);
      go(3);
      return;
    }
    if (
      ((kind === "generate-timeline" && d.clips.length) ||
        (kind === "extract-panels" && d.panels.length) ||
        (kind === "align-script" && d.captions.length)) &&
      !confirm(
        kind === "align-script"
          ? "Replace your edited caption timings and text?"
          : kind === "extract-panels"
            ? "Replace panel corrections and clear existing timeline shots?"
            : "Rebuild and replace the current timeline?",
      )
    )
      return;
    if (
      files &&
      ((role === "voice" && d.voice) ||
        (role === "script" && d.script) ||
        (role === "music" && d.music)) &&
      !confirm("Replace the existing " + role + "?")
    )
      return;
    if (files && files.length > 1 && role !== "art")
      throw Error("Choose a single file.");
    wait("Preparing");
    warn("");
    try {
      await save();
      const skipped: string[] = [];
      const batch = files?.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      ) || [null];
      for (const [i, f] of batch.entries()) {
        wait(
          f
            ? "Importing " + (i + 1) + " of " + batch.length + " · " + f.name
            : "Processing",
        );
        const data = new FormData();
        if (f) data.append("file", f);
        const params = new URLSearchParams({
          role,
          pages,
          codec: kind === "render" ? codec : "h264",
        });
        const j = await api<Job>(
          base + "/" + kind + "?" + params,
          "POST",
          f ? data : building && plan.rows.length ? plan.rows : undefined,
        );
        let result: Job;
        try {
          result = await follow(j, progress);
        } catch (e) {
          if (f && e instanceof Error && e.message.includes("No new pages")) {
            skipped.push(f.name);
            continue;
          }
          throw e;
        }
        if (result.result.files) {
          showBoard(false);
          watch(result);
          go(kind === "render" ? 7 : 4);
        } else {
          undo.current = [...undo.current.slice(-39), current.current];
          redo.current = [];
          await reload();
        }
      }
      if (skipped.length)
        warn("Skipped duplicate or empty files · " + skipped.join(", "));
      if (kind === "generate-timeline") {
        showBoard(!!plan.rows.length);
        select(0);
        go(4);
        watch(undefined);
      }
      if (kind === "transcribe") go(2);
    } catch (e) {
      warn(e instanceof Error ? e.message : String(e));
    } finally {
      wait("");
      progress(undefined);
    }
  }
  const mix = (role: string) => (f: File[]) => run("media", f, role);
  const canNext = [
    d.panels.length > 0,
    true,
    true,
    !plan.error &&
      (!!d.script.trim() || !!plan.rows.length) &&
      d.panels.length > 0,
  ][step];
  const duration = total(d);
  const aspect =
    d.ratio === "16:9" || d.ratio === "9:16"
      ? 16 / 9
      : d.ratio === "4:5"
        ? 1.25
        : 1;
  const estimated = deviceMode
    ? (duration *
        (Math.max(1500000, d.size * d.size * aspect * 0.12 * d.fps) + 128000)) /
      8
    : (duration *
        (Math.max(2500000, d.size * d.size * aspect * 0.0035 * 1000) +
          192000)) /
      8;
  const voiceTones = new Set(d.clips.map((c) => c.tone ?? "Original"));
  const paceControl = (
    <>
      <Pick
        label="Narration pace"
        value={d.pace ?? 1}
        options={[0.8, 0.9, 1, 1.1, 1.2]}
        on={(v) => {
          const factor = (d.pace ?? 1) / +v;
          if (
            d.clips.some((c) => c.seconds * factor < 0.1) ||
            duration * factor > 21600
          ) {
            warn("This pace would exceed shot duration limits.");
            return;
          }
          edit({
            pace: +v,
            clips: d.clips.map((c) => ({ ...c, seconds: c.seconds * factor })),
            captions: d.captions.map((a) => ({
              ...a,
              start: a.start * factor,
              end: a.end * factor,
            })),
          });
          watch(undefined);
        }}
      />
      <small>
        Pace adjusts shot and caption timing. Music and effects keep their start
        times.
      </small>
    </>
  );
  const player = movie ? (
    <div key={movie.id} className="movie">
      <video
        key={movie.id}
        controls
        playsInline
        src={output(movie.id, movie.result.files?.[0])}
      />
      <small>
        Last {movie.kind} · {movie.result.width} × {movie.result.height} ·{" "}
        {movie.result.encoder}
      </small>
      <p>Render again after changes to see the updated cut.</p>
    </div>
  ) : null;
  return (
    <>
      <div className="row toolbar">
        <a
          className="backProjects"
          href="/"
          aria-label="Back to projects"
          onClick={async (e) => {
            e.preventDefault();
            if (busy) return;
            await save();
            location.href = "/";
          }}
        >
          <ArrowLeft /> Projects
        </a>
        <input
          className="projectTitle"
          aria-label="Project name"
          maxLength={140}
          value={d.title}
          onChange={(e) => edit({ title: e.target.value })}
        />
        <span className="spec">
          {d.ratio} · {d.size}p
        </span>
        <button className="saveState" title="Save (⌘S)" onClick={save}>
          {status === "Saved" && <Check />}
          {status}
        </button>
        <button
          disabled={!!busy || !undo.current.length}
          title="Undo"
          onClick={() => replay(true)}
        >
          <Undo2 />
        </button>
        <button
          title="Redo"
          disabled={!!busy || !redo.current.length}
          onClick={() => replay(false)}
        >
          <Redo2 />
        </button>
        <Button
          variant="outline"
          disabled={!d.clips.length || !!busy}
          onClick={() => run("preview")}
        >
          <Play /> Preview
        </Button>
        <Button disabled={!d.clips.length || !!busy} onClick={() => go(7)}>
          <Download /> Export
        </Button>
      </div>
      <div className="tabs" role="navigation" aria-label="Editing tools">
        {stages.map((stage, i) => {
          const Icon = icons[i];
          return (
            <button
              key={stage}
              aria-current={step === i ? "step" : undefined}
              className={step === i ? "active" : ""}
              onClick={() => go(i)}
            >
              <Icon />
              {stage}
              {i < 4 &&
                [
                  !!d.panels.length,
                  !!d.voice,
                  !!d.script.trim(),
                  !!d.clips.length,
                ][i] && <Check className="complete" />}
            </button>
          );
        })}
      </div>
      {issue && (
        <div role="alert" className="notice">
          {issue}
          <button onClick={() => warn("")}>Dismiss</button>
        </div>
      )}
      {busy && (
        <article className="busy">
          <div className="row">
            <LoaderCircle className="animate-spin" />
            {busy}{" "}
            {job && (
              <>
                <span>
                  {job.message} · {job.progress}%{" "}
                  {job.progress > 3 &&
                    job.progress < 90 &&
                    job.started &&
                    ["preview", "render"].includes(job.kind) &&
                    " · about " +
                      time(
                        Math.max(
                          0,
                          ((job.updated - job.started) * (100 - job.progress)) /
                            job.progress,
                        ),
                      ) +
                      " left"}
                </span>
                <button
                  onClick={() => api("jobs/" + job.id + "/cancel", "POST")}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
          <progress max={100} value={job?.progress} />
        </article>
      )}
      <fieldset
        disabled={!!busy}
        className={step === 4 ? "cutRoom" : "flow step" + step}
      >
        {step < 4 && (
          <div className="sectionHead">
            <h2>
              {["Pages & panels", "Narration", "Script", "Editing style"][step]}
            </h2>
            <p>
              {
                [
                  "Choose a reading order, then import your artwork.",
                  "Add your voiceover or continue without audio.",
                  "Use one line per panel. Add individual editing directions in Style.",
                  "Choose a look for the video. You can adjust individual shots later.",
                ][step]
              }
            </p>
          </div>
        )}
        {step === 0 && (
          <>
            <div className="row">
              <Pick
                label="Reading order"
                value={d.order}
                options={["Manga", "Western", "Manhwa"]}
                on={(order) => edit({ order })}
              />
              <label>
                Pages (optional)
                <input
                  value={pages}
                  onChange={(e) => range(e.target.value)}
                  placeholder="All, or 1-3, 6"
                />
              </label>
              {d.pages.length > 0 && (
                <button onClick={() => run("extract-panels")}>
                  Detect again
                </button>
              )}
            </div>
            <p>
              {d.order === "Manga"
                ? "Right to left"
                : d.order === "Western"
                  ? "Left to right"
                  : "Top to bottom"}{" "}
              · Up to 250 MB per file
            </p>
            <Drop
              multi
              label="Add pages or a comic archive"
              accept=".pdf,.jpg,.jpeg,.png,.webp,.zip,.cbz"
              on={mix("art")}
            />
            <Panels id={id} d={d} change={edit} />
          </>
        )}
        {step === 1 && (
          <>
            <Drop
              label={d.voice ? "Replace narration" : "Upload narration"}
              accept={audioTypes}
              on={mix("voice")}
            />
            {d.voice && (
              <>
                <Sound id={id} a={d.voice} set={(voice) => edit({ voice })} />
                {paceControl}
                <div className="row">
                  <button
                    onClick={() =>
                      edit({ voice: null, transcript: [], pauses: [] })
                    }
                  >
                    Remove recording
                  </button>
                  {whisper ? (
                    <Button variant="outline" onClick={() => run("transcribe")}>
                      Transcribe locally
                    </Button>
                  ) : (
                    <p>Timing uses word counts and pauses.</p>
                  )}
                </div>
              </>
            )}
          </>
        )}
        {step === 2 && (
          <ScriptDesk
            id={id}
            d={d}
            write={(script) => edit({ script })}
            upload={mix("script")}
            go={go}
          />
        )}
        {step === 3 && (
          <>
            <div className="styles">
              {presets.map((name, i) => (
                <button
                  key={name}
                  aria-pressed={name === d.style}
                  className={name === d.style ? "chosen" : ""}
                  onClick={() => edit({ style: name })}
                >
                  {(() => {
                    const Icon = styleIcons[i];
                    return <Icon className="styleIcon" />;
                  })()}
                  <b>
                    {name}
                    {d.style === name && <Check />}
                  </b>
                  <span>{descriptions[i]}</span>
                </button>
              ))}
            </div>
            <label>
              Effect intensity · {d.intensity}%
              <input
                type="range"
                value={d.intensity}
                onChange={(e) => edit({ intensity: +e.target.value })}
              />
            </label>
            <PanelBox id={id} d={d} edit={edit} plan={plan} />
          </>
        )}
        {(step === 2 || step === 3) && !plan.rows[0]?.end && (
          <article className="syncBar">
            <div>
              <label>
                <input
                  type="checkbox"
                  checked={d.autoMatch !== false}
                  onChange={(e) => edit({ autoMatch: e.target.checked })}
                />{" "}
                Auto-sync script, voiceover and panels
              </label>
              <p>
                {d.autoMatch === false
                  ? "Use panel numbers or reading order."
                  : !d.voice
                    ? "Timing follows the script until you add a voiceover."
                    : whisper || d.transcript.length
                      ? "Align cuts to spoken words."
                      : "Estimate cuts from word counts and pauses."}
              </p>
            </div>
            {step === 2 && d.autoMatch !== false && (
              <Button
                variant="outline"
                disabled={!d.panels.length || !d.script.trim()}
                onClick={() => run("generate-timeline")}
              >
                Auto-sync now · {d.style}
              </Button>
            )}
          </article>
        )}
        {step < 4 && (
          <div className="row next">
            {step > 0 && (
              <button onClick={() => go(step - 1)}>
                <ArrowLeft /> Back
              </button>
            )}
            <Button
              disabled={!canNext}
              onClick={() =>
                step === 3 ? run("generate-timeline") : go(step + 1)
              }
            >
              {step === 3
                ? "Build timeline"
                : "Continue to " + stages[step + 1].toLowerCase()}{" "}
              <ArrowRight />
            </Button>
          </div>
        )}
        {step === 4 &&
          (d.clips.length ? (
            <>
              <div className="row">
                <button
                  className={board ? "chosen" : ""}
                  onClick={() => showBoard(!board)}
                >
                  {board ? "Back to timeline" : "Storyboard"}
                </button>
                <small>{d.timing || "Timeline"} </small>
                <button onClick={() => go(2)}>Sync from script</button>
              </div>
              {board ? (
                <Storyboard
                  id={id}
                  d={d}
                  edit={edit}
                  open={(i) => {
                    select(i);
                    showBoard(false);
                    watch(undefined);
                  }}
                />
              ) : (
                <Timeline id={id} d={d} edit={edit} player={player} go={go} />
              )}
            </>
          ) : (
            <article>
              <h3>No shots yet</h3>
              <Button
                onClick={() => go(!d.panels.length ? 0 : !d.script ? 2 : 3)}
              >
                Continue setup
              </Button>
            </article>
          ))}
        {step === 5 && (
          <>
            <h2>Audio mix</h2>
            {d.voice ? (
              <Sound id={id} a={d.voice} set={(voice) => edit({ voice })} />
            ) : (
              <button onClick={() => go(1)}>Add narration</button>
            )}
            <label>
              <input
                type="checkbox"
                checked={d.normalize}
                onChange={() => edit({ normalize: !d.normalize })}
              />{" "}
              Normalize narration on export
            </label>
            {d.voice && (
              <article>
                {paceControl}
                {!!d.clips.length && (
                  <Pick
                    label="Voice tone for all shots"
                    options={voiceTones.size > 1 ? ["Mixed", ...tones] : tones}
                    value={
                      voiceTones.size > 1
                        ? "Mixed"
                        : (d.clips[0].tone ?? "Original")
                    }
                    on={(tone) => {
                      if (tone !== "Mixed")
                        edit({ clips: d.clips.map((c) => ({ ...c, tone })) });
                    }}
                  />
                )}
                <p>
                  Play recording plays the original. Preview renders your voice
                  settings.
                </p>
              </article>
            )}
            <h3>Background music</h3>
            <Drop
              label="Add looping music"
              accept={audioTypes}
              on={mix("music")}
            />
            {d.music && (
              <>
                <Sound id={id} a={d.music} set={(music) => edit({ music })} />
                <label>
                  <input
                    type="checkbox"
                    checked={d.duck}
                    onChange={() => edit({ duck: !d.duck })}
                  />{" "}
                  Lower music during speech
                </label>
                <button onClick={() => edit({ music: null })}>
                  Remove music
                </button>
              </>
            )}
            <h3>Sound effects</h3>
            <Drop
              label="Add a sound effect"
              accept={audioTypes}
              on={mix("sound")}
            />
            {d.sounds.map((s, i) => (
              <div key={s.file}>
                <Sound
                  id={id}
                  a={s}
                  set={(a) =>
                    edit({ sounds: d.sounds.map((x) => (x === s ? a : x)) })
                  }
                />
                <div className="row">
                  <label>
                    Start at (seconds)
                    <input
                      type="number"
                      min={0}
                      step=".1"
                      value={s.start}
                      onChange={(e) =>
                        edit({
                          sounds: d.sounds.map((x) =>
                            x === s ? { ...s, start: +e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  <button
                    onClick={() =>
                      edit({ sounds: d.sounds.filter((_, j) => i !== j) })
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </>
        )}
        {step === 6 && (
          <>
            <h2>Subtitles</h2>
            <p>{d.timing || "Build a timeline first."}</p>
            <div className="row">
              <label>
                <input
                  type="checkbox"
                  checked={d.burn}
                  onChange={() => edit({ burn: !d.burn })}
                />{" "}
                Burn into video
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={d.boxed}
                  onChange={() => edit({ boxed: !d.boxed })}
                />{" "}
                Background box
              </label>
              <button
                disabled={
                  !!plan.error || (!d.script.trim() && !plan.rows.length)
                }
                onClick={() => run("align-script")}
              >
                Reset timing from script
              </button>
            </div>
            <div className="row">
              <Pick
                label="Font"
                value={d.font}
                options={[
                  "Arial",
                  "Helvetica",
                  "Noto Sans Devanagari",
                  "Mangal",
                  "Kohinoor Devanagari",
                ]}
                on={(font) => edit({ font })}
              />
              <Pick
                label="Position"
                value={d.position}
                options={["Bottom", "Center", "Top"]}
                on={(position) => edit({ position })}
              />
              <label>
                Size
                <input
                  type="number"
                  min={10}
                  max={40}
                  value={d.fontSize}
                  onChange={(e) => edit({ fontSize: +e.target.value })}
                />
              </label>
              <label>
                Color
                <input
                  type="color"
                  value={d.color}
                  onChange={(e) => edit({ color: e.target.value })}
                />
              </label>
            </div>
            {d.captions.map((a, i) => (
              <div key={i} className="row caption">
                {(["start", "end"] as const).map((k) => (
                  <label key={k}>
                    {k} (s)
                    <input
                      type="number"
                      step=".01"
                      min={0}
                      value={+a[k].toFixed(3)}
                      onChange={(e) =>
                        edit({
                          captions: d.captions.map((x) =>
                            x === a ? { ...a, [k]: +e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                ))}
                <input
                  aria-label={"Caption " + (i + 1)}
                  value={a.text}
                  onChange={(e) =>
                    edit({
                      captions: d.captions.map((x) =>
                        x === a ? { ...a, text: e.target.value } : x,
                      ),
                    })
                  }
                />
              </div>
            ))}
          </>
        )}
        {step === 7 && (
          <>
            <h2>Export</h2>
            {deviceMode && (
              <p>
                Renders on this device. Keep this tab open. Check{" "}
                <a href="/settings" target="_blank" rel="noreferrer">
                  encoder support
                </a>{" "}
                or try WebM if MP4 is unavailable.
              </p>
            )}
            <div className="row">
              {["YouTube", "High quality", "Shorts"].map((v, i) => (
                <button
                  key={v}
                  onClick={() => {
                    edit({
                      ratio: i === 2 ? "9:16" : "16:9",
                      fps: 30,
                      size: i === 1 ? 1440 : 1080,
                    });
                    encode("h264");
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
            <div className="row">
              <Pick
                label="Format"
                options={["16:9", "9:16", "1:1", "4:5"]}
                value={d.ratio}
                on={(ratio) => edit({ ratio })}
              />
              <Pick
                label="Resolution"
                value={d.size}
                options={[480, 720, 1080, 1440, 2160]}
                on={(v) => edit({ size: +v })}
              />
              <Pick
                label="Frame rate"
                value={d.fps}
                options={[24, 25, 30, 60]}
                on={(v) => edit({ fps: +v })}
              />
              <Pick
                label="Codec"
                value={codec}
                options={deviceMode ? ["h264", "webm"] : ["h264", "hevc"]}
                on={encode}
              />
            </div>
            <p>
              {time(duration)} ·{" "}
              {codec === "webm" ? "WebM with Opus" : "MP4 with AAC"} · Estimated{" "}
              {bytes(estimated)}
            </p>
            {deviceMode && (estimated > 550e6 || duration > 900) && (
              <p className="warn">
                Large export. This browser keeps audio and encoded video in
                memory. A shorter sequence or lower resolution reduces memory
                use.
              </p>
            )}
            {d.voice &&
              Math.abs(
                (d.voice.length - d.voice.trim) / (d.pace ?? 1) +
                  d.voice.start -
                  duration,
              ) > 0.15 && (
                <p className="warn">
                  The visual track and narration lengths differ. Audio will be
                  trimmed or padded to fit.
                </p>
              )}
            {!d.clips.length && (
              <p>
                Build a timeline before exporting.{" "}
                <button
                  onClick={() =>
                    go(!d.panels.length ? 0 : !d.script.trim() ? 2 : 3)
                  }
                >
                  {!d.panels.length
                    ? "Add pages"
                    : !d.script.trim()
                      ? "Add script"
                      : "Choose style"}
                  <ArrowRight />
                </button>
              </p>
            )}
            <Button disabled={!d.clips.length} onClick={() => run("render")}>
              <Download /> Render {codec === "webm" ? "WebM" : "MP4"}
            </Button>
            {movie && (
              <article>
                <h3>Latest {movie.kind}</h3>
                {player}
                <div className="row">
                  {movie.result.files?.map((f) => (
                    <a key={f} download={f} href={output(movie.id, f, true)}>
                      {f} ↓
                    </a>
                  ))}
                </div>
              </article>
            )}
          </>
        )}
      </fieldset>
    </>
  );
}
