import type { Draft } from "./api";
import { Crop } from "./widgets";
import type { panelPlan } from "./panel-plan";
export function PanelBox({
  d,
  id,
  plan,
  edit,
}: {
  d: Draft;
  id: string;
  plan: ReturnType<typeof panelPlan>;
  edit: (data: Partial<Draft>) => void;
}) {
  const raw = d.panelNotes || "";
  return (
    <article className="panelPlan">
      <div className="row">
        <h3>Panel-by-panel editing</h3>
        <small>Optional</small>
      </div>
      <p>
        Paste numbered directions to override the default style. Subtitles
        follow the voiceover unless specified.
      </p>
      <textarea
        aria-label="Panel editing instructions"
        maxLength={100000}
        rows={4}
        placeholder="Paste panel directions or insert panel numbers below…"
        value={raw}
        onChange={(e) => edit({ panelNotes: e.target.value })}
      />
      <div className="row">
        {!raw && (
          <>
            <button
              onClick={() =>
                edit({
                  panelNotes: d.panels
                    .slice(0, 3000)
                    .map((_, i) => "Panel " + (i + 1) + "\nEditing: ")
                    .join("\n\n"),
                })
              }
              disabled={!d.panels.length}
            >
              Insert panel numbers
            </button>
            {/panel\s+\d+/i.test(d.script) && (
              <button onClick={() => edit({ panelNotes: d.script })}>
                Copy from Script
              </button>
            )}
          </>
        )}
        {raw && (
          <>
            <label>
              <input
                type="checkbox"
                checked={d.usePanelTimes !== false}
                onChange={(e) => edit({ usePanelTimes: e.target.checked })}
              />{" "}
              Use pasted times when present
            </label>
            <button onClick={() => edit({ panelNotes: "" })}>
              Clear instructions
            </button>
          </>
        )}
      </div>
      {plan.error && (
        <p role="alert" className="warn">
          {plan.error}
        </p>
      )}
      {!plan.error && plan.rows.length > 0 && (
        <>
          <p>
            {plan.rows.length} shots in pasted order ·{" "}
            {plan.rows[0].end ? "Pasted timing" : "Automatic timing"} ·{" "}
            {d.voice
              ? "Uses your recording"
              : "Silent until you upload narration"}
          </p>
          {plan.warnings.map((w, i) => (
            <p className="warn" key={i}>
              {w}
            </p>
          ))}
          <div className="planList">
            {plan.rows.map((row, i) => (
              <div className="planItem" key={i}>
                <Crop id={id} panel={d.panels[row.number - 1]} />
                <div>
                  <b>
                    Panel {row.number} {row.name && " · " + row.name}
                  </b>
                  <p>{row.voice}</p>
                  {row.subtitle !== row.voice && (
                    <p>Subtitle · {row.subtitle}</p>
                  )}
                  <small>
                    {[
                      row.options.motion,
                      row.options.effect,
                      row.options.transition,
                      row.options.cue,
                    ]
                      .filter(Boolean)
                      .join(" · ") || d.style}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </article>
  );
}
