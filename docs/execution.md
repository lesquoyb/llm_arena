# Scheduling, workers and recovery boundaries

[Documentation index](index.md)

This reference describes execution behavior. Experimental inputs and scoring definitions are in [configuration](configuration.md) and [results](results.md). Recovery actions and billing decisions are in [recovery](recovery.md).

## Concurrency

LLM arena has two independent concurrency controls:

| Setting | Work | Default |
| --- | --- | --- |
| `parallel_requests` | Provider requests from independent conversations | 1; valid range 1-20 |
| `parallel_fights` | Engine fight slots | 1 when absent; 2 in a new UI configuration |

Provider transports run in background threads. One coordinator executes LLM arena tools, checkpoints state and manages spending reservations. Fight workers can finish independently; results are verified and published without discarding successful peers when another fixture fails.

`request_order: models` alternates model configurations before taking another repetition. `repetitions` groups conversations from a model. Either preference can fill spare slots with repetitions or variants of the same model; it is not a per-model ceiling or a provider RPM/TPM limiter.

For a loopback provider endpoint, conversations of the resident model finish before switching model weights on that endpoint. Conversations of that same model may overlap. The local server can still queue them according to its own parallelism, memory and context settings. LLM arena ordering does not configure Ollama or measure GPU memory. **Provider limits** separately bounds in-flight requests per endpoint; local endpoints default to one request, and the competition-wide cap still applies. See [endpoint controls](performance/provider-concurrency.md).

## Incremental fights and round barriers

Fixed and mock participants prepare before remote/local LLM participants. Once two frozen submissions are available, their fixtures can run while other conversations continue. Ready provider responses and queued conversations take priority over draining a long intermediate engine backlog. Active fights finish and save their results before the batch yields to preparation.

Available current-round tournament fixtures take priority over baseline-panel work. This ordering does not alter source, seeds, scenario, side pairing or cached identities. All required scored fights must complete before advancing the round and creating the next feedback context. Failed or missing entrants pause the boundary rather than being silently dropped forever.

On Resume, eligible conversations are dispatched before an accumulated fight backlog is drained. Already submitted sources and completed fights remain in place. Optional previous-round comparisons add engine work from Round 3 onward; Round 2 reuses its existing initial-version comparisons. They are diagnostic, unscored and unavailable as model feedback.

## Live execution controls

The Activity view shows request and fight counts separately. A submitted snapshot is not necessarily compiler-valid, and compiler validity is not a completed tournament. Details distinguish queued work, in-flight requests, responses waiting for the coordinator, final compiler assessments, active engine phases and failed fixtures.

**Workers: N** applies a fight-concurrency change during execution. Raising it allows more dispatch; lowering it lets active work finish. This setting has no arbitrary upper cap, but each native slot allows a 512 MB Java heap plus process overhead. Select a count appropriate for available memory and measured throughput. The setting persists and is audited in execution requests.

For stopped competitions, **More > Execution & metrics** also changes request concurrency, scheduling preference and previous-round collection. These changes retain counters, frozen sources and completed results. They are interventions to report when preparation time or concurrency is part of the comparison.

**Copy scheduling diagnostics** compares frozen entrants, schedule metadata and saved result records, including unregistered available fixtures. It reports missing work, statuses, appearances and unresolved conversations without source text, prompts or API keys. A pending counter in an older report is not the authority for whether a fixture exists or has completed.

## Failure classes

| Failure | Treatment |
| --- | --- |
| Invalid generated code | Frozen submission remains evidence; report compiler verdict separately |
| Runtime error in a completed LeekScript fight | Keep the engine outcome and error metrics |
| Whole-engine timeout, crash or unreadable output | Unscored infrastructure failure; retry the frozen fixture |
| Known transient provider failure | Retry according to the conversation policy without resetting usage |
| Possibly billed request without a usable receipt | Retain reservation and require reconciliation |
| Missing source or unresolved preparation | Keep session visible; do not fabricate a zero-score strategy |

Engine `timeout` and `engine_error` results receive two automatic retries after the first attempt. Each attempt has new artifacts; sources, seed and scenario stay fixed. Exhausted fixtures remain unscored. Resume or **Retry failed fights** can request another repair pass without generating code again. Preparation tool tests remain historical observations and are not silently replayed.

Transient conversation failures can receive three automatic retries after two, four and five minutes. A successful response resets the consecutive-failure streak. Waiting sessions release request slots. Nonretryable errors and unknown billable outcomes still require intervention. Transport `max_retries` is a separate adapter setting, not another name for either policy.

The no-output watchdog defaults to 300 seconds. SSE heartbeats do not count as model output; actual text, reasoning or tool deltas reset it. Active output can therefore last longer. The socket timeout, preparation wall limit and engine deadline are separate. A silent timeout alone does not establish a quota error.

## Stop and continuation

**Stop** stops new scheduling and waits for dispatched requests to return or time out. Received responses and pending tools are saved for Resume. Killing the process can leave an unknown remote outcome or work after the last saved checkpoint. Closing a browser tab does not stop the coordinator.

**Continue now** requests continuation of a saved session. **Restart preparation** starts with fresh history and workspace, archives the old attempt, and retains usage and remaining budgets. A completed submission cannot be replaced this way after evaluation. Requests go through the coordinator; the web server does not mutate a running worker's state directly. See [conversation controls](conversation-controls.md).

An exhausted preparation can freeze its saved files without another model request. Such a budget stop is not a provider outage. Submission, compiler assessment and fight completion remain separate statuses.

## Worker modes and limits

Native worker JVMs support `warm`, `pooled` and `isolated` modes. Warm mode reuses loaded engine classes and upstream compiled strategies. Every request still has fresh source directories, metrics and registers. Precompilation removes generated `.java`/`.lines` files from the fight workspace to preserve the engine's RAM/error behavior; unexpected in-fight compilation is rejected and retried.

A failed request discards its shared classloader. Warm slots recycle after 1000 requests; pooled slots after 32. Both normally close after 30 seconds idle. `ARENA_JVM_RECYCLE_MATCHES` overrides recycling; zero disables periodic replacement. A worker timeout destroys its slot. Experiment shutdown closes retained workers.

`ARENA_JVM_MODE=isolated` starts a process per operation. Docker uses isolated workers with a read-only root, disabled network and bounded memory/processes. See [Docker setup](complete-experiment.md#optional-docker-backend) and [JVM tuning](performance/jvm-tuning.md). After adapter changes, rebuild it and restart the application. Changing JVM tuning does not require recompiling an unchanged bridge.

Native worker output is limited to 8 MB per file, using an OS limit on Linux and polling on Windows; a Windows file may briefly exceed the threshold. The native backend is not complete isolation for hostile public submissions.

## Caching and validation

Fixed-reference pairs can reuse `.arena/reference-fights` when sources, team builds, resolved scenario, seed, side order, engine identity and timeout match. Failed engine results are not cached; corrupt entries are rebuilt. LLM-strategy fights execute normally. Every scheduled occurrence still contributes its logical appearances to results. Reuse reduces physical engine work, not the size of the declared sample or its dependencies.

Each run retains its own replay/source evidence, so reading its export does not depend on the shared cache. Cached occurrences report zero new engine execution time and retain the original timing as cache metadata.

New results are verified before publication. The coordinator retains compact verified records across cooperative yields and schedule extensions. Persistent validation receipts accelerate a fresh coordinator's Resume. Changed inputs receive full verification; `ARENA_FULL_AUDIT=1` forces content rechecks. See [resume verification](performance/resume.md).

## Timing and throughput

Preparation duration includes provider, tool and coordination work. Engine details separate staging, process execution, reading/hashing, cache work, verification and publication waits. Slot duration is not Java process lifetime. Concurrent phase totals overlap and must not be added as a wall-clock breakdown. CPU seconds and elapsed seconds measure different things.

The Activity throughput counter counts physical completions over the last 60 seconds, with cache hits separate. It starts at zero and decays during idle periods; it is not a forecast based on the configured worker count. Measure with the intended scenario, code, seeds, storage and hardware before choosing concurrency. [Performance diagnostics](performance/web-loading.md) covers reader latency; [JVM tuning](performance/jvm-tuning.md) covers fight execution.
