# Design System (All 18 Visual Styles & 8 Canvas Formats)

Full visual-style and canvas-format parity with `ppt-master` (`references/visual-styles/*`, `references/modes/*`, `references/canvas-formats.md`), adapted for **Dual-Mode HTML** (rich web craft + 100% native `html-ppt` conversion).

---

## 1. Canvas Formats (8 Registered Presets + Custom `WxH`)

Every deck declares its canvas via `:root { --slide-w: <W>px; --slide-h: <H>px; }` and `section.slide { width: var(--slide-w); height: var(--slide-h); }` + `@page { size: <W>px <H>px; margin: 0; }`. Initialize with `node scripts/deck-ops.mjs init <dir> --format <id>`.

| ID | Format | Size (`W×H`) | Ratio | Initial Body | Safe Padding (`X / Y`) | Best For |
| --- | --- | --- | --- | --- | --- | --- |
| `ppt169` | PPT 16:9 (default) | `1280×720` | 16:9 | `20–24px` | `68px / 36px` | Business decks, lectures, webinars |
| `ppt43` | PPT 4:3 | `1024×768` | 4:3 | `20–22px` | `56px / 38px` | Classic projectors, academic talks |
| `banner` | Full-HD 16:9 | `1920×1080` | 16:9 | `32–36px` | `96px / 56px` | 1080p keynotes, digital signage, HD video |
| `moments` | Square 1:1 | `1080×1080` | 1:1 | `28–32px` | `64px / 64px` | Instagram / LinkedIn carousels, posters |
| `xiaohongshu` | Portrait 3:4 | `1242×1660` | 3:4 | `42–48px` | `72px / 84px` | Social knowledge cards, vertical guides |
| `story` | Vertical 9:16 | `1080×1920` | 9:16 | `44–52px` | `72px / 128px` | Reels / Shorts / TikTok vertical decks (keep text in `y=120..1740`) |
| `a4` | A4 Print Portrait | `1240×1754` | 1:√2 | `40–46px` | `72px / 84px` | One-pagers, print flyers, handouts |
| `wechat` | Article Header | `900×383` | 2.35:1 | `24–26px` | `44px / 28px` | Blog/newsletter hero banners |

Custom sizes (`WxH`, e.g. `1600x900`) are supported across `deck-ops.mjs`, `check-starter.mjs`, `slide-editor.mjs`, and `html-ppt/scripts/build_pptx.mjs --size WxH`.

---

## 2. Communication Modes (5 Narrative Skeletons)

| Mode | Skeleton | Best For |
| --- | --- | --- |
| `pyramid` | Conclusion first → grouped supporting arguments → evidence | Decisions, analysis, executive reports |
| `narrative` | Situation → tension/conflict → turning point → resolution | Pitches, case studies, fundraising |
| `instructional` | Big-picture map → concept & steps → worked example → self-check | Training, tutorials, technical explainers |
| `showcase` | Bold hero visual/metric → concise punchy copy → emotional rhythm | Launches, brand stories, keynotes |
| `briefing` | Neutral, scannable, complete, even visual weight | Status updates, reference packs, FAQs |

---

## 3. Visual Styles Catalog (All 18 `ppt-master` Styles + HTML Recipes)

Any style can be paired with any communication mode and any stack (1–3). Choose 3 distinct directions for `confirm-ui.mjs`:

| # | Style | Signature Look | Starter `:root` Palette (`bg / primary / accent`) | HTML/CSS & SVG Recipe | PPTX Note |
| --- | --- | --- | --- | --- | --- |
| 1 | `swiss-minimal` | Strict asymmetric grid, hairlines, bold sans scale, pure whitespace | `#ffffff / #111827 / #0369a1` | `1px` `--divider` rules, 0–6px radius, zero decorative boxes | 100% native |
| 2 | `tech-atelier` | Clean slate canvas, precision badges, crisp SVG schematics, tabular numbers | `#ffffff / #14335c / #e8710a` | Soft `#f4f7fb` panels, 4px left accent bars, decomposable SVG chevrons | 100% native |
| 3 | `editorial` | Magazine hierarchy, top/bottom hairlines, warm paper, pull quotes | `#faf8f5 / #1b2a4a / #c84b31` | Warm off-white canvas, serif/bold headline contrast, 60/40 asymmetric grid | 100% native |
| 4 | `data-journalism` | Dense clarity, oversized tabular KPIs, hairline tables, source footers | `#ffffff / #0f172a / #0284c7` | Small multiples, compact data tables, direct bar labels ≥16px | 100% native |
| 5 | `soft-rounded` | Modern friendly SaaS, generous rounded surfaces, calm elevation | `#ffffff / #1e293b / #4f46e5` | `rounded-2xl`, `--surface` soft fills, gentle shadow, pill badges | 100% native |
| 6 | `memphis` | Energetic textbook clarity, bold dark outlines, solid offset shadows | `#ffffff / #14335c / #e8710a` | `2.5–3px` border on focal items only, `5px 5px 0.1px` crisp hard shadow | Native (`0.1px` blur) |
| 7 | `dark-tech` | Deep obsidian cleanroom canvas, luminous accent, sharp vector diagrams | `#0b1220 / #e2e8f0 / #38bdf8` | `#141f35` cards, `1px` slate border, subtle `drop-shadow` glow | Native (≥4.5:1) |
| 8 | `blueprint` | Technical schematic blue field, dashed frames, monospace annotations | `#0f2342 / #e0f2fe / #38bdf8` | Dashed borders, Consolas callouts, SVG dimension arrows | 100% native |
| 9 | `glassmorphism` | Translucent frosted panels floating on a rich gradient canvas | `linear-gradient / #0f172a / #6366f1` | `rgba(255,255,255,0.72)` + `backdrop-filter: blur(12px)` | Backdrop=img, text native |
| 10 | `photo-editorial` | Full-bleed photography leads with clean directional contrast scrims | `#111827 / #ffffff / #f59e0b` | `data-bg="true"` `object-cover` photo + solid/dark scrim panel | Photo=img, text native |
| 11 | `brutalist` | Raw high-contrast Swiss/neo-brutal blocks, oversized type, heavy rules | `#f5f5f0 / #000000 / #ff3b00` | `0px` corners, `3–4px solid #000000`, stark black/white/red contrast | 100% native |
| 12 | `chalkboard` | Matte slate-green/charcoal classroom board, chalk-white & pastel highlights | `#1c2b24 / #f8fafc / #fbbf24` | Dashed chalk underlines, hand-structured SVG steps, warm yellow/mint accents | 100% native |
| 13 | `ink-notes` | Clean white notebook with fountain-pen navy ink & highlighter accent bars | `#fdfcf8 / #1e3a5f / #d97706` | Thin ruled dividers, translucent highlight mark behind 1–2 keywords | 100% native |
| 14 | `ink-wash` | Minimal East-Asian editorial calm, generous void space, ink charcoal & seal red | `#f9f7f2 / #1f2421 / #b91c1c` | Massive breathing whitespace, vertical accent bar, restrained typography | 100% native |
| 15 | `paper-cut` | Layered tonal paper shapes, soft directional shadows, warm craft warmth | `#fdf8f2 / #2c3e50 / #e07a5f` | Stacked rounded tonal SVG/div layers with gentle `box-shadow` | 100% native |
| 16 | `pixel-art` | Crisp retro-tech grid, sharp 0px corners, stepped hard shadows, monospace | `#111827 / #f9fafb / #22c55e` | `border-radius: 0`, `4px 4px 0.1px` stepped shadows, monospace badges | 100% native |
| 17 | `sketch-notes` | Friendly explainer aesthetic, dashed SVG connectors, warm highlighter accents | `#fffdf7 / #1e293b / #ea580c` | Dashed borders, annotated SVG arrows, approachable step callouts | 100% native |
| 18 | `vintage-poster` / `zine` | Bold editorial poster blocks, framed double rules, high-impact display headers | `#f4ead5 / #1c1917 / #c2410c` | Double outer frame border, bold typographic band headers, strong ink blocks | 100% native |

### Style Blueprint (`<project_dir>/design_blueprint.md`)

A row above is a starting point, not a spec. Once Confirm UI returns the chosen direction, write a one-page blueprint for this deck before authoring, so every slide (and any later restyle) follows the same rules:

1. **Mood sentence** — one line on what the deck feels like, plus 3 decks it suits and 1 it does not.
2. **Palette** — every `:root` token with its role, and the computed contrast of `--text`, `--muted` and chart colours on `--bg` / `--surface` (text ≥ 4.5:1, chart shapes ≥ 3:1).
3. **Type scale** — 5–6 sizes with weights (from §5), title character limit, and title case/letter-spacing rules.
4. **Fixed positions** — where chapter label, page number, source line and title sit on every slide.
5. **Component shapes** — corner radius, button/pill style, divider weight, card treatment, chart mark style.
6. **Photo direction** — 5 mood words, light and colour, and per layout the crop ratio and **which area stays empty for text** (e.g. cover: subject in the right third, bottom-left empty). End with one **prompt suffix** appended verbatim to every image prompt (style, lighting, `no text, no letters, no logos, no watermark`).
7. **Don'ts** — 3–5 moves that would break this style (e.g. adding an accent colour to a monochrome style, dark boxes over photos, small thumbnail photos).
8. **Motion** — the motion-token values (`references/media-motion-video.md` §2.D) and which entry motions the deck uses.

---

## 4. Colour Roles (`:root` Design Tokens)

Always declare colors as **hex, `rgb()`, or `rgba()`** inside `:root` (never Tailwind v4 palette classes that compute to `oklch()`):

- `--bg`: slide background (60%)
- `--surface`: tinted panels, zebra table rows (25%)
- `--primary`: headlines, primary vectors/borders (≥ 7:1 contrast on `--bg`)
- `--primary-soft`: soft fill behind icons/badges
- `--accent`: focal spotlight (≤ 10% area); use `--accent-text` (darker shade, ≥ 4.5:1) whenever accent color is used for text on light backgrounds
- `--accent-2`: secondary track / semantic contrast
- `--text`: body copy (≥ 7:1 contrast)
- `--muted`: captions, axis labels, source footers (≥ 4.5:1 contrast)
- `--divider`: hairlines, borders, inactive rails

---

## 5. Typography Scale (for `1280×720`; scale proportionally for other canvases)

Primary font: **Pretendard** (`@font-face` woff2 weights 400 / 600 / 700, fallback `"Malgun Gothic", sans-serif`). Monospace: `Consolas, "D2Coding", monospace`. For a deck that must look identical on PCs without Pretendard installed, bundle with `bundle-offline.mjs --embed-font`: it embeds a woff2 subset of only the characters the deck uses (typically ~100 KB).

| Role | Size (`1280×720`) | Weight | Leading |
| --- | --- | --- | --- |
| Cover headline | `60–72px` | 700 | `1.15–1.22` |
| Hero KPI numeral | `48–104px` | 700 | `1.0–1.1` |
| Slide title (assertion) | `38–44px` | 700 | `1.2` |
| Card / section heading | `22–26px` | 700 | `1.3` |
| Body copy | `20–24px` | 400 / 600 | `1.45` |
| Table / compact detail | `18–20px` | 400 / 600 | `1.38` |
| Kicker / caption / source | `16–18px` | 600 / 400 | `1.3` |
