#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
node --version
if [ ! -x .venv/bin/python ]; then
 "${PYTHON:-python3.12}" -m venv .venv
fi
.venv/bin/python -m pip install --no-cache-dir -r backend/requirements.txt
(cd frontend && npm ci --no-fund --no-audit)
if ! sh scripts/build_vision.sh; then
 echo "Apple Vision unavailable. Install Xcode Command Line Tools and run sh scripts/build_vision.sh to enable panel reading."
fi
