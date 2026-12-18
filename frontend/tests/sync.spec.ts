import { test, expect } from "@playwright/test";
import { build } from "../components/device/media";
import { align, linkedCaptions, schedule } from "../components/device/sync";
import { total, type Draft } from "../components/api";
function draft(script: string, n = 6) {
  return {
    script,
    style: "Clean",
    clips: [],
    captions: [],
    panels: Array.from({ length: n }, (_, i) => ({ id: String(i + 1) })),
    voice: { length: 24.22, start: 0, trim: 0 },
    pauses: [],
    transcript: [],
  } as unknown as Draft;
}
test("six panel voiceover stays six shots, metadata never becomes captions", () => {
  const d = draft(
    Array.from(
      { length: 6 },
      (_, i) =>
        "[Panel " +
        (i + 1) +
        " | 00:" +
        String(i * 4).padStart(2, "0") +
        "–00:" +
        String(i * 4 + 4).padStart(2, "0") +
        ".00]\n**Narration:** Hello दुनिया " +
        i +
        ".\nEditing:\n- Slow zoom.\n- Bass impact.\n- Fade from black.\n- Camera shake.",
    ).join("\n\n"),
  );
  build(d, true);
  expect(d.clips).toHaveLength(6);
  expect(total(d)).toBeCloseTo(24.22, 8);
  expect(d.captions.map((c) => c.text)).toEqual(
    Array.from({ length: 6 }, (_, i) => "Hello दुनिया " + i + "."),
  );
  expect(d.clips.every((c) => c.cue === "Bass impact")).toBe(true);
  expect(d.clips.map((c) => c.panel)).toEqual(["1", "2", "3", "4", "5", "6"]);
  const moved = linkedCaptions(d, [d.clips[1], d.clips[0]]);
  expect(moved[0].text).toContain("1.");
  expect(moved[0].start).toBeCloseTo(0);
});
test("known speech anchors, Hindi, repetitions, pace and trim", () => {
  const d = draft(
    "[Panel 2]\nNarration: Hello moon!\n[Panel 1]\nVO: अब चलो।",
    2,
  );
  d.syncMode = "smart";
  d.voice!.trim = 0.2;
  d.pace = 1.25;
  d.transcript = ["hello", "hello", "moon", "अब", "चलो"].map((text, i) => ({
    text,
    start: [0.3, 0.7, 1, 3.45, 4][i],
    end: [0.5, 0.9, 1.3, 3.9, 5][i],
  }));
  const { cuts } = schedule(d);
  expect(cuts[1].start).toBeCloseTo(2.6, 8);
  expect(cuts[1].captions[0].start).toBeCloseTo(2.6, 8);
  expect(cuts[1].confidence).toBe(1);
  expect(
    align(["hello", "missing", "moons"], d.transcript).filter(Boolean),
  ).toHaveLength(2);
});
test("pause snapping, invalid references, long mixed narration", () => {
  const d = draft("One. Two.", 2);
  d.pauses = [12.42];
  expect(schedule(d).cuts[1].start).toBeCloseTo(12.42);
  d.script = "[Panel 99]\nNarration: hello";
  expect(() => schedule(d)).toThrow(/missing/);
  const long = draft("आज we start. ".repeat(2500), 1000);
  long.voice!.length = 3600;
  build(long, true);
  expect(total(long)).toBeCloseTo(3600, 6);
  expect(long.clips).toHaveLength(1000);
});

test("partial directions preserve panels, cue starts on a recognized word", () => {
  const d = draft(
    "[Panel 1]\nNarration: The moon rises.\n[Panel 2]\nNarration: We run.",
    2,
  );
  d.panelNotes = 'Panel 1\nEditing: Bass impact on "moon"';
  d.transcript = ["The", "moon", "rises.", "We", "run."].map((text, i) => ({
    text,
    start: i + 0.5,
    end: i + 1,
  }));
  d.syncMode = "smart";
  build(d, true);
  expect(d.clips).toHaveLength(2);
  expect(d.clips[0].cueOffset).toBe(1.5);
  expect(d.clips[0].cueReview).toBe(false);
  d.voice!.length = 12;
  d.transcript = [{ text: "wrong", start: 1, end: 2 }];
  d.pauses = [6.5];
  build(d, true);
  expect(d.clips[0].cueReview).toBe(false);
  expect(d.clips[0].cueEstimated).toBe(true);
  expect(d.timing).toContain("Estimated");
  expect(d.clips[0].seconds).toBeCloseTo(6.5);
  expect(total(d)).toBeCloseTo(12);
});
test("plain narration keeps all panels with one custom direction", () => {
  const d = draft("We arrive. The gates close. We escape.", 3);
  d.panelNotes = "Panel 2\nEditing: Shake";
  d.panelStyles = { "3": "Horror" };
  build(d, true);
  expect(d.clips.map((c) => c.voiceText)).toEqual([
    "We arrive.",
    "The gates close.",
    "We escape.",
  ]);
  expect(d.clips.map((c) => c.motion)).toEqual(["Still", "Shake", "Zoom in"]);
  expect(d.clips[2].effect).toBe("Fog");
});
test("timestamps and separate subtitles work without spoken panel labels", () => {
  const d = draft(
    `[Panel 1 | 00:00–00:04.00]
Narration: The lights go out.
Editing:
- Fade in from black.
[Panel 2 | 00:04–00:08.00]
Narration: Six terrifying eyes. We run.
Editing:
- Add glowing eye effects.
- Apply subtle camera shake on "Six terrifying eyes."
[Panel 3 | 00:08–00:24.22]
Narration: We find the hidden gate.
Subtitle: A secret door.
Editing:
- Bass impact on "hidden gate."`
      .split("\n")
      .join("\\\n")
      .replaceAll("- ", "\\- "),
    3,
  );
  build(d, true);
  expect(d.clips.map((c) => c.seconds)).toEqual([4, 4, 24.22 - 8]);
  expect(d.clips.slice(0, 2).every((c) => !c.cue && !c.cueReview)).toBe(true);
  expect(d.clips[2].cueOffset).toBeCloseTo(((24.22 - 8) * 3) / 5);
  expect(d.captions.at(-1)?.text).toBe("A secret door.");
});
