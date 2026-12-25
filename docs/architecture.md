# Runtime architecture

[Documentation index](index.md)

LLM arena is a Python application that orchestrates model conversations and local Java fights. The browser reads the same saved experiments as the command line. It does not contain a second tournament implementation.

## Components and ownership

| Component | Responsibility | Main sources |
| --- | --- | --- |
| CLI | Parse commands, validate configuration, start experiments or engine operations | [`arena/cli.py`](../arena/cli.py) |
| Experiment coordinator | Session state, provider intents, receipts, budgets, checkpoints and round transitions | [`experiment.py`](../arena/experiment.py), [`evolution.py`](../arena/evolution.py), [`parallel.py`](../arena/parallel.py) |
| Preparation service | Session-local file access, compilation, tests, replay reads and submission | [`preparation.py`](../arena/preparation.py), [`tool_schemas.py`](../arena/tool_schemas.py) |
| Provider transports | Native request conversion, streaming, usage receipts and subscription CLI adapters | [`api_providers.py`](../arena/api_providers.py), [`subscription_providers.py`](../arena/subscription_providers.py) |
| Fight coordinator | Incremental fixture collection, dispatch, retry and publication | [`fight_coordinator.py`](../arena/fight_coordinator.py), [`fight_pool.py`](../arena/fight_pool.py) |
| Engine adapter | Stage sources and data, invoke Java, verify and retain results | [`engine.py`](../arena/engine.py), [`ArenaMain.java`](../engine/ArenaMain.java), [`ArenaWorker.java`](../engine/ArenaWorker.java) |
| Persistence | Transactional journal, frozen source trees and compressed fight artifacts | [`experiment.py`](../arena/experiment.py), [`fight_store.py`](../arena/fight_store.py) |
| Web application | Local HTTP API, worker lifecycle, indexed readers and exports | [`server.py`](../arena_web/server.py), [`jobs.py`](../arena_web/jobs.py), [`data.py`](../arena_web/data.py), [`comparisons.py`](../arena_web/comparisons.py) |
| Browser | Navigation, filters, charts, replay and PNG rendering | [`app.js`](../arena_web/static/app.js), [`group-comparison.js`](../arena_web/static/group-comparison.js), [`live-dom.js`](../arena_web/static/live-dom.js), [`chart-export.js`](../arena_web/static/chart-export.js) |

## One experiment

```mermaid
flowchart TD
    config[Validated configuration] --> frozen[Frozen experiment identity]
    frozen --> session[Independent preparation sessions]
    session --> request[Journal provider intent and reserve budget]
    request --> response[Archive provider response and usage]
    response --> tools[Execute requested LLM arena tools]
    tools --> session
    tools --> submission[Freeze submitted files]
    submission --> fights[Run available fixtures on both sides]
    fights --> barrier[Complete round and evaluations]
    barrier --> next[Fresh conversation from prior submission]
    next --> session
    barrier --> reports[Reports and exports]
```

Fights can run while other participants are still preparing. The diagram's round boundary is a completion barrier, not a requirement to defer every fight until the last submission. See [execution scheduling](execution.md).

A participant ID identifies a configuration. A session adds a repetition, round and condition. Round 1 corresponds to internal generation 0. IDs such as `model-r0-g1-feedback` use zero-based internal indices; the interface labels that submission Round 2. Source hashes identify programs, not independent samples: two conversations may independently produce identical files.

## Preparation and provider calls

Within a session, each model request includes the current conversation and the available tool schemas. LLM arena records the outgoing request before dispatch, then records the response, raw usage and tool results. The model's prose alone does not submit code. `submit` closes preparation; reaching an LLM arena budget can instead freeze the latest saved files. A separate final compiler assessment does not turn a submission into a repaired or validated program.

Provider calls may overlap in background threads. One experiment coordinator owns tool dispatch, budget accounting and checkpoint transitions. Engine workers execute independent fights; they do not own the conversations or provider keys. The web server sends recovery and execution requests to the coordinator rather than editing a live session's workspace itself.

Remote calls cannot be made exactly once across arbitrary failures. If the provider may have accepted a billable request but LLM arena has no usable receipt, the session retains its reservation and requires reconciliation. Retrying an engine fixture has no such provider billing effect. These are separate recovery paths; see [recovery](recovery.md).

## Round transitions

The standard format creates the selected `control` and/or `feedback` tracks from each initial submission. Each later round continues its own preceding track; it does not branch into twice as many conversations again.

Each new round gets a fresh history and the previous frozen source files, including `team.json` where present. Earlier assistant messages and tool results are not resent. Both tracks can explicitly read their own earlier submissions. Feedback sessions can additionally read earlier tournament results within their own ancestry; the default is the previous round. Opponent source and private logs are excluded. [Round context](round-feedback.md) specifies that boundary.

Evolutionary population mode has a different transition: select survivors on a common panel, then generate replacements from two parents, or from one with `parents: 1`. Descendants share ancestry and are not independent repetitions. Keep these results separate from the paired feedback experiment.

## Engine process model

The engine and LeekScript revisions are pinned in [`engine.lock.json`](../engine.lock.json). Setup builds their Java artifacts and records their local paths and runtime identity in `.arena/engine.json`. The upstream checkout remains unchanged; the Gradle init script supplies the documented turn-ceiling overlay, and the adapter supplies local registers, scenario setup, optional stall draws and telemetry.

Native fights normally use warm JVM slots. A slot retains the engine classes and upstream compiled-AI cache while each request gets fresh work files and match state. `pooled` mode reloads game/compiler classes; `isolated` mode starts a JVM per operation. Timeouts discard the affected slot. Docker workers use isolated execution. Options and measured tradeoffs are documented in [JVM tuning](performance/jvm-tuning.md).

LeekScript operation limits, script memory, Java heap, provider context and whole-worker deadlines are independent resources. Raising one does not raise the others. [Engine audit](engine-audit.md) gives the operation and memory formulas and the side-number conventions.

## Persistence and readers

The experiment journal holds session state and references to hashed payloads. Frozen source directories are immutable inputs to evaluation. Per-stage `fights.sqlite` files store logical artifact paths and compressed, deduplicated contents. Legacy per-fight directories remain readable. See [artifacts and exports](artifacts.md) for layouts and table grains.

Readers use compact session and match projections for listings and scores. They load full conversations, raw requests, replay actions and detailed metrics when needed. Revision and file stamps invalidate caches. Persistent validation receipts let Resume avoid hashing unchanged data repeatedly; `ARENA_FULL_AUDIT=1` requests full verification.

The browser reconciles live containers through `LiveDOM`, preserving focused controls, open disclosures, scroll positions and active replays. Native select options are updated after focus leaves. PNG export clones the current chart, removes controls, stages its layout and embeds styled HTML/SVG in a raster image. It does not query a chart service.

## Local service boundary

The UI uses `ThreadingHTTPServer` on loopback. Host and Origin checks and an `X-Arena-Token` application token protect modifying requests. This token is not a multiuser authentication system. One managed competition runs at a time; OS locks also prevent concurrent writers to an individual run.

The standard LLM arena file tools enforce session paths and reject traversal and links. Native Java workers receive a reduced environment and resource limits. This is a local research tool, not a public service for hostile programs. Subscription participants configured to use their CLI's own tools have the permissions of that CLI configuration and a different experimental boundary. See [subscription providers](providers.md#local-subscription-providers).
