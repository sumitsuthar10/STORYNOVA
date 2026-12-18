import type { Draft, Clip } from "./api";
import recipes from "./scene-styles.json";

export type PlanRow = {
  keyword?: string;
  number: number;
  name: string;
  voice: string;
  subtitle: string;
  start?: number;
  end?: number;
  options: Partial<Clip>;
};
export const panelPresets: Record<string, Partial<Clip>> = {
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
  [/bass (?:impact|drop)/i, { cue: "Bass impact" }],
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
  const name = Object.keys(panelPresets)
    .sort((a, b) => b.length - a.length)
    .find((key) => new RegExp("\\b" + key + "\\b", "i").test(notes));
  const hint = /sepia/i.test(notes)
    ? "Flashback"
    : /glow|bass impact/i.test(notes)
      ? "Power Reveal"
      : /heartbeat|drifting fog/i.test(notes)
        ? "Dark Arrival"
        : "";
  const options: Partial<Clip> = { ...panelPresets[name || hint] };
  // Visual hints alone should never introduce audio.
  if (!name) delete options.cue;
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
function soundPhrase(notes: string, cue?: string) {
  if (!cue || cue === "None") return;
  for (const line of notes.split(/\n|[;]|\.\s+/)) {
    if (
      !/\b(?:bass (?:drop|impact)|heartbeat|chime|sfx|sound|keyword:)/i.test(
        line,
      )
    )
      continue;
    const phrase =
      line.match(
        /\b(?:on|at|when|keyword:)\s+(?:the\s+)?(?:(?:word|phrase)\s+)?["“‘']([^"”’']+)["”’']/i,
      ) ??
      line.match(
        /["“‘']([^"”’']+)["”’']\s+with\s+(?:a\s+)?(?:cinematic\s+)?(?:bass (?:drop|impact)|heartbeat|chime)/i,
      );
    if (phrase) return phrase[1];
  }
}
const clock =
  /(\d{1,3}:[0-5]\d(?:\.\d{1,3})?)\s*(?:–|—|-+>?)\s*(\d{1,3}:[0-5]\d(?:\.\d{1,3})?)/;
const seconds = (s: string) =>
  Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]);
const head =
  /^[ \t#>•-]*(\[?)panel[ \t]*#?(\d+)\b(?:[ \t]*[-–][ \t]*(\d+)\])?(.*)$/gim;
function clean(text: string) {
  return text
    .replace(/\\[ \t]*$/gm, "")
    .replace(/^([ \t]*)\\-/gm, "$1-")
    .replace(/\r|\*\*|__|`/g, "")
    .replace(/^[ \t]*(?:🎙️?|🎤|🎬|🎥|🔊|📝|⏱️?|🖼️?)[ \t]*/gm, "")
    .replace(/^[ \t]*(?:#{1,6}\s*|>\s*)?\[?scene\s+\d+\]?.*$/gim, "")
    .replace(
      /^(?:[ \t]*[-*•]+[ \t]*)?(?=(?:voice[ -]?over|narration|vo|editing|subtitle|caption|sfx|style|visual)\b)/gim,
      "",
    );
}
function fields(block: string, script: boolean) {
  let mode = script ? "voice" : "notes";
  const values: Record<string, string[]> = {
    voice: [],
    subtitle: [],
    notes: [],
  };
  for (let line of block
    .replace(new RegExp(clock, "g"), "")
    .replace(/\s+(?=(?:editing|subtitle|narration|voiceover|sfx)\s*:)/gi, "\n")
    .split("\n")) {
    line = line
      .trim()
      .replace(
        /^(?:#{1,6}\s+)?(narration|voiceover|editing|visuals?|sfx|sound effects?|transition|subtitles?)\s*:?$/i,
        "$1:",
      );
    if (!line || /^(?:#|[-_*]{3}|\[?\d+:\d+|\[?scene\b|[\[\]|]+$)/i.test(line))
      continue;
    const label = line.match(
      /^\[?(voice[ -]?over|vo|narration|dialogue|subtitles?|captions?|editing(?: instructions)?|edit|style|tone|voice|visuals?|image|sfx|sound(?: effects?)?|music|transition|effects?|camera|duration|time(?:stamp)?|title|notes?|animation|audio|motion|panel style|video|text overlay)\]?[ \t]*[:：–—-][ \t]*(.*)$/i,
    );
    if (label) {
      mode = /^(voice[ -]?over|vo|narration|dialogue)$/i.test(label[1])
        ? "voice"
        : /^(subtitles?|captions?)$/i.test(label[1])
          ? "subtitle"
          : "notes";
      if (mode !== "notes") line = label[2];
    } else if (/^[-*•]\s|^\[.*\]$/.test(line)) mode = "notes";
    if (line)
      values[mode].push(
        mode === "notes" ? line : line.replace(/^["“]|["”]$/g, ""),
      );
  }
  return {
    voice: values.voice.join(" ").trim(),
    subtitle: values.subtitle.join(" ").trim(),
    notes: values.notes.join("\n").trim(),
  };
}
export function plainLines(text: string) {
  const plain = clean(text)
    .trim()
    .split(/\n\s*\n/)
    .map((p) => fields(p, true).voice)
    .filter(Boolean);
  const lines = clean(text)
    .trim()
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (
    lines.length > 1 &&
    !lines.some((line) =>
      /[:：]|^[-#*•\[]|^(?:editing|voiceover|narration)$/i.test(line),
    )
  )
    return lines;
  return plain.length === 1 ? plain[0].split(/(?<=[.!?।。])\s+/) : plain;
}
function blocks(text: string, script = false) {
  const src = clean(text),
    headers = [...src.matchAll(head)];
  return headers.flatMap((m, i) => {
    const tail = m[4],
      block = src.slice(m.index! + m[0].length, headers[i + 1]?.index);
    const range = (tail + "\n" + block).match(clock);
    const inline =
      m[1] && (tail.includes("]") || m[3])
        ? tail.slice(tail.indexOf("]") + 1).trim()
        : "";
    const title = inline
      ? ""
      : tail
          .replace(clock, "")
          .replace(/^[\s|:\]—–-]+/, "")
          .trim();
    const body = inline + "\n" + block;
    const data = fields(
      body,
      script &&
        !/^(?:[ \t]*)(?:voice[ -]?over|narration|dialogue|vo)\s*[:：]/im.test(
          body,
        ),
    );
    const count = m[3] ? +m[3] - Number(m[2]) + 1 : 1;
    if (count < 1 || count > 3000)
      return [{ ...data, number: 0, name: "", range }];
    const words = data.voice.split(/\s+/);
    return Array.from({ length: count }, (_, j) => ({
      ...data,
      number: +m[2] + j,
      name: title.slice(0, 100),
      range,
      voice: words
        .slice(
          Math.floor((j * words.length) / count),
          Math.floor(((j + 1) * words.length) / count),
        )
        .join(" "),
    }));
  });
}
export function distributeNarration(d: Draft) {
  const lines = plainLines(d.script);
  const words = lines.join(" ").trim().split(/\s+/).filter(Boolean);
  const count = Math.min(d.panels.length || lines.length, words.length);
  const parts = lines.length >= count ? lines : words;
  return Array.from({ length: count }, (_, i) =>
    parts
      .slice(
        Math.floor((i * parts.length) / count),
        Math.floor(((i + 1) * parts.length) / count),
      )
      .join(" "),
  );
}
export function panelPlan(d: Draft) {
  const rows: PlanRow[] = [],
    warnings: string[] = [];
  const raw = d.panelNotes?.trim() || "";
  const fail = (error: string) => ({ rows, error, warnings });
  const marked = blocks(d.script, true);
  if (!raw && !marked.length) return fail("");
  let input = raw ? blocks(raw) : marked;
  // A partial list of style overrides must not discard other narration.
  if (
    raw &&
    marked.length &&
    input.length &&
    input.every((p) => !p.voice && marked.some((m) => m.number === p.number))
  ) {
    const overrides = new Map(input.map((p) => [p.number, p]));
    input = marked.map((m) => {
      const o = overrides.get(m.number);
      return o
        ? {
            ...m,
            notes: o.notes,
            subtitle: o.subtitle || m.subtitle,
            range: o.range || m.range,
          }
        : m;
    });
  }
  if (!input.length)
    return fail("Start each block with Panel 1, Panel 2 and so on.");
  if (
    !marked.length &&
    input.every((part) => !part.voice && !part.range) &&
    d.script.trim()
  ) {
    const voices = distributeNarration(d);
    const byPanel = new Map(input.map((part) => [part.number, part]));
    if (
      byPanel.size !== input.length ||
      input.some((part) => !voices[part.number - 1])
    )
      return fail(
        "Use one direction per panel and add narration for each referenced panel.",
      );
    input =
      input.length === voices.length
        ? input.map((part) => ({ ...part, voice: voices[part.number - 1] }))
        : voices.map((voice, i) => ({
            name: "",
            number: i + 1,
            notes: "",
            subtitle: "",
            range: null,
            ...byPanel.get(i + 1),
            voice,
          }));
  }
  const timed =
    d.syncMode !== "smart" &&
    d.usePanelTimes !== false &&
    (raw ? input.some((x) => x.range) : input.every((x) => x.range));
  if (input.length > 3000) return fail("Use up to 3,000 panel blocks.");
  const lines = plainLines(d.script);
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
      keyword: soundPhrase(part.notes, options.cue),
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
      "The pasted times and recording have different lengths. Choose audio timing to follow the recording.",
    );
  return fail("");
}
