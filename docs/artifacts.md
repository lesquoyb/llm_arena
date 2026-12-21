# Artifacts, storage and exports

[Documentation index](index.md)

A run is a directory containing its frozen inputs, conversation journal, submitted sources and fight results. The browser and CLI read this same data. Reports are derived views; deleting or editing them is not a supported way to change a session or score.

## Run layout

Typical experiment paths are shown below. Optional evaluations and later rounds appear only when configured or executed. A logical fight artifact may be in a SQLite store rather than an ordinary file.

```text
runs/<run>/
  experiment.json                 frozen config and provenance
  corpus/                         documentation supplied to participants
  journal.sqlite                  session states and event references
  artifacts/<digest>.json         journal payloads and checkpoints
  sessions/<session>/
    workspace/                    mutable preparation files
    submission/                   frozen source snapshot
    conversation.json             conversation export
    tools/                        analyses, tests and tool artifacts
    restarts/                     archived attempts after explicit restart
  tournament/                     Round 1 current-vs-current fights
    experiment.json               frozen fixture schedule
    fights.sqlite                 compressed logical files and records
  g1-tournament/                   Round 2 tournament
  g2-tournament/                   Round 3 tournament, and so on
  controls/                       archived fixed control sources
  evaluations/
    g0-panel/                     initial candidates on the common panel
    g1-panel/                     Round 2 candidates on that panel
    ...                           reference and previous-round evaluations
  feedback/                       retained feedback records
  report.json, report.md          execution summary
  analysis.json/csv/md/html       fixed-panel analysis, when produced
```

Internal generation indices start at zero. Do not infer the visible round number from a filename without adding one. Exact session and stage identifiers are retained in journal records and flat exports.

## Journal schema

[`Journal`](../arena/experiment.py) currently uses SQLite `user_version = 2`. The tables are implementation details, useful for read-only inspection:

| Table | Contents |
| --- | --- |
| `sessions(id, state)` | Current serialized state of each session |
| `session_metadata(id, checkpoint_sha256, metadata)` | Compact listing projection bound to the checkpoint hash |
| `events(id, session, kind, payload)` | Ordered events with time and artifact references |
| `objects(id, kind, parent, artifact, sha256)` | Typed provenance objects and their expected artifact hashes |

Provider intents precede requests. Responses, usage, tool execution and state changes are checkpointed with hashed payloads. Request records include the sent messages, tool schemas, model parameters and available provider IDs; authentication fields are redacted. Older runs cannot show fields that were never recorded. Response archives can be referenced from state rather than duplicated in each checkpoint.

Use the interface's Journal or the data reader for normal inspection. A read-only SQL query can enumerate event kinds without loading source files:

```sql
SELECT kind, COUNT(*) AS events
FROM events
GROUP BY kind
ORDER BY events DESC;
```

Do not write SQL to repair checkpoints. Session state, its frozen payload and the object hash must agree. Use the supported recovery operations instead.

## Fight store

Each new fight stage uses [`FightStore`](../arena/fight_store.py), schema 1:

| Table | Key and contents |
| --- | --- |
| `blobs` | SHA-256 key, uncompressed size and zlib-compressed bytes |
| `files` | Logical relative path, content hash, modification time and change sequence |

Sources, empty logs and scenarios are deduplicated by content. Reading a blob checks its exact uncompressed bytes against its hash. Logical paths remain compatible with older records such as `matches/<id>/attempt-N/result.json`. The store uses WAL transactions; copying only the main database during a live write is not a consistent backup.

Results retain compact outcomes, scenario bindings, source identities, logs, replay data and metrics. Engine winners use side 0 or 1, with -1 for a draw. Serialized replay teams use 1 and 2. A fixture and each attempt have distinct identities; failed attempts remain evidence when another attempt succeeds.

Older per-fight folders remain readable. To compact them, stop the run and use:

```bash
python -m arena storage report runs/<run>
python -m arena storage compact runs/<run> --keep-files
```

`--keep-files` verifies/stores contents while retaining the original folders. Without it, compaction reclaims the stored copies after checking them. The logical artifact paths and results do not change.

## Portable experiment export

```bash
python -m arena experiment export runs/<run> --out exports/<new-directory>
```

The export is a separate readable copy with `export.json` as a file/hash inventory. It retains sources, reports and fight evidence; paths from the original machine remain provenance, not dependencies for reading the copy. The UI excludes exported copies from run aggregates to avoid double counting. An exported copy is not a writable resumed competition.

To back up resumable work, stop the competition and preserve the original run directory together with its required runtime and project revision. A readable archive and a compatible execution environment are separate requirements. See [resume compatibility](recovery.md).

## Flat CSV exports

For analysis across several runs:

```bash
python scripts/export_benchmark.py runs/batch-a runs/batch-b --out exports/campaign-01
```

Or select all original runs under a directory:

```bash
python scripts/export_benchmark.py --runs runs --out exports/campaign-01
```

The output directory must be new. Files are UTF-8 CSV with a BOM. Empty cells mean unknown, not zero. [`benchmark_export.py`](../arena/benchmark_export.py) defines the columns; each export's `README.txt` records the table grains.

| File | One row means | Appropriate use |
| --- | --- | --- |
| `sessions.csv` | One preparation conversation | Total calls, tokens, cost and preparation duration |
| `fights.csv` | One side appearance in one physical/logical fight | Outcomes, scenario/seed, opponent and available combat metrics |
| `scores.csv` | One participant, match category and stage | W/D/L totals and score for that scope |
| `results.csv` | A score row joined to preparation resources | Quality/resource comparisons, not summing spend across stages |
| `errors.csv` | One conversation's observed error counters | Tool/compiler/provider diagnostics and their denominators |
| `runs.json` | Run IDs, original paths and configuration identities | Provenance and grouping |

Join within a run on **`(run_id, participant)`**. Here `participant` is the session/strategy identifier; `variant` is the reusable model-profile identity. Do not join on a display name. A frozen strategy's `source_run_id` and `source_session` link to its original generation session when that source run is included in the export.

For fight counts, count distinct `fight_id` values: two side rows are one fight. For spending, sum session rows once before joining them to outcomes. Joining a $0.20 session to 100 fights does not make it cost $20. The resource columns in `results.csv` and panel-specific `analysis.csv` repeat by stage; do not sum them over stages or panels.

Preserve `kind`, `stage`, `round`, `condition`, `replicate`, `mirror`, `counts_toward_standings`, `is_candidate` and exclusion flags when filtering. Preparation and previous-round diagnostics are different from tournament and reference-panel results. Full per-turn data remain in the raw run; the flat export is not a separate per-turn table.

Reused and frozen strategies can retain historical generation resources but incur no new model request. `recorded_cost_usd`, current cost estimates and reservations have different meanings. [Provider accounting](providers.md#usage-costs-and-resume) explains repricing and incomplete receipts.

## Reproducibility

Scientific identity includes engine/source rules, scenario, corpus, prompts, submissions and evaluation fixtures. Runtime provenance also records platform, Java and runner information. Compatible runner upgrades do not waive source, configuration or engine integrity checks.

`verify` runs the same fight twice and compares gameplay hashes. Timing is excluded. There is a known engine exception: unbounded recursion can produce `STACKOVERFLOW` at a JIT-dependent depth, changing operation counts and therefore the replay hash. Matching a finite test set does not establish determinism for all programs, runtimes or random/time APIs. See [engine audit](engine-audit.md).

Resume verifies stored evidence instead of rerunning successful fights. Persistent receipts accelerate unchanged checks; changed inputs invalidate them. [Resume performance](performance/resume.md) describes the full-audit option and verification caches. A hash mismatch is an integrity failure, not permission to overwrite the archived result.
