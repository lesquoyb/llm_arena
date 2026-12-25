# Local interface

[Documentation index](index.md)

The interface configures and inspects the same experiments as the CLI. It runs locally with Python and static browser files. No Node.js, database server or Leek Wars account is needed at runtime. The interface and current prompts are in English; archived messages keep their original text.

## Start

Install with the [Windows](windows.md) or [Linux](linux.md) guide, then run:

```powershell
.\.venv\Scripts\python.exe -m arena ui --open
```

```bash
.venv/bin/python -m arena ui --open
```

The default address is **http://127.0.0.1:8765**. `--port 9000` selects another port; `--runs PATH` selects another run directory. Keep the terminal open. Ctrl+C closes the server and requests a checkpointed stop of active work. Closing the browser alone does not stop a run.

Existing runs appear automatically. An archive can remain readable without its original runtime. Resuming execution additionally requires compatible inputs and provenance; see [recovery](recovery.md).

## Offline demo

1. On **Overview**, select **Configure demo**.
2. Keep the mock participants and review the scenario, repetitions and rounds.
3. Select **Review & launch**, then **Start benchmark**.
4. Open the run's Summary, Conversations, Code & versions and Matches.

The complete demo configuration plans 80 evaluation fights plus requested preparation tests. Mock code is predefined, while compilation and Java fights are real. Its scripted improvements illustrate branching; they do not measure learning. For a smaller trial, choose one round and one repetition.

## Participants and credentials

A participant profile stores an ID, provider, exact model, parameters, optional limits and dated USD token prices. **Load models** reads the provider catalog; it neither generates a strategy nor establishes that every listed model supports tools. Local servers use OpenAI-compatible endpoints. Claude Code and Codex profiles use the installed CLI's login. See [providers](providers.md) for protocol-specific settings.

Copy `.env.example` to `.env` for persistent local key bindings and restart the server after edits. A key entered in the UI stays in server memory until shutdown and is not saved in profiles or run artifacts. The environment-variable field contains a variable name, not the secret itself.

**Display name** supplies a shorter chart label without changing identity. **Chart colors** sets provider defaults and participant overrides. **Groups** organizes profiles for filtering and bulk selection. These settings are shared across workspaces; editing them does not regenerate strategies. [Workspaces and profiles](workspaces.md) documents saved providers, groups, labels and report repricing.

![Participant profiles](assets/screenshots/participants.png)

## Create and launch a benchmark

Open **Benchmarks > New benchmark**, select participants, a scenario, repetitions and rounds. Search and **Selected only** filter the participant list without clearing hidden selections. **Add participant** creates and selects a profile without discarding the draft. Creating from a workspace assigns the saved configuration to that workspace.

**Review & launch** saves the configuration and opens its summary. **Back to settings** returns to the same draft; reviewing again updates it. **Save configuration** retains settings for later. None of these actions calls a model. **Start benchmark** is the execution step; real API/subscription participants require authorization there.

![Benchmark configuration](assets/screenshots/new-competition.png)

### Advanced benchmark settings

| Group | Controls |
| --- | --- |
| Learning & execution | Feedback/control tracks, population format, strategies copied from the Round 1 of another benchmark, provider and fight concurrency, optional previous-round comparisons |
| Game rules & roster | Combat seeds, turn/stall limits, team stats, equipment and map settings |
| Preparation limits | Optional model/tool calls, tests, tokens, time and estimated cost limits |
| Saved team & import | Presets, public roster snapshots and JSON import |
| Workload details | Planned submissions, fixture categories and fight counts |

Rounds include the initial strategy. One round has no improvement stage; later rounds continue the selected tracks. **Until manual stop** leaves the number of rounds open. Each repetition is a separate initial conversation. Fixed saved references normally have one sample rather than the generated repetition count.

Preparation limits are blank in new configurations, but usage is recorded. Demos and existing configurations keep their own limits. An Anthropic profile still needs a per-call output cap. Prices, budgets, seeds and concurrency have different scopes; see the [configuration schema](configuration.md).

### Scenario presets and character sheets

**Simple duel** fixes one realistic level-300 member and four direct-damage weapons. **Dream team** loads a frozen public roster without contacting Leek Wars. **AI-built team** lets each model choose its own members, builds and equipment under the common rules.

The shared-roster editor shows final stats, capital consumption, component bonuses and equipment capacity. Sliders adjust final stats through legal capital tiers. In participant-built mode, the model uses build/team tools; the visible reference roster does not impose its build. See [scenarios and runtime IDs](scenarios.md) and [capital rules](realistic-stats.md).

![Character sheet](assets/screenshots/character-sheet.png)

## Follow a run

**Summary** opens with the ranking, progression and match matrix. **Activity** contains request/fight workers, queue and throughput details, execution controls and conversation recovery. Other views link to it through a short status line. The selected Model, Round, Track and Repetition filters affect exploration; execution totals still describe the whole competition.

Filters are saved in the URL. A candidate Model filter does not erase its opponents. **Matches** above the charts selects the result category; the **Score** picker can measure performance against a selected opponent. Changing these controls reads recorded data and does not launch fights.

### Conversations and source history

**Conversations** selects a model and session, then displays its recorded messages. Open a row for reasoning returned by the provider, tool arguments, receipts, diffs or raw records. **Expand messages** and **Collapse messages** control the outer rows separately from inner details. The sent-request record contains exact messages, schemas and parameters; older archives may lack records that were never saved.

Live following appends new messages. Scrolling up, opening records or inspecting an earlier page pauses following; **Follow latest** returns to the tail. Historical messages remain paginated. Opening a conversation does not rerun it or expose hidden provider reasoning.

**Code & versions** reconstructs successful writes and inherited files. Select a file/version and compare it with an earlier version or the empty state. Rejected writes stay in the conversation but do not become a version. **Open conversation** links back to the corresponding thread. Frozen-only participants have sources without an invented generation history.

![Recorded tool exchange](assets/screenshots/conversation.png)

![Source history](assets/screenshots/code-versions.png)

New rounds inherit frozen files, not the earlier conversation history. Both tracks can read their own earlier submissions. Only feedback sessions can inspect their own earlier tournament records. See [round context](round-feedback.md) and [tool permissions](tools.md).

### Matches and replay

The match list filters by model, opponent, round, track, outcome and text. Outcome is relative to the selected participant, regardless of starting side; without one it uses side 1. Matrix result links retain the exact version pair and stage. Clearing or changing those restrictions returns to model-level filtering.

The replay supports playback, speed, stepping and seeking, with schematic local leek glyphs, IDs, team colors, health and active-unit markers. Summons appear when created and disappear when rewound before creation. Dead units fade. These are local SVG symbols; the viewer uses no official game images. Raw events remain available for effects that are not animated.

![Schematic fight replay](assets/screenshots/replay.png)

**View executed code** reads the selected fight's archived source snapshot and verifies its recorded hash. This can differ from the final submitted strategy for preparation tests. **Code history** opens the generation history separately. Reading either makes no model call.

Detailed statistics cover team/entity operations, errors, actions, damage, healing, movement and available per-turn telemetry. Missing measurements in older fights stay unavailable. Script operations, script memory, Java heap and elapsed time are distinct resources; see the [engine audit](engine-audit.md).

### Results and chart controls

Ranking and matrix visibility controls are independent. Hiding a model removes its displayed rows/columns and PNG entries without recomputing the original scores or ranks. Compact ranking removes fight/version counts. Matrix details include observed rounds, repetitions, seeds and a unique fight total below the cells.

**Progression > Comparison** selects round scores, fixed-reference scores/gains, own initial/previous versions, the previous LLM pool or score changes. Availability depends on recorded evaluations and collection settings. **Explore the results > Analysis** shows one supporting view at a time: cumulative resource goals, score/resources, totals, variation, complexity, lineages, fight length or errors. Settings remain with their chart.

![Ranking and round progression](assets/screenshots/ranking-evolution.png)

![Match matrix](assets/screenshots/matrix.png)

**Export PNG** preserves the current visible data, title, comparison and legend, omitting controls. Hidden marks are omitted. Full model names stay together in the legend; complete items wrap to another row if needed. Matrix names remain readable at their export-specific column widths. Price precision affects display only, including PNGs; raw data and ordering keep their precision.

Full screen uses the browser API when available and an expanded fallback otherwise. Escape returns to the page. Progression and resource plot widths adapt to the available space. Explanations fold beneath the chart. The [results reference](results.md) defines denominators, missing results, comparison groups and cumulative resources to reach a threshold.

## Change or recover a run

Stop the competition before **More > Edit participants** to add, withdraw or reactivate profiles. **Freeze preparation** keeps the preceding submitted strategy fighting without further model requests. Existing versions and usage remain archived. Participant changes are audited; they can alter comparability.

**More > Reference strategies** selects additional evaluation opponents and rounds with saved submissions. **Save & run evaluation** runs missing engine fixtures without model calls. Including those results in displayed standings is a separate exploration choice. Existing fights are retained when hidden. **Retry failed fights** repairs infrastructure failures without regenerating strategies.

**Continue now**, **Restart preparation** and **Retry conversation** have different effects on files/history, but retain recorded usage. Uncertain API charges require reconciliation. See [recovery](recovery.md), [conversation controls](conversation-controls.md) and [execution](execution.md).

**Save as participant** copies a frozen submission into a reusable fixed profile. **Clone with saved preparations** reuses eligible complete preparations in a new competition. These preserve origin and historical resources, rather than producing independent new generations. Use the same scenario where required; see [reuse workflow](benchmark-plan.md#reuse-frozen-strategies-without-more-model-calls).

**Use as reference**, on a saved strategy in **Participants**, turns it into a reference strategy like the built-in ones. **Save as participant** offers the same choice directly. It then appears under **Automatic reference evaluation** when creating a benchmark, in **More > Reference strategies** of existing benchmarks, and among the reference opponents of a [comparison of two groups](#compare-two-groups-of-benchmarks). Its fights stay outside standings and model feedback.

Built-in references adapt to any scenario. A saved strategy keeps the exact game rules and team it was written for, so benchmarks with other rules refuse it. **Configure > Stop using as reference** removes it from these lists; benchmarks that already use it keep it.

## Files, exports and comparisons

**Files** starts with sources and reports. Enable **Include raw fight, tool and provider artifacts** for the full tree. Rendered JSON/Markdown previews are bounded; Raw and downloads retain full content. Embedded HTML is escaped. Enabling static engine data does not turn it into model conversation content.

The journal and Files views expose the run's recorded artifacts, including logical paths held in fight stores. Downloading an experiment creates a separate copy with a hash inventory. CSV downloads have different row grains; do not sum repeated generation costs after joining them onto fights. See [artifacts and exports](artifacts.md).

**Compare > Benchmarks side by side** searches and selects runs, then groups compatible protocols. Its reference run determines signed percentage-point differences. Missing results stay missing. A display-name match does not establish protocol compatibility. [Workspaces](workspaces.md) explains aggregation and [results](results.md) explains weighting.

## Compare two groups of benchmarks

**Compare > Two groups of benchmarks** answers a question such as "does crossover write better strategies than standard improvement?". Each group should hold several finished benchmarks: one benchmark is one observation, whatever its number of fights.

1. Select **New comparison**, name both groups and assign benchmarks to **Group 1** or **Group 2**. **Add all of one type** fills a group with every crossover, one-parent or standard benchmark. Benchmarks with other game rules cannot be mixed.
2. Keep the reference opponents that none of these benchmarks met. They measure the general level.
3. Choose who improves the losing strategies, how many conversations it may use and, for a paid model, a spending limit. The limit applies to each attempt separately.
4. **Create comparison** freezes the best strategy of every benchmark. Settings can change until the first fight.
5. **Start fights** plays all fights on this computer without calling a model. **Stop** keeps finished fights, and **Continue** plays the missing ones.
6. **Start** under **How long to beat** gives every losing strategy to the chosen participant until it beats the winner. This is the only stage that can call a paid model. The dialog shows the maximum number of conversations and the maximum spending before it asks for authorization.

Results appear on the same page after each stage: Elo of every champion, a matrix of duels, how many conversations the losers needed, averages of each group and the full ranking of strategies. The matrix shows the fight score, the conversations or the cost. Charts export to PNG, and **Download** gives the report and the data tables.

Every attempt to catch up opens like a normal benchmark. Its Summary starts with the goal: the score against the winner and the change against hidden opponents after each conversation. These attempts and the comparison fights are stored under `runs/comparisons/` and stay out of the other lists.

To give two benchmarks the same first strategies, open **Learning & execution > Round 1 strategies** in the second one and select the first. **Benchmarks go in pairs** then compares each pair separately.

[Group comparison](group-comparison.md) defines champions, Elo, the statistical test and the lead.

## Appearance and updates

**More > Appearance** selects Ink & copper, Forest & chalk or Graphite & iris. The browser remembers the palette. Participant colors and win/loss semantics remain separate; configure model colors through Chart settings.

Live refresh preserves focused controls, open disclosures, reader scroll and replay state. If an updated static page calls an unavailable server route, stop the run, restart the updated server and resume; a page reload alone cannot update the Python process. After Java adapter changes, rebuild it too. See [development and screenshots](development.md) and [reader performance](performance/web-loading.md).

All screenshots in this guide are generated from the disposable synthetic UI fixture. They make no provider or engine calls and do not report measured model performance.
