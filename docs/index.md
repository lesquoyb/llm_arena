# LLM arena documentation

The [README](../README.md) covers the purpose and first launch. This index separates operational instructions, measurement definitions and implementation details. Commands assume an installed checkout; use its `.venv` Python.

## Run and configure

| Reference | Contents |
| --- | --- |
| [Windows](windows.md) and [Linux](linux.md) | Toolchain, bootstrap, local credentials and validation |
| [Interface](ui.md) | Participant setup, launch, monitoring, charts, source history and replay |
| [Command line](cli.md) | Experiment, engine, recovery, storage and export commands |
| [Configuration](configuration.md) | JSON fields, defaults, budget scopes, seeds and source-only manifests |
| [Providers](providers.md) | API protocols, local endpoints, subscriptions, reasoning, usage and billing |
| [Scenarios](scenarios.md) | Presets, roster import, team building and equipment identifiers |
| [Workspaces and profiles](workspaces.md) | Campaign organization, groups, labels, saved providers and pricing overlays |
| [Recovery](recovery.md) | Resume compatibility, uncertain billing, retries, roster changes and frozen preparation |
| [Conversation controls](conversation-controls.md) | Continue/restart/finalize semantics and independent fight work |

## Design and interpret an experiment

| Reference | Contents |
| --- | --- |
| [Protocol](protocol.md) | Experimental units, fixed opponents, feedback treatments, reproducibility and limitations |
| [Scores and resource metrics](results.md) | Score denominators, pooling, progression baselines, cumulative goals, chart filters and export semantics |
| [Benchmark campaigns](benchmark-plan.md) | Pilots, parameter variants, held-out tests and source reuse across runs |
| [Group comparison](group-comparison.md) | Two groups of competitions: champions, pool Elo, duels and how long to beat |
| [Repetition variance](repetition-variance.md) | Spread, paired branches and appropriate sampling units |
| [Round feedback](round-feedback.md) | Fresh histories, inherited source and access to earlier rounds |
| [Complete experiment](complete-experiment.md) | Runnable offline improvement experiment and its artifacts |
| [Initial-only experiment](offline-experiment.md) | Smaller mock workflow without improvement branches |
| [Prompt calibration](calibration.md) | Separate candidate/analyst workflow, training/validation, budgets and recovery |

## Implementation

| Reference | Contents |
| --- | --- |
| [Architecture](architecture.md) | Components, coordinator ownership, provider/tool boundaries and data flow |
| [Execution](execution.md) | Request/fight concurrency, round barriers, retries, worker modes and timing |
| [Preparation tools](tools.md) | Contracts, pagination, source isolation, submission and MCP |
| [Artifacts and exports](artifacts.md) | Journal/fight stores, hashes, table grains, joins and reproducibility limits |
| [Development](development.md) | Test layers, browser tooling, screenshot regeneration and update checks |
| [Engine audit](engine-audit.md) | Pinned revisions, adapter behavior, resource limits and side numbering |
| [Implementation scope](implementation-status.md) | Supported behavior and remaining scope |

Performance references cover [JVM tuning](performance/jvm-tuning.md), [resume verification](performance/resume.md), [provider concurrency](performance/provider-concurrency.md) and [web loading](performance/web-loading.md). Measurements in these pages describe their stated fixture and machine; they are not throughput guarantees.

## Game and model-facing material

| Reference | Contents |
| --- | --- |
| [Strategy authoring](authoring.md) | LeekScript entrypoints, includes, team tools and submission checks |
| [Realistic stats](realistic-stats.md) | Base stats, capital tiers, components and validation |
| [Language sources](language-reference.md) | Imported documentation, versioning and refresh procedure |
| [Corpus index](corpus/index.md) | Documentation available to the model |
| [Pinned API](leekscript-v1/api.md) | Exported signatures, constants and base costs |
| [Mechanics examples](../examples/showcase/README.md) | Runnable demonstrations of chips, summons and combat APIs |

The corpus and pinned snapshots are experiment inputs, not generated from the current prose documentation at read time. Updating an authoring guide that is copied into the corpus affects new experiment identity; existing runs retain their frozen copies.

## Background and historical documents

The [project background](https://blog.baptistel.xyz/en/the-ultimate-llm-coding-benchmark) describes why the benchmark was built and uses exploratory runs to illustrate it. It is not a specification of current defaults or evidence for a general model ranking.

[Cloud roadmap](cloud-roadmap.md) is the original implementation plan. [Laya proposal checks](laya-proposal-check.md) records that subsystem's proposal design. Prefer the current references above for supported operation. [Competition views](competition-interface.md) provides a short screen-layout reference.
