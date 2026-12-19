---
name: ppt-style-html
description: >-
  Full-featured Dual-Mode HTML Presentation Studio with 100% capability parity
  to ppt-master PLUS web-native interactive superpowers. Generates, beautifies,
  reconstructs (from images/PDFs/PPTX/docs/URLs/topics), templates (Brand/Style/
  Layout/Deck & PPTX masters), edits, animates, narrates (TTS + SRT subtitles),
  and exports presentations across all 8 canvas formats (16:9, 4:3, 1920x1080,
  1:1, 3:4, 9:16 Story, A4, custom WxH) and 18 visual styles — as portable
  HTML decks with Pro Web Presenter + non-overlapping interactive widgets,
  native editable PowerPoint (.pptx via html-ppt), PDF, and narrated MP4 video.
  Includes a pre-build Confirm UI (3 live HTML mockups) and a post-build Live
  Slide Editor. Use whenever the user asks for an HTML slide deck, PPT-style
  HTML, web presentation, beautify/reconstruct/template/narrate/animate slides
  in HTML, or Dual-Mode HTML+PPTX decks.
---

# ppt-style-html: Dual-Mode HTML Presentation Studio (Full `ppt-master` Parity + Web Superpowers)

Every capability available in `ppt-master` — **Generate (Default / Quick), Beautify PPTX 1:1, Image-to-Deck reconstruction, Create & Apply Templates (Brand/Style/Layout/Deck + PPTX Master), Edit Existing Decks, Multi-Source Intake (PDF/DOCX/XLSX/PPTX/URL/CSV), Topic Research, 8 Canvas Formats + custom `WxH`, 18 Visual Styles, Hybrid/Full-AI Image Pipeline, Per-Slide Transitions & Object Animations, TTS Narration Audio + SRT Subtitles, and MP4 Video Export** — works natively in `ppt-style-html`, plus HTML-exclusive advantages:

- **Pre-build Confirm UI (`scripts/confirm-ui.mjs`)**: 3 **live-rendered HTML design mockups** with real-time `:root` token pickers, canvas selector (8 formats), template library selector, production mechanics switches (notes / motion / audio / video / PPTX), and a **big-picture Storyboard Editor** (card board + table view toggle, slide reorder ▲/▼, duplicate, add, delete, layout wireframe skeletons, per-slide image upload/attachment, and SVG callout/caption planning).
- **Post-build Live Slide Editor (`scripts/slide-editor.mjs`)**: Auto-detects any canvas size; manage the deck's **big picture** (slide reorder ▲/▼, duplicate, add, delete), click any element to directly edit text/typography/color/position, upload/replace images, use the interactive **도형·캡션 (SVG Callout & Caption)** overlay editor with drag positioning and PPTX-decomposable SVG markup (`rect`/`ellipse`/`line`+`polygon` arrow/`circle` badge + caption card), edit per-slide transitions & speaker notes, tune `:root` tokens live, pin AI revision annotations (`live_editor/annotations.json`), test `?present` interactions, run quality checks, and export `.pptx`.
- **Dual-Mode Non-Overlapping Delivery**:
  - **Web Mode (`?present`)**: Pro Web Presenter (overview grid `G`, speaker notes `N`, laser pointer `L`, timer `T`, fullscreen `F`, narration audio `A`, live SRT subtitles `C`, `?present&autoplay=1`), spatial-first interactive widgets (`data-stepper`, `data-compare`, `data-quiz-item`, `data-term` popovers, `[data-step]` reveals, `[data-transition]` / `[data-anim]`, animated `.svg-flow`), and data & story widgets (`data-drawer` detail panels, `data-views` chart view tabs, `data-count` count-ups, `data-sim` lever simulators, `data-ba` before/after handles, world/Korea map bubbles from `templates/maps/`, `data-reveal` / `data-draw` / `data-pop` / `data-ken` entry motion tuned by `--m-*` motion tokens).
  - **Static / Export Mode (default page, Print/PDF, `html-ppt`)**: Zero-overlap `section.slide` elements, hex-only `:root` tokens, decomposable inline SVG vectors → converts cleanly to **native editable PowerPoint shapes & text** via `html-ppt` (and optional `--template master.pptx`).

---

## Route Selection (`references/workflows-parity.md`)

| Request | Route / Profile | Key Scripts & References |
| --- | --- | --- |
| New deck from topic, notes, PDF/DOCX/XLSX/PPTX/URL/CSV | **Generate — Default** (or **Quick** when `quick`/`빠르게` requested) | `source_to_md.py` → `deck-ops.mjs init` → `confirm-ui.mjs` → `check-starter.mjs` → `slide-editor.mjs` |
| Existing `.pptx` + "예쁘게/디자인 개선 (내용·장수 1:1 유지)" | **Profile: Beautify PPTX** | `beautify_identity.py` + `source_to_md.py` → 1:1 verbatim HTML redesign → `html-ppt` |
| Slide images / screenshots / PDF pages → editable slides | **Profile: Image-to-Deck** | Vision + `image_ocr.py` + `image_gen.py --reference-image` → layered editable HTML → `html-ppt` |
| Reusable Brand / Style / Layout / Deck template (or learn from company `.pptx` / slide images) | **Route: Create / Learn / Apply Template** | `learn-template.mjs pptx|image|finalize` + `deck-ops.mjs template list|inspect|scaffold|apply|delete` + `confirm-ui.mjs` + `--template master.pptx` |
| Edit existing HTML deck / swap theme or font / add narration or video | **Route: Edit / Enhance Deck** | `slide-editor.mjs`, `deck-ops.mjs update-tokens`, `narrate-deck.mjs` (delegating byte-for-byte binary `.pptx` preservation to `ppt-master/workflows/edit-native-pptx.md`) |

---

## Stacks

| # | Stack | Libraries | Starter | Best For |
| --- | --- | --- | --- | --- |
| 1 | Standard | HTML + Tailwind + Lucide + Decomposable Inline SVG | `styles/01-standard/index.html` | Default: business talks, teaching, pitches, custom infographics |
| 2 | Data Story | HTML + Tailwind + ECharts (SVG) + Tables | `styles/02-data-story/index.html` | Reports & persuasion with ≥ 2 charts or interactive data |
| 3 | Developer | HTML + Tailwind + Code blocks + Mermaid (SVG) | `styles/03-developer/index.html` | Code-heavy technical talks & architecture walkthroughs |
| 4 | Document | Marp + custom CSS + Mermaid | `styles/04-document/deck.md` | Markdown-first shareable docs (not converted by `html-ppt`) |

---

## Default Full Studio Workflow

1. **Source Intake & Init**:
   - Convert documents/URLs via `python skills/ppt-master/scripts/source_to_md.py <src> -o <project_dir>/sources` (or host document reader); for topic-only inputs, gather verified facts into `sources/research.md`.
   - Initialize workspace and canvas (`ppt169`, `ppt43`, `banner`, `moments`, `xiaohongshu`, `story`, `a4`, `wechat`, or `WxH`):
     ```bash
     node <skill>/scripts/deck-ops.mjs init <project_dir> --format ppt169
     ```
2. **Propose & Confirm UI (`⛔ BLOCKING` in Default mode; skipped in explicit Quick)**:
   - Write `<project_dir>/confirm_ui/proposal.json` with contract, canvas format, visual strategy, production mechanics, **3 distinct live HTML visual directions** (from the 18 styles in `references/design-system.md`), and slide plan. `visual_strategy.interactions` takes ids from `presenter_pro, stepper, toggle, quiz, svg_motion, image_callout, popover, drawer, chart_views, count_up, simulator, before_after, map_bubbles, entry_motion, pptx_safe`; pre-check only those the content needs (numbers → `count_up`/`chart_views`; attached/explanatory images needing callouts → `image_callout`; a pricing or what-if story → `simulator`; long method notes → `drawer`), and name the widget per slide in each slide's `interactive` field.
   - After confirmation, write `<project_dir>/design_blueprint.md` for the chosen direction (`references/design-system.md` §Style Blueprint) before authoring.
   - Launch Confirm UI and wait for user submission:
     ```bash
     node <skill>/scripts/confirm-ui.mjs <project_dir>
     node <skill>/scripts/confirm-ui.mjs <project_dir> --wait
     node <skill>/scripts/confirm-ui.mjs <project_dir> --shutdown
     ```
3. **Visual Assets (Hybrid / Full-AI / SVG-Only / Annotated Images)**:
   - Follow `references/html-craft-and-interactions.md` & `references/media-motion-video.md`: draw mechanisms/flows/comparisons as **decomposable inline `<svg>`**, and acquire hero/concept images via the host image tool or `python skills/ppt-master/scripts/image_gen.py --manifest <project_dir>/images/image_prompts.json`.
   - When a slide carries a user-attached or explanatory image that benefits from term/explanation callouts, wrap it in the decomposable `.img-annot-stage` pattern (`references/html-craft-and-interactions.md` §2.C.3) with inline SVG shapes (`rect`/`ellipse`/`line`+`polygon` arrow/`circle` badge, no `<marker>` or `<filter>`) and high-contrast `.img-annot-caption` cards (`data-allow-overlap="true"`).
4. **Author Offline-First Dual-Mode `deck.html`**:
   - Start from the matched stack starter (`styles/01–03`). **Zero-CDN offline-first rule**: `01-standard` is natively 100% offline (pure CSS + inline `<svg>` icons + offline-safe Korean font stack `"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Segoe UI", sans-serif`, zero remote scripts). If a deck uses Tailwind CDN, Lucide CDN, Mermaid, or local `images/*`, run the offline bundler right after authoring so the delivered deck works as a **single portable offline file** with zero internet requests. Bundle into `exports/`, never in place: `deck.html` stays the small editable source (images by path, no inlined fonts), which keeps every later read and edit cheap:
     ```bash
     node <skill>/scripts/bundle-offline.mjs <project_dir>/deck.html <project_dir>/exports/<name>.offline.html [--embed-font]
     ```
     `--embed-font` embeds a Pretendard subset of only the deck's characters, so the deck looks the same on PCs without the font (needs Python `fonttools` + `brotli`; downloads the OFL font once unless a local font file follows the flag).
   - Data & story widgets and the character budget table live in `references/html-craft-and-interactions.md` §3; all three HTML starters (`01-standard`, `02-data-story`, `03-developer`) carry the identical `ppt-widgets` blocks.
   - Set `--slide-w`, `--slide-h`, `@page`, and `:root` hex tokens from `confirm_ui/result.json` (or applied template).
   - Author zero-overlap, asymmetric, high-craft slides with instant-click spatial-first interactive widgets, 1-click `▶ 발표 모드 (P)` launcher, optional `[data-transition]` / `[data-anim]` motion, and `<aside class="notes">` on every slide. Decorative pieces that overlap on purpose (stacked tree tiers, ornaments on a tree) are allowed only when each piece carries `data-allow-overlap="true"`; the checker skips those pieces and still flags any other overlap.
5. **Automated Offline Quality Check & Visual Review**:
   - Run the checker with **`--offline`** (blocks ALL `http://` and `https://` requests to prove true offline self-sufficiency, while verifying any canvas size, zero text/sibling-block overlap, overflow, clipping, WCAG 4.5:1 contrast, safe area, hex-only PPTX colors, widget wiring and simulator formulas, and that `?present` fits 1366×768 / 1920×1080 / 2560×1440 — override with `--viewports WxH,…`; screenshots `present-WxH.png`):
     ```bash
     node <skill>/scripts/check-starter.mjs <project_dir>/exports/<name>.offline.html <project_dir>/check --slides N --offline
     ```
     (Check `deck.html` itself without `--offline` while iterating; run the `--offline` check on the bundled file.)
   - Inspect every rendered screenshot in `<project_dir>/check/` against `references/visual-review.md` and fix any hard or obvious visual issues.
6. **Live Visual Slide Editor** (launch it after every Default build, unasked, and give the user its URL):
   - Launch the editor for live inspection, `?present` testing, direct edits (text/style/tokens/transitions/notes), and AI annotations:
     ```bash
     node <skill>/scripts/slide-editor.mjs <project_dir>/deck.html
     ```
   - Then follow **Revising a Deck** below for every later change.
7. **Optional Narration Audio, Subtitles, MP4 Video & Native PPTX Export**:
   - **Narration + SRT + Auto-Play Web Deck (+ optional MP4 Video)**:
     ```bash
     node <skill>/scripts/narrate-deck.mjs <project_dir>/deck.html --voice ko-KR-SunHiNeural --rate +0% [--video deck.mp4]
     ```
   - **Native Editable `.pptx` + PowerPoint Parity Verification (`html-ppt`)**:
     ```bash
     node <html-ppt>/scripts/build_pptx.mjs <project_dir>/deck.html <project_dir>/deck.pptx [--size WxH] [--template master.pptx] --hard-wrap
     powershell -File <html-ppt>/scripts/render_pptx.ps1 <project_dir>/deck.pptx <project_dir>/renders/
     node <html-ppt>/scripts/preview.mjs <project_dir>/deck.html <project_dir>/preview/
     node <html-ppt>/scripts/compare_pages.mjs <project_dir>/preview/ <project_dir>/renders/ <project_dir>/diff/ --flag 2 --blur 2
     ```
     (If `complete_font` fails with `Table lookupListTable too big`, add `--no-complete-font`.)

---

## Revising a Deck (edit in place, never regenerate)

Once `deck.html` exists, every change — editor notes, chat requests, fixes after a check — is a surgical edit of only the affected element. Regenerating the deck (or re-running a generator script) spends the whole deck's tokens again and erases direct edits the user saved in the editor.

1. **Editor notes** ("주석 반영해줘"): list them with their exact source locations:
   ```bash
   node <skill>/scripts/annotations.mjs <project_dir>/deck.html
   ```
   Each note prints its request, the slide, the target element's line range and its source text (`data:` URIs elided). Read only that line range, apply the change with a targeted edit, then mark it applied:
   ```bash
   node <skill>/scripts/annotations.mjs <project_dir>/deck.html --done <id,id>
   ```
   If a note's element no longer resolves, locate it by the pinned text the script prints; never fall back to rewriting the slide.
2. **Chat requests**: find the element with a text search (`grep -n`) on `deck.html`, read the surrounding lines only, edit them. A request that changes one slide touches only that `section.slide`.
3. **Direct edits made in the editor** are already saved surgically by the editor. Never overwrite `deck.html` with an earlier or regenerated copy afterwards.
4. **After the edit**: re-run `check-starter.mjs` and look at the touched slides' screenshots only; if deliverables exist, re-run `bundle-offline.mjs` into `exports/` and the PPTX commands. These are scripts and cost no model tokens.

---

## Command Quick Reference

```bash
node <skill>/scripts/deck-ops.mjs init <project_dir> --format <ppt169|ppt43|banner|moments|xiaohongshu|story|a4|wechat|WxH>
node <skill>/scripts/deck-ops.mjs update-tokens <deck.html> --set --primary=#14335c --font "Pretendard"
node <skill>/scripts/deck-ops.mjs extract-notes <deck.html>
node <skill>/scripts/learn-template.mjs pptx <id> <a.pptx> [b.pptx ...] [--title "..."] [--primary <a.pptx>]
node <skill>/scripts/learn-template.mjs image <id> <img1> [img2 ...] [--title "..."] [--logo <logo.png>]
node <skill>/scripts/learn-template.mjs finalize <id> [--spec <refined.json>]
node <skill>/scripts/deck-ops.mjs template create <id> --kind <brand|style|layout|deck> --from <deck.html>
node <skill>/scripts/deck-ops.mjs template list
node <skill>/scripts/deck-ops.mjs template inspect <id>
node <skill>/scripts/deck-ops.mjs template scaffold <id> <projectDir>
node <skill>/scripts/deck-ops.mjs template apply <id> <deck.html>
node <skill>/scripts/deck-ops.mjs template delete <id>
node <skill>/scripts/confirm-ui.mjs <project_dir>              # --wait | --shutdown
node <skill>/scripts/slide-editor.mjs <project_dir>/deck.html  # --shutdown
node <skill>/scripts/bundle-offline.mjs <project_dir>/deck.html <project_dir>/exports/<name>.offline.html [--no-inline-images] [--embed-font [file-or-url]]
node <skill>/scripts/annotations.mjs <project_dir>/deck.html [--done id,id]   # editor notes → exact line ranges to edit
node <skill>/scripts/check-starter.mjs <deck.html> <outDir> --slides N [--size WxH] [--offline] [--viewports WxH,WxH]
node <skill>/scripts/narrate-deck.mjs <deck.html> --voice ko-KR-SunHiNeural [--video out.mp4]
```

## Reference Map

- `references/workflows-parity.md` — Routing, Multi-Source Intake, Topic Research, Beautify PPTX, Image-to-Deck, Templates, Edit Existing Deck.
- `references/template-learning.md` — Offline corporate template learning from `.pptx` or slide images (`learn-template.mjs`), multi-company separation, scaffolding, and security rules.
- `references/design-system.md` — All 8 Canvas Formats (+ custom `WxH`), 5 Communication Modes, All 18 Visual Styles, `:root` Tokens, Typography.
- `references/html-craft-and-interactions.md` — Editorial layout craft, boundary ladder, decomposable inline SVG, non-overlapping interactive widgets, Pro Presenter.
- `references/media-motion-video.md` — Hybrid/Full-AI images (20 styles), per-slide transitions & object animations, TTS narration/SRT, MP4 video, KaTeX math, chart verification.
- `references/deck-planning.md` — Communication contract, reading mode, slide plan, rhythm, facts.
- `references/visual-review.md` — Hard and soft visual inspection rules.
- `references/analysis-rubric.md` — Stack selection rules.
- `references/ppt-conversion-guide.md` — Reference conversion rules.
- `templates/maps/` — offline world (`world.svg`) and South Korea (`korea.svg`) base maps for bubble maps (Natural Earth via world-atlas).
