# Development and validation

[Documentation index](index.md)

LLM arena uses Python 3.11 or later and JDK 25 for native engine work. The platform bootstrap installs locked Python dependencies and builds the pinned engine with Gradle 9.3.1. Node.js is used only for browser development/tests. See [Windows](windows.md) or [Linux](linux.md) for installation.

## Choose the test layer

| Change | Useful checks |
| --- | --- |
| Configuration, orchestration, reports | Relevant `tests/test_*.py` modules, then the affected experiment fixtures |
| Provider adapter/accounting | Offline provider, usage, output and recovery contracts; no keys required |
| Engine adapter/worker transport | Rebuild, `doctor`, targeted integration tests, determinism and resume validation |
| Web readers/API | `test_web.py`, `test_web_metrics.py`, loading and relevant data/export tests |
| Interface/chart/export | Browser scripts for the affected surface and inspection of their generated captures |
| Documentation | Check relative links/anchors, validate executable JSON examples and compare commands with CLI help |

Run the full Python suite with the installed Python:

```bash
python -m unittest discover -s tests -v
```

Engine-dependent tests may skip without a built engine. A green engine-free suite is therefore not engine validation. The platform validator requires a ready engine and checks an 18-fight control tournament and Resume without new successful-fight attempts:

```bash
python -m arena doctor
python scripts/validate.py
```

These commands may take several minutes. Use a new validation directory or the validator's documented output option. Do not run a real provider as an incidental smoke test. Standard CI uses mocks and offline transport fixtures, not paid API requests.

## Targeted Python checks

```bash
python -m unittest discover -s tests -p test_web.py -v
python -m unittest discover -s tests -p test_web_metrics.py -v
python -m unittest discover -s tests -p test_benchmark_export.py -v
python -m unittest discover -s tests -p test_rounds.py -v
```

[`tests/`](../tests) includes contracts for source isolation, team validation, usage receipts, context recovery, provider interruption, store integrity, cached resume, fixed references and progression. Keep the fixture's assertion focused on observable behavior and denominators rather than private implementation shape.

## Browser tooling

The [UI workflow](../.github/workflows/ui.yml) pins Node 22 and Playwright 1.62.1. Install those test dependencies separately from the application's Python environment:

```bash
npm install --prefix .arena/browser-tests --no-package-lock --no-save playwright@1.62.1
node .arena/browser-tests/node_modules/playwright/cli.js install chromium
export NODE_PATH="$PWD/.arena/browser-tests/node_modules"
node scripts/test-charts.cjs
```

On Linux CI, Playwright uses `install --with-deps chromium` to install system libraries too. In PowerShell, set the module path before running Node:

```powershell
$env:NODE_PATH = Join-Path (Get-Location) '.arena/browser-tests/node_modules'
node scripts/test-charts.cjs
```

`ARENA_BROWSER_EXECUTABLE` may select an installed Chromium/Chrome. `ARENA_UI_ARTIFACTS` changes the browser artifact directory where supported by the script. Tests launch disposable synthetic archive servers and do not call model APIs. The optional `ARENA_UI_LIVE_ENGINE=1` mode in `test-ui.cjs` additionally exercises a real-engine mock run.

| Script | Coverage |
| --- | --- |
| `test-ui.cjs` | Navigation, source/conversation readers, replay, responsive behavior and HTTP/UI integration |
| `test-benchmark-flow.cjs` | Creation, review, saved settings and launch confirmation |
| `test-charts.cjs` | Plot geometry, sparse/missing data, controls, fullscreen, tooltip and PNG behavior |
| `test-reference-progress.cjs` | Reference-only arithmetic and comparable baselines |
| `test-progression.cjs` | Progression modes, filters, layouts and exports |
| `test-score-filters.cjs` | Opponent scores, ranking/matrix visibility, count context and compact exports |
| `test-cost-to-beat.cjs` | Cumulative resource-goal calculation |
| `test-cost-goal-browser.cjs` | Goal controls, result states and compact PNG |
| `test-chart-explorer.cjs` | One analysis at a time, independent settings, precision and full exported legend labels |
| `test-comparison.cjs` | Run selection, protocol groups, reference-run differences and missing scores |
| `test-group-comparison.cjs` | Two groups of benchmarks from creation to results, with scripted participants. Needs the built engine |
| `test-saved-references.cjs` | A strategy from a conversation becomes a reference strategy and fights in existing and new benchmarks. Needs the built engine |
| `test-calibration-ui.cjs` | Separate calibration interface |

Run scripts with `node scripts/NAME.cjs`. Each writes evidence under `runs/`; inspect the images for a layout change. A successful DOM assertion alone does not establish that the generated PNG fits its text. For chart-export changes, inspect the actual downloaded PNG and test narrow as well as wide source viewports.

The subscription settings branch can be tested without invoking an account CLI:

```bash
ARENA_UI_FOCUS=subscription-tools node scripts/test-ui.cjs
```

## README and guide screenshots

```bash
node scripts/capture-readme.cjs
```

The capture script uses [`readme-browser-fixture.py`](../scripts/readme-browser-fixture.py) and refreshes the images in [`docs/assets/screenshots`](assets/screenshots). Conversations, scores and replay events are synthetic; it runs neither a model nor the game engine. Keep that qualification near screenshots used in public documentation.

Inspect the full captured area, including chart legends, matrix footers and replay headings. Do not describe a fixture screenshot as a measured competition. Preserve stable fixture inputs when refreshing captures for a layout change.

## Updating runtime and documents

After Python changes, restart the server; a browser refresh does not reload Python modules. After Java adapter changes, run `python -m arena setup --bridge-only` against the existing compatible pinned jar, then `doctor` and the relevant integration checks. Use full setup/bootstrap if engine/build inputs changed.

Do not edit recorded `experiment.json`, checkpoint payloads or submitted files to make Resume accept an update. Use the supported compatible-runner path or clone a configuration into a new experiment. [Recovery](recovery.md) documents the checks that still apply.

The human documentation lives in `README.md`, top-level `docs/*.md` and `docs/performance/`. Generated/imported inputs in `docs/leekscript-v1` and `docs/corpus` have their own refresh procedures. Changing `docs/authoring.md` changes material copied into new experiment corpora. Preserve frozen archives and do not rewrite old prompts to match new prose.

Use the project name **LLM arena** in prose. Keep technical identifiers such as `arena`, `.arena`, `ArenaError` and command names unchanged. Write paragraphs without hard line wrapping; use line breaks for Markdown structure. State behavior, units and limitations directly, and avoid promotional claims or em dashes.
