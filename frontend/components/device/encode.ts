import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  WebMOutputFormat,
  Output,
  canEncodeVideo,
  canEncodeAudio,
} from "mediabunny";
import { type Draft, total, type Track } from "../api";
import { blobURL } from "./urls";
import type { Tick } from "./media";
import { paint, transition, caption } from "./paint";

async function support(
  webm: boolean,
  width: number,
  height: number,
  fps: number,
) {
  const video = webm ? "vp9" : "avc",
    audio = webm ? "opus" : "aac";
  if (!isSecureContext || !window.VideoEncoder || !window.AudioEncoder)
    return null;
  if (
    !(await canEncodeAudio(audio, {
      numberOfChannels: 2,
      sampleRate: 48000,
      bitrate: 128000,
    }))
  )
    return null;
  const bitrate = Math.round(Math.max(1500000, width * height * 0.12 * fps));
  for (const hardwareAcceleration of [
    "prefer-hardware",
    "no-preference",
    "prefer-software",
  ] as const) {
    const settings = {
      width,
      height,
      frameRate: fps,
      hardwareAcceleration,
      bitrate,
    };
    if (await canEncodeVideo(video, settings))
      return { video, audio, hardwareAcceleration, bitrate } as const;
  }
  return null;
}
export async function capabilities() {
  const modes = [];
  for (const webm of [false, true]) {
    const result = await support(webm, 1280, 720, 30);
    if (result)
      modes.push(
        (webm ? "WebM" : "MP4") +
          " · " +
          (result.hardwareAcceleration === "prefer-hardware"
            ? "hardware preference supported"
            : "browser encoder"),
      );
  }
  return (
    modes.join(" / ") ||
    "No compatible WebCodecs encoder found. Try current desktop Chrome over HTTPS."
  );
}
function sound(
  ctx: OfflineAudioContext,
  t: number,
  hz: number,
  level: number,
  tail: number,
  end: number,
) {
  if (t >= end) return;
  const node = ctx.createOscillator(),
    gain = ctx.createGain();
  node.frequency.setValueAtTime(hz, t);
  node.frequency.exponentialRampToValueAtTime(hz * 0.76, t + 0.14);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.00001, t + tail);
  node.connect(gain).connect(ctx.destination);
  node.start(t);
  node.stop(Math.min(end, t + tail));
}
async function mix(d: Draft, id: string, seconds: number) {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * 48000), 48000);
  const bus = ctx.createDynamicsCompressor();
  bus.threshold.value = d.normalize ? -20 : -3;
  bus.connect(ctx.destination);
  async function add(track: Track | null, kind: string) {
    if (!track || track.mute || track.start >= seconds) return;
    const node = ctx.createBufferSource();
    node.buffer = await ctx.decodeAudioData(
      await (await fetch(blobURL(id, track.file))).arrayBuffer(),
    );
    const gain = ctx.createGain();
    gain.gain.value =
      track.volume *
      (kind === "music" && d.duck && d.voice && !d.voice.mute ? 0.32 : 1);
    node.loop = kind === "music";
    if (kind === "voice") {
      node.playbackRate.value = d.pace ?? 1;
      const low = ctx.createBiquadFilter(),
        high = ctx.createBiquadFilter();
      low.type = "lowshelf";
      low.frequency.value = 215;
      high.type = "highshelf";
      high.frequency.value = 3000;
      let start = 0;
      for (const clip of d.clips) {
        const [bass, treble] = (
          {
            Deep: [6, -3],
            Powerful: [4, 3],
            Warm: [3, -2],
            Bright: [-1, 5],
            Distant: [-9, -7],
          } as Record<string, number[]>
        )[clip.tone || ""] || [0, 0];
        low.gain.setTargetAtTime(bass, start, 0.01);
        high.gain.setTargetAtTime(treble, start, 0.01);
        start += clip.seconds;
      }
      low.connect(high).connect(gain);
      if (
        d.linked &&
        d.clips.length &&
        d.clips.every((c) => c.sourceStart != null)
      ) {
        gain.connect(bus);
        let t = 0;
        for (const c of d.clips) {
          const part = ctx.createBufferSource(),
            pace = d.pace ?? 1;
          part.buffer = node.buffer;
          part.playbackRate.value = pace;
          part.connect(low);
          const from = c.sourceStart!,
            delay = Math.max(0, (track.trim - from) / pace);
          if (delay < c.seconds && from < track.length) {
            part.start(t + delay, Math.max(track.trim, from));
            part.stop(
              t +
                Math.min(
                  c.seconds,
                  ((c.sourceEnd ?? track.length) - from) / pace,
                ),
            );
          }
          t += c.seconds;
        }
        return;
      }
      node.connect(low);
    } else node.connect(gain);
    gain.connect(bus);
    node.start(track.start, track.trim);
  }
  await add(d.voice, "voice");
  await add(d.music, "music");
  for (const s of d.sounds) await add(s, "sound");
  let start = 0;
  for (const c of d.clips) {
    const v = c.cueVolume ?? 0.25,
      end = start + c.seconds;
    const cue = start + Math.min(c.cueOffset ?? 0, c.seconds);
    if (c.cue === "Heartbeat")
      for (let t = cue; t < end; t += 0.93) {
        sound(ctx, t, 80, v, 0.32, end);
        sound(ctx, t + 0.19, 95, v * 0.6, 0.23, end);
      }
    if (c.cue === "Bass impact") sound(ctx, cue, 84, v, 0.8, end);
    if (c.cue === "Chime") sound(ctx, cue, 800, v * 0.6, 1, end);
    start = end;
  }
  return ctx.startRendering();
}
function stamp(s: number) {
  return new Date(Math.round(s * 1000)).toISOString().slice(11, 23);
}
function canvas(w: number, h: number) {
  const el = document.createElement("canvas");
  el.width = w;
  el.height = h;
  const ctx = el.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Canvas unavailable. Try a lower resolution.");
  return ctx;
}
export async function encode(
  d: Draft,
  id: string,
  preview: boolean,
  codec: string,
  tick: Tick,
) {
  const n = preview ? 480 : d.size,
    [a, b] = d.ratio.split(":").map(Number);
  const width = Math.round((n * a) / Math.min(a, b) / 2) * 2,
    height = Math.round((n * b) / Math.min(a, b) / 2) * 2;
  const fps = d.fps,
    seconds = total(d);
  if (!seconds) throw Error("Build a timeline first");
  let webm = codec === "webm",
    config = await support(webm, width, height, fps);
  if (!config && preview) {
    webm = true;
    config = await support(true, width, height, fps);
  }
  if (!config)
    throw Error(
      "Encoding unavailable for this format. Use desktop Chrome over HTTPS, try WebM or lower the resolution.",
    );
  const { video, audio, hardwareAcceleration, bitrate } = config;
  const estimate = await navigator.storage?.estimate?.();
  if (
    estimate?.quota &&
    estimate.quota - (estimate.usage || 0) < (seconds * (bitrate + 128000)) / 8
  )
    throw Error(
      "The estimated video exceeds available browser storage. Remove unused exports or lower the resolution.",
    );
  if (
    ((seconds * (bitrate + 128000)) / 8 > 550e6 || seconds > 900) &&
    !confirm(
      "This video may use a lot of memory and slow down this device. Render anyway?",
    )
  )
    throw Error("Cancelled");
  const target = new BufferTarget(),
    out = new Output({
      target,
      format: webm
        ? new WebMOutputFormat()
        : new Mp4OutputFormat({ fastStart: "in-memory" }),
    });
  const frame = canvas(width, height),
    art = canvas(width, height),
    previous = canvas(width, height);
  const videoSource = new CanvasSource(frame.canvas, {
    codec: video,
    bitrate,
    hardwareAcceleration,
    keyFrameInterval: 2,
  });
  const audioSource = new AudioBufferSource({ codec: audio, bitrate: 128000 });
  out.addVideoTrack(videoSource, { frameRate: fps });
  out.addAudioTrack(audioSource);
  tick(2, "Mixing audio on this device");
  const track = await mix(d, id, seconds);
  await out.start();
  try {
    let current = 0,
      start = 0,
      audioStart = 0;
    const count = Math.ceil(seconds * fps - 1e-7);
    const panels = new Map(d.panels.map((p) => [p.id, p]));
    for (const c of d.clips) {
      const panel = panels.get(c.panel)!;
      const image = await createImageBitmap(
        await (await fetch(blobURL(id, panel.page))).blob(),
      );
      const end = start + c.seconds;
      try {
        while (current < Math.ceil(end * fps - 1e-7)) {
          const t = current / fps,
            local = Math.max(0, t - start);
          if (current % 4 === 0) {
            tick(
              4 + Math.floor((current * 93) / count),
              "Encoding frame " + (current + 1) + " of " + count,
            );
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
          paint(art, image, panel, c, d, local);
          transition(frame, previous.canvas, art.canvas, c, local);
          caption(frame, c, d, t);
          await videoSource.add(t, 1 / fps);
          if (t >= audioStart / 48000 || current === count - 1) {
            const len =
              current === count - 1
                ? track.length - audioStart
                : Math.min(48000, track.length - audioStart);
            if (len > 0) {
              const chunk = new AudioBuffer({
                numberOfChannels: 2,
                length: len,
                sampleRate: 48000,
              });
              for (let channel = 0; channel < 2; channel++)
                chunk
                  .getChannelData(channel)
                  .set(
                    track
                      .getChannelData(channel)
                      .subarray(audioStart, audioStart + len),
                  );
              await audioSource.add(chunk);
              audioStart += len;
            }
          }
          current++;
        }
      } finally {
        image.close();
      }
      previous.drawImage(art.canvas, 0, 0);
      start = end;
    }
    tick(98, "Finalizing on this device");
    await out.finalize();
  } catch (e) {
    await out.cancel().catch(() => {});
    throw e;
  }
  const files = new Map<string, Blob>();
  const ext = webm ? "webm" : "mp4";
  files.set(
    "video." + ext,
    new Blob([target.buffer!], { type: "video/" + ext }),
  );
  for (const type of ["srt", "vtt"]) {
    const ts = (n: number) => stamp(n).replace(".", type === "srt" ? "," : ".");
    const text =
      (type === "vtt" ? "WEBVTT\n\n" : "") +
      d.captions
        .map((c, i) =>
          [i + 1, ts(c.start) + " --> " + ts(c.end), c.text].join("\n"),
        )
        .join("\n\n");
    files.set("captions." + type, new Blob([text], { type: "text/plain" }));
  }
  return {
    files,
    width,
    height,
    seconds,
    encoder:
      "On device · WebCodecs " +
      video +
      " · " +
      (hardwareAcceleration === "prefer-hardware"
        ? "hardware requested"
        : "browser encoder"),
  };
}
