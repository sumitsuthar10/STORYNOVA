import os
import shutil
import time
import uuid
from pathlib import Path
from typing import Annotated, Literal

from platformdirs import user_data_path
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import JSON, Column, Float, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

root = (
    Path(os.getenv("MANGA_HOME") or user_data_path("Storynova Manga Studio"))
    .expanduser()
    .resolve()
)
root.mkdir(parents=True, exist_ok=True)
engine = create_engine(
    "sqlite:///" + str(root / "library.db"),
    connect_args={"check_same_thread": False, "timeout": 20},
)
Session = sessionmaker(engine, expire_on_commit=False)


def uid():
    return uuid.uuid4().hex


class Base(DeclarativeBase):
    pass


class Record:
    id = Column(String, primary_key=True, default=uid)
    updated = Column(Float, default=time.time, onupdate=time.time)


class Project(Record, Base):
    __tablename__ = "projects"
    data = Column(JSON)
    revision = Column(Integer, default=1)
    __mapper_args__ = {"version_id_col": revision}


class Job(Record, Base):
    __tablename__ = "jobs"
    project = Column(String, index=True)
    kind = Column(String)
    state = Column(String, default="queued")
    progress = Column(Integer, default=0)
    message = Column(String, default="")
    result = Column(JSON, default=dict)
    started = Column(Float, default=0)


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid", allow_inf_nan=False, str_max_length=100000
    )


Id = Annotated[str, Field(pattern="^[0-9a-f]{32}$")]
File = Annotated[str, Field(pattern=r"^[0-9a-f]{32}\.(jpg|m4a)$")]
Unit = Annotated[float, Field(ge=0, le=1)]
Seconds = Annotated[float, Field(ge=0, le=21600)]


class Panel(Model):
    id: Id = Field(default_factory=uid)
    page: File
    box: tuple[Unit, Unit, Unit, Unit] = (0, 0, 1, 1)

    @model_validator(mode="after")
    def valid(self):
        x, y, w, h = self.box
        if (
            not self.page.endswith(".jpg")
            or min(w, h) < 0.001
            or x + w > 1.00001
            or y + h > 1.00001
        ):
            raise ValueError("Invalid panel boundaries")
        return self


class Clip(Model):
    id: Id = Field(default_factory=uid)
    panel: Id
    tone: Literal["Original", "Deep", "Powerful", "Warm", "Bright", "Distant"] = (
        "Original"
    )
    cue: Literal["None", "Heartbeat", "Bass impact", "Chime"] = "None"
    cueVolume: Unit = 0.25
    voiceText: str = Field(default="", max_length=3000)
    sceneName: str = Field(default="", max_length=100)
    match: str = Field(default="", max_length=180)
    seconds: float = Field(ge=0.1, le=21600)
    motion: Literal[
        "Still", "Zoom in", "Zoom out", "Left", "Right", "Up", "Down", "Shake", "Focus"
    ] = "Zoom in"
    transition: Literal[
        "Cut",
        "Fade",
        "Flash",
        "Crossfade",
        "Slide left",
        "Slide right",
        "Slide up",
        "Slide down",
        "Wipe left",
        "Wipe right",
        "Diagonal wipe",
        "Circle reveal",
        "Split open",
        "Zoom in",
        "Pixelate",
        "Dissolve",
        "Horizontal blur",
        "Page slices",
    ] = "Fade"
    transitionSeconds: float = Field(default=0.4, ge=0.1, le=1.5)
    brightness: float = Field(default=0, ge=-0.5, le=0.5)
    contrast: float = Field(default=1, ge=0, le=2)
    saturation: float = Field(default=1, ge=0, le=2)
    focus: tuple[Unit, Unit] = (0.5, 0.5)
    zoom: float = Field(default=1, ge=1, le=3)
    overlay: str = Field(default="", max_length=150)
    effect: Literal[
        "None",
        "Vignette",
        "Snow",
        "Rain",
        "Fog",
        "Speed lines",
        "Dust",
        "Bars",
        "Drifting fog",
        "Glow",
        "Sepia",
    ] = "None"


class PanelDirection(Model):
    number: int = Field(ge=1, le=3000)
    name: str = Field(default="", max_length=100)
    voice: str = Field(min_length=1, max_length=3000)
    subtitle: str = Field(min_length=1, max_length=3000)
    start: Seconds | None = None
    end: Seconds | None = None
    options: dict[str, str | float] = {}

    @model_validator(mode="after")
    def validate_options(self):
        allowed = {
            "tone",
            "cue",
            "motion",
            "effect",
            "transition",
            "brightness",
            "contrast",
            "saturation",
        }
        if set(self.options) - allowed:
            raise ValueError("Unknown editing direction")
        Clip(panel="0" * 32, seconds=1, **self.options)
        if (self.start is None) != (self.end is None):
            raise ValueError("Incomplete panel timing")
        return self


class Caption(Model):
    start: Seconds
    end: Seconds
    text: str = Field(max_length=3000)
    wordStarts: list[Seconds] = Field(default_factory=list, max_length=3000)

    @model_validator(mode="after")
    def valid(self):
        if self.end <= self.start:
            raise ValueError("Caption must end after it starts")
        return self


class Track(Model):
    peaks: list[Unit] = Field(default_factory=list, max_length=2000)
    file: File
    name: str
    length: float = Field(gt=0, le=21600)
    start: Seconds = 0
    trim: Seconds = 0
    volume: float = Field(default=1, ge=0, le=3)
    mute: bool = False

    @model_validator(mode="after")
    def valid(self):
        if not self.file.endswith(".m4a") or self.trim >= self.length:
            raise ValueError("Invalid audio")
        return self


class Page(Model):
    file: File
    name: str
    width: int
    height: int


class Draft(Model):
    title: str = Field(default="Untitled", min_length=1, max_length=140, pattern=r"\S")
    series: str = ""
    language: str = "Auto"
    ratio: Literal["16:9", "9:16", "1:1", "4:5"] = "16:9"
    size: Literal[480, 720, 1080, 1440, 2160] = 1080
    fps: Literal[24, 25, 30, 60] = 30
    order: Literal["Manga", "Western", "Manhwa"] = "Manga"
    style: Literal[
        "Cinematic",
        "Action",
        "Emotional",
        "Horror",
        "Comedy",
        "Clean",
        "Manhwa",
        "Shorts",
    ] = "Cinematic"
    intensity: int = Field(default=65, ge=0, le=100)
    script: str = ""
    panelNotes: str = ""
    usePanelTimes: bool = True
    pages: list[Page] = Field(default_factory=list, max_length=1000)
    panels: list[Panel] = Field(default_factory=list, max_length=3000)
    clips: list[Clip] = Field(default_factory=list, max_length=3000)
    captions: list[Caption] = Field(default_factory=list, max_length=5000)
    transcript: list[Caption] = Field(default_factory=list, max_length=5000)
    pauses: list[Seconds] = []
    pace: float = Field(default=1, ge=0.8, le=1.2)
    voice: Track | None = None
    music: Track | None = None
    sounds: list[Track] = Field(default_factory=list, max_length=16)
    duck: bool = True
    normalize: bool = False
    burn: bool = True
    font: Literal[
        "Arial", "Helvetica", "Noto Sans Devanagari", "Mangal", "Kohinoor Devanagari"
    ] = "Arial"
    fontSize: int = Field(default=18, ge=10, le=40)
    color: str = Field(default="#ffffff", pattern="^#[0-9a-fA-F]{6}$")
    position: Literal["Bottom", "Center", "Top"] = "Bottom"
    boxed: bool = False
    rights: dict[str, str | bool] = {}
    archived: bool = False
    hashes: list[str] = []
    autoMatch: bool = True
    timing: str = ""

    @model_validator(mode="after")
    def valid(self):
        files = {p.file for p in self.pages}
        ids = {p.id for p in self.panels}
        if (
            len(ids) != len(self.panels)
            or any(p.page not in files for p in self.panels)
            or any(c.panel not in ids for c in self.clips)
        ):
            raise ValueError("Check panel references")
        if sum(c.seconds for c in self.clips) > 21600:
            raise ValueError("Limit projects to six hours")
        return self


def space(required=0):
    if shutil.disk_usage(root).free < 1024**3 + required:
        raise ValueError("Insufficient space. Keep 1 GiB free.")
