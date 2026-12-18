import asyncio
import hmac
import os
import platform
import re
import secrets
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import (
    Depends,
    FastAPI,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image
from sqlalchemy import delete, select
from sqlalchemy.orm.exc import StaleDataError

from .audio import FF, PROBE, encoders, import_sound, speech_model, transcribe
from .imports import extract, thumb
from .render import render
from .store import (
    PanelDirection,
    Base,
    Clip,
    Draft,
    Job,
    Project,
    Session,
    engine,
    root,
    space,
    uid,
)
from .timing import align, generate

token = os.getenv("MANGA_TOKEN", "")
if token and len(token) < 32:
    raise RuntimeError("MANGA_TOKEN needs at least 32 random characters")
port = os.getenv("WEB_PORT", "3000")
origins = [f"http://{h}:{port}" for h in ("localhost", "127.0.0.1")]
if token:
    origins.extend(
        item.strip()
        for item in os.getenv("MANGA_ORIGIN", "").split(",")
        if item.strip()
    )
tickets = {}
limit = int(os.getenv("MANGA_CACHE_MB", "200")) * 1024**2
lock = threading.Lock()


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    with Session.begin() as s:
        s.query(Job).filter(Job.state.in_(["queued", "running"])).update(
            {"state": "failed", "message": "Interrupted. Retry the operation."}
        )
    for name in ("scratch", "cache", "exports", "projects"):
        (root / name).mkdir(exist_ok=True)
    for folder in (root / "scratch").iterdir():
        if (
            re.fullmatch("[0-9a-f]{32}", folder.name)
            and folder.is_dir()
            and not folder.is_symlink()
        ):
            shutil.rmtree(folder)
    app.state.pool = ThreadPoolExecutor(max_workers=1)
    yield
    app.state.pool.shutdown(wait=True)


app = FastAPI(
    lifespan=lifespan,
    docs_url=None if token else "/docs",
    redoc_url=None,
    openapi_url=None if token else "/openapi.json",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Authorization", "X-Studio", "Content-Type"],
)
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=["localhost", "127.0.0.1", "testserver"]
    + ([os.getenv("MANGA_HOST", "127.0.0.1")] if token else []),
)


def auth(value):
    return bool(token) and hmac.compare_digest(value.encode(), token.encode())


def ticket(value):
    return token and tickets.get(value, 0) > time.time()


@app.middleware("http")
async def guard(req: Request, call_next):
    if (
        not token
        and req.client
        and req.client.host not in ("127.0.0.1", "::1", "testclient")
    ):
        return JSONResponse({"detail": "Local clients only"}, 403)
    if req.method != "OPTIONS":
        origin = req.headers.get("origin")
        if origin and origin not in origins:
            return JSONResponse({"detail": "Origin blocked"}, 403)
        if token:
            link = (
                req.method == "GET"
                and ("/file/" in req.url.path or req.url.path.endswith("/output"))
                and ticket(req.query_params.get("ticket", ""))
            )
            if not link and not auth(
                req.headers.get("authorization", "").removeprefix("Bearer ")
            ):
                return JSONResponse({"detail": "Pair this worker in Settings"}, 401)
        elif req.method != "GET" and req.headers.get("x-studio") != "1" and not origin:
            return JSONResponse({"detail": "Missing studio header"}, 403)
    try:
        if int(req.headers.get("content-length", "0")) > 270_000_000:
            return JSONResponse({"detail": "Maximum upload is 250 MB"}, 413)
        return await call_next(req)
    except StaleDataError:
        return JSONResponse({"detail": "Project changed. Reload to continue."}, 409)
    except ValueError as e:
        return JSONResponse({"detail": str(e)[:250]}, 422)


def db():
    with Session() as s:
        yield s


def get(s, cls, id):
    item = s.get(cls, id)
    if not item:
        raise HTTPException(404, "Not found")
    return item


def folder(id):
    return root / "projects" / id


def idle(s, id):
    if s.scalar(
        select(Job.id).filter(Job.project == id, Job.state.in_(["queued", "running"]))
    ):
        raise HTTPException(409, "Wait for this project to finish processing")


def validate(d, id):
    for page in d.pages:
        if not page.file.endswith(".jpg") or not (folder(id) / page.file).is_file():
            raise ValueError("Missing page")
    for a in [d.voice, d.music, *d.sounds]:
        if a and not (folder(id) / a.file).is_file():
            raise ValueError("Missing audio")
    return d.model_dump()


@app.get("/api/health")
def health():
    now = time.time()
    for k in list(tickets):
        if tickets[k] < now:
            tickets.pop(k, None)
    key = secrets.token_urlsafe(32) if token else ""
    if token:
        tickets[key] = now + 3600
    return dict(ok=True, ticket=key)


@app.get("/api/system/encoders")
def codecs():
    return encoders()


@app.get("/api/system/info")
def info():
    return dict(
        system=platform.system(),
        machine=platform.machine(),
        ffmpeg=bool(FF),
        ffprobe=bool(PROBE),
        whisper=bool(speech_model()),
        paired=bool(token),
    )


def usage(base):
    return sum(
        p.stat().st_size for p in base.rglob("*") if p.is_file() and not p.is_symlink()
    )


@app.get("/api/system/storage")
def storage():
    return dict(
        path=str(root) if not token else "Worker library",
        free=shutil.disk_usage(root).free,
        projects=usage(root / "projects"),
        exports=usage(root / "exports"),
        cache=usage(root / "cache"),
        limit=limit,
    )


def trim(maximum):
    files = sorted((root / "cache").glob("*.jpg"), key=lambda p: p.stat().st_mtime)
    size = sum(p.stat().st_size for p in files)
    for f in files:
        if size <= maximum:
            break
        size -= f.stat().st_size
        f.unlink()


@app.post("/api/cache/cleanup")
def cleanup():
    with lock:
        trim(0)
    return storage()


@app.post("/api/projects")
def create(d: Draft, s=Depends(db)):
    if d.pages or d.voice or d.music or d.sounds:
        raise ValueError("Use the import controls")
    p = Project(id=uid(), data=d.model_dump())
    folder(p.id).mkdir()
    s.add(p)
    s.commit()
    return p


@app.get("/api/projects")
def listing(s=Depends(db)):
    return s.scalars(select(Project).order_by(Project.updated.desc())).all()


@app.get("/api/projects/{id}")
def project(id: str, s=Depends(db)):
    return get(s, Project, id)


@app.patch("/api/projects/{id}")
def patch(id: str, d: Draft, revision: int, s=Depends(db)):
    idle(s, id)
    p = get(s, Project, id)
    if p.revision != revision:
        raise HTTPException(409, "Another edit was saved. Reload the project.")
    p.data = validate(d, id)
    s.commit()
    return p


@app.post("/api/projects/{id}/duplicate")
def duplicate(id: str, s=Depends(db)):
    p = get(s, Project, id)
    idle(s, id)
    space(usage(folder(id)))
    other = Project(
        id=uid(),
        data={**p.data, "title": p.data["title"][:130] + " copy", "archived": False},
    )
    shutil.copytree(folder(id), folder(other.id))
    s.add(other)
    s.commit()
    return other


@app.delete("/api/projects/{id}")
def remove(id: str, s=Depends(db)):
    p = get(s, Project, id)
    idle(s, id)
    jobs = list(s.scalars(select(Job.id).filter_by(project=id)))
    s.execute(delete(Job).filter_by(project=id))
    s.delete(p)
    s.commit()
    for path in [folder(id), *[root / "exports" / j for j in jobs]]:
        shutil.rmtree(path, ignore_errors=True)
    return {"deleted": id}


@app.get("/api/projects/{id}/file/{name}")
def media(id: str, name: str, small: bool = False, s=Depends(db)):
    get(s, Project, id)
    if (
        not re.fullmatch(r"[a-f0-9]{32}\.(jpg|m4a)", name)
        or not (folder(id) / name).is_file()
    ):
        raise HTTPException(404)
    path = folder(id) / name
    if small and name.endswith(".jpg"):
        with lock:
            proxy = root / "cache" / name
            if not proxy.exists():
                trim(max(0, limit - 500000))
                with Image.open(path) as im:
                    thumb(im, proxy)
            path = proxy
    return FileResponse(path)


@app.get("/api/projects/{id}/timeline")
def timeline(id: str, s=Depends(db)):
    return get(s, Project, id).data["clips"]


@app.put("/api/projects/{id}/timeline")
def put(id: str, clips: list[Clip], revision: int, s=Depends(db)):
    d = Draft(**get(s, Project, id).data)
    d.clips = clips
    return patch(id, Draft.model_validate(d.model_dump()), revision, s)


def submit(s, p, kind, work, name="", option="", role=""):
    j = Job(id=work.name, project=p.id, kind=kind)
    s.add(j)
    s.commit()
    app.state.pool.submit(
        execute, j.id, p.id, p.revision, kind, work, name, option, role
    )
    return j


def execute(jid, id, revision, kind, work, name, option, role):
    out = work / "result"
    out.mkdir()
    with Session() as s:
        j = s.get(Job, jid)

        def tick(progress, msg):
            s.refresh(j)
            if j.state == "cancelled":
                raise InterruptedError
            if j.progress != progress or j.message != msg:
                j.progress = progress
                j.message = msg
                s.commit()

        try:
            if j.state == "cancelled":
                raise InterruptedError
            j.started = time.time()
            j.state = "running"
            s.commit()
            tick(1, "Preparing")
            p = s.get(Project, id)
            if p.revision != revision:
                raise ValueError("Project changed. Try again.")
            d = Draft(**p.data)
            path = folder(id)
            src = work / "upload"
            result = {}
            if kind == "media":
                if role == "art":
                    extract(src, name, option, d, out, tick)
                elif role == "script":
                    if (
                        Path(name).suffix.lower() not in [".txt", ".md"]
                        or src.stat().st_size > 400000
                    ):
                        raise ValueError("Use a UTF-8 TXT or Markdown file")
                    d.script = src.read_text("utf-8-sig")
                else:
                    import_sound(src, name, d, out, role)
                if role != "script":
                    src.rename(out / (uid() + ".original"))
            elif kind == "extract-panels":
                from .imports import detect
                from .store import Panel

                d.panels = []
                d.clips = []
                for i, page in enumerate(d.pages):
                    tick(i * 95 // len(d.pages), "Finding panels")
                    with Image.open(path / page.file) as im:
                        d.panels.extend(
                            Panel(page=page.file, box=b) for b in detect(im, d.order)
                        )
            elif kind == "transcribe":
                transcribe(d, path, work)
            elif kind in ("generate-timeline", "align-script"):
                failed = False
                if d.panelNotes.strip() and not option:
                    raise ValueError("Open Style and check the panel instructions.")
                if (
                    not (option and option[0].end is not None)
                    and d.autoMatch
                    and d.voice
                    and not d.transcript
                    and speech_model()
                ):
                    tick(5, "Finding spoken words locally")
                    try:
                        transcribe(
                            d,
                            path,
                            work,
                            lambda: tick(5, "Finding spoken words locally"),
                        )
                    except InterruptedError:
                        raise
                    except (ValueError, OSError):
                        failed = True
                if kind == "generate-timeline":
                    generate(d, path, tick, option)
                else:
                    align(d, option)
                if failed:
                    d.timing += " · Transcription failed, retry in Narration"
            else:
                result = render(d, path, out, work, tick, kind == "preview", option)
            tick(99, "Saving")
            if kind in ["preview", "render"]:
                out.rename(root / "exports" / jid)
            else:
                d = Draft.model_validate(d.model_dump())
                for f in out.iterdir():
                    if f.name.startswith("thumb-"):
                        with lock:
                            trim(max(0, limit - f.stat().st_size))
                            f.replace(root / "cache" / f.name[6:])
                    else:
                        f.replace(path / f.name)
                p.data = validate(d, id)
            j.state = "done"
            j.message = "Complete"
            j.result = result
            j.progress = 100
            s.commit()
        except InterruptedError:
            pass
        except Exception as e:
            s.rollback()
            s.refresh(j)
            if j.state != "cancelled":
                j.state = "failed"
                j.message = (
                    str(e).replace(str(root), "library")[:550] or "Processing failed"
                )
                s.commit()
        finally:
            shutil.rmtree(work, ignore_errors=True)


@app.post("/api/projects/{id}/media")
def upload(
    id: str, file: UploadFile, role: str = "art", pages: str = "", s=Depends(db)
):
    p = get(s, Project, id)
    idle(s, id)
    if role not in ["art", "voice", "script", "music", "sound"]:
        raise ValueError("Unknown media role")
    name = Path((file.filename or "").replace(chr(92), "/")).name[:240]
    work = root / "scratch" / uid()
    work.mkdir()
    try:
        space(file.size or 0)
        with (work / "upload").open("wb") as dst:
            while chunk := file.file.read(1024 * 1024):
                dst.write(chunk)
                if dst.tell() > 250000000:
                    raise ValueError("File exceeds 250 MB")
        return submit(s, p, "media", work, name, pages, role)
    except Exception:
        shutil.rmtree(work, ignore_errors=True)
        raise


@app.post("/api/projects/{id}/{kind}")
def start(
    id: str,
    kind: str,
    plan: list[PanelDirection] | None = None,
    codec: str = "h264",
    s=Depends(db),
):
    if kind not in [
        "preview",
        "render",
        "align-script",
        "generate-timeline",
        "extract-panels",
        "transcribe",
    ]:
        raise HTTPException(404)
    if codec not in ["h264", "hevc"]:
        raise ValueError("Unsupported codec")
    p = get(s, Project, id)
    idle(s, id)
    work = root / "scratch" / uid()
    work.mkdir()
    return submit(
        s,
        p,
        kind,
        work,
        option=plan if kind in ("generate-timeline", "align-script") else codec,
    )


@app.get("/api/jobs")
def jobs(s=Depends(db)):
    return s.scalars(select(Job).order_by(Job.updated.desc())).all()


@app.get("/api/jobs/{id}")
def status(id: str, s=Depends(db)):
    return get(s, Job, id)


@app.post("/api/jobs/{id}/cancel")
def cancel(id: str, s=Depends(db)):
    j = get(s, Job, id)
    if j.state in ["queued", "running"]:
        j.state = "cancelled"
        j.message = "Cancelled"
        s.commit()
    return j


@app.delete("/api/jobs/{id}/output")
def remove_output(id: str, s=Depends(db)):
    job = get(s, Job, id)
    if job.kind not in ("preview", "render") or job.state != "done":
        raise HTTPException(409, "Only finished previews and exports can be removed")
    directory = root / "exports" / job.id
    try:
        if directory.exists():
            shutil.rmtree(directory)
    except OSError:
        raise HTTPException(409, "Close the video and retry removal.")
    s.delete(job)
    s.commit()
    return {"deleted": id}


@app.get("/api/jobs/{id}/output")
def output(id: str, file: str = "video.mp4", download: bool = False, s=Depends(db)):
    j = get(s, Job, id)
    if j.state != "done" or file not in j.result.get("files", []):
        raise HTTPException(404)
    return FileResponse(
        root / "exports" / id / file, filename=file if download else None
    )


@app.websocket("/ws/jobs/{id}")
async def events(ws: WebSocket, id: str):
    if (
        not token
        and ws.client
        and ws.client.host not in ("127.0.0.1", "::1", "testclient")
    ) or ws.headers.get("origin") not in origins:
        await ws.close()
        return
    await ws.accept()
    try:
        if token and not auth(await asyncio.wait_for(ws.receive_text(), 5)):
            await ws.close()
            return
        while True:
            with Session() as s:
                j = s.get(Job, id)
                if not j:
                    break
                await ws.send_json(
                    {k: v for k, v in vars(j).items() if not k.startswith("_")}
                )
                if j.state not in ["queued", "running"]:
                    break
            await asyncio.sleep(0.5)
        await ws.close()
    except (WebSocketDisconnect, asyncio.TimeoutError):
        pass
