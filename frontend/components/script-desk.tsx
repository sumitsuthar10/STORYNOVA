import { useState } from "react";
import { ChevronLeft, ChevronRight, Layers, Mic, FileText } from "lucide-react";
import { type Draft, source, time } from "./api";
import { Crop, Drop } from "./widgets";

export function ScriptDesk({
  d,
  id,
  write,
  upload,
  go,
}: {
  d: Draft;
  id: string;
  write: (value: string) => void;
  upload: (files: File[]) => void;
  go: (step: number) => void;
}) {
  const [index, select] = useState(0);
  const n = Math.min(index, Math.max(0, d.panels.length - 1));
  const panel = d.panels[n],
    page = d.pages.find((p) => p.file === panel?.page);
  const words = d.script.trim().split(/\s+/).filter(Boolean).length;
  return (
    <div className="scriptDesk">
      <article className="writing">
        <div className="deskHead">
          <FileText />
          <b>Narration script</b>
          <Drop label="Import TXT / MD" accept=".txt,.md" on={upload} />
        </div>
        <textarea
          className="script"
          aria-label="Explanation script"
          placeholder="Write or paste your narration…"
          value={d.script}
          onChange={(e) => write(e.target.value)}
        />
        <div className="deskFoot">
          <span>
            {words} {words === 1 ? "word" : "words"}
          </span>
          <span>
            {d.script.split(/\n/).filter((l) => l.trim()).length} lines
          </span>
          {words > 0 && <span>~{time(Math.ceil(words / 2.5))} read time</span>}
        </div>
      </article>
      <div className="reference">
        <article>
          <div className="deskHead">
            <Layers />
            <b>Panel reference</b>
          </div>
          {panel && page ? (
            <>
              <div className="artWell">
                <div
                  style={{
                    width: "100%",
                    maxWidth:
                      (188 * page.width * panel.box[2]) /
                      (page.height * panel.box[3]),
                    aspectRatio: String(
                      (page.width * panel.box[2]) /
                        (page.height * panel.box[3]),
                    ),
                  }}
                >
                  <Crop panel={panel} id={id} />
                </div>
              </div>
              <div className="pager">
                <button
                  aria-label="Previous panel"
                  disabled={!n}
                  onClick={() => select(n - 1)}
                >
                  <ChevronLeft />
                </button>
                <span>
                  Panel {n + 1} of {d.panels.length}
                </span>
                <button
                  aria-label="Next panel"
                  disabled={n >= d.panels.length - 1}
                  onClick={() => select(n + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
            </>
          ) : (
            <button className="missing" onClick={() => go(0)}>
              + Add pages
            </button>
          )}
        </article>
        <article>
          <div className="deskHead">
            <Mic />
            <b>Voiceover</b>
            {d.voice && <span>{time(d.voice.length)}</span>}
          </div>
          {d.voice ? (
            <audio
              aria-label="Original voice recording"
              preload="metadata"
              controls
              src={source(id, d.voice.file)}
            />
          ) : (
            <button className="missing" onClick={() => go(1)}>
              + Add recording
            </button>
          )}
        </article>
      </div>
    </div>
  );
}
