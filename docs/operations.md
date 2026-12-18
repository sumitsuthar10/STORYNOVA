# Configuration and troubleshooting

Set variables in the terminal that starts the application. The Python launcher reads its environment directly. On macOS use `export NAME=value` and on Windows PowerShell use `$env:NAME = 'value'`. Restart after changing configuration.

| Variable | Purpose |
| --- | --- |
| WEB_PORT | Browser port, default 3000 |
| API_PORT | Backend port, default 8000 |
| NEXT_PUBLIC_API_PORT | For a custom production API port, set this to match API_PORT before building. The development launcher sets it automatically. |
| MANGA_HOME | Absolute library path. Prefer --library for removable disks because it checks that the folder exists. |
| MANGA_CACHE_MB | Thumbnail budget in MiB, default 200 |
| MANGA_WHISPER | Absolute local model file or directory |
| MANGA_DEVICE | Optional faster-whisper device, default cpu |
| MANGA_HOST, MANGA_ORIGIN, MANGA_TOKEN, MANGA_CERT, MANGA_KEY | Private worker settings below |

## Optional transcription

Skip this section to use scripts and pause-based timing. No weights are included. Check the download size and license before obtaining a model from its publisher. Choose one local multilingual model for Hindi or mixed-language recordings. Tiny or Base is a sensible starting point on an 8 GB Mac.

- For whisper.cpp, install or build whisper-cli separately and put it on PATH. Obtain a compatible GGML file using the [whisper.cpp model instructions](https://github.com/ggml-org/whisper.cpp/tree/master/models). For example, launch with `MANGA_WHISPER="$HOME/Models/ggml-base.bin" ./scripts/start_mac.sh`.
- For faster-whisper, install the optional runtime with `.venv/bin/python -m pip install --no-cache-dir -r backend/requirements-speech.txt` or `.venv\Scripts\python.exe -m pip install --no-cache-dir -r backend\requirements-speech.txt` on Windows. Obtain a complete local CTranslate2 Whisper directory including tokenizer files following the [project instructions](https://github.com/SYSTRAN/faster-whisper). Set MANGA_WHISPER to its absolute directory. The adapter requests local files only. CUDA requires a compatible runtime installed separately.

Restart and open Narration. Settings checks the path. Only a transcription run verifies engine and model compatibility. The faster-whisper worker reads five-minute audio chunks, returns word timestamps and runs offline. Whisper.cpp uses segment estimates. The worker reuses an existing transcript until you replace the voiceover or transcribe again. Review names and mixed-language text. With no override, the optional runtime checks the local Hugging Face cache for Systran faster-whisper Base or Small, followed by deepdml large-v3-turbo-ct2. Set MANGA_WHISPER to off and restart to disable detection. Models stay where you placed them.

## Optional private Windows worker

Local use needs no pairing. A paired worker owns the library and receives uploads. Pair before creating projects. Libraries do not synchronize. Anyone with the key has full worker access including deletion. Use a trusted private network and restrict firewall access to the editing computer. Never expose this service through public port forwarding.

1. Install the project on Windows. Assign a stable private IP. Provide a PEM certificate covering that IP and its private key, using a certificate authority trusted by the Mac. Keep the key outside the repository. Example values below assume the Mac browser uses exactly http://127.0.0.1:3000.
2. On Windows PowerShell, generate a random session secret and start the worker. Transfer the secret to the Mac using a private channel. Do not commit or log it.

```powershell
$env:MANGA_HOST = '192.168.1.40'
$env:MANGA_ORIGIN = 'http://127.0.0.1:3000'
$env:MANGA_CERT = 'C:\StudioTLS\server.pem'
$env:MANGA_KEY = 'C:\StudioTLS\server-key.pem'
$env:MANGA_TOKEN = .venv\Scripts\python.exe -c "import secrets; print(secrets.token_urlsafe(32))"
.\scripts\start_windows.bat --worker
```

3. Start the Mac with `./scripts/start_mac.sh --frontend`. Open [Settings](http://127.0.0.1:3000/settings) and enter the trusted address, for example `https://192.168.1.40:8000`, and the generated key. Select **Pair worker**. If the browser requests local network access, verify the destination first. Resolve certificate errors before retrying.
4. Settings runs short encoder probes. Look for h264_nvenc or hevc_nvenc on NVIDIA, or VideoToolbox on Apple silicon. A supported GPU, driver and FFmpeg build are required. Try a short render to verify actual output. Software encoders can take over if hardware encoding fails. Image processing and filters still use CPU.
5. Pairing uses tab session storage. Media tickets expire after one hour. Reload for a fresh ticket. Use **Use this computer** to disconnect and restart the launcher without --frontend to run a local backend. Restart the worker with a fresh token to revoke previous access.

## Troubleshooting

- **Cannot connect** — Check both launcher messages, port conflicts, browser origin and Settings. A local worker normally responds at http://127.0.0.1:8000/api/health. After changing ports, check the build variable above.
- **Bad crops** — Select the correct reading direction and fix borders manually. Use smaller page ranges for scans. Recheck shot assignments after changing the panel list.
- **Timing drift** — Use a matching script, add explicit panel markers, adjust durations and edit subtitle timings. Preview before the final render.
- **Playback or font problems** — Try H.264 MP4 and check the worker has fonts for the script. HEVC playback depends on the device. Check FFmpeg filter support for subtitles.
- **Storage errors** — Stop active jobs, remove old renders from Exports, or move the entire stopped library to a larger local drive. Confirm drive access before restarting.

## Tests

Run from the repository root with the regular studio stopped. The backend tests use a temporary library. The Playwright harness requires installed Google Chrome and uses ports 13030 and 18030. It builds the frontend with a test API port, so rebuild normally afterward before production use.

```sh
(cd backend && ../.venv/bin/python -m pytest -q)
.venv/bin/python scripts/browser_test.py
npm --prefix frontend run build
```

Windows PowerShell equivalents

```powershell
Push-Location backend
..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
.venv\Scripts\python.exe scripts\browser_test.py
npm.cmd --prefix frontend run build
```
