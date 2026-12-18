import type { Draft, Clip } from "./api";
import recipes from "./scene-styles.json";

export type PlanRow = {
  number: number;
  name: string;
  voice: string;
  subtitle: string;
  start?: number;
  end?: number;
  options: Partial<Clip>;
};
const base: Record<string, Partial<Clip>> = {
  Cinematic: { motion: "Zoom in", transition: "Fade", effect: "Dust" },
  Action: { motion: "Shake", transition: "Flash", effect: "Speed lines" },
  Emotional: {
    motion: "Zoom out",
    transition: "Fade",
    brightness: 0.05,
    effect: "None",
  },
  Horror: {
    motion: "Zoom in",
    transition: "Fade",
    brightness: -0.16,
    effect: "Fog",
  },
  Comedy: { motion: "Focus", transition: "Cut", effect: "None" },
  Clean: { motion: "Still", transition: "Cut", effect: "None" },
  Manhwa: { motion: "Down", transition: "Fade", effect: "None" },
  Shorts: { motion: "Zoom in", transition: "Cut", effect: "None" },
  ...recipes,
};
const rules: [RegExp, Partial<Clip>][] = [
  [/slow zoom|zoom in/i, { motion: "Zoom in" }],
  [/zoom out/i, { motion: "Zoom out" }],
  [/slow pan|pan right/i, { motion: "Right" }],
  [/pan left/i, { motion: "Left" }],
  [/shake/i, { motion: "Shake" }],
  [/fog/i, { effect: "Drifting fog" }],
  [/glow/i, { effect: "Glow" }],
  [/sepia/i, { effect: "Sepia" }],
  [/speed lines/i, { effect: "Speed lines" }],
  [/\brain\b/i, { effect: "Rain" }],
  [/snow/i, { effect: "Snow" }],
  [/vignette/i, { effect: "Vignette" }],
  [/heartbeat/i, { cue: "Heartbeat" }],
  [/bass impact/i, { cue: "Bass impact" }],
  [/chime/i, { cue: "Chime" }],
  [/no sound|no cue|silent/i, { cue: "None" }],
  [/\bfade\b/i, { transition: "Fade" }],
  [/still|no motion/i, { motion: "Still" }],
  [/crossfade/i, { transition: "Crossfade" }],
  [/dissolve/i, { transition: "Dissolve" }],
  [/\bflash\b/i, { transition: "Flash" }],
  [/\bcut\b/i, { transition: "Cut" }],
];
function look(notes: string) {
  const name = Object.keys(base)
    .sort((a, b) => b.length - a.length)
    .find((key) => new RegExp("\\b" + key + "\\b", "i").test(notes));
  const hint = /sepia/i.test(notes)
    ? "Flashback"
    : /glow|bass impact/i.test(notes)
      ? "Power Reveal"
      : /heartbeat|drifting fog/i.test(notes)
        ? "Dark Arrival"
        : "";
  const options: Partial<Clip> = { ...base[name || hint] };
  for (const [pattern, change] of rules)
    if (pattern.test(notes)) Object.assign(options, change);
  for (const transition of [
    "Slide left",
    "Slide right",
    "Slide up",
    "Slide down",
    "Wipe left",
    "Wipe right",
    "Diagonal wipe",
    "Circle reveal",
    "Split open",
    "Pixelate",
    "Horizontal blur",
    "Page slices",
  ])
    if (notes.toLowerCase().includes(transition.toLowerCase()))
      options.transition = transition;
  for (const tone of [
    "Original",
    "Deep",
    "Powerful",
    "Bright",
    "Warm",
    "Distant",
  ])
    if (new RegExp("(?:tone|voice):\\s*" + tone + "\\b", "i").test(notes))
      options.tone = tone;
  return options;
}
const clock =
  /(\d{1,3}:[0-5]\d(?:\.\d{1,3})?)\s*(?:–|—|-+>?)\s*(\d{1,3}:[0-5]\d(?:\.\d{1,3})?)/;
const seconds = (s: string) =>
  Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]);
const head = /^[ \t#>•-]*\[?panel\s+(\d+)\b\]?[ \t:—–-]*(.*)$/gim;
function blocks(text: string, script = false) {
  const clean = text.replace(/\r|\*\*/g, "");
  const headers = [...clean.matchAll(head)];
  return headers.map((m, i) => {
    const block = clean
      .slice(m.index! + m[0].length, headers[i + 1]?.index)
      .trim();
    const range = (m[2] + "\n" + block).match(clock);
    const fields = block
      .replace(clock, "")
      .split(
        /(?=^[ \t]*(?:voiceover|narration|subtitles?|caption|editing|style|tone|sound|voice)\s*:)/im,
      );
    let voice = "",
      subtitle = "",
      notes = "";
    for (const part of fields) {
      const text = part
        .trim()
        .replace(/^[^:\n]+:\s*/, "")
        .replace(/^["“]|["”]$/g, "")
        .trim();
      if (/^\s*(voiceover|narration)\s*:/i.test(part)) voice = text;
      else if (/^\s*(subtitles?|caption)\s*:/i.test(part)) subtitle = text;
      else if (
        script &&
        !/^\s*(editing|style|tone|sound|voice)\s*:/i.test(part)
      )
        voice ||= text.replace(/\[scene\s+\d+\]$/i, "").trim();
      else notes += " " + part;
    }
    const title = m[2].replace(clock, "").trim();
    return {
      number: +m[1],
      name: title.slice(0, 100),
      voice,
      subtitle,
      notes: notes.trim() || title,
      range,
    };
  });
}
export function panelPlan(d: Draft) {
  const rows: PlanRow[] = [],
    warnings: string[] = [];
  const raw = d.panelNotes?.trim() || "";
  const fail = (error: string) => ({ rows, error, warnings });
  if (!raw) return fail("");
  const input = blocks(raw);
  if (!input.length)
    return fail("Start each block with Panel 1, Panel 2 and so on.");
  const marked = blocks(d.script, true);
  const timed = d.usePanelTimes !== false && input.some((x) => x.range);
  if (input.length > 3000) return fail("Use up to 3,000 panel blocks.");
  const plain = d.script.trim().split(/\n+/).filter(Boolean);
  const lines =
    plain.length === 1 ? d.script.trim().split(/(?<=[.!?।。])\s+/) : plain;
  let previous = 0;
  for (const part of input) {
    const n = part.number;
    if (!d.panels[n - 1])
      return fail(
        "Panel " +
          n +
          " is missing. Check the " +
          d.panels.length +
          " panels in Pages.",
      );
    const linked = marked.find((m) => m.number === n);
    const voice =
      part.voice ||
      linked?.voice ||
      (!marked.length ? lines[n - 1]?.trim() : "");
    if (!voice)
      return fail(
        "Panel " + n + " needs a Voiceover line or a matching line in Script.",
      );
    const subtitle =
      part.subtitle || (part.voice ? "" : linked?.subtitle) || voice;
    if (Math.max(voice.length, subtitle.length) > 3000)
      return fail("Shorten the text for panel " + n + " to 3,000 characters.");
    const options = look(part.notes);
    if (part.notes && !Object.keys(options).length)
      warnings.push(
        "Panel " + n + " uses the default style. No editing keyword matched.",
      );
    const row: PlanRow = {
      number: n,
      name: part.name || linked?.name || "",
      voice,
      subtitle,
      options,
    };
    if (timed) {
      if (!part.range)
        return fail(
          "Add a time range to panel " + n + " or switch off pasted times.",
        );
      row.start = seconds(part.range[1]);
      row.end = seconds(part.range[2]);
      if (
        row.start !== previous ||
        row.end - row.start < 0.099999 ||
        row.end > 21600
      )
        return fail(
          "Check panel " +
            n +
            ". Start at 00:00 and keep time ranges consecutive with no overlaps or gaps.",
        );
      previous = row.end;
    }
    rows.push(row);
  }
  if (
    previous &&
    d.voice &&
    Math.abs(
      previous -
        ((d.voice.length - d.voice.trim) / (d.pace ?? 1) + d.voice.start),
    ) > 0.15
  )
    warnings.push(
      "The pasted times and recording have different lengths. Audio will be trimmed or padded. Turn off pasted times to fit the recording.",
    );
  return fail("");
}
