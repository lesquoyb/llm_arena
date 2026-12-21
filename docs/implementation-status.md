# Implementation scope

[Documentation index](index.md)

This page distinguishes supported behavior from unvalidated or planned extensions. The [original cloud roadmap](cloud-roadmap.md) is historical. Commands and data contracts are documented in the current references below.

| Area | Supported behavior | Reference |
| --- | --- | --- |
| Installation | Native Windows and Linux x86_64 bootstrap, pinned engine/toolchain, checksums and local runtime record | [Setup](../README.md#install) |
| Strategies | LeekScript 4, includes, immutable submissions, per-member entrypoints and validated participant-built teams | [Tools](tools.md), [scenarios](scenarios.md) |
| Providers | OpenAI, OpenAI-compatible endpoints, Anthropic, Gemini, Claude Code/Codex subscription transports and mocks | [Providers](providers.md) |
| External agents | MCP stdio with the shared journaled preparation service | [MCP](tools.md#mcp) |
| Rounds | Fresh-history improvement, selectable control/feedback tracks, finite or manually stopped campaigns | [Configuration](configuration.md), [round context](round-feedback.md) |
| Populations | Survivor selection, two-parent replacement and optional cross-model recombination | [Results](results.md#scores-and-comparisons) |
| Scheduling | Independent request/fight limits, endpoint controls, progressive fixtures, audited live worker changes and retry policies | [Execution](execution.md), [endpoint limits](performance/provider-concurrency.md) |
| Reference evaluation | Frozen initial panel, built-in and saved references, retrospective tests and optional previous-round comparisons | [Results](results.md), [campaigns](benchmark-plan.md) |
| Recovery | Checkpoints, retained usage, uncertain-call reconciliation, conversation continuation/restart and engine-only repair | [Recovery](recovery.md) |
| Reuse | Saved fixed participants, complete-preparation cloning and source-only tournament bundles | [Campaigns](benchmark-plan.md#reuse-frozen-strategies-without-more-model-calls) |
| Storage | Transactional journal, hashed source/artifacts, per-stage compressed fight stores and legacy directory reads | [Artifacts](artifacts.md) |
| Analysis | Rankings, matrices, progression, reference gains, repetition variation, resource comparisons and cumulative threshold goals | [Metrics](results.md) |
| Inspection | Recorded requests/responses, source versions, diffs, journal, replay and available per-turn telemetry | [Interface](ui.md) |
| Exports | Portable experiment copies, flat CSV tables and filtered chart PNGs | [Artifacts](artifacts.md), [results](results.md) |
| Calibration | Separate prompt/tool/document candidates, target/analyst roles, training/validation, optimization and recovery | [Calibration](calibration.md) |

## Measurement limits

Mock strategies are predefined code, not generated model evidence. Offline provider fixtures validate adapter contracts, not the current behavior of an external API. Live verification requires the user's configured models, accounts, prices and authorization; standard CI makes no paid calls.

Known token usage and configured prices produce estimates, not reconciled invoices. Unknown remote outcomes retain reservations. Subscription profiles record zero marginal API price; remaining allowance and a share of the subscription fee are not measured.

Confidence intervals in fixed-panel reports are exploratory, resample conversations rather than fights, and are conditional on that panel. Current comparative charts use several explicitly documented aggregation rules. They do not establish an overall scientific ranking independently of protocol and sample size.

LeekScript's operation limits are implemented. The optional upstream polyglot runtime is not validated. Native process limits are not a complete isolation boundary for hostile public submissions. Additional CLI-owned tools change the permissions and comparability of subscription participants.

## Outside the current supported scope

Public multiuser hosting, a distributed worker service, validated Python/JavaScript strategy execution, automatic subscription-fee attribution and arbitrary historical-opponent sparring for model tools are outside the current supported workflow. Direct inspection of another participant's source is not part of the standard feedback treatment. TypeScript strategies are outside scope.

Check CI results for the actual revision in use. Local timing samples and successful fixture tests do not establish performance or determinism for every possible strategy and host.
