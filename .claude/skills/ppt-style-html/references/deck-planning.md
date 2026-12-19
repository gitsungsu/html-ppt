# Deck planning

What to decide before any slide is written. Adapted from ppt-master's planning core (`skills/ppt-master/references/plan-core.md`): the same decisions, kept in one HTML comment instead of a design spec and lock. Resolve them from the request and the source without a confirmation round (ppt-master's Quick runtime); ask only when the audience or the purpose cannot be inferred at all.

## 1. Communication contract

Six answers describe what the deck must do. Write them in prose, not as labels.

| Field | Question |
| --- | --- |
| `audience` | Who receives this, and what do they already know and care about? |
| `intent` | What must the deck accomplish? Several purposes may combine, with their order ("report progress, show the risk first, then ask for a decision"). |
| `outcome` | What observable change means it worked: what will the audience know, believe, decide or do? |
| `core_message` | The claim, ask or action that must land even if nothing else is remembered. |
| `delivery` | Presenter-led, reader-led, hybrid (which leads), or self-running; occasion and time limit. |
| `afterlife` | What the file must support afterwards: review, approval, hand-off, archive, nothing. |

Every purpose named in `intent` becomes an obligation in the outline:

| Purpose | The outline must include |
| --- | --- |
| Inform | The facts, with enough context to know why they matter |
| Explain | The mechanism, cause or relationship, made traceable |
| Persuade | Claim + evidence + the material objection or alternative |
| Decide | An explicit ask + options + criteria + trade-offs + the cost of waiting |
| Align | A shared frame + priorities + owners + next steps |
| Teach | Prerequisites + sequence + a worked example or check |
| Report | Baseline + progress + variance + evidence + risk + owner |
| Mobilize | Urgency + agency + one concrete action + the immediate next step |
| Hand off | Context + decisions + status + owners + open items + sources |

## 2. Reading mode

Reading mode decides how much the slide carries, not what the deck is for.

| Mode | Carrier | Slide grammar | Count and rhythm | Notes (`aside.notes`) |
| --- | --- | --- | --- | --- |
| `text` (read-close) | the page | complete sentences, short paragraphs, tables, captions | fewer, fuller slides; mostly `dense` | supplementary context |
| `balanced` (default) | page + presenter | one claim with a short explanation or structured evidence | moderate; mixed rhythm | interpretation and transitions |
| `presentation` | presenter + visuals | one claim per slide, keywords, a large visual or hero number | more, sparser slides; `anchor` / `breathing` | the explanation itself |

Derive it from `delivery` and `afterlife`: asynchronous review, approval and leave-behind lean `text`; projection, launches and classrooms lean `presentation`; both matter → `balanced`. A `presentation` deck and a `text` deck from the same source must differ in slide count, text volume and notes, not only in font size.

HTML note: one deck can serve both. The stacked page and the PDF carry the slide text; the presenter (`?present`, `N` for notes) carries the talk. Write notes even when the user did not ask: they are free in HTML and become PowerPoint speaker notes.

## 3. Slide plan

Write the whole plan before the first slide. One line per slide:

```
NN | rhythm | title (an assertion, not a topic) | audience move | relationship → form
```

- **Title as assertion**: "신규 사용자 전환율 18% 개선", not "전환율 현황". A topic title is allowed only on the cover, a divider or a table of contents.
- **Audience move**: what this slide changes in the audience (now they know / believe / can decide …). A slide with no move is merged, rewritten or cut.
- **Relationship → form**: name what the content *is*, and the form follows:
  - values, dates or durations that set geometry → **chart** (ECharts or `div` bars);
  - row × column facts → **table** (`<table>`);
  - order, cause, hierarchy, membership, contrast, overlap → **structure** (process, comparison, timeline, tree, diagram) drawn with boxes, or Mermaid for a flow;
  - none → text, a hero number, or one image.
  Never pick the form first because a starter happens to have it.
- **Expression**: prose for cause, argument and interpretation; bullets only for genuinely parallel or ordered items, never because the copy is long.

## 4. Rhythm

Tag every slide with one rhythm and set `data-rhythm` on its `section.slide`:

- `anchor`: structural (cover, divider, agenda, closing);
- `dense`: information-heavy (the baseline);
- `breathing`: a low-density pause (one statement, one number, one image). It must stand alone, never filler.

Then read the plan as a whole:

- Dividers visibly reset; a run of same-density, same-form slides is intentional or gets broken up.
- No unplanned run of three-card grids. A card expresses a group or a boundary, not a default.
- Each section moves from frame → evidence → judgment or action when that fits the mode.
- The last section resolves the `core_message` before the deck ends.

**Cover**: one concrete hook from the source's strongest claim, number, moment or conflict, not a generic title on a gradient. **Closing** (only when the deck really concludes): the takeaway or the ask; never an information-free "감사합니다" or a repeat of the cover. A contact or event call to action may close.

## 5. Facts

- Numbers, names and claims come from the source. Reshaping the story is free; inventing facts is not.
- An invented example value (a target, a demo KPI) is labelled on the slide ("예시", "목표") and in the notes.
- A figure from outside research names its source on the slide (a small source line at the bottom).

## 6. Where the plan lives

At the top of the deck, extend the style-profile comment (SKILL.md, "Style profile") with the contract, the reading mode, the direction and the slide plan. It is invisible on the page and in PowerPoint, and the next edit reads it instead of guessing.
