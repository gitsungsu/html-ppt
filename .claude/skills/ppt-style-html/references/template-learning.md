# Corporate Template Learning (`PPTX` · `IMG` · Zero-Dependency Offline)

How to learn one or more companies' slide templates directly from `.pptx` files or slide images (`.png` / `.jpg` / `.webp`) inside locked-down corporate environments — **zero extra `npm` packages, zero Python, zero PowerPoint COM, zero network calls**.

Each company is stored under its own unique `<id>` inside:

```text
<skill>/templates/local/decks/
├── decks_index.json            # Portable registry (id, title, source_type, canvas, tokens, root)
├── tech-atelier-semicon/       # Bundled sample
├── <company-a-id>/             # Isolated logo, theme.css, prototypes.html, style_guide.md
└── <company-b-id>/
```

Existing free-design workflows (`confirm-ui.mjs` 3 mockups) remain completely unchanged unless the user explicitly picks or names a learned template.

---

## 1. Learn from Company `.pptx` File(s)

```bash
node <skill>/scripts/learn-template.mjs pptx <company-id> <sample1.pptx> [sample2.pptx ...] \
  --title "A사 표준 보고서 양식" \
  --desc "사내 주간/월간 보고용" \
  [--primary <sample1.pptx>]
```

What the built-in Node.js ZIP/OOXML parser extracts automatically:
- **Canvas size** (`ppt/presentation.xml` `sldSz` → normalized to `1280×720`, `1024×768`, or proportional `1280×H`).
- **Theme palette & fonts** (`ppt/theme/theme1.xml` 12 colors + `majorFont` / `minorFont` latin & Hangul `ea`).
- **Slide-level observed styles**: character-weighted mode of actual title/body fonts, sizes, colors, accent colors, median title/body bounding boxes, and first-row `a:tbl` header fill/text color.
- **Logos & repeated chrome**: media referenced in `slideMaster`, `slideLayout`, or ≥60% of slides are extracted losslessly to `assets/` (`.emf`/`.wmf` skipped with warning).
- **WCAG 4.5:1-safe `:root` tokens**: guaranteed readable contrast on generated `theme.css` and `prototypes.html`.
- **Multi-PPTX merging**: scalar ties fall back to `--primary` (or the first sample) and are logged in `conflicts[]`.

---

## 2. Learn from Slide Image(s) (`.png` / `.jpg` / `.webp`)

```bash
node <skill>/scripts/learn-template.mjs image <company-id> <slide1.png> [slide2.jpg ...] \
  --title "B사 제안서 양식" \
  [--logo <company_logo.png>] \
  [--canvas 1280x720]
```

Then refine with AI Vision:
1. Open the saved copies in `templates/local/decks/<company-id>/references/` using the host's image reader.
2. Write a small refined JSON patch (`refined.json`) with exact `tokens` (`--bg`, `--surface`, `--primary`, `--accent`, `--accent-2`, `--text`, `--muted`, `--divider`, `--table-header`, `--table-header-text`), `fonts` (`{ "title": "...", "body": "..." }`), and optional `layout_zones`.
3. Recompile all template artifacts deterministically:
   ```bash
   node <skill>/scripts/learn-template.mjs finalize <company-id> --spec refined.json
   ```

---

## 3. Generated Workspace Artifacts

Every learned template creates:
- `templates/template.json` — canonical spec (`tokens`, `fonts`, `canvas`, `layout_zones`, `chrome`, `observed`, `source_type`)
- `templates/theme.css` — hex-only `:root` tokens + `.tpl-topbar`, `.tpl-accent-line`, `.tpl-logo`, `.foot`, card & table rules
- `templates/prototypes.html` — 4 consistent starter slides (`cover`, `split-hero`, `annotated-image` with `.img-annot-stage`, `table-summary`)
- `templates/style_guide.md` — concise 1-page authoring contract for every future deck
- `assets/*` — extracted or attached company logo/background files

---

## 4. Apply Consistently to New Decks

- **Scaffold a brand-new deck using the company template**:
  ```bash
  node <skill>/scripts/deck-ops.mjs template scaffold <company-id> <projectDir>
  ```
  Creates `<projectDir>/deck.html` with the learned `theme.css`, 4 corporate prototype slides, copied `assets/`, and `?present` runtime — ready to fill with new content.
- **Inspect or manage registered templates**:
  ```bash
  node <skill>/scripts/deck-ops.mjs template list
  node <skill>/scripts/deck-ops.mjs template inspect <company-id>
  node <skill>/scripts/deck-ops.mjs template apply <company-id> <projectDir>/deck.html
  node <skill>/scripts/deck-ops.mjs template delete <company-id>
  ```
- **Confirm UI**: Every learned template appears automatically in Step 2's **템플릿 적용** dropdown. Selecting one immediately previews its hex tokens on the live mockup card and records `template_id` / `template_tokens` in `confirm_ui/result.json`.

---

## 5. Corporate Security Rule

- Locally learned corporate templates (`templates/local/decks/*`) are **gitignored** in the `html-ppt` repository (only the bundled sample `tech-atelier-semicon` and `decks_index.json` are tracked).
- **Never** commit or push company logos, colors, or reference screenshots extracted from internal decks to a public repository.
