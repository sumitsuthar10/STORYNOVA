import { panelPlan } from "../panel-plan";
import { uid, type Project, type Panel, type Draft, type Clip } from "../api";
import styles from "../scene-styles.json";

export type Tick = (percent: number, message: string) => void;
export function detect(
  image: ImageBitmap | HTMLCanvasElement,
  page: string,
  order: string,
): Panel[] {
  const cv = document.createElement("canvas"),
    w = (cv.width = 400),
    h = (cv.height = Math.max(
      1,
      Math.min(1200, Math.round((400 * image.height) / image.width)),
    ));
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  const rows = new Uint16Array(h),
    cols = new Uint16Array(w);
  for (let i = 0; i < w * h; i++)
    if (data[4 * i] + data[4 * i + 1] + data[4 * i + 2] < 695) {
      cols[i % w]++;
      rows[Math.floor(i / w)]++;
    }
  function cuts(values: Uint16Array) {
    const n = values.length,
      bounds = [0];
    for (let i = 0; i < n; i++) {
      if (values[i] > 1) continue;
      const a = i;
      while (i < n && values[i] <= 1) i++;
      const mid = (a + i) / 2;
      if (
        i < n &&
        a > 0 &&
        i - a >= Math.max(3, n * 0.012) &&
        mid - bounds.at(-1)! > n * 0.13 &&
        mid < n * 0.87
      )
        bounds.push(mid);
    }
    return bounds.map((b, i) => [b / n, ((bounds[i + 1] ?? n) - b) / n]);
  }
  const xs = cuts(cols),
    ys = cuts(rows);
  if (order === "Manga") xs.reverse();
  return ys.flatMap(([y, b]) =>
    xs.map(([x, a]) => ({
      id: uid(),
      page,
      box: [x, y, a, b] as Panel["box"],
    })),
  );
}
function pages(spec: string, n: number) {
  const selected = new Set<number>();
  for (const range of (spec.trim() || "1-" + n).split(",")) {
    const m = range.trim().match(/^(\d+)(?:-(\d+))?$/),
      a = Number(m?.[1]),
      b = Number(m?.[2] ?? a);
    if (!a || a > b || b > n || b - a >= 300)
      throw Error("Choose up to 300 pages, for example 1-5,8.");
    for (let i = a; i <= b; i++) selected.add(i);
  }
  if (selected.size > 300) throw Error("Import up to 300 pages at once.");
  return [...selected];
}
export async function ingest(
  p: Project,
  f: File,
  params: URLSearchParams,
  files: Map<string, Blob>,
  tick: Tick,
) {
  if (!f.size || f.size > 250 * 1024 * 1024)
    throw Error("Choose a nonempty file up to 250 MB.");
  const role = params.get("role") || "art",
    spec = params.get("pages") || "",
    d = p.data;
  if (role === "script") {
    if (f.size > 400000 || !/\.(txt|md)$/i.test(f.name))
      throw Error("Use a text or Markdown script under 400 KB.");
    d.script = await f.text();
    return;
  }
  if (role !== "art") {
    const ctx = new OfflineAudioContext(1, 1, 24000);
    const decoded = await ctx.decodeAudioData(await f.arrayBuffer());
    const file = uid(),
      samples = decoded.getChannelData(0),
      peaks: number[] = [];
    const step = Math.ceil(samples.length / 1600);
    for (let i = 0; i < samples.length; i += step) {
      let peak = 0;
      for (let j = i; j < Math.min(samples.length, i + step); j++)
        peak = Math.max(peak, Math.abs(samples[j]));
      peaks.push(peak);
    }
    const track = {
      file,
      name: f.name,
      length: decoded.duration,
      volume: role === "music" ? 0.15 : 1,
      trim: 0,
      start: 0,
      mute: false,
      peaks,
    };
    if (role === "voice") {
      d.voice = track;
      d.transcript = [];
      d.pauses = [];
      let start = 0;
      for (let i = 0; i < peaks.length; i++)
        if (peaks[i] > 0.025) {
          if (((i - start) * step) / 24000 > 0.35 && start > 0)
            d.pauses.push(((i + start) * step) / 48000);
          start = i + 1;
        }
    } else if (role === "music") d.music = track;
    else d.sounds.push(track);
    files.set(p.id + "/" + file, f);
    return;
  }
  async function add(blob: Blob, name: string, cv?: HTMLCanvasElement) {
    const hash = Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()),
      ),
    ).join(".");
    const tagged = d as Draft & { hashes?: string[] };
    tagged.hashes ??= [];
    if (tagged.hashes.includes(hash)) return;
    const image = cv || (await createImageBitmap(blob));
    try {
      const { width, height } = image;
      if (width * height > 40000000)
        throw Error("Image exceeds 40 megapixels.");
      const file = uid();
      d.pages.push({ file, name, width, height });
      d.panels.push(...detect(image, file, d.order));
      files.set(p.id + "/" + file, blob);
      tagged.hashes.push(hash);
    } finally {
      if ("close" in image) image.close();
    }
  }
  if (/\.pdf$/i.test(f.name)) {
    const pdf = await import("pdfjs-dist");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
    const task = pdf.getDocument({
      data: await f.arrayBuffer(),
      isEvalSupported: false,
    } as Parameters<typeof pdf.getDocument>[0]);
    try {
      const doc = await task.promise,
        selected = pages(spec, doc.numPages);
      for (const [i, n] of selected.entries()) {
        tick(Math.round((90 * i) / selected.length), "Reading page " + n);
        const page = await doc.getPage(n),
          base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: Math.min(2, 3600 / Math.max(base.width, base.height)),
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ viewport, canvas }).promise;
        const blob = await new Promise<Blob>((ok, fail) =>
          canvas.toBlob(
            (b) => (b ? ok(b) : fail(Error("PDF page too large"))),
            "image/jpeg",
            0.95,
          ),
        );
        await add(blob, f.name + " · " + n, canvas);
        page.cleanup();
        canvas.width = 0;
      }
    } finally {
      await task.destroy();
    }
  } else if (/\.(zip|cbz)$/i.test(f.name)) {
    const { unzipSync } = await import("fflate");
    let bytes = 0,
      count = 0;
    const entries = unzipSync(new Uint8Array(await f.arrayBuffer()), {
      filter(meta) {
        if (
          !/\.(jpg|jpeg|png|webp)$/i.test(meta.name) ||
          meta.name.includes("..")
        )
          return false;
        bytes += meta.originalSize;
        if (++count > 300 || bytes > 200e6 || meta.originalSize > 40e6)
          throw Error("Archive too large. Split into smaller files.");
        return true;
      },
    });
    const keys = Object.keys(entries).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
    for (const n of pages(spec, keys.length)) {
      const key = keys[n - 1];
      tick(Math.round((90 * n) / keys.length), "Reading " + key);
      await add(
        new Blob([new Uint8Array(entries[key])], {
          type: /\.png$/i.test(key)
            ? "image/png"
            : /\.webp$/i.test(key)
              ? "image/webp"
              : "image/jpeg",
        }),
        key,
      );
    }
  } else {
    if (!/\.(png|jpe?g|webp)$/i.test(f.name))
      throw Error("Choose an image, PDF or comic archive.");
    await add(f, f.name);
  }
  if (!files.size) throw Error("No new pages");
  if (d.clips.length)
    d.timing = "New pages added. Rebuild the timeline to include them.";
}

export function build(d: Draft, shots: boolean) {
  const n = d.panels.length;
  if (shots && !n) throw Error("Add pages first.");
  const script = d.script.replaceAll("**", "");
  const scenes = script
    .split(/(?=^\s*Panel[ \t]+\d+\b)/gim)
    .filter((s) => /voiceover\s*:/i.test(s));
  const plan = panelPlan(d);
  if (plan.error) throw Error(plan.error);
  const groups = plan.rows.length
    ? plan.rows.map((r) => ({
        text: r.voice,
        ids: [r.number - 1],
        name: r.name,
        preset: r.options,
      }))
    : scenes.length
      ? scenes.map((s) => {
          const h = s.match(/Panel\s+(\d+)[ —–:-]*(.*)/i),
            voice = s.match(/voiceover:\s*(.+)/i);
          const notes = s.match(/editing:\s*(.+)/i)?.[1] || "";
          const style =
            Object.keys(styles).find((k) =>
              notes.toLowerCase().includes(k.toLowerCase()),
            ) ||
            (/fog|heartbeat/i.test(notes)
              ? "Dark Arrival"
              : /glow|shake/i.test(notes)
                ? "Power Reveal"
                : /sepia/i.test(notes)
                  ? "Flashback"
                  : "");
          return {
            text: voice?.[1].replace(/[“”"]/g, "") || "",
            ids: [Number(h?.[1]) - 1],
            name: h?.[2],
            preset: styles[style as keyof typeof styles],
          };
        })
      : script
          .replace(/\[SCENE\s+\d+\]/gi, "\n")
          .split(/(?=\[PANEL\s+\d+)/i)
          .flatMap((s) => {
            const m = s.match(/\[PANEL\s+(\d+)(?:\s*-\s*(\d+))?\]/i);
            if (
              m &&
              (+m[1] < 1 || +(m[2] || m[1]) > n || +(m[2] || m[1]) < +m[1])
            )
              throw Error("Check the panel range.");
            return (
              m ? [s.replace(m[0], "")] : s.split(/(?<=[.!?।。])\s+|\n+/)
            ).map((text) => ({
              text: text.trim(),
              ids: m
                ? Array.from(
                    { length: +(m[2] || m[1]) - +m[1] + 1 },
                    (_, i) => +m[1] - 1 + i,
                  )
                : [],
              name: "",
              preset: undefined,
            }));
          });
  const lines = groups.filter((x) => x.text);
  if (!lines.length) throw Error("Paste your script first.");
  const words = lines.map((x) => x.text.split(/\s+/).length),
    sum = words.reduce((a, b) => a + b);
  const pace = d.pace ?? 1,
    duration = d.voice
      ? (d.voice.length - d.voice.trim) / pace + d.voice.start
      : Math.max(3, n * 2.5, sum / 2.45);
  let start = 0,
    read = 0;
  const clips: Clip[] = [];
  d.captions = lines.map(({ text, ids, name, preset }, i) => {
    read += words[i];
    let end = (duration * read) / sum;
    if (d.voice && d.autoMatch !== false && i < lines.length - 1) {
      const candidates = d.pauses
        .map((t) => (t - d.voice!.trim) / pace + d.voice!.start)
        .filter(
          (t) =>
            t > start + 0.1 && t < duration - 0.1 && Math.abs(t - end) < 0.55,
        );
      end =
        candidates.sort((a, b) => Math.abs(a - end) - Math.abs(b - end))[0] ??
        end;
    }
    if (!plan.rows[0]?.end && duration < lines.length * 0.1)
      throw Error("Recording too short for this many lines.");
    end = Math.min(
      duration - (lines.length - i - 1) * 0.1,
      Math.max(start + 0.1, end),
    );
    const row = plan.rows[i];
    if (row?.end != null) {
      start = row.start!;
      end = row.end;
    }
    const caption = { text: row?.subtitle ?? text, start, end };
    if (shots) {
      const a = Math.floor((i * n) / lines.length),
        b = Math.floor(((i + 1) * n) / lines.length);
      const order = ids.length
        ? ids
        : Array.from({ length: Math.max(1, b - a) }, (_, j) => a + j);
      const seconds = (end - start) / order.length;
      if (seconds < 0.09999)
        throw Error(
          "This scene is too short. Use fewer panels or a longer recording.",
        );
      for (const k of order) {
        if (!d.panels[k]) throw Error("Panel number outside this project");
        const [motion, transition, effect] = (
          {
            Clean: ["Still", "Cut", "None"],
            Action: ["Shake", "Flash", "Speed lines"],
            Horror: ["Zoom in", "Fade", "Fog"],
            Manhwa: ["Down", "Fade", "None"],
            Emotional: ["Zoom out", "Fade", "None"],
            Comedy: ["Focus", "Cut", "None"],
            Shorts: ["Zoom in", "Cut", "None"],
          } as Record<string, string[]>
        )[d.style] || [
          ["Zoom in", "Right", "Zoom out"][clips.length % 3],
          "Fade",
          "Dust",
        ];
        clips.push({
          id: uid(),
          panel: d.panels[k].id,
          seconds,
          motion,
          transition,
          effect,
          brightness: d.style === "Horror" ? -0.16 : 0,
          contrast: 1,
          saturation: 1,
          focus: [0.5, 0.5],
          zoom: 1,
          overlay: "",
          match: ids.length ? "Script marker" : "Estimated · reading order",
          sceneName: name,
          voiceText: row?.voice,
          ...preset,
        });
      }
    }
    start = end;
    return caption;
  });
  if (shots) {
    d.clips = clips;
    if (d.style === "Shorts") d.ratio = "9:16";
  }
  d.timing = plan.rows[0]?.end
    ? "Pasted timing · Panel numbers"
    : "Estimated timing · " +
      (lines.some((l) => l.ids.length) ? "Panel markers" : "Reading order");
}
