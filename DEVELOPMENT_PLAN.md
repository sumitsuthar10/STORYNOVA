# STORYNOVA Manga Studio delivery status

The core acceptance path is a browser workflow from original comic art, a WAV and a script to an editable cut, playable preview and verified MP4.

| Phase | Acceptance criteria | Status |
|---|---|---|
| 1 | Save projects, import pages and archives, detect panels, change order and correct crops | Implemented. PDF, image, CBZ, unsafe paths and split/merge tested. |
| 2 | Read recording duration, time the script, generate shots and captions | Implemented with estimates and explicit markers. Apple Vision dialogue matching and local faster-whisper word alignment tested. Whisper.cpp untested. |
| 3 | Encode camera moves, transitions, audio and subtitles, verify streams and clean scratch files | Implemented. Tested preview, 720p export, portrait fallback, music and sound mixing. |
| 4 | Edit shots visually, apply presets, preview and download | Core editor implemented and tested. Advanced editing remains partial. |
| 5 | Detect encoders, support direct export, manage storage and configure private worker | Local checks passed. Windows, remote TLS pairing and NVIDIA operation remain unverified. |

## Verification on the development Mac

- Ten standard pytest cases passed, including a render covering all transition styles with frame count and crossfade pixel checks. Storyboard tests cover direction parsing, synthesized cues, lowered pitch, paced captions and rendering. Coverage includes protected API access, reading order, Hindi text markers, archive validation, actual FFmpeg output and fallback, preview deletion, cache regeneration and cleanup.
- Two Chrome tests passed. The desktop test imports synthetic PDF art, a four-second WAV tone and text, edits panels, saves motion across a reload, plays the preview, exports directly, downloads a 1280 × 720 MP4 and removes its preview. The narrow viewport test opens the silent sample and checks recovery after a broken PNG.
- The production build and TypeScript check passed. Local probes succeeded for H.264 and HEVC through VideoToolbox and software encoders. Successful probes do not guarantee every resolution or profile.
- The browser audio fixture is a generated tone. An additional integration test used a cached Whisper English recording and two reversed text panels. Both panels matched and the cut occurred at 3.96 s. Run with SYNC_TEST_WAV pointing to the Whisper tiny test_wavs/0.wav fixture on a configured Mac. Speech accuracy, long books and performance under sustained memory pressure still need real-world testing.

## Limits and planned work

- OpenCV uses visual heuristics. Borderless art, overlapping layouts and tall strips may need manual corrections. Timing rules cannot infer story meaning. Captions need editorial review.
- Script import supports plain text and Markdown. DOCX, word-level highlighting, automatic semantic matching and model management are outside the current implementation.
- The timeline edits a linear sequence with presets, per-shot controls, overlays, captions and audio. Independent layer compositing, arbitrary keyframe curves and the full proposed effects library remain future work. Desktop is the primary editing layout.
- The worker handles one job at a time. Cancellation is cooperative. Jobs interrupted by shutdown can be retried. Multi-user access, portable project transfer and resumable distributed renders remain future work.
