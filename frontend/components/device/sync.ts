import type { Caption, Clip, Draft } from "../api";
import { panelPlan, distributeNarration, type PlanRow } from "../panel-plan";

const tokens = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]/gu, "");
function similar(a: string, b: string) {
  if (a === b) return !!a;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1)
    return false;
  let k = 0;
  while (a[k] === b[k]) k++;
  return (
    a.slice(k + Number(a.length >= b.length)) ===
    b.slice(k + Number(b.length >= a.length))
  );
}
// Banded edit distance. Keep only two cost rows and one byte per backpointer.
export function align(script: string[], speech: Caption[]) {
  const a = script.map(normalize),
    b = speech.map((w) => normalize(w.text)),
    n = a.length,
    m = b.length;
  const out: Array<Caption | undefined> = Array(n).fill(undefined);
  if (!m || !n) return out;
  const radius = 72,
    width = 2 * radius + 1,
    trace = new Uint8Array((n + 1) * width);
  let prev = new Float64Array(width).fill(Infinity),
    curr = prev.slice();
  const left = (i: number) => Math.round((i * m) / n) - radius;
  for (let i = 0; i <= n; i++) {
    const base = left(i),
      shift = base - left(i - 1);
    curr.fill(Infinity);
    for (let k = Math.max(0, -base); k < width && k + base <= m; k++) {
      const j = k + base,
        p = k + shift;
      if (!i) {
        curr[k] = j;
        continue;
      }
      const skip = 1 + (prev[p] ?? Infinity),
        extra = 1 + (curr[k - 1] ?? Infinity),
        match = j && similar(a[i - 1], b[j - 1]);
      const diag = j ? (prev[p - 1] ?? Infinity) + (match ? 0 : 1.6) : Infinity;
      curr[k] = Math.min(diag, skip, extra);
      trace[i * width + k] =
        curr[k] === diag ? (match ? 1 : 2) : curr[k] === skip ? 3 : 4;
    }
    [prev, curr] = [curr, prev];
  }
  for (let i = n, j = m; i && j;) {
    const dir = trace[i * width + j - left(i)];
    if (!dir) break;
    if (dir === 1) out[i - 1] = speech[j - 1];
    if (dir !== 3) j--;
    if (dir !== 4) i--;
  }
  return out;
}
export function mapTime(c: Caption, f: (t: number) => number): Caption {
  return {
    ...c,
    start: f(c.start),
    end: f(c.end),
    words: c.words?.map((w) => mapTime(w, f)).filter((w) => w.end > w.start),
  };
}
export function needsRebuild(d: Draft) {
  return (
    d.clips.length > d.panels.length &&
    d.panels.length > 0 &&
    d.captions.some((c) => /^\s*\[panel\s+\d+\s*(?:\||\])/i.test(c.text))
  );
}
export function plannedShots(d: Draft, plan: ReturnType<typeof panelPlan>) {
  return plan.error ? 0 : plan.rows.length || distributeNarration(d).length;
}
export function schedule(
  d: Draft,
  tick?: (n: number, message: string) => void,
) {
  const plan = panelPlan(d);
  if (plan.error) throw Error(plan.error);
  const rows: PlanRow[] = plan.rows.slice();
  const explicit = rows.length > 0;
  if (!explicit) {
    for (const [i, voice] of distributeNarration(d).entries()) {
      rows.push({
        number: i + 1,
        name: "",
        voice,
        subtitle: voice,
        options: {},
      });
    }
  }
  if (!rows.length) throw Error("Add narration text first.");
  const v = d.voice,
    pace = d.pace ?? 1,
    offset = v?.start ?? 0;
  const convert = (t: number) => offset + (t - (v?.trim ?? 0)) / pace;
  const all = rows.flatMap((r) => tokens(r.voice));
  const duration = v
    ? convert(v.length)
    : (rows.at(-1)?.end ?? Math.max(3, rows.length * 2.5, all.length / 2.45));
  if (duration - offset < rows.length * 0.1 - 1e-8)
    throw Error("Recording too short for this many panels.");
  const smart = d.syncMode === "smart" && !!v;
  const pasted = !!rows.at(-1)?.end && !smart;
  const speech = smart
    ? d.transcript
        .map((w) => mapTime(w, convert))
        .filter((w) => w.end > offset && w.start < duration)
    : [];
  const recognized = align(all, speech);
  const matchedCount = recognized.filter(Boolean).length;
  const estimated = smart && matchedCount < all.length * 0.45;
  const matches = estimated ? recognized.map(() => undefined) : recognized;
  tick?.(81, "Synchronizing panels");
  const pauses = d.autoMatch === false ? [] : d.pauses.map(convert);
  const onsets = pauses.filter((t) => t > offset && t < duration);
  const nearest = (t: number) => {
    let lo = 0,
      hi = pauses.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pauses[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return [pauses[lo - 1], pauses[lo]].reduce(
      (best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best),
      t + 0.55,
    );
  };
  const times: number[] = [];
  let last = offset;
  for (let i = 0; i < all.length;) {
    if (matches[i]) {
      times[i] = Math.max(last, matches[i]!.start);
      last = Math.max(times[i], matches[i]!.end);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < all.length && !matches[j]) j++;
    const next = Math.max(last, matches[j]?.start ?? duration);
    for (let k = i; k < j; k++)
      times[k] = last + ((next - last) * (k - i)) / (j - i);
    i = j;
  }
  times.push(duration);
  let at = 0,
    start = 0;
  tick?.(86, "Generating subtitles");
  const cuts = rows.map((row, i) => {
    const first = at;
    at += tokens(row.voice).length;
    let end = pasted
      ? offset + (row.end! * (duration - offset)) / rows.at(-1)!.end!
      : times[at];
    if (!pasted && !matches[at] && v && at < all.length) {
      const near = nearest(end);
      if (onsets.length === rows.length - 1) end = onsets[i];
      else if (Math.abs(near - end) < 0.55 - 1e-8) end = near;
    }
    end =
      i === rows.length - 1
        ? duration
        : Math.min(
            duration - (rows.length - i - 1) * 0.1,
            Math.max(i ? start + 0.1 : offset + 0.1, end),
          );
    const score =
      recognized.slice(first, at).filter(Boolean).length / (at - first);
    const words = tokens(row.subtitle);
    const begin = Math.max(offset, start);
    const wordTimes = words.map((text, j) => {
      const k = first + j,
        step = (end - begin) / words.length;
      const anchor = !pasted && row.voice === row.subtitle && matches[k];
      return {
        text,
        start: anchor
          ? Math.max(begin, anchor.start)
          : smart && !estimated && row.voice === row.subtitle
            ? Math.max(begin, times[k])
            : begin + j * step,
        end: anchor
          ? Math.min(end, anchor.end)
          : smart && !estimated && row.voice === row.subtitle
            ? Math.min(end, times[k + 1])
            : begin + (j + 1) * step,
      };
    });
    // Fill gaps between recognized words without letting unmatched text cross an anchor.
    let cursor = begin;
    for (let j = 0; j < words.length; j++) {
      const word = wordTimes[j];
      word.start = Math.min(end, Math.max(cursor, word.start));
      word.end = Math.min(end, Math.max(word.start, word.end));
      cursor = word.end;
    }
    const captions: Caption[] = [];
    for (let j = 0; j < words.length;) {
      let k = j + 1;
      while (
        k < words.length &&
        k - j < 9 &&
        !/[.!?।。]$/.test(words[k - 1]) &&
        wordTimes[k].start - wordTimes[k - 1].end < 0.65
      )
        k++;
      const group = wordTimes.slice(j, k);
      const from = group[0].start,
        to = group.at(-1)!.end;
      if (to > from)
        captions.push({
          text: words.slice(j, k).join(" "),
          start: from,
          end: to,
          words: group,
        });
      j = k;
    }
    if (row.keyword) {
      const phrase = tokens(row.keyword).map(normalize).filter(Boolean);
      const narration = tokens(row.voice).map(normalize);
      const j = phrase.length
        ? narration.findIndex((_, i) =>
            phrase.every((word, k) => narration[i + k] === word),
          )
        : -1;
      const hit = j >= 0 ? matches[first + j] : undefined;
      const anchored = hit && hit.start >= begin && hit.start < end;
      row.options.cueReview = j < 0;
      row.options.cueEstimated = j >= 0 && !anchored;
      const onset = anchored
        ? hit.start
        : j >= 0
          ? begin + ((end - begin) * j) / narration.length
          : begin;
      row.options.cueOffset = onset - start;
    }
    const cut = {
      row,
      start,
      end,
      captions,
      confidence: smart ? score : undefined,
      sourceStart: v ? v.trim + (start - offset) * pace : undefined,
    };
    start = end;
    return cut;
  });
  return {
    cuts,
    explicit,
    timing:
      (smart
        ? (estimated ? "Estimated · " : "Speech · ") +
          Math.round((100 * matchedCount) / all.length) +
          "% words matched"
        : pasted
          ? "Pasted timing" +
            (v && Math.abs(duration - rows.at(-1)!.end!) > 0.01
              ? " fitted to audio"
              : "")
          : "Estimated timing") +
      (explicit ? " · Panel markers" : " · Reading order"),
  };
}

// Remap clip-local caption spans after a move, split, duplicate or trim.
export function linkedCaptions(d: Draft, clips: Clip[]) {
  let t = 0;
  const offsets = d.clips.map((c) => {
    const start = t;
    t += c.seconds;
    return { start, c };
  });
  t = 0;
  return clips.flatMap((c, i) => {
    let old = offsets.find((o) => o.c.id === c.id);
    const duplicate = !old;
    if (!old) old = offsets.find((o) => o.c.id === clips[i - 1]?.id);
    const to = t;
    t += c.seconds;
    if (!old) return [];
    const delta =
      duplicate && c.seconds !== old.c.seconds ? clips[i - 1].seconds : 0;
    const from = old.start + delta,
      until = old.start + Math.min(old.c.seconds, delta + c.seconds);
    return d.captions
      .filter((a) => a.end > from + 1e-7 && a.start < until - 1e-7)
      .map((a) => {
        const part = mapTime(
          a,
          (x) => to + Math.max(0, Math.min(until, x) - from),
        );
        if (duplicate) part.id = crypto.randomUUID();
        if (
          part.words?.length &&
          a.text === a.words?.map((w) => w.text).join(" ")
        )
          part.text = part.words.map((w) => w.text).join(" ");
        return part;
      });
  });
}
