import { blobURL } from "./device/urls";
export const deviceMode = process.env.NEXT_PUBLIC_DEVICE === "1";
import { create } from "zustand";
export type Panel = {
  id: string;
  page: string;
  box: [number, number, number, number];
};
export type Page = {
  file: string;
  width: number;
  height: number;
  name: string;
};
export type Track = {
  peaks?: number[];
  file: string;
  name: string;
  length: number;
  volume: number;
  start: number;
  trim: number;
  mute: boolean;
};
export type Clip = {
  sourceStart?: number;
  confidence?: number;
  cueOffset?: number;
  cueReview?: boolean;
  cueEstimated?: boolean;
  sourceEnd?: number;
  match?: string;
  tone?: string;
  cue?: string;
  cueVolume?: number;
  sceneName?: string;
  voiceText?: string;
  id: string;
  panel: string;
  seconds: number;
  motion: string;
  transition: string;
  transitionSeconds?: number;
  effect: string;
  brightness: number;
  contrast: number;
  saturation: number;
  zoom: number;
  focus: [number, number];
  overlay: string;
};
export type Caption = {
  id?: string;
  words?: Caption[];
  start: number;
  end: number;
  text: string;
};
export type Draft = {
  automaticTimeline?: boolean | "pending";
  syncMode?: "smart" | "fast" | "manual";
  speechLanguage?: string;
  linked?: boolean;
  timingLocked?: boolean;
  karaoke?: boolean;
  transcriptLanguage?: string;
  title: string;
  series: string;
  size: number;
  fps: number;
  language: string;
  ratio: string;
  order: string;
  style: string;
  intensity: number;
  script: string;
  panelNotes?: string;
  panelStyles?: Record<string, string>;
  usePanelTimes?: boolean;
  pages: Page[];
  panels: Panel[];
  clips: Clip[];
  voice: Track | null;
  pace?: number;
  music: Track | null;
  sounds: Track[];
  duck: boolean;
  normalize: boolean;
  burn: boolean;
  boxed: boolean;
  font: string;
  fontSize: number;
  position: string;
  color: string;
  rights: Record<string, boolean | string>;
  captions: Caption[];
  timing: string;
  autoMatch?: boolean;
  transcript: Caption[];
  pauses: number[];
  archived: boolean;
};
export type Project = {
  id: string;
  data: Draft;
  revision: number;
  updated: number;
};
export type Job = {
  id: string;
  project: string;
  kind: string;
  progress: number;
  state: string;
  message: string;
  started: number;
  updated: number;
  result: {
    revision?: number;
    files?: string[];
    encoder?: string;
    seconds?: number;
    width?: number;
    height?: number;
  };
};
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
export const total = (d: Draft) =>
  d.clips.reduce((sum, c) => sum + c.seconds, 0);
export const time = (n: number) =>
  Math.floor(n / 60) + ":" + String(Math.floor(n % 60)).padStart(2, "0");
export const bytes = (n: number) =>
  n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : (n / 1e6).toFixed(1) + " MB";
export const endpoint = () =>
  sessionStorage.worker ||
  "http://127.0.0.1:" + (process.env.NEXT_PUBLIC_API_PORT || 8000);
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  if (deviceMode)
    return (await import("./device/library")).request(
      path,
      method,
      data,
    ) as Promise<T>;
  const form = data instanceof FormData;
  const r = await fetch(endpoint() + "/api/" + path, {
    method,
    headers: {
      "X-Studio": "1",
      ...(!form && data !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(sessionStorage.keyToken
        ? { Authorization: "Bearer " + sessionStorage.keyToken }
        : {}),
    },
    body: form ? data : JSON.stringify(data),
  }).catch(() => {
    throw Error(
      "Worker unavailable. Check the launcher or connect a worker in Settings.",
    );
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({ detail: r.statusText }));
    throw Error(
      typeof e.detail === "string"
        ? e.detail
        : e.detail?.[0]?.msg || r.statusText,
    );
  }
  return r.json();
}
export const connect = async () => {
  const h = await api<{ ticket: string }>("health");
  sessionStorage.ticket = h.ticket;
};
const auth = () => "ticket=" + (sessionStorage.ticket || "");
export const source = (p: string, file: string, small = false) =>
  deviceMode
    ? blobURL(p, file)
    : endpoint() +
      "/api/projects/" +
      p +
      "/file/" +
      file +
      "?small=" +
      small +
      "&" +
      auth();
export const output = (id: string, file = "video.mp4", save = false) =>
  deviceMode
    ? blobURL(id, file)
    : endpoint() +
      "/api/jobs/" +
      id +
      "/output?file=" +
      file +
      "&download=" +
      save +
      "&" +
      auth();
export function follow(j: Job, show: (j: Job) => void) {
  if (deviceMode)
    return import("./device/library").then((m) => m.execute(j, show));
  return new Promise<Job>((resolve, reject) => {
    let done = false,
      timer: ReturnType<typeof setTimeout>;
    const socket = new WebSocket(
      endpoint().replace(/^http/, "ws") + "/ws/jobs/" + j.id,
    );
    function update(v: Job) {
      if (done) return;
      show(v);
      if (["queued", "running"].includes(v.state)) return;
      done = true;
      clearTimeout(timer);
      socket.close();
      if (v.state === "done") resolve(v);
      else reject(Error(v.message));
    }
    socket.onopen = () => {
      if (sessionStorage.keyToken) socket.send(sessionStorage.keyToken);
    };
    socket.onmessage = (e) => update(JSON.parse(e.data));
    async function poll() {
      if (done) return;
      try {
        update(await api<Job>("jobs/" + j.id));
        if (!done) timer = setTimeout(poll, 2000);
      } catch (e) {
        socket.close();
        reject(e);
      }
    }
    timer = setTimeout(poll, 1800);
    update(j);
  });
}
export const presets = [
  "Cinematic",
  "Action",
  "Emotional",
  "Horror",
  "Comedy",
  "Clean",
  "Manhwa",
  "Shorts",
];
export const useEditor = create<{
  index: number;
  select: (i: number) => void;
  zoom: number;
  scale: (n: number) => void;
}>((set) => ({
  index: 0,
  select: (index) => set({ index }),
  zoom: 46,
  scale: (zoom) => set({ zoom }),
}));
