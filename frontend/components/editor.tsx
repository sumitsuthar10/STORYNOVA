import { build } from "./device/media";
import { ScriptDesk } from "./script-desk";
import { speechHints } from "./device/speech";
import { linkedCaptions, mapTime } from "./device/sync";
import { needsRebuild, plannedShots } from "./device/sync";
import { panelPlan } from "./panel-plan";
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
import { Pick, Drop, Crop, Sound, Panels, audioTypes } from "./widgets";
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
// Older projects have no ownership flag. Only adopt a timeline that still
// matches its generated shots and subtitles, ignoring generated IDs.
function initialDraft(d: Draft): Draft {
  if (
    !deviceMode ||
    d.automaticTimeline != null ||
    !d.linked ||
    !d.clips.length ||
    needsRebuild(d)
  )
    return d;
  const copy = { ...d, clips: [] };
  try {
    build(copy, true);
    const tracks = (x: Draft) =>
      JSON.stringify([x.clips, x.captions], (key, value) =>
        key === "id" ? undefined : value,
      );
    if (tracks(copy) === tracks(d)) return { ...d, automaticTimeline: true };
  } catch {
    /* Keep unrecognized timelines untouched. */
  }
  return d;
}
function Workspace({ initial }: { initial: Project }) {
  const id = initial.id,
    base = "projects/" + id;
  const [d, set] = useState(() => initialDraft(initial.data)),
    [step, go] = useState(() =>
      deviceMode && (!initial.data.clips.length || needsRebuild(initial.data))
        ? 8
        : initial.data.clips.length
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
    [
      d.panelNotes,
      d.script,
      d.panels,
      d.pace,
      d.voice,
      d.usePanelTimes,
      d.syncMode,
    ],
  );
  const repair = deviceMode && needsRebuild(d);
  const count = useMemo(
    () => (deviceMode ? plannedShots(d, plan) : 0),
    [plan, d.panels, d.script],
  );
  const shotLabel = count + (count === 1 ? " shot" : " shots");
  const ready =
    deviceMode &&
    d.automaticTimeline === true &&
    !!d.clips.length &&
    !!d.voice &&
    !repair &&
    (d.syncMode ?? "fast") === "fast" &&
    !!count &&
    !d.timingLocked;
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
  function edit(patch: Partial<Draft>, remember = true, imported = false) {
    const prior = current.current;
    watch(undefined);
    if (remember && deviceMode) {
      if (
        prior.timingLocked &&
        patch.captions &&
        patch.captions.some(
          (a, i) =>
            a.start !== prior.captions[i]?.start ||
            a.end !== prior.captions[i]?.end,
        )
      ) {
        warn("Unlock manual timings in Quick Create first.");
        return;
      }
      if (
        patch.voice &&
        (patch.voice.trim < 0 || patch.voice.trim >= patch.voice.length)
      ) {
        warn("Trim must stay inside the recording.");
        return;
      }
      if (patch.voice === null) patch.linked = false;

      const timingChange =
        patch.clips &&
        (patch.clips.length !== prior.clips.length ||
          patch.clips.some(
            (c, i) =>
              c.id !== prior.clips[i].id ||
              c.seconds !== prior.clips[i].seconds,
          ));
      const trim =
        patch.voice && prior.voice
          ? (patch.voice.trim - prior.voice.trim) / (prior.pace ?? 1)
          : 0;
      if (prior.timingLocked && (timingChange || trim || patch.pace != null)) {
        warn("Unlock manual timings in Quick Create first.");
        return;
      }
      if (prior.linked && timingChange && patch.clips && !patch.captions)
        patch.captions = linkedCaptions(prior, patch.clips);
      if (trim && prior.linked && prior.clips.length) {
        const t = (x: number) => Math.max(0, x - trim);
        let start = 0;
        const clips = prior.clips
          .map((c, i) => {
            const from = start;
            start += c.seconds;
            const seconds = t(start) - (i ? t(from) : 0);
            return {
              ...c,
              cueOffset: Math.max(0, (c.cueOffset ?? 0) + seconds - c.seconds),
              seconds,
              sourceStart:
                (c.sourceStart ?? 0) +
                (c.seconds - seconds) * (prior.pace ?? 1),
            };
          })
          .filter((c) => c.seconds > 0);
        if (!clips.length || clips[0].seconds < 0.1) {
          warn("Trim leaves too little time for the first shot.");
          return;
        }
        patch.clips = clips;
        patch.captions = prior.captions
          .map((a) =>
            a.words?.map((w) => w.text).join(" ") === a.text
              ? mapTime(a, t)
              : mapTime({ ...a, words: undefined }, t),
          )
          .filter((a) => a.end > a.start)
          .map((a) =>
            a.words?.length
              ? { ...a, text: a.words.map((w) => w.text).join(" ") }
              : a,
          );
      }
    }
    if (remember && !imported) {
      undo.current = [...undo.current.slice(-39), current.current];
      redo.current = [];
    }
    const next = remember ? { ...current.current, ...patch } : (patch as Draft);
    if (deviceMode && remember) {
      if (patch.clips || patch.captions || patch.linked === false)
        next.automaticTimeline = false;
      const changed =
        imported ||
        [
          "script",
          "panelNotes",
          "panelStyles",
          "style",
          "syncMode",
          "usePanelTimes",
          "timingLocked",
          "karaoke",
        ].some((key) => key in patch);
      if (
        (step === 8 || next.automaticTimeline) &&
        changed &&
        !next.timingLocked &&
        next.voice &&
        next.panels.length &&
        (next.script.trim() || next.panelNotes?.trim()) &&
        (!next.clips.length || next.automaticTimeline) &&
        !needsRebuild(next) &&
        (next.syncMode ?? "fast") === "fast"
      ) {
        const draft = { ...next, autoMatch: true };
        try {
          build(draft, true);
          Object.assign(next, draft);
          select(0);
          warn("");
        } catch (error) {
          next.automaticTimeline = "pending";
          // A partially typed block must never replace the last valid timeline.
          warn(error instanceof Error ? error.message : String(error));
        }
      }
    }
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
      watch(
        recent.find(
          (j) =>
            j.result.files &&
            (!deviceMode || j.result.revision === initial.revision),
        ),
      );
      const active = recent.find((j) =>
        ["queued", "running"].includes(j.state),
      );
      if (active) {
        wait("Resuming job");
        try {
          const done = await follow(active, progress);
          watch(undefined);
          await reload();
          if (done.result.files) watch(done);
        } finally {
          wait("");
          progress(undefined);
        }
      }
    });
  }, [id]);
  async function run(
    kind: string,
    files?: File[],
    role = "art",
    segment?: number,
  ) {
    if (busy) return;
    const building = ["generate-timeline", "align-script"].includes(kind);
    if (deviceMode && building && d.timingLocked) {
      warn("Unlock manual timings in Quick Create first.");
      return;
    }
    if (
      deviceMode &&
      d.syncMode === "smart" &&
      ((building &&
        d.voice &&
        (!d.transcript.length ||
          d.transcriptLanguage !== speechHints(d).key)) ||
        (role === "voice" &&
          d.linked &&
          d.clips.length &&
          d.autoMatch !== false &&
          !d.timingLocked)) &&
      !confirm(
        "Run Whisper Tiny locally? The first use downloads about 80 MB of model files plus 22 MB of runtime. Allow 150 MB of storage. Audio stays on this device.",
      )
    )
      return;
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
            : segment != null
              ? "Restore this shot from the script and ripple later shots?"
              : repair
                ? `Replace ${d.clips.length} saved shots and their captions with ${shotLabel}? This replaces manual timeline edits. Your source files stay unchanged.`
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
        if (segment != null) params.set("segment", String(segment));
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
          watch(undefined);
          await reload();
        }
      }
      if (
        deviceMode &&
        (step === 8 || current.current.automaticTimeline) &&
        kind === "media" &&
        role !== "music" &&
        skipped.length < batch.length
      )
        edit({}, true, true);
      if (skipped.length)
        warn("Skipped duplicate or empty files · " + skipped.join(", "));
      if (kind === "generate-timeline") {
        showBoard(
          step !== 8 &&
            step !== 4 &&
            !!d.panelNotes?.trim() &&
            !!plan.rows.length,
        );
        select(segment ?? 0);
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
            clips: d.clips.map((c) => ({
              ...c,
              seconds: c.seconds * factor,
              cueOffset: (c.cueOffset ?? 0) * factor,
            })),
            captions: d.captions.map((a) => mapTime(a, (t) => t * factor)),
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
        {deviceMode && (
          <button
            className={step === 8 ? "active" : "quickLink"}
            onClick={() => go(8)}
          >
            <Zap />
            Quick Create
          </button>
        )}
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
        {step === 8 && (
          <div className="quickSync">
            <div className="row">
              <h2>Quick Create</h2>
              <small>
                {d.panels.length} panels ·{" "}
                {d.voice ? d.voice.length.toFixed(2) + " s" : "Silent draft"}
              </small>
            </div>
            {repair && (
              <article className="repairNotice">
                <strong>
                  {d.clips.length} saved shots · {d.panels.length} panels
                </strong>
                <span>
                  Panel headings appear in your subtitles. Rebuild from the
                  saved script and voiceover without uploading again.
                </span>
                <button onClick={() => go(4)}>View old timeline</button>
              </article>
            )}
            <div className="syncGrid">
              <article>
                <h3>1. Add files</h3>
                <Pick
                  label="Reading order for new pages"
                  value={d.order}
                  options={["Manga", "Western", "Manhwa"]}
                  on={(order) => edit({ order })}
                />
                <Drop
                  multi
                  label={
                    d.panels.length
                      ? "Add more pages"
                      : "Images, PDF, ZIP or CBZ"
                  }
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.zip,.cbz"
                  on={mix("art")}
                />
                <Drop
                  label={d.voice ? d.voice.name : "Voiceover"}
                  accept={audioTypes}
                  on={mix("voice")}
                />
                <Drop
                  label="Import script"
                  accept=".txt,.md"
                  on={mix("script")}
                />
              </article>
              <article>
                <h3>2. Add your script</h3>
                <label>
                  Narration script
                  <textarea
                    aria-label="Narration script"
                    rows={8}
                    maxLength={400000}
                    placeholder="Paste narration or numbered panel blocks"
                    value={d.script}
                    onChange={(e) => edit({ script: e.target.value })}
                  />
                </label>
                <label>
                  Panel directions · optional
                  <textarea
                    aria-label="Panel directions"
                    maxLength={100000}
                    rows={4}
                    placeholder={"Panel 1\nEditing: Slow zoom, fog"}
                    value={d.panelNotes || ""}
                    onChange={(e) => edit({ panelNotes: e.target.value })}
                  />
                </label>
                {plan.error && <p className="warn">{plan.error}</p>}
                {plan.warnings.slice(0, 2).map((w, i) => (
                  <small key={i}>{w}</small>
                ))}
              </article>
              <article>
                <h3>3. Choose a style</h3>
                <Pick
                  label="Editing style"
                  options={presets}
                  value={d.style}
                  on={(style) => edit({ style })}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={d.burn}
                    onChange={(e) =>
                      edit({
                        burn: e.target.checked,
                        karaoke: e.target.checked && !!d.karaoke,
                      })
                    }
                  />{" "}
                  Show subtitles
                </label>
                <details>
                  <summary>Advanced timing & captions</summary>
                  <label>
                    Synchronization
                    <select
                      aria-label="Synchronization"
                      value={d.syncMode ?? "fast"}
                      onChange={(e) =>
                        edit({
                          syncMode: e.target.value as Draft["syncMode"],
                          autoMatch: e.target.value !== "manual",
                        })
                      }
                    >
                      <option value="fast">Automatic · local</option>
                      <option value="smart">
                        Speech recognition · optional
                      </option>
                      <option value="manual">Manual Sync</option>
                    </select>
                  </label>
                  {d.syncMode === "smart" ? (
                    <>
                      <label>
                        Speech language
                        <select
                          value={d.speechLanguage ?? ""}
                          onChange={(e) =>
                            edit({ speechLanguage: e.target.value })
                          }
                        >
                          <option value="">Follow script</option>
                          <option value="english">English</option>
                          <option value="hindi">Hindi</option>
                        </select>
                      </label>
                      <small>
                        Whisper Tiny runs locally. First use needs about 102 MB
                        to download and 150 MB of free space.
                      </small>
                    </>
                  ) : (
                    <small>
                      {d.syncMode === "manual"
                        ? "Start with independent tracks. Adjust timings on the timeline."
                        : "Estimates timing from narration length and pauses."}
                    </small>
                  )}
                  <label>
                    <input
                      type="checkbox"
                      disabled={d.syncMode === "smart"}
                      checked={
                        d.usePanelTimes !== false && d.syncMode !== "smart"
                      }
                      onChange={(e) =>
                        edit({ usePanelTimes: e.target.checked })
                      }
                    />{" "}
                    Use pasted times
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!d.karaoke}
                      onChange={(e) =>
                        edit({ karaoke: e.target.checked, burn: true })
                      }
                    />{" "}
                    Highlight spoken words
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={!!d.timingLocked}
                      onChange={(e) => edit({ timingLocked: e.target.checked })}
                    />{" "}
                    Lock manual timings
                  </label>
                  <button
                    onClick={() =>
                      edit({
                        syncMode: "fast",
                        autoMatch: true,
                        usePanelTimes: false,
                        timingLocked: false,
                        speechLanguage: "",
                      })
                    }
                  >
                    Reset sync settings
                  </button>
                </details>
              </article>
            </div>
            {d.panels.length > 0 && (
              <section className="panelStrip">
                <div className="row">
                  <strong>Panel styles</strong>
                  <small>Auto follows your directions or editing style.</small>
                  <button onClick={() => go(0)}>Edit panels</button>
                </div>
                <div className="styleRail">
                  {d.panels.map((panel, i) => (
                    <label key={panel.id}>
                      <Crop panel={panel} id={id} />
                      Panel {i + 1}
                      <select
                        aria-label={`Panel ${i + 1} style`}
                        value={d.panelStyles?.[panel.id] || ""}
                        onChange={(e) =>
                          edit({
                            panelStyles: {
                              ...d.panelStyles,
                              [panel.id]: e.target.value,
                            },
                          })
                        }
                      >
                        <option value="">Auto</option>
                        {presets.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </section>
            )}
            <div className="row next">
              <small aria-live="polite">
                {!d.panels.length
                  ? "Add images or a PDF to start."
                  : plan.error
                    ? "Check your panel directions."
                    : !count
                      ? "Add your narration script."
                      : d.timingLocked
                        ? "Unlock manual timings in Advanced timing & captions."
                        : shotLabel +
                          " · " +
                          (ready
                            ? "Synced automatically · " + d.timing
                            : d.voice
                              ? "Fit to voiceover"
                              : "Silent draft")}
              </small>
              <Button
                disabled={
                  !!plan.error ||
                  !d.panels.length ||
                  (!d.script.trim() && !plan.rows.length) ||
                  !!d.timingLocked
                }
                onClick={async () => {
                  if (!ready) return run("generate-timeline");
                  try {
                    await save();
                    go(4);
                  } catch (error) {
                    warn(
                      error instanceof Error ? error.message : String(error),
                    );
                  }
                }}
              >
                {ready
                  ? "Open timeline"
                  : repair && count
                    ? "Rebuild as " + shotLabel
                    : d.syncMode === "manual"
                      ? "Build timeline"
                      : d.clips.length
                        ? "Rebuild timeline"
                        : "Create timeline"}{" "}
                <ArrowRight />
              </Button>
            </div>
          </div>
        )}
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
                  "Use one line per panel or paste a numbered script.",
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
            {plan.error && (
              <p className="warn" role="alert">
                {plan.error}
              </p>
            )}
          </>
        )}
        {!deviceMode && (step === 2 || step === 3) && !plan.rows[0]?.end && (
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
                {!deviceMode && (
                  <button onClick={() => go(2)}>Sync from script</button>
                )}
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
            {deviceMode && d.transcript.length > 0 && (
              <details>
                <summary>Compare recognized words</summary>
                <p>{d.transcript.map((w) => w.text).join(" ")}</p>
              </details>
            )}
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
