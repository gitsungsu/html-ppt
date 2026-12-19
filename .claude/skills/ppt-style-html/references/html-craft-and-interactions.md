# HTML Craft, Hybrid Visuals & Non-Overlapping Dual-Mode Interactions

How to make an HTML deck look and feel unmistakably better than a flat box-grid slide, **while staying 100% clean, non-overlapping, and convertible to native PowerPoint (`html-ppt`) and PDF**.

---

## 1. The Dual-Mode Golden Rule (Spatial-First, Zero-Overlap)

Every slide has two views of the exact same HTML file:

1. **Static / Export DOM (default page, `@media print`, `html-ppt`)**:
   - Every visible element sits in its final, **non-overlapping** geometry inside `1280×720` `section.slide`. The only exception is decoration that overlaps by design (for example, layered tree tiers and the ornaments on them): mark each such piece with `data-allow-overlap="true"`. The checker skips marked pieces and still reports any other overlap.
   - Never stack hidden tab panels on top of each other inside a slide (`position: absolute` card piles break PPTX export).
   - Never depend on hover-only tooltips or collapsed accordions to convey required facts.
2. **Interactive Web Layer (Instant Click + 1-Click Pro Presenter `P` / `?present`)**:
   - Interactive widgets (`[data-stepper]`, `[data-compare]`, `[data-quiz-item]`, `[data-term]`, `.rail [data-jump]`, plus the §3 data & story widgets) bind immediately on click even when a user double-clicks plain `deck.html` directly (initial state remains 100% static/unblurred/overlap-free so Print/PDF and `html-ppt` see the clean static DOM).
   - In real browsers (`!navigator.webdriver`), a floating `▶ 발표 모드 (P)` pill button mounts outside `section.slide` so users can toggle full Pro Presenter mode (`?present`: overview grid `G`, speaker notes `N`, laser pointer `L`, timer `T`, fullscreen `F`, fragment reveals, slide transitions, animated SVG flow) in one click without typing `?present`.
   - All presenter chrome and floating popovers live **outside** `section.slide` and are omitted under `navigator.webdriver` and `@media print`, so `html-ppt` never sees or converts them.

---

## 2. Visual Craft: Escaping the "Bordered Box Grid" Trap

Common failure mode of HTML decks: wrapping every paragraph in identical bordered cards (`border + radius + shadow`) with cramped 24px captions. Avoid this by applying four craft rules:

### A. Asymmetric Visual Weight
- Give the primary proof (hero diagram, SVG schematic, key metric, or image) **52–62%** of the canvas width; keep supporting text crisp in **38–48%**.
- Vary composition across consecutive slides:
  - *Split Hero* (left narrative + right full-height framed visual)
  - *Process Band + Deep Dive* (top chevron/stepper strip + asymmetric lower comparison)
  - *Big KPI Anchor* (oversized `68–104px` tabular numeral with unit + concise breakdown table)
  - *Dual-Column Contrast* (two visually distinct tracks — e.g. navy vs teal — separated by a clean gutter or vertical hairline)
  - *Breathing Focal Slide* (one massive visual/diagram or bold thesis statement + generous whitespace)

### B. Boundary Ladder (Use the Weakest Boundary That Works)
`Whitespace` → `1–2px hairline / 4px left accent bar` → `Soft surface tint (--surface)` → `Framed card (border)` → `Solid accent fill (hero only)`.
- Reserve thick outlines and offset shadows for **at most 1–2 focal elements per slide**, never every container.

### C. Hybrid Visual Pipeline (Inline SVG First + Selective AI Hero Images)
1. **Inline Decomposable SVG Diagrams (Default for Mechanisms, Processes, Stacks, Comparisons)**:
   - Draw crisp custom diagrams with `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `path`, `text` using explicit hex colors from `:root` (or `var(--primary)`).
   - Why: `html-ppt` decomposes these primitives into **native editable PowerPoint vector shapes and text**, while in `?present` CSS can animate flow arrows (`.svg-flow { stroke-dasharray: 8 6; animation: flow 1.1s linear infinite; }` scoped to `body.present`).
   - Keep SVG labels ≥ `16px` and well inside the `viewBox` with no text-over-line collisions.
2. **Selective AI Hero / Concept Images**:
   - Use AI-generated or supplied images where physical form/atmosphere elevates comprehension (cover, hero anchors, complex physical equipment).
   - **Never paste raw floating JPEGs on white with awkward dead space**:
     - For **covers**, use a full-bleed `object-cover` image (`data-bg="true"`) paired with a clean directional gradient scrim (`linear-gradient(90deg, var(--bg) 0%, var(--bg) 44%, rgba(255,255,255,0) 76%)`) so the headline sits on pure high-contrast canvas.
     - For **in-slide visuals**, frame the image inside a clean rounded container with a subtle border or offset accent plate, aligned strictly to the grid height of its neighboring column.
   - Always include a compact, subtle disclosure caption (`AI 생성 이미지(설명용)`) when AI imagery is used.

3. **Image + Decomposable SVG Callout & Caption Pattern (Corporate 장표 패턴)**:
   - Use whenever a user attaches a screenshot, UI capture, equipment/product photo, or diagram and wants **SVG shapes + short term/explanation captions** overlaid to clarify key parts without clutter.
   - Wrap the image, the overlay `<svg>`, and the caption cards inside a single `position: relative` `.img-annot-stage` container (with optional `data-annots-json` so `slide-editor.mjs` can re-open and drag-edit every shape and caption later):
     ```html
     <div class="img-annot-stage" data-stage-w="760" data-stage-h="460" style="position:relative;width:760px;height:460px;border:1px solid #cbd5e1;border-radius:12px;background:#f8fafc;">
       <img src="images/screen.png" alt="대상 화면" style="width:100%;height:100%;object-fit:contain;display:block;border-radius:10px;">
       <svg class="img-annot-svg" data-allow-overlap="true" data-annot-layer="true" viewBox="0 0 760 460" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible">
         <rect x="64" y="88" width="210" height="96" rx="8" fill="#e8710a" fill-opacity="0.10" stroke="#e8710a" stroke-width="3"/>
         <line x1="274" y1="136" x2="490" y2="112" stroke="#e8710a" stroke-width="2" stroke-dasharray="5 4"/>
         <circle cx="64" cy="88" r="15" fill="#e8710a" stroke="#ffffff" stroke-width="2"/>
         <text x="64" y="93" text-anchor="middle" font-size="16" font-weight="700" fill="#ffffff" font-family="Pretendard, Malgun Gothic, sans-serif">1</text>
       </svg>
       <div class="img-annot-caption" data-allow-overlap="true" style="position:absolute;left:490px;top:84px;width:250px;background:#ffffff;border:2px solid #e8710a;border-left:5px solid #e8710a;border-radius:8px;padding:8px 12px;color:#111827;box-sizing:border-box;">
         <div style="font-size:17px;font-weight:700;line-height:1.3;color:#111827">1. 승인 진입점</div>
         <div style="font-size:16px;line-height:1.4;color:#334155;margin-top:3px">검토 완료 후 결재 요청을 시작하는 메뉴입니다.</div>
       </div>
     </div>
     ```
   - **PPTX-native editability rules (hard)**:
     - Use **only** `<rect>`, `<ellipse>`, `<circle>`, `<line>`, `<polygon>`, `<text>` with explicit hex `fill`/`stroke`. **Never** use `<marker>` (draw arrow heads with `<polygon>`), `<filter>`, `<clipPath>`, `<mask>`, or `<use>`.
     - Put `data-allow-overlap="true"` on both the overlay `<svg>` and each `.img-annot-caption` so `check-starter.mjs` permits intentional overlays while still checking the rest of the slide.
     - Keep **2–4 callouts per image**, budget **Term (4–14자)** + **Short Explanation (15–35자)** per caption, use solid high-contrast caption backgrounds (`#ffffff` or `#0f172a`, WCAG 4.5:1+), and place captions in margins or non-occluding zones.

### D. Typography Hierarchy
- Use clear scale jumps (`h1 64–76px`, `h2 40–46px`, `lead 24–26px`, `body 20–24px`, `table/detail 18–20px`, `kicker/caption/source 16px`).
- Highlight 1–2 key phrases per slide with color (`--accent` or `--primary` bold) or a subtle pill badge — never bold whole paragraphs.
- Always apply `word-break: keep-all` on Korean copy and `font-variant-numeric: tabular-nums` on numbers and KPIs.

---

## 3. Non-Overlapping Interactive Widget Contracts

Use these data attributes directly on clean static layouts. The shared Presenter Runtime automatically upgrades them in `?present` mode while keeping static/PPTX layout 100% overlap-free.

| Pattern | Markup on static non-overlapping layout | Static / PPTX rendering | Interactive `?present` behavior |
| --- | --- | --- | --- |
| **Progressive Reveal** | `data-step="1"`, `data-step="2"` on sibling blocks | All blocks visible in final layout | Hidden/softly dimmed until `ArrowRight`/`Space` reveals step by step |
| **Clickable Stepper** | `data-stepper="groupId"` wrapper + `data-step-item="0..N"` children | Clean horizontal/grid flow of all steps | Clicking any step highlights it, softly dims peers, shows active focus ring |
| **Comparison Focus** | `data-compare` wrapper + `data-side="a"` / `data-side="b"` columns | Clean side-by-side 2-column layout | Clicking either column spotlights it (`scale(1.015)` + accent ring); click again to compare both |
| **Click-to-Reveal Quiz** | `data-quiz-item` row containing `.quiz-ans` | Full readable Q & A side-by-side | `.quiz-ans` starts masked ("클릭하여 정답 확인" veil); clicking reveals the answer |
| **Glossary Term Popover** | `<span class="term" data-term="EUV" data-def="...">EUV</span>` | Clean inline underlined/accented term | Clicking opens a floating definition toast outside `section.slide` (zero slide overlap) |
| **Animated SVG Flow** | `<path class="svg-flow" ...>` inside inline `<svg>` | Clean static dashed/solid vector arrow | Smooth animated signal movement along the path (`body.present .svg-flow`) |

### Data & Story Widgets (`ppt-widgets` block)

The `ppt-widgets` CSS block and `<script data-ppt-widgets>` block are identical in all three HTML starters (`styles/01-standard`, `02-data-story`, `03-developer`); edit them in all three together, and copy both blocks unchanged into any other HTML page that needs them. Live controls (view tabs, range inputs, option buttons, the before/after handle) mount only when `navigator.webdriver` is false, so `html-ppt`, `bundle-offline.mjs` and `check-starter.mjs` always see the complete static slide. Simulator levers are the exception by design: they render a static track and option pills in every mode (live inputs replace them in real browsers), so the static, print and PPTX layout matches the browser and the checker measures the controls too.

| Widget | Markup | Static / PPTX | Browser |
| --- | --- | --- | --- |
| **Detail drawer** | trigger `data-drawer="dr-x"` + `<template id="dr-x" data-title="…">…</template>` inside the slide | Trigger text only; template content is never rendered | Click opens a side panel outside the slide; `Esc` / scrim closes |
| **Chart views** | `data-views` wrapper → empty `<div data-view-tabs style="height:34px">` slot + 2–3 direct children `data-view="막대"` (same data, different form) | First view only | Tab pills in the slot switch views |
| **Count-up** | `<span data-count>1,200</span>` (prefix/suffix outside or inside the span) | Final number | In `?present` counts from 0 when the slide opens (`--m-count`) |
| **Simulator** | `data-sim` wrapper → 1–4 `data-lever="id"` rows (range: `data-min/max/step-size/value` — never `data-step`, which is the progressive-reveal fragment; options: `data-options='[{"label":"550km","value":1.05}]'` + `data-value`) each holding `<b data-lever-value>`; results `data-metric='{"type":"product","k":0.082,"use":["kg","orbit"]}'` or `{"type":"linear","b":2,"c":{"kg":0.05}}` + `data-decimals`; optional `data-scenario='{"kg":100}'` pills; optional `<b data-lever-out="kg">` anywhere in the sim to mirror a lever (add `data-show="value" data-decimals="2"` for an option's number, e.g. a live formula line) | Default lever values, a static track / option pills at the default position, and the authored metric text | Live slider / option buttons replace the static controls; metrics and mirrors recompute live |
| **Before / after** | `data-ba` grid of two `<figure data-ba-side="before|after">` (img + figcaption) | Two figures side by side | Stacked with a drag handle (`--pos`) |
| **Map bubbles** | inline copy of `templates/maps/world.svg` or `korea.svg` + `<circle data-pop cx="lon×k" cy="-lat" r=…>` (k = `data-map-k`: world 1, Korea 0.804) | Map + bubbles; put names/values in an HTML list beside the map | Bubbles pop in, largest first (order them in the DOM) |

Rules:
- A drawer holds supplementary detail (method, assumptions, long explanation). Anything the audience must see stays on the slide, and the drawer's key facts also go into `aside.notes` so the PPTX keeps them.
- The `[data-view-tabs]` slot keeps a fixed height (it is empty in static/PPTX). Lever rows need no reserved space: their controls already render statically — lay the rows out to fill the column (e.g. `flex: 1` rows) and use a mirrored formula line (`data-lever-out`) rather than leaving the lower half empty.
- Simulator formulas are `product` or `linear` only. The checker evaluates every lever-corner combination (results must be finite and ≥ 0) and requires each static metric text to equal the formula at the default lever values; label the result `예시 · 입력값에 따른 계산` and name the source row in the notes.
- Only use numbers from the source material; forecast segments of a trend are drawn as a separate dashed path (`stroke-dasharray="8 8"`) and labelled as forecast.
- Map bubble radius ∝ √value. Base maps are Natural Earth (public domain) via world-atlas (ISC); `templates/maps/LICENSE-world-atlas.txt` travels with them.

### Character Budgets (`1280×720`; scale with the canvas)

Write to these limits before rendering; `check-starter.mjs` catches overflow afterwards, but text written to fit needs no rework. Longer explanation belongs in a drawer or `aside.notes`.

| Element | Max characters (Korean) |
| --- | --- |
| Cover title | 18 per line, 2 lines |
| Slide title (assertion) | 32 |
| Subtitle / lead | 60 |
| Kicker / eyebrow / chapter | 12–24 |
| Card title · KPI label | 14–22 |
| Card / KPI body | 40–70 |
| Chart or map label | 8–10 |
| Source / note line | 90 |
| Drawer body | 200 (+ up to 4 facts) |

---

## 4. Pro Web Presenter Runtime (`?present`)

Included in starters 1–3 and every generated deck:

- **Controls**:
  - `→` / `Space` / `PageDown`: reveal next `[data-step]` fragment, or go to next slide
  - `Shift + →`: skip fragments and jump directly to next slide
  - `←` / `PageUp`: previous slide
  - `Home` / `End`: first / last slide
  - `G`: **Slide Overview Grid** (click any slide thumbnail to jump directly)
  - `N`: **Speaker Notes Drawer** (renders current `aside.notes`)
  - `L`: **Laser Pointer** (tracks cursor as a crisp glowing dot over the slide)
  - `T`: **Start / Pause / Reset Presenter Timer**
  - `F`: **Fullscreen toggle**
  - Bottom minimal HUD bar (auto-created outside `section.slide`): thin progress track + `03 / 16` + elapsed timer + quick buttons for Grid (`G`), Notes (`N`), Laser (`L`), Help (`?`).
- **Export Isolation Guarantee**:
  - None of the HUD, grid overlay, laser dot, or glossary popover exist in the DOM unless `?present` is active.
  - `@media print` and `html-ppt` see only clean, static `section.slide` elements.
