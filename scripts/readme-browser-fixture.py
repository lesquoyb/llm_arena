"""Deterministic, explicitly synthetic UI tour. Never runs models or the engine."""
import copy
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from arena.core import ArenaError, read_json, scratch_directory, write_json
from arena.experiment import Journal
from arena_web.data import Store
from arena_web.server import Application, Server


SOURCE = """var enemy = getNearestEnemy()
if (enemy != null) {
    moveToward(enemy)
    useWeapon(enemy)
}
"""


def history(generation, condition):
    rows = [{"role": "user", "generation": generation, "condition": condition,
             "content": "Prepare a LeekScript strategy for the Simple duel scenario. Read the rules, save main.leek, analyze it and submit your strategy."}]
    calls = [
        ("read_docs", {"path": "authoring.md", "offset": 0, "limit": 12},
         {"content": "Save your strategy in main.leek. Analyze your code before submitting. Use the same game rules and equipment as every participant."}),
        ("write_file", {"path": "main.leek", "content": "moveToward(enemy)\n"},
         {"sha256": hashlib.sha256(b"moveToward(enemy)\n").hexdigest()}),
        ("analyze", {"path": "main.leek"},
         {"status": "invalid", "diagnostics": [{"file": "main.leek", "line": 1, "message": "Unknown variable: enemy"}]}),
        ("write_file", {"path": "main.leek", "content": SOURCE},
         {"sha256": hashlib.sha256(SOURCE.encode()).hexdigest()}),
        ("analyze", {"path": "main.leek"}, {"status": "valid", "diagnostics": []}),
        ("submit", {"path": "main.leek"}, {"status": "submitted"}),
    ]
    for index, (name, args, result) in enumerate(calls):
        identifier = "demo-call-" + str(index)
        rows.extend([
            {"role": "assistant", "tool_calls": [{"id": identifier, "name": name, "arguments": args}]},
            {"role": "tool", "name": name, "provider_call_id": identifier, "result": result},
        ])
    return rows


def populate(store):
    config = read_json(ROOT / "configs/offline-complete.json")
    config.update(name="Simple duel · UI demo", replicates=2, generations=3, include_mirrors=False)
    root = store.runs / "simple-duel-demo"
    write_json(root / "experiment.json", {"config": config, "synthetic_ui_demo": True, "engine": {}})
    journal = Journal(root)
    versions = []
    try:
        for generation in range(3):
            for condition in (["initial"] if generation == 0 else ["control", "feedback"]):
                for model in config["models"]:
                    for repetition in range(config["replicates"]):
                        stem = f"{model['id']}-r{repetition}"
                        sid = stem if generation == 0 else f"{stem}-g{generation}-{condition}"
                        parent = None if generation == 0 else stem if generation == 1 else f"{stem}-g{generation-1}-{condition}"
                        journal.save(sid, {"model": model["id"], "replicate": repetition, "generation": generation,
                            "condition": condition, "parent": parent, "status": "submitted", "calls": 6,
                            "steps": 6, "wall_seconds": 2.4, "test_matches": 0, "cost_spent": "0",
                            "history": history(generation, condition),
                            "submission": {"entrypoint": "main.leek", "sha256": hashlib.sha256(SOURCE.encode()).hexdigest()}}, "demo_submission")
                        directory = root / "sessions" / sid / "submission"
                        directory.mkdir(parents=True, exist_ok=True)
                        (directory / "main.leek").write_text(SOURCE, encoding="utf-8")
                        versions.append((sid, model["id"], generation))
    finally:
        journal.db.close()
    replay = {"version": 1, "map": {"width": 18, "height": 18, "obstacles": {"7": 1}},
              "leeks": [{"id": 0, "name": "Repair strategy", "team": 1, "life": 30, "cellPos": 0, "summon": False},
                        {"id": 1, "name": "Single-shot strategy", "team": 2, "life": 20, "cellPos": 2, "summon": False}],
              "actions": [[0], [7, 0], [10, 0, 18, [18]], [16, 2, 1], [101, 1, 20, 0], [5, 1, 0]]}
    counts = []
    for generation in range(3):
        stage = "tournament" if generation == 0 else f"g{generation}-tournament"
        base = root / stage
        group = [row for row in versions if row[2] == generation]
        count = 0
        schedule = []
        for left, left_model, _ in group:
            for right, right_model, _ in group:
                if left == right:
                    continue
                count += 1
                work = base / "matches" / str(count) / "attempt-1"
                result = {"status": "completed", "winner_side": -1 if count % 5 == 0 else (count + generation) % 2,
                          "turns": 12, "elapsed_seconds": .1,
                          "team_metrics": {"0": {"operations": 120, "errors": 0}, "1": {"operations": 95, "errors": 0}}}
                match = {"sides": [left, right], "seed": 101, "mirror": False}
                schedule.append(match)
                write_json(work / "scenario.json", config["scenario"])
                write_json(work / "result.json", result)
                write_json(work / "outcome.json", {"fight": copy.deepcopy(replay), "winner": result["winner_side"], "success": True})
                write_json(base / "records" / f"{count}.json", {"match": match, "directory": work.relative_to(base).as_posix(), "result": result})
        write_json(base / "experiment.json", {"manifest": {"strategies": [{"id": sid, "model": model} for sid, model, _ in group]}, "schedule": schedule})
        write_json(base / "report.json", {"completed": count, "failed": 0})
        counts.append(count)
    write_json(root / "report.json", {"simulated": True, "sessions": len(versions), "cost_usd": "0",
        "tournament": {"completed": counts[0]}, "evolution": {"contemporaries": {"completed": sum(counts[1:])}}})


def main():
    with scratch_directory() as tmp:
        store = Store(tmp / "runs", tmp / "ui")
        populate(store)

        class ReadmeApplication(Application):
            def post(self, route, data):
                if route in {"/api/launch", "/api/model-test", "/api/models"}:
                    raise ArenaError("The screenshot demo does not run models or the engine")
                return super().post(route, data)

        app = ReadmeApplication(store)
        server = Server(("127.0.0.1", 0), app)
        print(json.dumps({"url": f"http://127.0.0.1:{server.server_port}"}), flush=True)
        try:
            server.serve_forever(poll_interval=.1)
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            app.jobs.close()


if __name__ == "__main__":
    main()
