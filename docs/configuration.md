# Experiment configuration

[Documentation index](index.md)

The experiment JSON is validated by [`validate_config`](../arena/experiment.py). Unknown top-level fields are rejected. Start from [`configs/offline-complete.json`](../configs/offline-complete.json) and run `python -m arena experiment plan PATH` before starting it.

An experiment generates strategies. A [tournament manifest](#source-only-tournament) instead evaluates existing source folders. They are different schemas.

## Experiment fields

| Field | Type and behavior |
| --- | --- |
| `schema_version` | Integer 1 or 2; current examples use 2 |
| `name` | Nonempty string |
| `models` | 1-20 participant objects; IDs unique within the experiment |
| `replicates` | 1-20 independent initial conversations per generated participant |
| `budget_per_session` | Object; `{}` leaves preparation limits unset |
| `spending` | Object with explicit `allow_paid_calls`; optional total USD ceiling |
| `seeds` | 1-100 distinct positive integers for Round 1 tournament fixtures |
| `scenario` | Team, stats, equipment, map and runtime rules |
| `include_mirrors` | Boolean; identical-strategy self-play diagnostics, outside standings |
| `generations` | Total rounds including Round 1; defaults to 1; `null` continues until stopped |
| `improvement_conditions` | `["control", "feedback"]`, either single-item list, or `[]` for one round |
| `final_seeds` | Distinct positive integers; required for multiple or unlimited rounds; used by later tournaments and the fixed panel |
| `parallel_requests` | 1-20; defaults to 1 |
| `parallel_fights` | Positive integer; omission keeps 1; new UI configurations use 2 |
| `request_order` | `models` or `repetitions`; scheduling preference, not a per-model quota |
| `compare_previous_round` | Boolean, default false; extra unscored comparisons from Round 3 |
| `evaluation_references` | Validated saved-reference participant objects for additional engine-only evaluations |
| `reuse_preparations` | Frozen preparation bindings; generate through the clone/reuse workflow |
| `evolutionary` | Optional population-mode configuration; changes selection and ancestry. `replace` and `cross_models` are required; `parents: 1` keeps the same selection but gives each new strategy a single parent (default 2) |
| `goal` | Optional; one participant improves an existing strategy until it beats a frozen opponent. Written by [`arena compare chase`](group-comparison.md#how-long-to-beat) |
| `prompt_language` | `en` or legacy `fr`; current prompt templates are English |

Preparation seed **17** is reserved and rejected in evaluation seed lists. `seeds` and `final_seeds` may overlap. This compares versions on the same maps; it is not a held-out-map test. Otherwise choose disjoint lists. A configured provider model seed is unrelated to these combat seeds.

Fixed saved strategies normally have one sample per track, regardless of `replicates`. Generated participants keep all repetitions, even if source hashes coincide. Existing runs retain their recorded sampling policy and schedule.

## Participant objects

Mock participants use `id`, `provider: "mock"` and a predefined `profile`:

```json
{"id": "repair", "provider": "mock", "profile": "repair-and-submit"}
```

They make no model calls. The saved-strategy profile also uses `mock` as its transport, but contains archived source and origin data; create it through **Save as participant** or **Add reference strategy**, rather than replacing its fingerprint manually. A saved strategy marked **Use as reference** carries `"reference": "saved"` in its `origin`; it is accepted in `evaluation_references` only with the scenario it was written for.

Real model profiles require `id`, `provider`, `model`, `api_key_env` and `pricing`. IDs contain 1-40 letters, digits, underscores or hyphens, starting with a letter or digit. The model value is the exact provider ID or a supported subscription CLI alias. A profile ID may encode a parameter variant.

| Optional field | Meaning |
| --- | --- |
| `endpoint` | Explicit full endpoint for `openai-compatible`; official protocols have their own address handling |
| `parameters` | Provider-specific generation fields; unsupported fields are rejected |
| `max_input_tokens_per_call` | Conservative input-admission bound; not a provider context setting |
| `max_output_tokens` | Per-response cap; required by the Anthropic adapter |
| `timeout_seconds` | Transport timeout, default 60; 1-3600 seconds |
| `inactivity_timeout_seconds` | No-output watchdog, default 300; actual text/reasoning/tool output resets it |
| `max_retries` | Transport retries, 0-3; separate from conversation and engine retry policies |
| `initial_strategies` | One frozen strategy per repetition, submitted as Round 1 without a model call; also accepted by mock participants. Written by [`experiment start-from`](group-comparison.md#give-both-groups-the-same-round-1) |
| `model_size_billion` | Positive total parameter count in billions; analytical metadata, not a request field |

`openai`, `openai-compatible`, `anthropic`, `gemini`, `claude-code` and `codex` have different parameter contracts. The full request, requested effort and provider receipts are retained. Catalog availability does not prove tool support. See [providers](providers.md) for endpoint examples, local servers, subscription permissions, token accounting and reasoning settings.

## Preparation and spending limits

| `budget_per_session` field | Counted resource |
| --- | --- |
| `max_calls` | Model responses, including continuation after tool results |
| `max_agent_steps` | Executed LLM arena tool invocations; each item in a batch counts |
| `max_test_matches` | Preparation fights; one `test` normally runs two sides |
| `max_wall_seconds` | Recorded preparation duration across model and tool work |
| `max_input_tokens` | Cumulative reported input across calls, including repeated history |
| `max_output_tokens` | Cumulative reported output under the provider usage contract |
| `max_cost_usd` | Per-session estimated API expenditure |

Omission means no limit for that resource. Integer limits must be positive, except `max_test_matches`, which may be zero. All-mock experiments require `{"allow_paid_calls": false, "max_total_usd": 0}`. Real providers, including local zero-priced and subscription participants, require `allow_paid_calls: true`. If present, their total ceiling must be positive.

`max_output_tokens` in a model profile limits one response; the same name in `budget_per_session` limits the sum for that session. Neither bounds total input history or establishes a context-window size.

At an LLM arena preparation limit, the latest saved files are frozen. They may be invalid. An ordinary provider `stop` without tools triggers bounded submission reminders. After three consecutive reminders, another confirmed stop freezes saved source as a fallback; without source it records no submission. A response cut by its output limit can continue within the remaining budgets. See [tool lifecycle](tools.md).

USD prices use dated `currency: "USD"`, `input_per_million` and `output_per_million`, with optional cache-read/write rates. Prices and receipts produce estimates, not invoices. Missing usage stays unknown. Reservations coordinate concurrent requests; they cannot guarantee a hard provider bill cap.

## Scenario

The shared scenario accepts `team_size`, `max_turns`, `entity`, optional `member_stats`, a custom `map` and optional participant-team rules. Read the current validator in [`core.py`](../arena/core.py) and the [scenario guide](scenarios.md) before constructing a non-preset configuration.

`max_turns` supports 1-1000. Optional `stall_turns` supports 10-1000 and declares a draw after that many consecutive turns without life gain or loss. The Simple duel preset sets 100; omission disables this adapter rule. It can change outcomes for strategies that wait longer before acting.

The low-level default is a two-member, level-100 free-stat team. The UI defaults to Simple duel: one realistic level-300 member. Do not assume CLI examples use the UI preset. `entity.cores` controls LeekScript operations and `entity.ram` controls script memory; `max_operations_per_entity` is not a supported field.

Shared rosters fix the same default build for both sides. Participant-built teams use validated per-member entrypoints, equipment and builds under `team_selection`; `configure_team` writes their `team.json`. The current AI-built preset permits 1-4 independently leveled members up to 301. Realistic builds follow [capital and component rules](realistic-stats.md).

Weapon loadouts use the catalog's runtime `item` IDs; chip loadouts use catalog keys. Replay actions use template IDs. A custom map may set `obstacles`, `team1` and `team2`; the default grid has 613 cells numbered 0-612.

## Source-only tournament

[`examples/tournament.json`](../examples/tournament.json) is a runnable example. A manifest lists `name`, `seeds`, `include_mirrors`, `scenario` and `strategies`. Each strategy supplies its ID, path and optional entrypoint and model metadata:

```json
{
  "id": "model-a-rep-1",
  "path": "strategies/model-a-rep-1",
  "entrypoint": "main.leek",
  "model": "exact-model-id",
  "replicate": 1
}
```

This is one strategy entry, not a complete manifest. Source paths are relative to the manifest. Each folder contains `main.leek` or its declared entrypoint, optional `.leek` includes and an optional validated `team.json`.

Optional `pairs`, for example `[["champion-a", "rush"], ["champion-b", "rush"]]`, limits the schedule to those match-ups. Each pair is still played on both sides for every seed.

Without `pairs`, N strategies and S seeds give `N * (N - 1) * S` ranked fights. Mirrors add `N * S`. Reference evaluations and additional round comparisons are extra work; use the planner for a complete experiment.

## Saved settings and run identity

Saving or reviewing a configuration makes no model calls. The UI resolves saved profile IDs again at preview/launch and rejects a stale preview if profiles changed. A started run freezes the resolved configuration. Editing a reusable profile does not update that run.

Changing a stopped run's participants, reference evaluations or execution settings uses explicit audited operations, not an edit to `experiment.json`. Such interventions matter when interpreting results. Reusing saved preparation preserves its original usage; it is not newly generated independent evidence. See [recovery](recovery.md) and [campaign design](benchmark-plan.md).
