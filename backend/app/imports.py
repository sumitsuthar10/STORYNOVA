import hashlib
import re
import zipfile
from pathlib import Path, PurePosixPath

import cv2
import numpy as np
from PIL import Image, ImageOps

from .store import Page, Panel, space, uid

cv2.setNumThreads(1)
Image.MAX_IMAGE_PIXELS = 40000000
images = {".jpg", ".png", ".jpeg", ".webp"}


def natural(name):
    return [int(s) if s.isdigit() else s.lower() for s in re.split(r"(\d+)", str(name))]


def selected(spec, count):
    if not spec.strip():
        if count > 300:
            raise ValueError("Choose up to 300 pages at a time")
        return list(range(count))
    result = []
    for token in spec.split(","):
        pair = token.strip().split("-")
        if not 1 <= len(pair) <= 2 or not all(x.isdigit() for x in pair):
            raise ValueError("Enter page ranges like 1-3, 7")
        a, b = int(pair[0]), int(pair[-1])
        if not 1 <= a <= b <= count or b - a + len(result) >= 300:
            raise ValueError("Check page range or select fewer pages")
        result.extend(range(a - 1, b))
    return list(dict.fromkeys(result))


def detect(im, order):
    gray = np.asarray(im.convert("L"))
    h, w = gray.shape
    if h > w * 2.3:
        edges = [0]
        while h - edges[-1] > 1.9 * w:
            a = edges[-1] + w
            edges.append(a + int(np.argmax(gray[a : a + int(w * 0.65)].mean(axis=1))))
        edges.append(h)
        return [(0, y / h, 1, (z - y) / h) for y, z in zip(edges, edges[1:])]
    small = cv2.resize(gray, (min(1200, w), max(1, round(h * min(1200, w) / w))))
    H, W = small.shape
    mask = cv2.adaptiveThreshold(
        small, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 31, 8
    )
    mask |= cv2.Canny(small, 60, 160)
    mask |= cv2.threshold(small, 222, 255, cv2.THRESH_BINARY_INV)[1]
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    mask[(small > 246).mean(axis=1) > 0.995] = 0
    regions = []
    for c in cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        x, y, b, d = cv2.boundingRect(c)
        if b * d < 0.025 * H * W or b < 0.1 * W or d < 0.08 * H:
            continue
        regions.append((x / W, y / H, b / W, d / H))
    regions.sort(
        key=lambda p: (
            p[1] if order == "Manhwa" else round(p[1] * 12),
            -p[0] if order == "Manga" else p[0],
        )
    )
    return regions[:40] if len(regions) > 1 else [(0, 0, 1, 1)]


def thumb(im, path):
    t = im.copy()
    t.thumbnail((320, 450))
    t.save(path, "JPEG", quality=78)


def read_image(handle):
    with Image.open(handle, formats=["JPEG", "PNG", "WEBP"]) as im:
        if im.width * im.height > 40000000:
            raise ValueError("Image exceeds 40 megapixels")
        return ImageOps.exif_transpose(im).convert("RGB")


def extract(src, name, spec, d, out, tick):
    pages = []
    panels = []
    hashes = set(d.hashes)

    def add(im, label):
        space()
        if min(im.size) < 8:
            raise ValueError("Image too small")
        key = hashlib.sha256(str(im.size).encode())
        for y in range(0, im.height, 256):
            key.update(im.crop((0, y, im.width, min(im.height, y + 256))).tobytes())
        digest = key.hexdigest()
        if digest in hashes:
            return
        hashes.add(digest)
        file = uid() + ".jpg"
        im.save(out / file, quality=95)
        thumb(im, out / ("thumb-" + file))
        pages.append(Page(file=file, name=label, width=im.width, height=im.height))
        panels.extend(Panel(page=file, box=b) for b in detect(im, d.order))

    ext = Path(name).suffix.lower()
    if ext == ".pdf":
        import pypdfium2 as pdf

        with pdf.PdfDocument(src) as doc:
            ids = selected(spec, len(doc))
            for i, n in enumerate(ids):
                tick(i * 95 // len(ids), f"Page {n + 1} of {len(doc)}")
                page = doc[n]
                try:
                    scale = min(3, 3000 / max(page.get_size()))
                    add(
                        page.render(scale=scale).to_pil().convert("RGB"),
                        f"{name} · {n + 1}",
                    )
                finally:
                    page.close()
    elif ext in (".zip", ".cbz"):
        with zipfile.ZipFile(src) as z:
            members = []
            if (
                len(z.infolist()) > 1000
                or sum(f.file_size for f in z.infolist()) > 500_000_000
            ):
                raise ValueError("Archive too large")
            for f in z.infolist():
                path = PurePosixPath(f.filename.replace(chr(92), "/"))
                if (
                    path.is_absolute()
                    or ".." in path.parts
                    or ":" in str(path)
                    or f.flag_bits & 1
                    or f.file_size > 60_000_000
                ):
                    raise ValueError("Unsafe archive entry")
                if f.is_dir() or "__MACOSX" in path.parts or path.name.startswith("."):
                    continue
                if path.suffix.lower() not in images:
                    raise ValueError("Only images allowed in archives")
                members.append(f)
            members.sort(key=lambda m: natural(m.filename))
            ids = selected(spec, len(members))
            for i, n in enumerate(ids):
                tick(i * 95 // len(ids), f"Image {i + 1} of {len(ids)}")
                with z.open(members[n]) as stream:
                    add(read_image(stream), members[n].filename)
    elif ext in images:
        add(read_image(src), name)
    else:
        raise ValueError("Unsupported artwork format")
    if not pages:
        raise ValueError("No new pages. Check for duplicates or empty files.")
    d.pages.extend(pages)
    d.panels.extend(panels)
    d.hashes = list(hashes)
