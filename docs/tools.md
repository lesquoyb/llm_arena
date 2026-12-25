# Preparation tools and session lifecycle

[Documentation index](index.md)

The standard provider adapters and MCP server share [`tool_schemas.py`](../arena/tool_schemas.py) and the [`Preparation`](../arena/preparation.py) service. The available subset depends on the scenario, round, feedback permission and calibration configuration. Tool discovery is not the only check: the service also rejects unauthorized calls made by name.

## Standard contracts

| Tool | Effect and important arguments |
| --- | --- |
| `list_files` | List the session's saved `.leek` files |
| `read_file` | Read `path`; character-based `offset` and `limit` |
| `write_file` | Save `path` and `content`; does not compile or submit |
| `read_docs` | Read the frozen corpus by relative `path`, with character pagination |
| `lookup_api` | Search names/signatures/constants; `queries` batches up to 20 searches in one invocation |
| `analyze` | Compile the saved `entrypoint` and configured team entrypoints; no source mutation |
| `test` | Two training fights, one per starting side; passive or an own `opponent_entrypoint` |
| `read_replay` | Read a training `test_id`, `side` and `section`, with pagination |
| `submit` | Freeze the saved sources and selected team, then close preparation |

`write_file` returns whether the file was created or updated. A successful write does not establish that it is legal LeekScript. `analyze` returns a status and readable diagnostic messages alongside the original compiler diagnostics. Multiple messages from a single check are not multiple compilation attempts.

`test` accepts training scenario/seed handles, not arbitrary evaluation seeds. The normal training seed is 17. To test two own implementations, save both and pass `entrypoint` and `opponent_entrypoint`. In participant-team mode the opposing copy uses the candidate roster with the alternate script on each member. This does not read other participants' code or alter the saved team.

## Participant-built teams

| Tool | Effect |
| --- | --- |
| `preview_build` | Read-only capital/component calculator for a `level` and allocation |
| `validate_team` | Check `members`, stats, equipment, components and slot rules without saving |
| `configure_team` | Validate and journal `team.json`; member scripts must already exist |

These tools distinguish capital allocations from final stats. Draft validation may report missing source separately; configuration, testing and submission repeat the applicable checks. Skipping a preview does not bypass validation. See [scenarios](scenarios.md) and [realistic stats](realistic-stats.md).

## Earlier source and fight access

`list_submissions` and `read_submitted_file` expose earlier frozen files of the same repetition and track. The shared initial version is an ancestor of both improvement tracks. Reading a submission requires its round and path; it does not reveal results.

Feedback sessions additionally have `list_past_fights` and `read_past_fight`. Omitting `round` lists the previous round; `available_rounds` identifies older accessible ancestors. Sections include `overview`, `teams`, `actions`, `turns` and `logs`. Public team builds are visible; opposing source and opposing debug logs are not. Mirrors and reference evaluations are excluded from tournament feedback. Initial and control sessions cannot obtain those results through a forged tool call.

Evolutionary crossover exposes the declared two parents through its modified source/result contracts; with `parents: 1`, only the selected parent is exposed. Calibration uses training and previous-version records and hides validation/audit data. These are separate treatments. [Round feedback](round-feedback.md) describes the scope and inherited files.

## Pagination

Text pages use character offsets, not line or turn numbers. The default and maximum page size is 16,000 characters. A partial response contains `truncated`, `next_offset` and a complete `continuation` call. Repeat that call until `next_offset` is null, preserving the test/fight ID, side and section. A partial JSON page is not a complete replay.

Listing tools page records; API lookup pages matches. Their offsets are not interchangeable with text offsets. Each executed continuation is another tool call and, for replay tools, another replay-read observation. A batched `lookup_api` still counts as one tool invocation.

Model-facing document JSON is compacted before pagination. Offsets refer to that view. Source URLs, internal paths and provenance stay in the frozen corpus and journal rather than inflating each tool response. Source text and meaningful Markdown line breaks are preserved.

## Files and submission

Source paths are relative to the session workspace. Absolute paths, traversal, links and Windows junctions are rejected. Sources are limited to 128 `.leek` files and 2 MB; `team.json` is written through team configuration and frozen with the sources. Includes must remain inside the submission. See [strategy authoring](authoring.md) for LeekScript examples and identifiers.

An explicit `submit` freezes files; it neither compiles nor repairs them. LLM arena assesses compilation separately and runs evaluation from that snapshot. The next strategy round may edit an inherited copy, but cannot rewrite an earlier evaluation's source.

At a configured preparation limit LLM arena tries to freeze the latest saved files, including invalid or incomplete ones. If there is no identifiable entrypoint or no source, the session records why it has no submission. This is not a last-known-valid checkpoint policy.

A provider finish reason `stop` ends a response, not preparation. Without tools or submission LLM arena sends bounded reminders. After three consecutive reminders, another confirmed response without tools closes preparation and freezes saved sources for evaluation, including compiler/team errors. If there are no saved sources, it records no submission. Provider interruptions and output-limit continuations do not consume this reminder allowance. A length-limited response instead gets continuation while budgets allow it. Failed/unknown remote calls follow the [recovery policy](recovery.md); a retry retains usage and remaining budgets.

## MCP

Initialize the mock experiment without driving its model loop, then attach to an open session:

```bash
python -m arena experiment init configs/offline-demo.json --out runs/mcp-preparation
python -m arena mcp serve --experiment runs/mcp-preparation --session mock-single-r0
```

MCP uses the pinned SDK and stdio transport. The server takes the experiment writer lock, requires a session without a pending provider response, and records the same file/tool/checkpoint effects as native preparation. `submit` closes the session. LLM arena can record the tools used through MCP; an external agent's own model billing is not automatically an LLM arena provider receipt.

The standard LLM arena service has no shell or web tool. Subscription participants may explicitly use their CLI's own tools; those calls and permissions are different from LLM arena tool invocations. See [subscription tool configuration](providers.md#local-subscription-providers).
