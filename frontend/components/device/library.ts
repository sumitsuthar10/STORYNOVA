import { openDB } from "idb";
import { uid, type Project, type Draft, type Job } from "../api";
import { register, forget, blobURL } from "./urls";
import { build, ingest, detect } from "./media";

import { libraryName } from "./scope";
const db = openDB(libraryName(), 1, {
  upgrade(database) {
    for (const store of ["projects", "files", "jobs"])
      database.createObjectStore(store);
  },
});
const now = () => Date.now() / 1000;
const pending = new Map<
  string,
  { file?: File; params: URLSearchParams; controller: AbortController }
>();
const range = (id: string) => IDBKeyRange.bound(id + "/", id + "/\uffff");
async function hydrate(id: string) {
  const store = await db;
  for (const key of await store.getAllKeys("files", range(id))) {
    const file = String(key);
    if (!blobURL(id, file.slice(id.length + 1))) {
      const blob = await store.get("files", key);
      if (blob) register(file, blob);
    }
  }
}
async function remove(project?: string, job?: string) {
  const tx = (await db).transaction(["projects", "files", "jobs"], "readwrite");
  const files = tx.objectStore("files"),
    jobs = tx.objectStore("jobs");
  const ids: string[] = [];
  if (project) {
    ids.push(project);
    await tx.objectStore("projects").delete(project);
  }
  for (const j of await jobs.getAll()) {
    if (project ? j.project === project : j.id === job) {
      ids.push(j.id);
      await jobs.delete(j.id);
    }
  }
  for (const id of ids) {
    for (const key of await files.getAllKeys(range(id))) forget(String(key));
    await files.delete(range(id));
  }
  await tx.done;
}
async function commit(p: Project, files: Map<string, Blob>, job?: Job) {
  const tx = (await db).transaction(["projects", "jobs", "files"], "readwrite");
  const store = tx.objectStore("projects");
  if ((await store.get(p.id))?.revision !== p.revision)
    throw Error("This project changed in another tab. Reload it.");
  if (job) await tx.objectStore("jobs").put(job, job.id);
  else
    await store.put({ ...p, revision: p.revision + 1, updated: now() }, p.id);
  for (const [name, blob] of files)
    await tx.objectStore("files").put(blob, name);
  await tx.done;
  for (const [name, blob] of files) register(name, blob);
}
export async function request(path: string, method: string, data?: unknown) {
  const store = await db;
  const [route, query] = path.split("?"),
    params = new URLSearchParams(query);
  const [group, id, action] = route.split("/");
  if (route === "health") return { ticket: "" };
  if (route === "system/info") return { whisper: false };
  if (route === "system/storage") {
    const usage = (await navigator.storage?.estimate?.()) || {};
    let projects = 0,
      exports = 0;
    const ids = new Set(await store.getAllKeys("projects"));
    for (const key of await store.getAllKeys("files")) {
      const size = (await store.get("files", key))?.size || 0;
      if (ids.has(String(key).split("/")[0])) projects += size;
      else exports += size;
    }
    return {
      projects,
      exports,
      cache: 0,
      free: Math.max(0, (usage.quota || 0) - (usage.usage || 0)),
      path: "This browser · local device storage",
    };
  }
  if (group === "jobs") {
    if (!id) {
      const jobs: Job[] = await store.getAll("jobs");
      if (!params.has("summary"))
        await Promise.all(jobs.map((j) => hydrate(j.id)));
      return jobs.sort((a, b) => b.updated - a.updated);
    }
    if (action === "cancel") {
      pending.get(id)?.controller.abort();
      return {};
    }
    if (action === "output" && method === "DELETE")
      return remove(undefined, id);
  }
  if (group !== "projects") throw Error("Unsupported browser operation");
  if (!id && method === "GET") {
    const rows: Project[] = await store.getAll("projects");
    for (const p of rows)
      if (p.data.pages[0]) {
        const file = p.data.pages[0].file,
          key = p.id + "/" + file;
        if (!blobURL(p.id, file)) register(key, await store.get("files", key));
      }
    return rows.sort((a, b) => b.updated - a.updated);
  }
  if (!id) {
    const p = {
      id: uid(),
      updated: now(),
      revision: 1,
      data: {
        title: "Untitled",
        series: "",
        ratio: "16:9",
        language: "Auto",
        style: "Cinematic",
        order: "Manga",
        size: 1080,
        fps: 30,
        intensity: 65,
        voice: null,
        music: null,
        sounds: [],
        clips: [],
        captions: [],
        transcript: [],
        pages: [],
        panels: [],
        pauses: [],
        rights: {},
        script: "",
        timing: "",
        duck: true,
        normalize: false,
        burn: true,
        boxed: false,
        font: "Arial",
        fontSize: 18,
        color: "#ffffff",
        position: "Bottom",
        archived: false,
        ...(data as object),
      },
    };
    await store.add("projects", p, p.id);
    return p;
  }
  const p: Project = await store.get("projects", id);
  if (!p)
    throw Error(
      "Project unavailable in this browser. Open Projects to choose another.",
    );
  if (method === "GET") {
    await hydrate(id);
    return p;
  }
  if (method === "DELETE") return remove(id);
  if (method === "PATCH") {
    p.revision = Number(params.get("revision"));
    p.data = data as Draft;
    await commit(p, new Map());
    return store.get("projects", id);
  }
  if (action === "duplicate") {
    const copy = uid();
    const tx = store.transaction(["projects", "files"], "readwrite");
    p.data.title += " (copy)";
    await tx
      .objectStore("projects")
      .add({ ...p, id: copy, updated: now() }, copy);
    const files = tx.objectStore("files");
    for (const key of await files.getAllKeys(range(id)))
      await files.add(await files.get(key), String(key).replace(id, copy));
    await tx.done;
    return { id: copy };
  }
  const job: Job = {
    id: uid(),
    project: id,
    kind: action,
    state: "queued",
    progress: 0,
    message: "Preparing",
    started: now(),
    updated: now(),
    result: {},
  };
  pending.set(job.id, {
    params,
    file: data instanceof FormData ? (data.get("file") as File) : undefined,
    controller: new AbortController(),
  });
  return job;
}

export async function execute(job: Job, show: (j: Job) => void) {
  const task = pending.get(job.id);
  if (!task) throw Error("This job ended. Try again.");
  const { controller, params, file } = task;
  const tick = (progress: number, message: string) => {
    if (controller.signal.aborted) throw Error("Cancelled");
    show({ ...job, progress, message, state: "running", updated: now() });
  };
  try {
    const p: Project = await request("projects/" + job.project, "GET");
    const d = p.data,
      files = new Map<string, Blob>();
    tick(1, "Preparing on this device");
    if (job.kind === "preview" || job.kind === "render") {
      const { encode } = await import("./encode");
      const result = await encode(
        d,
        p.id,
        job.kind === "preview",
        params.get("codec") || "h264",
        tick,
      );
      for (const [name, blob] of result.files)
        files.set(job.id + "/" + name, blob);
      const done = {
        ...job,
        updated: now(),
        state: "done",
        progress: 100,
        message: "Complete",
        result: { ...result, files: Array.from(result.files.keys()) },
      };
      tick(99, "Saving video in this browser");
      await commit(p, files, done);
      return done;
    }
    if (job.kind === "media" && file)
      await ingest(p, file, params, files, tick);
    else if (job.kind === "extract-panels") {
      d.clips = [];
      d.panels = [];
      for (const [i, page] of d.pages.entries()) {
        tick(Math.round((95 * i) / d.pages.length), "Finding panels");
        const bitmap = await createImageBitmap(
          await (await db).get("files", p.id + "/" + page.file),
        );
        d.panels.push(...detect(bitmap, page.file, d.order));
        bitmap.close();
      }
    } else if (["generate-timeline", "align-script"].includes(job.kind))
      build(d, job.kind === "generate-timeline");
    else throw Error("Unavailable in browser mode");
    tick(98, "Saving edits");
    await commit(p, files);
    return { ...job, state: "done", progress: 100 };
  } finally {
    pending.delete(job.id);
  }
}
