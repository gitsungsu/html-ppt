# Media, Motion, Narration Audio, Subtitles & Video Export

Complete parity guide for `ppt-master`'s AI image pipeline, custom animations/transitions, TTS narration + SRT subtitles, self-running video delivery, math formulas, and chart verification inside `ppt-style-html`.

---

## 1. AI Image Pipeline & Rendering Styles (Hybrid or Full-AI)

Choose the image mode in `confirm-ui.mjs`:
- **`hybrid` (default)**: Custom decomposable inline `<svg>` for diagrams/flows/comparisons + selective AI hero images for cover and physical anchors.
- **`full_ai`**: Generate consistent-style AI illustrations for every content slide (like `ppt-master`), framed cleanly inside `.img-frame`.
- **`svg_only`**: 100% code-authored vectors, ECharts, Mermaid, and Lucide icons.

### Acquisition Paths
1. **Host native image tool** (e.g. Antigravity `image-generator` subagent) — save directly into `<project_dir>/images/<slug>.png` or `.jpg`.
2. **CLI manifest batch generator** (`ppt-master` sibling tool):
   ```bash
   python skills/ppt-master/scripts/image_gen.py --manifest <project_dir>/images/image_prompts.json
   ```
3. **Supported Image Rendering Styles** (20 cohesive art directions matching `ppt-master`):
   `3d-isometric`, `editorial`, `minimalist-swiss`, `corporate-photo`, `vector-illustration`, `flat`, `blueprint`, `glassmorphism`, `digital-dashboard`, `warm-scene`, `watercolor`, `paper-cut`, `sketch-notes`, `ink-notes`, `chalkboard`, `screen-print`, `vintage-poster`, `pixel-art`, `nature`, `fantasy-animation`.
4. **Mandatory Rules**:
   - Keep **no baked text** inside generated illustrations; render all labels in HTML or inline SVG.
   - Always include an unobtrusive disclosure line (`AI 생성 이미지(설명용)`) on slides using AI imagery.
   - Verify aspect ratio & orientation visually in `check/slide-NN.png` (`object-fit: contain` or `cover` — never stretched).

---

## 2. Per-Slide Transitions & Per-Object Animations

All motion runs **strictly under `body.present`** so default stacked view, Print/PDF, and `html-ppt` remain 100% static and overlap-free.

### A. Slide Transitions (`data-transition` on `section.slide`)
| Value | Web `?present` Behavior |
| --- | --- |
| `fade` (default) | Clean cross-fade with subtle 10px lift |
| `slide` | Horizontal directional slide-in |
| `zoom` | Subtle editorial zoom-in (`scale 0.96 → 1`) |
| `wipe` | Left-to-right clip-path reveal |
| `none` | Instant cut (ideal for rapid data/before-after flips) |

### B. Object Animations (`data-step` + `data-anim` + `data-delay`)
Place on **non-overlapping sibling blocks** in reading order:
- `data-step="1..N"`: reveals sequentially on `ArrowRight` / `Space` (or automatically during narrated playback).
- `data-anim="fade-up | fade-in | zoom-in | slide-left | slide-right"`: entrance motion style.
- `data-delay="120"` (ms): optional stagger delay for grouped reveals.
- `.svg-flow`: continuous dashed signal animation on inline `<svg>` arrows/paths under `body.present`.
- `data-anim="wipe"` on a `data-step` block: left-to-right clip reveal instead of a fade.

### C. Entry Motion (no click needed; plays when a `?present` slide opens)
| Attribute | Effect | Timing token |
| --- | --- | --- |
| `data-reveal` | Title, card or column wipes in left → right, staggered in DOM order | `--m-first` + n × `--m-stagger`, `--m-reveal` |
| `data-draw` | Chart line/bar `<svg>` (or its wrapper) wipes in as if drawn | `--m-draw` |
| `data-pop` | SVG point or map bubble grows from its centre, staggered | `--m-pop`, `--m-stagger` |
| `data-ken` | Photo inside an `overflow:hidden` frame drifts 1.0 → 1.07 | `--m-ken` |
| `data-count` | Number counts up to its static value | `--m-count` |

### D. Motion Tokens
All timings live in one `:root` rule inside the `ppt-widgets` CSS block: `--m-page` (slide change), `--m-first`, `--m-stagger`, `--m-reveal`, `--m-count`, `--m-draw`, `--m-pop`, `--m-ken`, `--m-ease`. Retune the feel of a whole deck by editing these values only (e.g. a crisp "video cut" deck: `--m-page: 120ms; --m-reveal: 500ms`; a calm deck: `--m-page: 400ms; --m-stagger: 140ms`). `prefers-reduced-motion: reduce` sets them to zero and count-ups show their final value. Never add bounce, spin, repeated blinking or colour flashes.

---

## 3. TTS Narration Audio, Synchronized Subtitles (SRT) & Auto-Play

Every slide carries its script in `<aside class="notes">...</aside>`.

### Step 1: Check Environment & List Voices
```bash
node <skill>/scripts/narrate-deck.mjs --check
node <skill>/scripts/narrate-deck.mjs --list-voices --locale ko-KR
# Cloud providers: --provider elevenlabs | minimax | qwen | cosyvoice | openai
```
Default free high-quality voices (Edge TTS):
- Korean: `ko-KR-SunHiNeural` (bright female, teaching/product), `ko-KR-InJoonNeural` (steady male, business/briefing)
- English: `en-US-JennyNeural` / `en-US-GuyNeural`
- Japanese: `ja-JP-NanamiNeural` / `ja-JP-KeitaNeural`
- Chinese: `zh-CN-XiaoxiaoNeural` / `zh-CN-YunjianNeural`

### Step 2: Generate Per-Slide MP3 + SRT + Web Manifest
```bash
node <skill>/scripts/narrate-deck.mjs <project_dir>/deck.html --voice ko-KR-SunHiNeural --rate +0%
```
This automatically:
1. Extracts every `<aside class="notes">` into `<project_dir>/notes/slide_NN.md` + `notes/total.md`.
2. Calls `notes_to_audio.py` to generate `<project_dir>/audio/slide_NN.mp3` + `.srt`.
3. Writes `<project_dir>/audio/manifest.json` linking each slide to its audio & subtitles.

### Step 3: Synchronized Auto-Narrated Web Playback (`?present&autoplay=1`)
When `audio/manifest.json` exists next to `deck.html`, the Pro Web Presenter automatically unlocks:
- **Play / Pause Narration (`A` key or HUD button)**: plays the current slide's MP3 narration.
- **Live Synchronized Subtitles (`C` key)**: parses the slide's `.srt` and renders clean caption bars at the bottom of the viewport (outside `section.slide`).
- **Auto-Advance**: smoothly reveals `[data-step]` items and advances to the next slide when narration ends (`?present&autoplay=1`).

---

## 4. MP4 Video Export

Two supported paths:
1. **Direct HTML → MP4 via `narrate-deck.mjs --video`** (requires `ffmpeg`):
   ```bash
   node <skill>/scripts/narrate-deck.mjs <project_dir>/deck.html --voice ko-KR-SunHiNeural --video deck_narrated.mp4
   ```
   Combines high-res slide renders (`check/slide-NN.png`) with per-slide narration audio into a crisp H.264/AAC `.mp4` video.
2. **PowerPoint Native Video Export** (Windows PowerPoint 2016+):
   Export `deck.pptx` via `html-ppt`, then encode via `python skills/ppt-master/scripts/powerpoint_video.py <deck.pptx> -o <out.mp4>`.

---

## 5. Math Formulas, Hyperlinks & Chart/Table Verification

- **Math Formulas**:
  - For simple equations/fractions (like Yield `수율(%) = 양품 칩 / 최대 칩 × 100`), prefer clean HTML flex fraction blocks or inline SVG — 100% native editable text in PPTX!
  - For complex LaTeX equations, render clean KaTeX HTML/SVG and verify visual legibility in `check/slide-NN.png`.
- **Hyperlinks**:
  - Internal slide jumps: `data-jump="N"` (interactive `?present` jump) or `<a href="#N">`.
  - External source links: standard `<a href="https://...">` (keep visible label readable in print/PPTX).
- **Chart & Table Verification (`verify-charts` parity)**:
  - Before final delivery, verify every number, unit, axis label, and sum in ECharts / inline SVG charts / `<table>` directly against `sources/` facts.
  - Ensure every chart has direct value labels (never hover-only numbers) so static print and PPTX carry the full story.
