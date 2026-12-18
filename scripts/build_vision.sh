#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
xcrun clang -O2 -fobjc-arc -framework Foundation -framework Vision backend/app/panel_vision.m -o .venv/bin/storynova-vision
