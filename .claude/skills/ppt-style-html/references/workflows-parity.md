# Full Route & Profile Parity (`ppt-master` → `ppt-style-html`)

Every route, profile, and supporting stage available in `ppt-master` has a first-class, deterministic execution path in `ppt-style-html`.

---

## 1. Top-Level Route Matrix

| Route / Profile | When triggered | Procedure |
| --- | --- | --- |
| **Generate — Default** | Topic, notes, documents, URLs, or datasets → new Dual-Mode HTML deck (+ optional PPTX/PDF/MP4) | Source intake → `deck-ops.mjs init` → `confirm-ui.mjs` (3 live HTML mockups + canvas + template + mechanics) → Hybrid visuals → Author `deck.html` → `check-starter.mjs` → `slide-editor.mjs` → optional `narrate-deck.mjs` / `html-ppt` export |
| **Generate — Quick** | User explicitly asks for `quick`, `빠르게`, `시안 생략` | Same source/visual/quality pipeline, skipping `confirm-ui.mjs` (auto-picks recommended direction & mechanics, still passes `check-starter.mjs`) |
| **Profile: Beautify PPTX** | Existing `.pptx` + "예쁘게/디자인 개선/재배치 (내용 유지)" | 1:1 content-verbatim redesign (§2 below) |
| **Profile: Image-to-Deck** | Slide images / rendered mockups / flattened PDF pages + "편집 가능한 슬라이드로 복원" | Vision + OCR layered reconstruction into editable HTML + PPTX (§3 below) |
| **Route: Create Template** | "브랜드/스타일/레이아웃/덱 템플릿 만들어줘" from PPTX, HTML, images, brand docs, or text | Author reusable `brand` / `style` / `layout` / `deck` workspace via `deck-ops.mjs template create` (§4 below) |
| **Route: Edit Existing Deck** | Edit an existing HTML deck (`deck.html`) or update tokens/fonts/slides/notes/narration | Surgical edit via `slide-editor.mjs`, `live_editor/annotations.json`, `deck-ops.mjs update-tokens`, or delegate byte-for-byte binary `.pptx` preservation to `ppt-master/workflows/edit-native-pptx.md` (§5 below) |

---

## 2. Multi-Source Intake & Topic Research

Before planning, convert every supplied source into readable Markdown/facts inside `<project_dir>/sources/`:

- **PDF / DOCX / XLSX / PPTX / HTML / EPUB / LaTeX / Web URL**:
  - Run sibling `ppt-master` converter when available:
    ```bash
    python skills/ppt-master/scripts/source_to_md.py <file_or_URL> -o <project_dir>/sources
    ```
  - Or use the host's document/markitdown tool when running outside the `ppt-master` checkout.
- **CSV / TSV**: slice required columns/rows with a short script; never invent unverified numbers.
- **Topic-only or Fact-Insufficient Input**:
  - Research verified facts using web search, record a numbered fact ledger (`F001..F0NN` with source name and date) in `<project_dir>/sources/research.md`, and cite sources in each slide's `.foot` line.
  - Label any illustrative/example value explicitly on the slide (`예시`, `목표`, `전망`).

---

## 3. Profile A — Beautify Existing PPTX (1:1 Content-Faithful Redesign)

Use when the user provides a `.pptx` and asks to beautify/re-layout it while **keeping wording, page count, and page order 1:1** (if splitting/merging/re-outlining is requested, use ordinary Generate instead):

1. **Extract Exact Identity & Content**:
   - Run `python skills/ppt-master/scripts/beautify_identity.py <source.pptx>` to read exact aspect ratio (`ppt169`, `ppt43`, or custom `WxH`), theme palette, and fonts.
   - Run `python skills/ppt-master/scripts/source_to_md.py <source.pptx> -o <project_dir>/sources` (and extract embedded pictures into `<project_dir>/images/`).
2. **Initialize Matching Canvas**:
   - `node <skill>/scripts/deck-ops.mjs init <project_dir> --format <matched_format>`
3. **Preserve 1:1 Content Invariants**:
   - Keep **every source string verbatim** (no silently dropped bullets, numbers, or rewrites) and preserve slide count and order 1:1.
   - Pre-seed `confirm_ui/proposal.json` with the source palette as Proposal A + 2 elevated visual proposals (user may keep source identity or pick an upgrade).
   - Rebuild charts as ECharts/decomposable inline SVG and tables as native `<table>` using exact source values; re-frame extracted photos cleanly.
4. **Verify & Export**:
   - Pass `check-starter.mjs` (0 overlaps, 0 overflow), open `slide-editor.mjs`, and export back to native `.pptx` via `html-ppt`.

---

## 4. Profile B — Image-to-Deck (Reconstruct Slide Images into Editable HTML & PPTX)

Use when the user supplies screenshots, flattened slides, contact sheets, or PDF page images and asks to reconstruct them into editable slides:

1. **Normalize Page Roster**:
   - Archive originals under `<project_dir>/sources/`. One canonical page image = one `section.slide` preserving exact aspect ratio (`deck-ops.mjs init <project_dir> --format <WxH>`).
2. **Inspect & Extract Text + Regions**:
   - Inspect every canonical page visually (multimodal) and optionally run `python skills/ppt-master/scripts/image_ocr.py scan <project_dir> <images...> --canvas <W>x<H>` when `rapidocr` is installed.
   - Classify each region:
     - **Editable Text** → native HTML typography at matching position/size/weight/color (never keep baked text in the image).
     - **Simple Shapes / Diagrams / Tables / Charts** → native HTML containers, `<table>`, or decomposable inline `<svg>` shapes.
     - **Complex Illustrations / Photos** → crop clean non-text regions, or generate a text-removed base / isolated subject layer via the host's reference-image editor or `python skills/ppt-master/scripts/image_gen.py --reference-image`.
3. **Assemble Non-Overlapping Editable HTML**:
   - Place the text-removed base image with `data-bg="true"` (only when full-bleed background texture exists), then build clean native HTML text, tables, and inline SVG graphics on top.
   - Visually compare `check/slide-NN.png` side-by-side against the source page images, then export editable `.pptx` via `html-ppt`.

---

## 5. Route 2 — Create & Apply Reusable Templates (`brand` / `style` / `layout` / `deck`)

`ppt-style-html` maintains a reusable local template library under `<skill>/templates/local/{brands,styles,layouts,decks}/` AND supports native PowerPoint slide masters (`--template master.pptx`):

- **Learn directly from company `.pptx` or slide images (`.png`/`.jpg`/`.webp`, zero-dependency offline)** — see `references/template-learning.md`:
  ```bash
  node <skill>/scripts/learn-template.mjs pptx <company-id> <a.pptx> [b.pptx ...] --title "<title>"
  node <skill>/scripts/learn-template.mjs image <company-id> <slide1.png> [slide2.jpg ...] --title "<title>" [--logo <logo.png>]
  node <skill>/scripts/learn-template.mjs finalize <company-id> [--spec <refined.json>]
  node <skill>/scripts/deck-ops.mjs template scaffold <company-id> <projectDir>
  ```
- **Create a template** from a crafted HTML deck:
  ```bash
  node <skill>/scripts/deck-ops.mjs template create <id> --kind brand|style|layout|deck --from <deck.html> --title "<title>" --desc "<summary>"
  ```
  - `brand`: stores color tokens, typography, and identity rules (`template.json`).
  - `style`: stores tokens + shared CSS visual grammar (`template.json`, `theme.css`).
  - `layout`: stores brand-neutral structural CSS + representative prototype slides (`prototypes.html`).
  - `deck`: stores complete branded structural system + prototype slides (`template.json`, `theme.css`, `prototypes.html`).
- **List & Apply templates**:
  - Registered templates appear automatically in `confirm-ui.mjs` (Section 2 → Template dropdown).
  - Or apply directly from CLI:
    ```bash
    node <skill>/scripts/deck-ops.mjs template list
    node <skill>/scripts/deck-ops.mjs template apply <id> <project_dir>/deck.html
    ```
- **Apply a Native PowerPoint Master (`.pptx`)**:
  - Tag slides with `data-layout="Title Only"` and placeholders with `data-ph="title"`, `data-ph="body"`, `data-ph="subtitle"` (`html-ppt` contract), then export with:
    ```bash
    node <html-ppt>/scripts/build_pptx.mjs deck.html out.pptx --template master.pptx --hard-wrap
    ```

---

## 6. Route 3 — Edit Existing Deck & Deck-Wide Restyling

- **Surgical HTML Revisions**:
  - Launch `node <skill>/scripts/slide-editor.mjs <deck.html>` for visual click-to-edit (text, font, color, offset, slide transition, speaker notes, `:root` tokens) and AI revision annotations (`live_editor/annotations.json`).
  - When applying annotations, edit only the targeted slide(s) — never regenerate unaffected slides.
- **Deck-Wide Color or Font Substitution** (`update_spec.py` parity):
  ```bash
  node <skill>/scripts/deck-ops.mjs update-tokens <deck.html> --set --primary=#0f3d6e --set --accent=#e8710a --font "Pretendard"
  ```
- **Long-Deck Split-Mode / Resume**:
  - Because the full contract, direction, tokens, and slide plan live in `confirm_ui/result.json` and the top `<!-- style-profile ... -->` comment of `deck.html`, any interrupted session can resume cleanly by reading `deck.html` and appending or revising remaining `section.slide` blocks without re-planning.
- **Byte-for-Byte Binary `.pptx` Preservation**:
  - When the user explicitly requires keeping an existing `.pptx`'s untouched slides byte-for-byte identical (changing only selected pages or adding notes/audio to an existing binary `.pptx`), hand off to `skills/ppt-master/workflows/edit-native-pptx.md` (`pptx_to_svg.py --roundtrip`).
