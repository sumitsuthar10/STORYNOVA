import io
import math
import struct
import time
import wave

from app.main import app, root
from fastapi.testclient import TestClient
from test_core import comic


def test_api(tmp_path):
    with TestClient(
        app, base_url="http://testserver/api/", headers={"x-studio": "1"}
    ) as c:
        assert (
            c.post(
                "projects",
                json={"title": "blocked"},
                headers={"origin": "https://bad.invalid"},
            ).status_code
            == 403
        )
        r = c.post("projects", json={"title": "Night", "size": 480})
        assert r.status_code == 200, r.text
        base = "projects/" + r.json()["id"]

        def job(part, **kw):
            response = c.post(base + "/" + part, **kw)
            assert response.status_code == 200, response.text
            path = "jobs/" + response.json()["id"]
            for _ in range(400):
                j = c.get(path).json()
                if j["state"] == "done":
                    return j
                assert j["state"] != "failed", j["message"]
                time.sleep(0.1)
            assert False

        pdf = io.BytesIO()
        comic().save(pdf, "PDF")
        job("media", files={"file": ("pages.pdf", pdf.getvalue())})
        wav = io.BytesIO()
        with wave.open(wav, "wb") as f:
            f.setparams((1, 2, 16000, 0, "NONE", ""))
            f.writeframes(
                b"".join(
                    struct.pack("<h", int(5000 * math.sin(i * 0.1)))
                    for i in range(48000)
                )
            )
        job("media?role=voice", files={"file": ("voice.wav", wav.getvalue())})
        job(
            "media?role=script",
            files={"file": ("script.txt", b"The moon rises. A stranger arrives.")},
        )
        job("generate-timeline")
        p = c.get(base).json()
        assert len(p["data"]["clips"]) == 2
        assert c.get(base + "/timeline").json() == p["data"]["clips"]
        preview = job("preview")
        assert not p["data"]["rights"].get("permission")
        j = job("render")
        assert "rights.json" not in j["result"]["files"]
        assert c.get("jobs/" + j["id"] + "/output").content[4:8] == b"ftyp"
        assert c.delete("jobs/" + preview["id"] + "/output").status_code == 200
        assert not (root / "exports" / preview["id"]).exists()
        assert c.get("jobs/" + j["id"] + "/output").status_code == 200
        assert not list((root / "scratch").iterdir())
        c.post("cache/cleanup")
        assert c.get("system/storage").json()["cache"] == 0
        assert (
            c.get(
                base + "/file/" + p["data"]["pages"][0]["file"] + "?small=true"
            ).status_code
            == 200
        )
        assert c.delete(base).status_code == 200


def test_worker_auth(monkeypatch):
    from app import main

    monkeypatch.setattr(main, "token", "a" * 40)
    with TestClient(app) as client:
        assert client.get("/api/health").status_code == 401
        r = client.get("/api/health", headers={"Authorization": "Bearer " + "a" * 40})
        assert r.status_code == 200 and r.json()["ticket"]
        assert (
            client.get(
                "/api/projects", params={"ticket": r.json()["ticket"]}
            ).status_code
            == 401
        )
