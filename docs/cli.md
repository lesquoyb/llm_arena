# Command-line reference

[Documentation index](index.md)

Run from the checkout using the installed environment. The examples below use `python` after activation. In PowerShell, replace it with `.\.venv\Scripts\python.exe`; on Linux use `.venv/bin/python` directly. `python -m arena --help` and each subcommand's `--help` show the current parser.

## Setup and local services

```bash
python -m arena setup
python -m arena setup --bridge-only
python -m arena doctor
python -m arena ui --open
python -m arena ui --port 9000 --runs runs
python -m arena calibrate serve --open
```

`setup` fetches/builds the pinned engine; `--bridge-only` requires an existing built jar. The bootstrap scripts also install the pinned build/Python tooling. `doctor` verifies artifact hashes and Java runtime. UI and calibration listen on loopback, by default ports 8765 and 8766 respectively. See [Windows](windows.md), [Linux](linux.md) and [calibration](calibration.md).

## Generate and improve strategies

```bash
python -m arena experiment plan configs/offline-complete.json
python -m arena experiment run configs/offline-complete.json --out runs/complete-demo
python -m arena experiment status runs/complete-demo
python -m arena experiment report runs/complete-demo
python -m arena experiment resume runs/complete-demo
python -m arena experiment export runs/complete-demo --out exports/complete-demo
```

The example is offline: mock conversations and real engine fights. A new run requires a new directory. `status` inspects saved state; `report` reads the recorded execution report. Neither makes model calls. `resume` continues work and can make requests if real providers are configured and authorized.

`experiment init CONFIG --out RUN` initializes preparation for an external MCP agent. It does not drive the native model conversation loop. MCP then uses `python -m arena mcp serve --experiment RUN --session SESSION`.

## Recovery without discarding completed work

```bash
python -m arena experiment retry runs/complete-demo --session mock-single-r0
python -m arena experiment retry-fights runs/complete-demo
python -m arena experiment retry-fights runs/complete-demo --include-ready
python -m arena experiment evaluate-references runs/complete-demo
```

`retry` continues one failed conversation and retains counters. It cannot replace a settled submission. `--reasoning-effort LEVEL` is an explicit retry override. `retry-fights` repairs frozen tournament/reference fixtures without model calls; `--include-ready` also drains available frozen entrants. `evaluate-references` runs the saved additional reference configuration against frozen submissions. It does not invent evaluation opponents.

CLI resume and retry require the recorded runner by default. `--allow-updated-runner` permits a compatible runner update while retaining scientific identity checks and recording the change. It does not permit changed source, corpus, scenario or an incompatible engine. The UI uses compatible update recovery. Resolve uncertain API billing before retrying a request; see [recovery](recovery.md).

## Analyze and fight existing code

```bash
python -m arena analyze examples/strategies/rush
python -m arena fight examples/strategies/rush examples/strategies/passive --seed 101
python -m arena verify examples/strategies/rush examples/strategies/single-shot --seed 101
python -m arena plan examples/tournament.json
python -m arena tournament examples/tournament.json --out runs/source-tournament
python -m arena tournament examples/tournament.json --out runs/source-tournament --resume
python -m arena report runs/source-tournament
```

These commands invoke no model provider. `tournament --parallel-fights N` computes several fights at the same time; the default is one. `analyze` has `--entrypoint`; `fight` and `verify` have `--left-entry`, `--right-entry` and `--scenario FILE`. Each supports `--out` and `--timeout` (90 seconds by default). The deadline covers the whole engine operation, not a LeekScript turn.

`verify` compares two executions of the same seeded match; see [reproducibility limits](artifacts.md#reproducibility). The example tournament has 12 ranked fights and 6 self-play diagnostics. Resume requires the same manifest and output directory, retains completed results and saves failed retries in new attempt directories. `report DIRECTORY` rebuilds tournament reports from stored results.

## Reuse and export

```bash
python scripts/freeze_benchmark.py --initial-from runs/batch-a runs/batch-b --out benchmarks/final --seeds 701,702,703
python -m arena tournament benchmarks/final/manifest.json --out runs/final-frozen
python scripts/export_benchmark.py runs/batch-a runs/batch-b runs/final-frozen --out exports/campaign-01
python -m arena storage report runs/final-frozen
python -m arena storage compact runs/final-frozen --keep-files
python -m arena docs --out docs/new-snapshot
```

`extract`, `elo`, `compare` and `experiment start-from` select strategies from finished competitions, rate them and compare two groups of competitions. See [group comparison](group-comparison.md).

The batch paths are placeholders for existing compatible runs. Freezing copies submitted source with origin metadata; it makes no provider calls. The export helper writes flat tables, whereas `experiment export` creates a portable experiment archive. Stop a run before storage compaction. `docs` extracts a new API snapshot from the built engine, without overwriting the pinned corpus. See [campaign design](benchmark-plan.md) and [artifacts](artifacts.md).

## Return values

Commands print structured JSON and, for engine operations, the artifact path. Successful commands return 0. Validation/argument errors return a nonzero status; LLM arena configuration/runtime errors handled by the CLI return 2. Completed operations with invalid code, failed or incomplete evaluations can return 1 while retaining their artifacts. Interruptions return 130. Inspect the JSON status and retained report rather than treating every nonzero exit as a reason to delete the run.
