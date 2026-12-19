# Visual review

Read every screenshot (`check-starter.mjs` output) and, after conversion, every PowerPoint render. Adapted from ppt-master's visual-review rubric (`skills/ppt-master/references/visual-review.md`): hard rules are fixed on every hit, soft rules only when clearly bad, and some things are not touched in review at all. One pass by default; a second pass only for slides that changed.

## Hard rules (fix every hit)

| # | Problem | Fix |
| --- | --- | --- |
| H1 | Anything outside the slide or the safe area (the checker reports it) | move or resize into the content area |
| H2 | Text overflowing or clipped by its box, in the browser or in the render | shorten, reflow, or widen the box; reduce the size only within its role |
| H3 | Overlapping text, or a shape covering text | reposition |
| H4 | Text below 4.5:1 contrast, or text on a busy image without a scrim | add a scrim `div` or move the text; if the colour is a token, change the token for the whole deck and say so |
| H5 | A broken or distorted image | fix the `src` or the `object-fit` |
| H6 | Something the slide plan requires is missing (the chart, the number, the ask) | add it from the plan |
| H7 | In the render only: a colour, icon or chart that disappeared (the converter's summary does not report it) | find the unreadable colour (usually a palette class) and replace it with a token |
| H8 | In the render only: a mid-word Korean line break or a label pushed to the edge | convert with `--hard-wrap`, or add `break-keep` / `whitespace-nowrap` to the phrase |

## Soft rules (only when clearly bad)

| # | Problem | Fix |
| --- | --- | --- |
| S1 | The most prominent element is not the slide's main point | rescale or reposition so the point leads |
| S2 | Lines inside one block crowded, or a large unplanned gap (not on a `breathing` slide) | adjust leading or spacing |
| S3 | Items meant to share an edge or a row drift by more than 4px | snap to the shared edge |
| S4 | Uneven gaps in a row of peers | redistribute |
| S5 | Several decorative colours compete with the accent | fold them into the tokens |
| S6 | Letter-spacing on Korean text above 5% of the size | reduce to 2% or less |
| S7 | A caption far from its image or chart | move it closer |
| S8 | A `breathing` slide built as a card grid | replace with one statement, number or image |
| S9 | A run of slides with the same layout and density and no reason for it | vary the form in the plan (deck-planning.md §4) |

When a soft issue repeats on every slide, it is a deck-wide choice: fix it once in the tokens or the shared CSS, or leave it.

## Do not touch in review

- The tokens' values, fonts and the chosen style (change them deliberately, deck-wide, not as a review fix).
- The slide plan: no added or removed slides, no changed claims or numbers.
- The structure of a slide (column count, chart type) unless a hard rule cannot be fixed otherwise; then say so in the report.

## Report

One line per slide with a finding: slide, rule, what was seen, what was changed (or why it was left). Then the rendered-page diffs from `compare_pages.mjs`, with a cause for every flagged page (for example "bold KPI drawn lighter in PowerPoint").
