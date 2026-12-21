# LLM Arena interface

The confirmed direction is **Ink & copper**, shared by every page and dialog.
Keep the existing gladiator logo. The interface serves experiment configuration
and result inspection; visual changes must preserve recorded scientific data.

## Color roles

| Role | Default |
| --- | --- |
| Canvas | `#f3f1ec`, warm paper |
| Working surface | `#ffffff` |
| Primary text | `#243b4a`, blue ink |
| Secondary text | `#526773` |
| Heading background | `#233e50` |
| Heading text / secondary text | `#faf6ef` / `#c9d6dd` |
| Action, focus, selection text | `#9c4527`, copper |
| Selected surface | `#f7e8df` |
| Separators / control borders | `#d7dddf` / `#778b92` |

Tokens live in `arena_web/static/workspace.css`. The legacy `--blue` and
`--blue-soft` names encode action and selection roles, including copper in the
default palette. `--run-band*` tokens also serve page and dialog headings.
Forest & chalk and Graphite & iris override these roles in `run.css`; the
browser preference applies across pages. Do not copy palette values into new
components when a role already exists.

Keep success green, warnings amber, and errors red, with text labels. Model,
provider and reference chart colors are data identities, independent of the UI
palette. Match-matrix green/red retains its row-versus-column meaning.

Replay units use self-contained SVG leek pictograms: green leaf fans, pale stems,
team-colored outlines/bands and footprints. IDs, health bars and the active-unit
ring stay separate from the glyph. Summons use a shorter bulb silhouette; dead
units retain the existing faded state. No external images, sprites or fonts are
needed. Draw units back to front and leave room above map edges for the leaves.
Keep the two side labels on one centered row when they fit; wrapped rows align
left. Omit a shared round from these labels, retaining rounds when they differ.

## Composition

- Use a quiet horizontal navigation bar. Blue ink identifies the current page
  or dialog; copper identifies its primary action and current selection.
- Favor flat, ruled lists and aligned fields over nested cards. Participant
  rows group identity, settings and connection/actions; they stack on phones.
- Benchmark creation is one sheet: participants, scenario, repetitions, rounds,
  then optional settings. Keep the save and review/launch actions reachable.
- Monitoring leads with ranking and progression, followed by head-to-head
  results. Resource totals and supporting analyses follow those comparisons.
- Keep progression comparisons in the primary Progression selector: selected
  match scores, own initial/previous versions, the previous pool and reference-only
  scores/gains. Gain requires a complete, comparable fixed-reference cohort.
  Expanded charts and their explanations use the available width.
  Progression and preparation-cost charts include the competition name after a
  simple hyphen, on screen and in PNG titles. Their subtitles contain only the
  selected comparison/opponents. Keep total-spend charts labelled as preparation
  totals, independent of score opponents.
- Explore the results is a single analysis workspace. A native, grouped Analysis
  selector switches between resource goals, performance/resources, cost and token
  totals, variability, complexity, lineages, fight length and errors. Keep exactly
  one supplementary analysis visible; remember the selected view per run across
  filters and navigation. Workspace performance uses the same switcher for scores,
  resources and details. Ranking, progression and matrix retain their priority.
- Every chart has a short title/context header with fullscreen and PNG actions,
  then one shared toolbar for its local parameters. Keep comparison and display
  together, use labelled native fields and align model/opponent pickers with them.
  Long methodology belongs below the plot in a disclosure. Disable PNG without
  chart data; exclude all navigation and parameter toolbars from exports.
- Numeric axes use shared rounded steps (1, 2, 5 and powers of ten), preferring
  whole-number ticks for counts. Keep score percentages on their fixed scale.
  Price charts share a browser-level Price decimals setting (Automatic or 0–8),
  applied to labels and PNGs only. Keep real amounts for geometry, ranks and
  ratios; mark positive values below the selected precision with a less-than
  bound instead of presenting them as free. Preserve unknown measurements.
- The resource goal selects one or several opponents and
  require a score above the threshold against each separately. Show cumulative
  per-model preparation resources through the first observed successful round, including all
  repetitions, tracks and failed/discarded attempts. Earlier-round costs remain
  included under filters. Distinguish not reached, incomplete evaluations and
  partial budgets; preserve these states in PNGs. Complete both starting sides
  and recorded seed schedules. Prefer tournament opponents over historical
  evaluations when both exist; never combine different candidates to pass a set.
  Measure selects cost, summed preparation time, tokens, tool calls, preparation
  fights or replay reads. Recover archived-attempt counters where recorded;
  missing history stays partial. Time is summed work, not campaign elapsed time.
  PNGs use a compact row per model: identity, bar, total and goal/round state.
  Preserve partial markers and full names; keep strategy details in the UI.
- In benchmark monitoring, Score can target an opponent across score charts.
  Show the opponent in chart context and exports; absent fights stay unknown.
  Matrix model visibility removes both axes and its PNG only, without changing
  other scores. Keep these two controls independent.
- Ranking has its own model visibility control, shared by the display and PNG.
  Preserve original scores and rank numbers when hiding rows; keep matrix visibility
  independent. Disable export when no ranked rows remain.
  Compact ranking hides fight and strategy-version counts on screen and in PNGs.
  Ranking subtitles identify only the opponents, including in exports.
  Put the competition name beside Model ranking with a simple hyphen, on screen
  and in the PNG title.
- Keep matrix cells and headers dense, with complete names wrapping naturally.
  PNG exports size columns from the visible names, with readable type independent
  of the current desktop/mobile viewport. Align column headers at the top.
- Matrix context reports observed rounds, repetitions, distinct seeds and unique
  recorded fights for visible pairs, including in PNGs. Keep failures separate
  and avoid substituting planned settings for observed coverage.
  Put the competition name beside Match matrix with a simple hyphen. Keep only
  rounds in the subtitle, the fight total below in copper, and repetitions/seeds
  in Matrix details. Include those details in PNGs.
  In matrix PNGs, place repetitions and seeds inline beside the fight total,
  with each label and its value together. Keep the color legend on the next line.
- Comparison starts with a searchable, ruled run list, folded after submission.
  Show per-run scores and signed percentage-point differences against an explicit
  reference first. Keep incompatible protocols separate, missing scores blank,
  row labels fixed when scrolling, and history/resources in disclosures.
- Core participant identity, provider and exact model ID come before connection
  and model options. Never expose API secrets in previews or screenshots.
- Preserve native buttons, selects, disclosures, keyboard focus and clear error
  recovery. On narrow screens, scroll wide charts and matrices inside their own
  regions, keeping row labels visible.

## Evidence and screenshots

The README tour is generated by `scripts/capture-readme.cjs` from a disposable,
explicitly synthetic demo. All UI examples must be labelled honestly. Screenshots
must come from the rendered application, without cosmetic capture-only CSS.
Inspect desktop and narrow/mobile renders after shared-style changes.
