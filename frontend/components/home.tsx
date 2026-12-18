import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  Copy,
  Ellipsis,
  FileVideo,
  FolderOpen,
  Grid2X2,
  Layers,
  List,
  Mic,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import {
  api,
  follow,
  source,
  time,
  total,
  type Project,
  type Job,
} from "./api";
import { Button } from "./ui/button";

export function Logo() {
  return (
    <a className="logo" href="/">
      <img src="/studio.svg" width="31" height="31" alt="" />
      Storynova
    </a>
  );
}

// Recognize only the old bundled project. Do not change saved projects on load.
function legacy(p: Project) {
  const d = p.data;
  return (
    d.title === "The silent valley" &&
    d.pages.length === 1 &&
    d.pages[0].name.toLowerCase() === "dusk.png" &&
    d.script.length === 88 &&
    d.script.startsWith("At dusk, the valley") &&
    !d.panelNotes &&
    !d.voice &&
    !d.music &&
    !d.sounds.length
  );
}
function shelf(p: Project) {
  const d = p.data;
  if (d.archived || (legacy(p) && !localStorage.getItem("restored:" + p.id)))
    return "archive";
  if (
    !d.pages.length &&
    !d.voice &&
    !d.music &&
    !d.sounds.length &&
    !d.script.trim() &&
    !d.panelNotes?.trim()
  )
    return "drafts";
  return "dashboard";
}
const titles: Record<string, string> = {
  dashboard: "Projects",
  archive: "Archive",
  drafts: "Empty drafts",
};
export function Projects({
  all,
  jobs,
  section,
  refresh,
}: {
  all: Project[];
  jobs: Job[];
  section: string;
  refresh: () => Promise<void>;
}) {
  const [q, search] = useState(""),
    [sort, order] = useState("Last edited"),
    [layout, view] = useState(() =>
      localStorage.libraryView === "list" ? "list" : "grid",
    ),
    [filter, tab] = useState("All"),
    [menu, open] = useState(""),
    [action, setAction] = useState<{ p: Project; remove: boolean }>(),
    [pending, wait] = useState(""),
    [drag, hover] = useState(false),
    [partial, setPartial] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (action) dialog.current?.showModal();
  }, [action]);
  useEffect(() => {
    if (!menu) return;
    function close(e: Event) {
      if (!(e.target as HTMLElement)?.closest?.(".projectTools")) open("");
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") open("");
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
  const library = all.filter((p) => shelf(p) === section);
  const exported = new Set(
    jobs
      .filter(
        (j) =>
          j.kind === "render" && j.state === "done" && j.result.files?.length,
      )
      .map((j) => j.project),
  );
  const projects = library
    .filter(
      (p) =>
        [p.data.title, p.data.series]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()) &&
        (filter === "All" || exported.has(p.id) === (filter === "Exported")),
    )
    .sort((a, b) =>
      sort === "Name"
        ? a.data.title.localeCompare(b.data.title, undefined, { numeric: true })
        : sort === "Oldest"
          ? a.updated - b.updated
          : b.updated - a.updated,
    );
  const archived = section === "archive";
  async function modify(p: Project, op: string, title?: string) {
    if (pending) return;
    open("");
    wait("Saving changes…");
    const base = "projects/" + p.id;
    try {
      if (op === "copy") await api(base + "/duplicate", "POST");
      else if (op === "delete") await api(base, "DELETE");
      else {
        const patch = op === "rename" ? { title } : { archived: !archived };
        await api(base + "?revision=" + p.revision, "PATCH", {
          ...p.data,
          ...patch,
        });
        if (archived && op === "archive" && legacy(p))
          localStorage.setItem("restored:" + p.id, "1");
      }
      dialog.current?.close();
      await refresh();
    } finally {
      wait("");
    }
  }
  async function importPages(files: File[]) {
    hover(false);
    if (!files.length || pending) return;
    if (
      files.some(
        (f) =>
          !f.size ||
          f.size > 250 * 1024 ** 2 ||
          !/[.](pdf|jpg|jpeg|webp|png|zip|cbz)$/i.test(f.name),
      )
    )
      throw Error("Choose images, PDF, ZIP or CBZ files up to 250 MB each.");
    wait("Creating project…");
    setPartial("");
    try {
      const batch = files.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      const p = await api<Project>("projects", "POST", {
        title:
          batch[0].name
            .replace(/\.[^.]+$/, "")
            .trim()
            .slice(0, 140) || "Untitled project",
      });
      setPartial(p.id);
      for (const [i, file] of batch.entries()) {
        const form = new FormData();
        form.append("file", file);
        await follow(
          await api<Job>("projects/" + p.id + "/media?role=art", "POST", form),
          (j) =>
            wait(
              "Importing " +
                (i + 1) +
                " of " +
                batch.length +
                " · " +
                j.progress +
                "%",
            ),
        );
      }
      location.href = "/editor/" + p.id;
    } catch (e) {
      wait("");
      await refresh();
      throw e;
    }
  }
  return (
    <section
      className={"projectsView" + (drag ? " dragging" : "")}
      onDragOver={(e) => {
        e.preventDefault();
        hover(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) hover(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        importPages(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="projectHeading">
        <h1>
          {titles[section]}
          <span>{library.length}</span>
        </h1>
        <input
          hidden
          type="file"
          multiple
          ref={picker}
          accept=".pdf,.png,.jpg,.jpeg,.webp,.zip,.cbz"
          onChange={(e) => {
            importPages(Array.from(e.target.files || []));
            e.target.value = "";
          }}
        />
        <button
          className="outlineBtn"
          disabled={!!pending}
          onClick={() => picker.current?.click()}
        >
          <Upload /> Import pages
        </button>
        <Button asChild>
          <a href="/new">
            <Plus /> New project
          </a>
        </Button>
      </div>
      {pending && <p role="status">{pending}</p>}
      {!pending && partial && (
        <a href={"/editor/" + partial}>Open partially imported project →</a>
      )}
      {drag && <div className="dropCover">Drop pages to create a project</div>}
      {library.length > 0 && (
        <div className="projectFilters">
          {section === "dashboard" && (
            <div className="filterTabs">
              {["All", "In progress", "Exported"].map((f) => (
                <button
                  key={f}
                  aria-pressed={filter === f}
                  onClick={() => tab(f)}
                >
                  {f}
                </button>
              ))}
            </div>
          )}
          <label className="searchBox">
            <Search />
            <input
              aria-label="Search projects"
              type="search"
              placeholder="Search projects"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <label className="sortBox">
            <ArrowUpDown />
            <select
              aria-label="Sort projects"
              value={sort}
              onChange={(e) => order(e.target.value)}
            >
              {["Last edited", "Name", "Oldest"].map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
          <div className="viewMode">
            {[Grid2X2, List].map((Icon, i) => {
              const name = i ? "list" : "grid";
              return (
                <button
                  key={name}
                  aria-label={i ? "List view" : "Grid view"}
                  aria-pressed={layout === name}
                  onClick={() => {
                    view(name);
                    localStorage.libraryView = name;
                  }}
                >
                  <Icon />
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className={"projectCollection " + layout + "View"}>
        {projects.map((p) => {
          const { id, data: d } = p,
            duration = total(d);
          const running = jobs.find(
            (j) => j.project === id && ["running", "queued"].includes(j.state),
          );
          const status = running
            ? "Processing"
            : exported.has(id)
              ? "Exported"
              : duration
                ? "Editing"
                : "Draft";
          return (
            <article key={id} className="projectItem">
              <a className="projectLink" href={"/editor/" + id}>
                <div className="projectFrame">
                  {d.pages[0] ? (
                    <img
                      loading="lazy"
                      alt=""
                      src={source(id, d.pages[0].file, true)}
                    />
                  ) : (
                    <FileVideo />
                  )}
                  {duration > 0 && <span>{time(duration)}</span>}
                </div>
                <div className="projectName">
                  <h3>{d.title}</h3>
                  <span>
                    {d.ratio} · {d.size}p
                  </span>
                </div>
                <div className="projectFacts">
                  <span>
                    <Layers />
                    {d.panels.length} panels
                  </span>
                  {d.voice && <Mic aria-label="Has narration" />}
                  <time dateTime={new Date(p.updated * 1000).toISOString()}>
                    {new Date(p.updated * 1000).toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </time>
                </div>
                <span className={"projectStatus " + status}>{status}</span>
              </a>
              <div className="projectTools">
                <button
                  aria-expanded={menu === id}
                  aria-label={"Actions for " + d.title}
                  onClick={() => open(menu === id ? "" : id)}
                >
                  <Ellipsis />
                </button>
                {menu === id && (
                  <div className="actionMenu">
                    <button
                      onClick={() => {
                        open("");
                        setAction({ p, remove: false });
                      }}
                    >
                      <Pencil />
                      Rename
                    </button>
                    <button onClick={() => modify(p, "copy")}>
                      <Copy />
                      Duplicate
                    </button>
                    <button onClick={() => modify(p, "archive")}>
                      {archived ? (
                        <>
                          <ArchiveRestore />
                          Restore
                        </>
                      ) : (
                        <>
                          <Archive />
                          Archive
                        </>
                      )}
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        open("");
                        setAction({ p, remove: true });
                      }}
                    >
                      <Trash2 />
                      Delete
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {!projects.length && (
        <div className="blankState">
          <div>
            <FolderOpen />
          </div>
          <h2>
            {library.length
              ? "No matching projects"
              : archived
                ? "Archive is empty"
                : section === "drafts"
                  ? "No empty drafts"
                  : "Create your first video"}
          </h2>
          {library.length ? (
            <button
              className="outlineBtn"
              onClick={() => {
                search("");
                tab("All");
              }}
            >
              Clear filters
            </button>
          ) : section === "dashboard" ? (
            <>
              <p>
                Drop images, a PDF or a comic archive here to start editing.
              </p>
              <button
                className="primary"
                disabled={!!pending}
                onClick={() => picker.current?.click()}
              >
                <Upload /> Choose files
              </button>
            </>
          ) : (
            <a href="/">Back to projects</a>
          )}
        </div>
      )}
      <dialog ref={dialog} onClose={() => setAction(undefined)}>
        {action && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(
                new FormData(e.currentTarget).get("title") || "",
              ).trim();
              if (action.remove || title)
                modify(action.p, action.remove ? "delete" : "rename", title);
            }}
          >
            <h2>{action.remove ? "Delete project?" : "Rename project"}</h2>
            {action.remove ? (
              <p>
                “{action.p.data.title}” and its imported copies and exports will
                be permanently deleted.
              </p>
            ) : (
              <input
                required
                autoFocus
                maxLength={140}
                pattern=".*\S.*"
                aria-label="Project name"
                name="title"
                defaultValue={action.p.data.title}
              />
            )}
            <div className="row">
              <button type="button" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <Button
                disabled={!!pending}
                className={action.remove ? "deleteButton" : ""}
              >
                {action.remove ? "Delete project" : "Save changes"}
              </Button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
