import type { Caption, Draft } from "../api";
import { panelPlan, plainLines } from "../panel-plan";
import type { Tick } from "./media";
export function speechHints(d: Draft) {
  const rows = panelPlan(d).rows;
  const lines = rows.length ? rows.map((r) => r.voice) : plainLines(d.script);
  const choose = (text: string) =>
    d.speechLanguage || (/[\u0900-\u097f]/.test(text) ? "hindi" : "english");
  const language = choose(lines.join(" "));
  const regions =
    lines.length === d.pauses.length + 1 && lines.length > 1
      ? lines.map((text, i) => ({
          start: i ? Math.max(0, d.pauses[i - 1] - 0.14) : 0,
          end: i < d.pauses.length ? d.pauses[i] - 0.14 : d.voice!.length,
          language: choose(text),
        }))
      : undefined;
  const split =
    regions?.some((r) => r.language !== language) &&
    regions.every((r) => r.end - r.start > 0.4)
      ? regions
      : undefined;
  return {
    language,
    regions: split,
    key: split?.map((r) => r.language).join("/") || language,
  };
}
export async function recognize(
  d: Draft,
  blob: Blob,
  tick: Tick,
  signal: AbortSignal,
  cpu = false,
): Promise<void> {
  const { language, regions, key } = speechHints(d);
  if (d.transcript.length && d.transcriptLanguage === key) return;
  tick(4, "Analyzing voiceover");
  const decoded = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(
    await blob.arrayBuffer(),
  );
  signal.throwIfAborted();
  const samples = decoded.getChannelData(0).slice();
  const worker = new Worker("/assets/speech-worker.js", { type: "module" });
  let cancel: () => void;
  try {
    tick(8, "Loading Whisper Tiny");
    d.transcript = await new Promise<Caption[]>((resolve, reject) => {
      cancel = () => reject(Error("Cancelled"));
      signal.addEventListener("abort", cancel, { once: true });
      worker.onerror = () =>
        reject(Error("Speech worker unavailable. Try Fast Sync."));
      worker.onmessage = ({ data }) => {
        if (signal.aborted) return;
        if (data.retry && !cpu) {
          worker.terminate();
          resolve(
            recognize(d, blob, tick, signal, true).then(() => d.transcript),
          );
          return;
        }
        if (data.error)
          reject(
            Error("Speech recognition failed. Try Fast Sync. " + data.error),
          );
        else if (data.words) resolve(data.words);
        else
          tick(
            Math.min(74, 10 + Math.floor(data.progress * 0.6)),
            data.message,
          );
      };
      worker.postMessage({ samples, language, cpu, regions }, [samples.buffer]);
    });
    d.transcriptLanguage = key;
  } finally {
    signal.removeEventListener("abort", cancel!);
    worker.terminate();
  }
}
