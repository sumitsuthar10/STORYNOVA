# Publish the on-device edition

For the website with sign-in, follow the [Node deployment guide](../frontend/DEPLOY.md). The remaining instructions cover the guest-only static website. A visitor fetches HTML, JavaScript, styles, fonts, the PDF reader and studio icon from the host. Editing, storage and rendering run inside the visitor’s browser. Your Mac can be switched off once a static host serves the build. No Python API, pairing key, tunnel or cloud GPU is needed.

## Build and publish

From the repository root with Node 24 and npm installed, run

```sh
npm --prefix frontend ci
npm --prefix frontend run build:device
npm --prefix frontend run serve:device
```

The final command is a local preview at http://127.0.0.1:4173. Stop it with Ctrl+C. On Windows use npm.cmd if needed. After an existing installation only the build and preview commands are necessary.

- **Static upload** — Publish the contents of `frontend/dist` at the root of an HTTPS site. The included `_redirects` handles single-page navigation on hosts that support it. Otherwise configure a fallback to `/index.html` for missing paths, including `/editor/*`. Existing files must take priority. Serve .mjs as JavaScript. Keep the same domain when updating so users can reopen their local libraries.
- **Git deployment** — Select `frontend` as the project root. Use a static or Other framework preset, Node 24, `npm ci`, build command `npm run build:device` and output directory `dist`. The frontend folder includes vercel.json and netlify.toml. The default Next.js build is the separate desktop edition.
- Publish only static output. Keep the API, libraries, user projects and pairing keys private. Use a dedicated origin without third-party analytics or injected scripts. The public build includes a content security policy limiting network connections to its own origin and browser blob URLs.

## What visitors need

Open **Settings** to test WebCodecs at 720p. A current desktop Chrome browser over HTTPS is the tested configuration. The editor requests hardware encoding when supported. A browser can choose software, and a GPU preference does not identify or guarantee the actual encoder. Canvas draws frames, Web Audio mixes the soundtrack and WebCodecs encodes H.264/AAC MP4 or VP9/Opus WebM. Try WebM when MP4 is unavailable. Unsupported devices cannot export. Keep the tab open until the render completes.

Projects and media live in IndexedDB for the current browser profile and origin. Anyone sharing that profile can see them. Other devices, profiles, domains and the desktop edition have separate libraries. Clearing site storage, private browsing or eviction can cause data loss. Download finished videos and captions and keep your source files. Storage reports browser quota estimates. Opening the site on another device does not transfer projects.

For timed edits, paste numbered blocks into **Style → Panel-by-panel editing**. See the [example](../README.md#panel-styles-and-narration). Consecutive pasted times set both shot and subtitle boundaries. The browser plays your uploaded audio in its original order.

The public build supports image, PDF, ZIP/CBZ, script and browser-decodable recording imports, gutter-based panel detection, manual corrections, storyboard presets, timeline edits, preview, MP4/WebM and SRT/VTT. It estimates timing from words and waveform pauses. Use explicit panel markers for reliable assignments. Whisper, Apple Vision, FFmpeg, ASS and HEVC remain desktop features. Browser tone controls use equalization. Playback speed can change pitch. Some effects and transitions look different from the desktop renderer. Large files, long audio and high resolutions can exhaust memory because decoding and final output use RAM.

## Verify after deploying

1. Open the HTTPS site in a clean browser profile and check Settings. Import your own pages and reload the editor to test deep links.
2. Import a short PDF and WAV, add a script and build the timeline. Preview, then render at 720p. Download and play the file.
3. In the network panel verify that no media uploads, API calls or worker WebSockets occur. Open a separate profile and confirm its library is empty.

From a configured development checkout, `.venv/bin/python scripts/test_device.py` builds the website and runs Chrome tests on loopback port 13030. Python generates fixtures and FFprobe checks the downloaded MP4. The tests start no Python API and reject non-GET, off-origin and API traffic. Neither Python nor FFprobe ships in the website.
