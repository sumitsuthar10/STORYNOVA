"use client";
import { useState, useEffect } from "react";

import {
  Moon,
  Sun,
  LayoutGrid,
  Download,
  HardDrive,
  Settings,
  File,
  Archive,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import {
  api,
  connect,
  Project,
  Job,
  bytes,
  output,
  endpoint,
  deviceMode,
} from "@/components/api";
import { Projects, Logo } from "@/components/home";
import { Pick } from "@/components/widgets";
import { Button } from "@/components/ui/button";
import { Editor } from "@/components/editor";
const nav = [
  ["Projects", "dashboard", LayoutGrid],
  ["Exports", "exports", Download],
  ["Empty drafts", "drafts", File],
  ["Archive", "archive", Archive],
  ["Storage", "storage", HardDrive],
  ["Settings", "settings", Settings],
] as const;
export default function Studio({
  path,
  account,
}: {
  path: string;
  account?: React.ReactNode;
}) {
  const [, route, id] = path.split("/");
  const section = route || "dashboard";
  const [ready, start] = useState(false),
    [err, error] = useState(""),
    [light, theme] = useState(false);
  useEffect(() => {
    theme(
      localStorage.theme
        ? localStorage.theme === "light"
        : section !== "editor",
    );
    const fail = (e: PromiseRejectionEvent) => {
      e.preventDefault();
      error(e.reason.message || String(e.reason));
    };
    window.addEventListener("unhandledrejection", fail);
    if (section) {
      connect()
        .then(() => start(true))
        .catch((e) => error(e.message));
    }
    const timer = setInterval(() => {
      if (section) connect().catch((e) => error(e.message));
    }, 3000000);
    return () => {
      clearInterval(timer);
      window.removeEventListener("unhandledrejection", fail);
    };
  }, [section]);
  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
  }, [light]);

  return (
    <>
      {section !== "editor" && (
        <header className="studioSide">
          <Logo />
          <small>Workspace</small>
          <nav>
            {nav.map(([name, url, Icon]) => (
              <a
                key={url}
                className={section === url ? "active" : ""}
                href={"/" + url}
              >
                <Icon />
                {name}
              </a>
            ))}
          </nav>
          <button
            className="themeSwitch"
            title="Toggle theme"
            onClick={() => {
              localStorage.theme = light ? "dark" : "light";
              theme(!light);
            }}
          >
            {light ? <Moon /> : <Sun />}
            <span>{light ? "Dark mode" : "Light mode"}</span>
          </button>
          {account}
        </header>
      )}
      {err && (
        <div className="notice" role="alert">
          {err}
          <button onClick={() => error("")}>Dismiss</button>
        </div>
      )}
      <main
        className={
          "workspace " + (section === "editor" ? "wide" : "studioMain")
        }
      >
        {section === "settings" ? (
          deviceMode ? (
            <DeviceSettings />
          ) : (
            <SettingsPage ready={ready} />
          )
        ) : !ready ? (
          <article>
            {err ? (
              <a href="/settings">Open settings →</a>
            ) : (
              "Opening your studio…"
            )}
          </article>
        ) : section === "storage" ? (
          <Storage />
        ) : section === "new" ? (
          <New />
        ) : section === "editor" && id ? (
          <Editor id={id} />
        ) : (
          <Dashboard section={section} />
        )}
      </main>
    </>
  );
}
function New() {
  const [title, set] = useState(""),
    [series, name] = useState(""),
    [ratio, shape] = useState("16:9"),
    [size, res] = useState("1080"),
    [language, lang] = useState("Auto"),
    [busy, wait] = useState(false);
  async function create() {
    wait(true);
    try {
      const p = await api<Project>("projects", "POST", {
        title: title.trim() || "Untitled project",
        series,
        ratio,
        size: +size,
        language,
        style: ratio === "9:16" ? "Shorts" : "Cinematic",
      });
      location.href = "/editor/" + p.id;
    } finally {
      wait(false);
    }
  }
  return (
    <section className="narrow">
      <a href="/dashboard">
        <ArrowLeft /> All projects
      </a>
      <article>
        <small>NEW PROJECT</small>
        <h2>Project settings</h2>
        <p>
          Choose your canvas and output size. You can change both when
          exporting.
        </p>
        <label>
          Project name
          <input
            autoFocus
            value={title}
            placeholder="Untitled project"
            maxLength={140}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <label>
          Series title (optional)
          <input
            value={series}
            placeholder="Manga or manhwa title"
            onChange={(e) => name(e.target.value)}
          />
        </label>
        <div className="formats">
          {["16:9", "9:16", "1:1", "4:5"].map((v, i) => (
            <button
              className={v === ratio ? "chosen" : ""}
              key={v}
              onClick={() => shape(v)}
            >
              <i
                style={{
                  aspectRatio: v.replace(":", "/"),
                  height: i === 0 ? 22 : 34,
                }}
              />
              {["YouTube", "Shorts", "Square", "Social"][i]} <span>{v}</span>
            </button>
          ))}
        </div>
        <div className="row">
          <Pick
            label="Language"
            value={language}
            options={["Auto", "Hindi", "Hinglish", "English"]}
            on={lang}
          />
          <Pick
            label="Resolution"
            value={size}
            options={[480, 720, 1080, 1440, 2160]}
            on={res}
          />
        </div>
        <Button disabled={busy} onClick={create}>
          {deviceMode ? "Open Quick Create" : "Continue to pages"}{" "}
          <ArrowRight />
        </Button>
      </article>
    </section>
  );
}
function Dashboard({ section }: { section: string }) {
  const [all, list] = useState<Project[]>([]),
    [jobs, history] = useState<Job[]>([]),
    [loading, load] = useState(true);
  async function refresh() {
    list(await api<Project[]>("projects"));
    history(
      await api<Job[]>(section === "exports" ? "jobs" : "jobs?summary=1"),
    );
    load(false);
  }
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, []);
  if (loading) return <p>Reading library…</p>;
  if (section === "exports")
    return (
      <>
        <h2>Exports</h2>
        {jobs.some((j) => ["preview", "render"].includes(j.kind)) ? (
          jobs
            .filter((j) => ["preview", "render"].includes(j.kind))
            .map((j) => (
              <article key={j.id}>
                <div className="row">
                  <h3>
                    <a href={"/editor/" + j.project}>
                      {all.find((p) => p.id === j.project)?.data.title}
                    </a>
                  </h3>
                  <small>
                    {j.kind} · {j.state}
                  </small>
                  {new Date(j.updated * 1000).toLocaleString()}
                </div>
                {j.result.files ? (
                  <div className="row">
                    {j.result.files.map((f) => (
                      <a key={f} download={f} href={output(j.id, f, true)}>
                        {f} ↓
                      </a>
                    ))}
                    <button
                      onClick={async () => {
                        if (
                          !confirm(
                            "Delete this video and its accompanying files? Your editable project will stay in the library.",
                          )
                        )
                          return;
                        await api("jobs/" + j.id + "/output", "DELETE");
                        await refresh();
                      }}
                    >
                      Delete {j.kind === "preview" ? "preview" : "export"}
                    </button>
                  </div>
                ) : (
                  <p>
                    {j.message} · {j.progress}%
                  </p>
                )}
              </article>
            ))
        ) : (
          <article>
            Preview or export a project to see your videos here.
          </article>
        )}
      </>
    );
  return <Projects section={section} all={all} jobs={jobs} refresh={refresh} />;
}
function Storage() {
  const [s, set] = useState<{
    path: string;
    projects: number;
    exports: number;
    cache: number;
    free: number;
    limit: number;
  }>();
  async function reload() {
    set(await api("system/storage"));
  }
  useEffect(() => {
    reload();
    const i = setInterval(reload, 15000);
    return () => clearInterval(i);
  }, []);
  return (
    <>
      <h2>Storage</h2>
      {s && (
        <>
          <p>{s.path}</p>
          <div className="grid">
            {(["projects", "exports", "cache", "free"] as const).map((k) => (
              <article key={k}>
                <small>{k}</small>
                <h3>{bytes(s[k])}</h3>
              </article>
            ))}
          </div>
          {s.free < 3 * 1024 ** 3 && (
            <p className="warn">
              Low space. Save your exports and remove unused files.
            </p>
          )}
          {deviceMode ? (
            <p>
              Available space is your estimated browser quota. Clearing site
              data deletes this library. Download important exports first.
            </p>
          ) : (
            <>
              <p>
                Thumbnail cache limit · {bytes(s.limit)}. Change MANGA_HOME to
                use an external drive.
              </p>
              <Button
                disabled={!s.cache}
                onClick={async () => {
                  await api("cache/cleanup", "POST");
                  reload();
                }}
              >
                Clear thumbnail cache
              </Button>
            </>
          )}
        </>
      )}
    </>
  );
}
function SettingsPage({ ready }: { ready: boolean }) {
  const [url, set] = useState(""),
    [key, code] = useState(""),
    [info, system] = useState<{
      system: string;
      machine: string;
      whisper: boolean;
      ffmpeg: boolean;
      ffprobe: boolean;
    }>(),
    [enc, found] = useState<string[]>([]);
  useEffect(() => {
    set(endpoint());
    if (ready) {
      api<typeof info>("system/info").then(system);
      api<string[]>("system/encoders").then(found);
    }
  }, [ready]);
  return (
    <section className="narrow">
      <h2>Worker settings</h2>
      <article>
        <h3>
          {info ? info.system + " · " + info.machine : "Connect a worker"}
        </h3>
        {info && (
          <>
            <p>
              FFmpeg {info.ffmpeg ? "available" : "missing"} · FFprobe{" "}
              {info.ffprobe ? "available" : "missing"} · Whisper{" "}
              {info.whisper ? "configured" : "optional, not configured"}
            </p>
            <small>Tested video encoders</small>
            <p>{enc.join(", ") || "Checking…"}</p>
            <p>
              Hardware encoding accelerates compression. Panel processing and
              effects may use the CPU.
            </p>
          </>
        )}
      </article>
      <article>
        <h3>Pair a trusted computer</h3>
        <p>
          That computer will receive your media and store projects. Use a
          private HTTPS worker. Pairing keys stay in this browser tab.
        </p>
        <label>
          Worker address
          <input value={url} onChange={(e) => set(e.target.value)} />
        </label>
        <label>
          Pairing key
          <input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(e) => code(e.target.value)}
          />
        </label>
        <div className="row">
          <Button
            onClick={async () => {
              const u = new URL(url);
              if (u.protocol !== "https:" || key.length < 32)
                throw Error(
                  "Use HTTPS and a worker key of at least 32 characters",
                );
              const r = await fetch(u.origin + "/api/health", {
                headers: { Authorization: "Bearer " + key },
              });
              if (!r.ok || !(await r.json()).ticket)
                throw Error("Pairing failed");
              sessionStorage.worker = u.origin;
              sessionStorage.keyToken = key;
              location.reload();
            }}
          >
            Pair worker
          </Button>
          <button
            onClick={() => {
              delete sessionStorage.worker;
              delete sessionStorage.keyToken;
              location.reload();
            }}
          >
            Use this computer
          </button>
        </div>
      </article>
    </section>
  );
}

function DeviceSettings() {
  const [result, set] = useState("Testing local video encoding…");
  useEffect(() => {
    import("./device/encode")
      .then((m) => m.capabilities())
      .then(set)
      .catch((e) => set(String(e)));
  }, []);
  return (
    <section className="narrow">
      <h2>Rendering on this device</h2>
      <article>
        <h3>{result}</h3>
        <p>
          Video encoding uses your browser’s WebCodecs implementation. Hardware
          acceleration is requested when available. Your browser may use
          software instead.
        </p>
        <p>
          Files and edits stay in this browser profile. Clearing site data
          removes projects. Keep this tab open until rendering finishes.
        </p>
        <p>
          Speech recognition and Apple Vision require the optional desktop
          edition. This edition uses script markers or reading order and
          estimated timing.
        </p>
      </article>
    </section>
  );
}
