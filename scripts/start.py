import argparse
import ipaddress
import os
import shutil
import socket
import subprocess
import sys
from pathlib import Path
from time import sleep

base = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description="Storynova Manga Studio")
parser.add_argument("--library", type=Path)
parser.add_argument("--production", action="store_true")
parser.add_argument("--worker", action="store_true")
parser.add_argument("--frontend", action="store_true")
args = parser.parse_args()
if args.worker and args.frontend:
    parser.error("Choose a single role or omit both for local mode")
if args.library:
    if not args.library.is_dir():
        parser.error("Mount your drive and create the directory first")
    os.environ["MANGA_HOME"] = str(args.library.resolve())
api = int(os.getenv("API_PORT", "8000"))
web = int(os.getenv("WEB_PORT", "3000"))
os.environ.update(
    NEXT_PUBLIC_API_PORT=str(api), NEXT_TELEMETRY_DISABLED="1", WEB_PORT=str(web)
)
host = os.getenv("MANGA_HOST", "127.0.0.1")
cmd = [
    sys.executable,
    "-m",
    "uvicorn",
    "app.main:app",
    "--host",
    host,
    "--port",
    str(api),
    "--no-access-log",
]
if host != "127.0.0.1":
    if (
        not args.worker
        or not ipaddress.ip_address(host).is_private
        or host in ("0.0.0.0", "::")
    ):
        parser.error("Use --worker and a private LAN address")
    if len(os.getenv("MANGA_TOKEN", "")) < 32 or not os.getenv("MANGA_ORIGIN"):
        parser.error("Configure MANGA_TOKEN and MANGA_ORIGIN first")
    cmd += [
        "--ssl-keyfile",
        os.environ["MANGA_KEY"],
        "--ssl-certfile",
        os.environ["MANGA_CERT"],
    ]
commands = []
if not args.frontend:
    commands.append((cmd, "backend", host, api))
if not args.worker:
    if not shutil.which("node"):
        parser.error("Node.js is missing")
    commands.append(
        (
            [
                shutil.which("node"),
                "node_modules/next/dist/bin/next",
                *(["start"] if args.production else ["dev", "--webpack"]),
                "--hostname",
                "127.0.0.1",
                "--port",
                str(web),
            ],
            "frontend",
            "127.0.0.1",
            web,
        )
    )
if len(commands) > 1 and api == web:
    parser.error("API_PORT and WEB_PORT must differ")
for _, _, address, port in commands:
    with socket.socket(socket.AF_INET6 if ":" in address else socket.AF_INET) as sock:
        try:
            sock.bind((address, port))
        except OSError as e:
            parser.error(f"{address}:{port} unavailable. Set WEB_PORT or API_PORT. {e}")
children = []
try:
    for command, folder, address, port in commands:
        print(f"Starting {folder} at {address} port {port}", flush=True)
        children.append(subprocess.Popen(command, cwd=base / folder))
    while all(p.poll() is None for p in children):
        sleep(0.5)
    sys.exit("One service stopped. Check the errors above.")
except KeyboardInterrupt:
    pass
finally:
    for p in children:
        if p.poll() is None:
            p.terminate()
