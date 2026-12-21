# Scores, progression and resource metrics

[Documentation index](index.md)

A score is defined by its fight category, candidate set, opponents and aggregation weights. A resource measurement is defined by the preparations included in it. Changing those selections can change a chart without changing any source code.

## Score and aggregation units

For completed appearances, `score = (wins + 0.5 * draws) / (wins + draws + losses)`. Stored fractions are between 0 and 1; charts display percentages. With 12 wins, 6 draws and 2 losses, the score is 0.75 or 75%. With no completed appearance it is unknown. A score of 50% can mean all draws or equal numbers of wins and losses; the matrix retains W/D/L.

| View | Unit and weighting |
| --- | --- |
| One strategy or matrix cell | Points divided by completed selected appearances |
| Run model ranking | Pool W/D/L across selected cross-model appearances, then divide |
| Workspace and cross-run comparison | Equal-weight mean of eligible conversation scores within a compatible group |
| Fixed-baseline strategy report | Candidate-side results against the declared frozen panel |
| Fixed-baseline model report | Equal-weight mean of available strategy/conversation scores in that model/round/track/panel |
| Preparation resources | One recorded conversation, not one fight or matrix cell |

For example, pooling 9 wins in 10 fights and 1 win in 2 fights gives `10 / 12 = 83.3%`. Averaging those two conversation scores gives `(90% + 50%) / 2 = 70%`. The difference is intentional: pooled fights and equal-weight conversations answer different questions.

A tournament fight produces an appearance for both participants. Its unique fight count is one, even when both directions are visible in a matrix. Model-level tournament summaries exclude matches between versions of the same model. Strategy-version matrices retain them. Reference-panel analysis counts only the candidate side, including comparisons with its own initial submission.

Engine timeouts, crashes and unreadable results are unscored failures. A LeekScript error inside a completed fight remains part of that outcome. Missing submissions do not silently receive zero. Always report submission coverage, compiler validity and infrastructure failures alongside conditional scores.

## Fight categories

| Category | Example for Round 5 | Interpretation |
| --- | --- | --- |
| Tournament | R5 vs R5 | Relative performance against contemporary entrants |
| Fixed baseline | R5 vs frozen R1 and fixed controls | Performance against an archived common panel |
| Added reference evaluation | R5 vs selected saved references | Retrospective or automatically collected reference evidence |
| Previous-round comparison | R5 vs R4 | Diagnostic comparison with the immediately preceding pool |
| Preparation test | Own working files vs passive or an own script | Training evidence, outside standings |
| Self-play diagnostic | A vs an identical A | Side/runtime diagnostic, outside standings |

Each distinct tournament pair already plays A/B and B/A for every seed; those are both scored fixtures. `include_mirrors` adds identical-copy self-play, not the ordinary second starting side. Model feedback excludes self-play, reference panels and previous-round diagnostics.

The common baseline contains frozen initial submissions plus fixed controls. It therefore includes more than built-in references. **Fixed references only** deliberately excludes the initial LLM submissions. Built-in and saved fixed sources stay unchanged; their behavioral labels are not Elo ratings or a guaranteed ordering of difficulty.

## Scores and comparisons

The shared filters select Model, Round, Track and Repetition. **Matches** chooses the result category. The candidate Model filter keeps that model's opponents available. Round 1 is the initial source. With both tracks enabled, Round 2 branches from the same initial source into control and feedback; later rounds continue each track separately with fresh conversations.

**Score > Overall · selected matches** uses all eligible opponents in that scope. **Against ...** restricts score charts to the selected opposing model/reference across its recorded versions. It affects ranking, progression, score/resource plots, complexity, repetition variation and lineages. Selecting a reference with no tournament evidence can switch to its recorded evaluations; clearing it restores the prior category. Missing evidence stays unknown, and selecting it launches no new work.

The pairwise matrix retains its own row-versus-column definition. Its selection counts follow matrix filters and visibility, independently of the Score opponent. Preparation resources describe the selected candidate versions; selecting an opponent does not charge that opponent's preparation to the candidate.

## Ranking and matrix visibility

Ranking **Models** hides rows from the screen and PNG. Original ranks and scores remain unchanged. **Compact** removes fight and submitted-version counts. The subtitle names the comparison opponents; the title includes the competition name.

Matrix **Models** independently hides both rows and columns, including their strategy versions. Cells show the row's score and W/D/L against the column. Green means a row lead, red a column lead and grey parity. Click a score or count to inspect the exact contributing fights. Model-grouped tournament diagonals are omitted; version grouping can inspect same-model fixtures.

The matrix title includes the competition name; the subtitle identifies observed rounds. Unique fight totals are below the cells, with repetitions/seeds kept together above the color key in PNGs. Counts use recorded selection coverage rather than inventing planned seed coverage when it is unknown. Full names wrap in matrix headers and remain readable at export-specific widths.

These visibility controls do not recompute the statistical sample. They persist while navigating the run and are independent of each other and other charts. Hiding every available entry disables PNG export. Raw CSV export remains a data export, not a copy of the visual hiding preference.

## Progression modes

The primary **Progression > Comparison** selector offers the following measurements. Grouped bars, lines and latest-value views retain the same underlying selection.

| Comparison | Definition |
| --- | --- |
| Score by round | Score within the selected match category at each round |
| Score vs fixed references only | Candidate-side evaluation score against fixed built-in and selected versioned reference sources |
| Gain vs fixed references | Reference-only score minus the first complete comparable baseline, in percentage points |
| Against own Round 1 | Head-to-head score against that repetition's frozen initial submission |
| Against own previous round | Head-to-head score against the preceding version of that repetition and track |
| Against previous-round LLM pool | Candidate-side score against all eligible preceding-round LLM versions, including its own predecessor |
| Score change in selected category | Selected-category score at round t minus score at t-1; the initial score anchors the first improvement |

Own-predecessor comparisons do not cross repetitions or feedback tracks. Only the newer candidate's outcome counts, so the predecessor's loss does not cancel the candidate's win. Head-to-head parity is 50%. Score changes use percentage points: 50% to 60% is +10 pp, or +20% relative change. Relative change is unavailable when the starting score is zero.

The own-initial and Round 2 previous-pool comparisons reuse existing baseline evidence. From Round 3 onward, **Compare every round with the previous round** collects additional engine fights. Enable it at creation or through **More > Execution & metrics** on a stopped run, then resume to fill missing comparisons. It remains active for every later round, including manually stopped campaigns. Turning it off keeps recorded diagnostics. Opening a chart does not launch model or engine work.

Tournament opponents can change across rounds. A higher tournament score alone is not evidence of improvement against a constant task; use a stable reference panel for that claim.

### Comparable reference baseline

Reference-only scores exclude tournament opponents, frozen LLM Round 1 submissions, self-play and preparation tests. Gains require a complete panel with the same reference source versions, seeds, scenario rules and selected repetitions. Both starting sides must be covered. Partial scores can be displayed but do not produce a gain.

The first complete compatible round is the baseline. A zero baseline is valid. Tracks keep separate baselines unless the shared initial round is comparable. A changed panel/protocol starts a new baseline instead of silently subtracting an incompatible earlier score. Missing data stays missing. The global Matches category does not substitute other fight types into this measurement.

## Model size and resource charts

**Analysis > Performance/resources** places mean recorded resource use per selected strategy on X and score on Y. Changing to efficiency bars divides score in percentage points by that mean resource. A score of 60 with 20 tool calls gives 3 pp/call. This ratio is descriptive; inspect both inputs instead of treating it as a universal ranking.

| Resource | Definition and caveat |
| --- | --- |
| Estimated API cost | Reported usage at configured or selected report prices; not a provider invoice |
| Preparation time | Recorded session duration including model/tool/coordination work; not campaign wall time |
| Tokens | Reported usage under each provider contract; tokenizers differ |
| Tool calls | Executed LLM arena invocations, including failures and each call within a batch |
| Preparation fights | Individual training fights, counting both sides of each test |
| Replay reads | Executed `read_replay` and `read_past_fight` invocations, including failed reads and pagination |
| Model size | Total billions of parameters, including all experts for MoE; not active parameters, quantization or VRAM |
| Operations/turn | Selected completed team's engine operations divided by recorded fight turns |
| Lines of code | Reachable submitted entrypoint/includes, excluding blanks/comments and unused sparring files |
| Tool/compiler errors | Recorded preparation failures per selected strategy; separate from combat runtime errors |

Measured zero values remain visible in XY plots. Missing measurements are omitted and identified. Efficiency bars exclude zero/missing denominators rather than implying infinite efficiency. Preparation resources exclude fixed references; intrinsic measures such as model size, code size and engine operations may include fixed references when measured.

Model size is optional metadata. Saved run values take precedence. For older runs, a current profile value can be used only when identity, provider, exact model and endpoint match. `score_per_billion` in exports is the fractional score divided by billions; it is not the percentage-point efficiency unit.

### API cost and token totals

Total API cost/token charts sum the selected preparations, whereas score/resource plots average per selected strategy. Mock sessions have no tokenizer usage. Subscription profiles use zero marginal API prices, not an allocation of their subscription fee. Missing or unsettled usage remains unknown/partial.

Regular input, cached input, cache creation and reasoning must follow the provider receipt contract; they cannot all be added as independent token categories. Current report repricing can differ from historical accounting checkpoints. See [provider accounting](providers.md#usage-costs-and-resume) and [CSV grains](artifacts.md#flat-csv-exports).

## Cumulative resources to reach a goal

**Analysis > Resources to beat opponents** answers how much recorded preparation a model spent before a successful round, rather than the price of its cheapest isolated successful strategy. The measure can be estimated API cost, summed preparation time, tokens, tool calls, preparation fights or replay reads.

Choose one or several opponents and a threshold (50%, 60%, 75% or 90%). A single observed strategy must score **strictly above** the threshold against **each** selected opponent. At a 75% threshold, exactly 75% does not qualify. Averaging an easy win with a hard loss cannot satisfy the goal.

Formally, choose the first round r containing a candidate strategy s for which every target comparison is complete and `score(s, target) > threshold`. Then total the candidate model's recorded preparation resource through the **end of r**, across all its repetitions and tracks, including failed, withdrawn and discarded attempts. Shared preparation is not charged twice as two independent sessions; archived attempts contribute their recorded counters. Reused preparations retain historical resources.

The candidate/track/repetition filters choose eligible winning strategies. Round is an inspection horizon. Those filters do not erase earlier rounds or unsuccessful sibling preparations from the budget. Opponent preparation, later rounds and engine compute are excluded. Summed preparation time is not elapsed wall time when sessions overlap.

Both starting sides and the scheduled seed panel must be complete. Tournament comparisons take precedence for a strategy/opponent pair; evaluation results are used when no tournament comparison exists. Preparation and previous-round diagnostics never establish the goal. Selected targets are excluded from candidate rows.

| Result | Meaning |
| --- | --- |
| Reached | At least one complete observed strategy exceeds every target; show the first successful round and cumulative total |
| Not reached | No qualifying strategy; show spend so far without claiming success |
| Incomplete evaluations | A required target, seed or starting side lacks measured results |
| Partial total / Unknown | Success evidence and resource completeness are separate; historical or unsettled usage prevents an exact total |

The supporting per-opponent scores remain inspectable. PNG uses one compact row per model with total and outcome/round; `+` marks a partial total. This is a round-level observed budget, not the exact instant of the first win, an optimal search policy, or a prediction of the next independent attempt.

## Variation between repetitions

Within a round and track, compare repetitions on the intersection of opponent versions, seeds and candidate starting sides. Every repetition has equal weight on that common panel. Missing evidence is not replaced with zero; coverage is reported. The chart shows points, min/max, quartiles, median and mean.

Sample variance divides squared deviations by `n - 1`; SD is its square root. Score SD is in percentage points, variance in squared percentage points. With fewer than two observations variance/SD are unknown. These spreads are not confidence intervals. Outcome disagreement compares W/D/L for common fixtures and can be nonzero even when every repetition has the same average score.

**By model · feedback pooled** averages selected branches within each complete shared round, then gives the shared rounds equal weight. It counts the initial round once and excludes a round missing a selected branch. **Every round & repetition** displays each conversation separately; later rounds and related tracks remain dependent. Do not treat the combined box as an independent-generation uncertainty estimate. See [repetition variance](repetition-variance.md).

## Complexity and errors

**AI complexity > XY · score on X** places score on X and the chosen complexity measure on Y. Bars retain the one-row-per-model view. Operations/turn and operations/fight depend on opponent and duration; operation-limit hits count exhausted turns. Static line/function counts follow reachable submitted files, not all files written during preparation. Missing metrics are not inferred from source names.

Tool error rate divides failed executed invocations by executed invocations. Compilation failure rate uses checks that returned a compiler verdict; multiple diagnostics from one check count as one failed check. Timeouts without a compiler verdict stay separate. No observed checks means unavailable, not zero failure. These are reliability observations, not an automatic hallucination score.

## Cross-run comparison

**Compare** selects runs with a searchable list, then groups compatible protocols. A Reference run, initially the oldest in the group, anchors signed score differences. An 80% score against a 40% reference is +40 pp. If either measurement is missing, no numeric difference is fabricated.

Grouping checks scenario, evaluation seeds, reference source identities, preparation policy/corpus, scientific engine identity and mock/real mode. Model parameters remain part of the model identity; rounds/tracks remain distinct. Equal-weight complete-conversation means differ from a single run's pooled ranking. Incomplete conversations are reported separately and exported copies are excluded. See [workspaces](workspaces.md).

## Chart display and export

Numeric axes use natural steps such as 1, 2, 5, 10, 20 and 50; count axes use integers where possible. **Price decimals** selects automatic formatting or 0-8 decimal places, shared by price charts in the browser. Rounding affects labels, not calculations or ordering. A tiny positive amount that rounds below the display unit shows a bound such as `<$0.01`; true zero stays `$0`.

Clicking a model legend item or using Enter/Space changes only that chart's visibility. It does not recompute scores or alter CSV data. PNG omits hidden marks and legend entries while retaining the plot scale. Labels stay intact; complete legend items wrap between rows. Export removes interactive toolbars and keeps the selected comparison. Empty charts disable PNG.

Progression, ranking, matrix and resource titles include the competition label using a simple hyphen. Comparison subtitles stay specific to their measurement. Total preparation charts do not imply that changing a score opponent changes historical expenditure. Full screen expands the plotting area; methodology notes use its available width.

## Implementation references

- [Run summary and score selection](../arena_web/static/app.js)
- [Reference-only score and comparable baseline calculation](../arena_web/static/reference-progress.js)
- [Cumulative resource goals](../arena_web/static/cost-to-beat.js)
- [Repetition statistics](../arena_web/static/repetition-stats.js)
- [Fixed-panel reports and paired effects](../arena/analysis.py)
- [CSV grain and joins](artifacts.md#flat-csv-exports)
