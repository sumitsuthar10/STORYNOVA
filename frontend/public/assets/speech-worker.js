// Transformers.js 3.8.1 and its ONNX runtime are served from this origin.
// Only public model files are fetched. PCM never leaves this worker.
import { env, pipeline } from "./transformers.min.js";
env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("./", self.location.href).href;
env.backends.onnx.wasm.numThreads = 1;
self.onmessage = async ({ data: { samples, language, cpu, regions } }) => {
  let gpu = false;
  try {
    const progress_callback = (event) => {
      if (event.status === "progress")
        self.postMessage({
          message:
            event.file + " · " + (event.loaded / 1048576).toFixed(1) + " MB",
          progress: event.progress || 0,
        });
    };
    const create = (device) =>
      pipeline("automatic-speech-recognition", "Xenova/whisper-tiny", {
        device,
        dtype: "q8",
        progress_callback,
      });
    let recognizer;
    if (!cpu && (await navigator.gpu?.requestAdapter().catch(() => null)))
      try {
        recognizer = await create("webgpu");
        gpu = true;
      } catch {
        self.postMessage({ retry: true });
        return;
      }
    recognizer ??= await create("wasm");
    self.postMessage({ message: "Detecting speech", progress: 100 });
    const words = [];
    const chunks = regions?.length
      ? regions
      : [{ start: 0, end: samples.length / 16000, language }];
    for (const [i, region] of chunks.entries()) {
      self.postMessage({
        message: "Detecting speech · " + (i + 1) + " / " + chunks.length,
        progress: 100,
      });
      const result = await recognizer(
        samples.subarray(
          Math.round(region.start * 16000),
          Math.round(region.end * 16000),
        ),
        {
          chunk_length_s: 30,
          stride_length_s: 5,
          task: "transcribe",
          return_timestamps: "word",
          language: region.language || "english",
        },
      );
      for (const {
        text,
        timestamp: [from, to],
      } of result.chunks) {
        const start = region.start + from,
          end = Math.min(
            region.end,
            to == null ? region.end : region.start + to,
          );
        if (text.trim() && Number.isFinite(from) && end > start)
          words.push({ text: text.trim(), start, end });
      }
    }
    if (!words.length) throw Error("No speech detected");
    self.postMessage({ words });
  } catch (e) {
    if (gpu) {
      self.postMessage({ retry: true });
      return;
    }
    self.postMessage({ error: String(e.message || e) });
  }
};
