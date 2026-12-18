# STORYNOVA Manga Studio

Make an MP4 from comic pages, a script and your narration. This single-user editor runs on your computer. The default setup uses local image processing, timing rules and FFmpeg. It requires no accounts, paid services, Docker or AI models.

## Public website with on-device rendering

For the website with registration and sign-in, run `npm --prefix frontend run build:public` followed by `npm --prefix frontend run start:public` with Node 24 after installing frontend dependencies. Open http://127.0.0.1:4180. See the [account deployment guide](frontend/DEPLOY.md). Use `.venv/bin/python scripts/test_device.py --accounts` and `cd frontend && node check-public.mjs` for browser checks.

For a guest-only site, use `npm --prefix frontend run build:device` to generate the HTTPS-ready static site in `frontend/dist`. Each visitor uses their own hardware and browser storage. See the [deployment guide and browser limitations](docs/public-site.md). The instructions below describe the separate desktop edition.

## Open the studio

From the repository root on an already configured Mac, run `./scripts/start_mac.sh`. On Windows run `scripts\start_windows.bat`. Visit [the studio](http://127.0.0.1:3000) in Chrome. Keep the terminal open and press Ctrl+C to stop both services after jobs finish.

Choose **Import pages** to create a project from your files, or **New project** to configure the canvas first. Empty projects are in **Empty drafts**. Older bundled examples appear in **Archive** and can be restored.

### First installation

Use Node.js 24 with npm and Python 3.12. If missing, install the appropriate builds from [Node.js](https://nodejs.org/en/download) and [Python](https://www.python.org/downloads/). On Windows include the Python launcher. Reopen the terminal after installation. Node runs Next.js and Python runs the media worker. Setup downloads packages into the repository and may populate the npm cache. It does not install global tools. On the development Mac, the virtual environment, node_modules and production build together took about 856 MiB, excluding caches and media. The optional speech runtime added about 173 MiB here. Model sizes vary and are separate.

**macOS** in Terminal

```sh
node --version
python3.12 --version
./scripts/setup_mac.sh
./scripts/start_mac.sh
```

Set `PYTHON=/absolute/path/to/python3.12` before the setup command to use a different interpreter. Setup creates .venv, installs backend/requirements.txt and runs npm ci in frontend.

**Windows** in PowerShell

```powershell
node --version
py -3.12 --version
.\scripts\setup_windows.ps1
.\scripts\start_windows.bat
```

If script execution is restricted, run the equivalent setup directly.

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install --no-cache-dir -r backend\requirements.txt
npm.cmd ci --prefix frontend
```

Both installations include FFmpeg through imageio-ffmpeg and FFprobe through npm. Install both sets of packages even on a worker. Existing ffmpeg and ffprobe commands on PATH take priority. For a custom build, put both executables from a trusted [FFmpeg distribution](https://ffmpeg.org/download.html) on PATH before starting. Use a build with libass, AAC and libx264. See **Settings** for encoder tests.

### Production build on your computer

Stop the development server first. On macOS run

```sh
npm --prefix frontend run build
./scripts/start_mac.sh --production
```

On Windows run

```powershell
npm.cmd --prefix frontend run build
.\scripts\start_windows.bat --production
```

The launcher defaults to development mode with live updates. Production mode uses a prebuilt frontend. Rebuild after changing the frontend. Both modes bind to loopback by default. Keep one backend process per library.

## Make a video

1. Choose **New project**, name the project and choose a format.
2. In **Pages**, set reading order before uploading a PDF, JPEG, PNG, WebP or ZIP/CBZ of images. For a long book use ranges such as `1-5,8` with up to 300 pages per selection. Check the crops and order. Split, merge or draw corrections before generating the timeline.
3. Add a recording in **Narration**, or continue silently. Paste the spoken text in **Script** or upload UTF-8 TXT or Markdown. For explicit panel assignments try the example below. Panel numbers start at one in reading order.
4. Choose **Auto-sync now** in Script, or pick a **Style** and build the timeline with auto-sync enabled. Check shot durations, framing, motion, effects, audio levels and captions. The framing view is a still approximation. **Preview** encodes a playable cut. Render a new preview after changes.
5. In **Export**, choose a preset or adjust the format, resolution, frame rate and codec. Click **Render MP4**. Download the video or SRT, VTT and ASS captions from **Exports**. The browser controls the download folder.
6. Wait for **Saved** before leaving. Duplicate a project before rebuilding a manually edited sequence. Rebuilding can replace timings and shot edits.

```text
[SCENE 01]
[PANEL 01-02]
The valley fell silent.
[SCENE 02]
[PANEL 03]
Rin turned toward the sound.
```

## Panel styles and narration

Open **Style → Panel-by-panel editing** in either edition. Paste the following format, check each thumbnail, then choose **Build timeline**. Each block becomes one shot in the order pasted. Use panel numbers from Pages. You can repeat a panel or leave one out.

```text
Panel 2 — Arrival
00:00–00:03
Voiceover: The valley fell silent.
Subtitle: Silence in the valley.
Editing: Slow zoom, drifting fog, heartbeat.

Panel 1 — Signal
00:03–00:06
Voiceover: A light appeared in the tower.
Editing: Camera shake, glow, bass impact.
```

Omit Subtitle to caption the spoken line. To reuse text from Script, put one line per panel in reading order and click **Insert panel numbers** in the empty Style box. Fill in Editing for each panel. Preset names and supported keywords control effects. Check the detected settings beside the thumbnails.

Use consecutive ranges starting at 00:00 for exact cuts. If you omit the times or switch them off, the editor estimates timing from the narration. Upload the recording in playback order. Text alone creates a silent storyboard. The editor keeps the audio track continuous when you reorder blocks.

Choose **Storyboard** on the Timeline to see each shot next to its caption and time range. Choose Dark Arrival, Power Reveal, Flashback, Quiet Rain, Action Burst or Dialogue on individual shots. Each preset updates camera movement, transition, color, effect, voice tone and sound cue. Use **Edit shot** to customize the result. For Glow, click the desired focus point on the framing view. The effect adds a warm glow at that point. It does not track eyes.

**Voice tone** processes your uploaded recording. **Audio mix** can set one tone across all existing shots. Choose a pace from 0.8× to 1.2× under Narration or Audio mix. Try Deep with 0.9× for a slower delivery. Pace changes scale the timeline and captions together. Check the placement of uploaded sound effects afterward. Heartbeat, Bass impact and Chime are synthesized locally at the start of the shot and can play even in a project without narration. **Play recording** plays the source audio. **Preview** includes the effects.

You can also paste a numbered script like this in Script and choose **Auto-sync now**. Use panel numbers from the library. Voiceover supplies caption text. Written timestamps before Voiceover are informational. The recording and selected pace determine timing. Editing uses preset names or keywords, including fog, glow, shake and sepia. The optional Tone line overrides the preset. Rebuilding replaces timeline edits.

```text
Panel 1 — The return
00:00–00:05
Voiceover: The valley fell silent.
Editing: Dark Arrival
Tone: Deep

Panel 2 — The signal
Voiceover: A light appeared in the tower.
Editing: Power Reveal

Panel 3 — Before the storm
Voiceover: Years earlier, the tower was home.
Editing: Flashback, no sound
```

## Transitions

Select a shot on the **Timeline**, then scroll the shot settings to **Transition**. Choose a transition, set its duration from 0.1 to 1.5 seconds and press **Preview** to see the rendered result. **Apply transition to all shots** copies the style and duration across the sequence. Undo reverses that edit.

Try Crossfade for dialogue, Slide up for vertical panels, or Page slices for action. The 15 new styles blend from the previous panel’s final camera position into the selected shot. The first shot opens from black. Short shots cap the transition time to keep the cut, narration and subtitles in sync. Cut changes instantly. Fade and Flash retain their fade-through-color behavior.

## Automatic panel and voice matching

Use the same words as your recording and put one short spoken beat per line. The worker reads the current crops, compares distinctive words in the script with dialogue and image labels, and assigns shots at the aligned caption boundaries. A later panel can appear first. Each shot shows its panel number, timing, caption and matching clues. Click another panel to correct a shot without changing its timing. **Sync from script** returns to the matching controls. Rebuilding replaces the sequence after confirmation.

On Mac, setup builds a local Apple Vision helper using Xcode Command Line Tools. Existing installations can run `sh scripts/build_vision.sh`. On systems without this helper, an installed tesseract executable on PATH enables text recognition only. For word timing see [local speech setup](docs/operations.md). When no speech model is available, timing uses pauses and word counts. The timeline shows how many words aligned when there are speech matches.

Translated narration, paraphrases, recurring dialogue, textless art and unclear speech can produce incorrect or missing matches. The studio estimates unlinked shots from reading order. Use explicit panel markers for guaranteed panel selection, or turn auto-sync off to keep the full sequence in reading order. A single marked range divides its scene evenly across the indicated panels.

## Storage and recovery

**Storage** shows the current library, project copies, rendered files, cache and free space. The worker reserves 1 GiB in its disk checks. Leave additional space for uploads, per-shot video and output. Jobs run one at a time. Scratch files are removed after each job and abandoned job directories are cleaned on restart. Interrupted jobs must be retried.

- Clear thumbnail cache in **Storage**. It regenerates on demand. Delete old previews or exports individually in **Exports**. Each deletion removes that video's caption files as well.
- Archiving keeps files. Deleting a project removes its imported copies and exports. Copies downloaded elsewhere remain. Back up the whole library with the studio stopped, including library.db.
- The default location comes from platformdirs under Storynova Manga Studio. On macOS this is `~/Library/Application Support/Storynova Manga Studio`. For a local external SSD create a dedicated folder first, then use `./scripts/start_mac.sh --library "/Volumes/Studio/Manga"` or `.\scripts\start_windows.bat --library "D:\Manga"`. Switching folders opens a separate library. To migrate, stop both services, copy the entire library and verify the copy before removing any original. Keep the drive connected.

See [configuration, optional transcription, private Windows worker and tests](docs/operations.md) and [delivery status and limitations](DEVELOPMENT_PLAN.md).
