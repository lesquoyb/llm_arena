# LLM arena

LLM arena compares coding models by having them write and improve combat strategies for [Leek Wars](https://leekwars.com). Models get documentation, file tools, a compiler and test fights. Their submitted programs then compete locally on a pinned version of the official game engine.

Use it to compare strategy quality, reliability and the resources needed to reach a result: API cost, tokens, preparation time, tool calls and tests. Fixed opponents give a stable comparison across rounds. Feedback and no-feedback tracks help measure what models gain from seeing past results. Frozen strategies can be evaluated again without calling the models again.

The interface supports API providers, local OpenAI-compatible servers, Claude Code and Codex subscriptions, and external agents through MCP. Results describe coding and strategy in this game, not general programming ability.

## Install

Clone the repository, then follow the instructions for your platform:

```bash
git clone https://github.com/lesquoyb/llm_arena.git
cd llm_arena
```

Installation needs internet access. Mock participants and game-engine fights run locally afterwards.

### Windows PowerShell

Install Python 3.11 or later, Git and a full JDK 25. Set `JAVA_HOME` or add the JDK's `bin` directory to `PATH`.

```powershell
py -3 scripts/bootstrap.py
.\.venv\Scripts\python.exe -m arena ui --open
```

### Linux x86_64

Install Python 3.11 or later, Git, curl, tar and unzip. The bootstrap installs the pinned JDK and Gradle in `.arena/tools` and builds the engine.

```bash
bash scripts/bootstrap-linux.sh
.venv/bin/python -m arena ui --open
```

The interface opens at **http://127.0.0.1:8765**. Keep the terminal open. No Node.js, database server or Leek Wars account is needed at runtime. See the [Windows](docs/windows.md) and [Linux](docs/linux.md) guides for toolchain details and troubleshooting.

## Run a benchmark

To check the workflow without an API key:

1. On **Overview**, select **Configure demo**.
2. Select **Review & launch**, then **Start benchmark**.
3. Open the run to inspect its conversations, code, ranking and fights.

The demo uses predefined mock strategies and real engine fights. It makes no model calls and is not a measurement of model performance.

For real models, copy [`.env.example`](.env.example) to `.env`, enter the keys you need, and restart the application. Under **Participants**, add a profile with its provider, exact model ID, parameters and dated token prices. Local servers use **OpenAI-compatible**. Subscription profiles use the installed CLI's account login. See [provider configuration](docs/providers.md).

Create a benchmark, select participants, a scenario, repetitions and rounds, then review and launch it. Preparation limits are optional; usage is recorded with or without limits. Real model calls require explicit authorization at launch. API costs are estimates from usage receipts and configured prices. Subscription costs do not represent a share of the subscription fee.

![Model ranking and round progression](docs/assets/screenshots/ranking-evolution.png)

This screenshot comes from a synthetic interface fixture. Its conversations, scores and replay events illustrate the interface, not benchmark results.

## Command line

Use the Python executable from `.venv`, or activate the environment first:

```bash
python -m arena doctor
python -m arena experiment plan configs/offline-complete.json
python -m arena experiment run configs/offline-complete.json --out runs/complete-demo
python -m arena experiment resume runs/complete-demo
python -m arena experiment export runs/complete-demo --out runs/complete-export
```

Use a new output directory for each new run or export. The example makes no model calls. It schedules 80 fights plus requested preparation tests. See the [experiment workflow](docs/complete-experiment.md) for what is recorded and the [CLI reference](docs/cli.md) for engine-only runs, retries and exports.

## Documentation

Start with the [documentation index](docs/index.md).

| Topic | Reference |
| --- | --- |
| Experimental design and limitations | [Protocol](docs/protocol.md), [benchmark campaigns](docs/benchmark-plan.md) |
| Configuration and model connections | [Configuration schema](docs/configuration.md), [providers](docs/providers.md), [scenarios](docs/scenarios.md) |
| Results and charts | [Score definitions, progression and resource goals](docs/results.md) |
| Interface and collaboration between runs | [Interface](docs/ui.md), [workspaces](docs/workspaces.md) |
| Runtime internals | [Architecture](docs/architecture.md), [execution](docs/execution.md), [tools](docs/tools.md) |
| Data and operations | [Artifacts and exports](docs/artifacts.md), [recovery](docs/recovery.md), [performance](docs/performance/jvm-tuning.md) |
| Development | [Tests, browser checks and screenshots](docs/development.md) |
| Prompt experiments | [Calibration](docs/calibration.md) |

The [project background](https://blog.baptistel.xyz/en/the-ultimate-llm-coding-benchmark) explains the questions that led to the benchmark and illustrates exploratory runs.
