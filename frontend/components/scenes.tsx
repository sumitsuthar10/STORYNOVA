import { useState } from "react";
import { Clip, Draft, time } from "./api";
import { Crop, Pick } from "./widgets";
import recipes from "./scene-styles.json";

export const tones = [
  "Original",
  "Deep",
  "Powerful",
  "Warm",
  "Bright",
  "Distant",
];
const styles: Record<string, Partial<Clip>> = recipes;
export function SceneControls({
  c,
  change,
  voice,
}: {
  c: Clip;
  change: (v: Partial<Clip>) => void;
  voice: boolean;
}) {
  const selected = Object.keys(styles).find((name) =>
    Object.entries(styles[name]).every(([k, v]) => c[k as keyof Clip] === v),
  );
  return (
    <>
      <Pick
        label="Panel style"
        value={selected || "Custom"}
        options={
          selected ? Object.keys(styles) : ["Custom", ...Object.keys(styles)]
        }
        on={(name) => {
          if (styles[name])
            change({
              ...styles[name],
              cueReview: false,
              cueEstimated: false,
              cueOffset: 0,
            });
        }}
      />
      <Pick
        label="Voice tone"
        value={c.tone || "Original"}
        options={tones}
        on={(tone) => change({ tone })}
      />
      {!voice && c.tone && c.tone !== "Original" && (
        <small>Add a recording in Narration to hear this tone.</small>
      )}
      <Pick
        label="Sound cue"
        value={c.cue || "None"}
        options={["None", "Heartbeat", "Bass impact", "Chime"]}
        on={(cue) =>
          change({ cue, cueReview: false, cueEstimated: false, cueOffset: 0 })
        }
      />
      {c.cue && c.cue !== "None" && (
        <label>
          Cue volume · {Math.round((c.cueVolume ?? 0.25) * 100)}%
          <input
            type="range"
            aria-label="Cue volume"
            min="0"
            max="1"
            step=".05"
            value={c.cueVolume ?? 0.25}
            onChange={(e) => change({ cueVolume: +e.target.value })}
          />
        </label>
      )}
    </>
  );
}

export function Storyboard({
  id,
  d,
  edit,
  open,
}: {
  id: string;
  d: Draft;
  edit: (v: Partial<Draft>) => void;
  open: (i: number) => void;
}) {
  const [page, turn] = useState(0);
  const first = Math.min(page, Math.floor((d.clips.length - 1) / 12)) * 12;
  let elapsed = d.clips.slice(0, first).reduce((t, c) => t + c.seconds, 0);
  return (
    <section className="storyboard">
      <h2>Panel by panel</h2>
      <p>
        Choose a style for each shot, then fine-tune the voice and sound. Use
        Preview to hear your edit.
      </p>
      {d.clips.slice(first, first + 12).map((c, k) => {
        const index = k + first,
          start = elapsed,
          end = (elapsed += c.seconds);
        const n = d.panels.findIndex((p) => p.id === c.panel);
        const panel = d.panels[n],
          src = d.pages.find((p) => p.file === panel.page)!;
        const change = (patch: Partial<Clip>) =>
          edit({
            clips: d.clips.map((x, i) =>
              i === index ? { ...x, ...patch } : x,
            ),
          });
        return (
          <article key={c.id} className="sceneRow">
            <button
              className="sceneThumb"
              onClick={() => open(index)}
              aria-label={"Edit shot " + (index + 1)}
            >
              <div
                style={{
                  maxWidth:
                    (245 * (src.width * panel.box[2])) /
                    (src.height * panel.box[3]),
                  aspectRatio: String(
                    (src.width * panel.box[2]) / (src.height * panel.box[3]),
                  ),
                }}
              >
                <Crop id={id} panel={panel} />
              </div>
            </button>
            <div>
              <small>
                Shot {index + 1} · Panel {n + 1} · {time(start)}–{time(end)}
              </small>
              <h3>{c.sceneName || c.motion + " · " + c.effect}</h3>
              {c.voiceText && <p>Voiceover · {c.voiceText}</p>}
              <p>
                {c.voiceText && "Subtitle · "}
                {d.captions
                  .filter((a) => a.start < end - 0.001 && a.end > start + 0.001)
                  .map((a) => a.text)
                  .join(" ") || "No caption"}
              </p>
              <small>
                {[c.motion, c.effect, c.transition]
                  .filter((x) => x !== "None")
                  .join(" · ")}
              </small>
              <div className="row">
                <SceneControls c={c} voice={!!d.voice} change={change} />
              </div>
              <button onClick={() => open(index)}>Edit shot →</button>
            </div>
          </article>
        );
      })}
      {d.clips.length > 12 && (
        <div className="row">
          <button disabled={!first} onClick={() => turn(first / 12 - 1)}>
            Previous
          </button>
          {first + 1}–{Math.min(first + 12, d.clips.length)} of {d.clips.length}
          <button
            disabled={first + 12 >= d.clips.length}
            onClick={() => turn(first / 12 + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
