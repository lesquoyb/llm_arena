"""Four small benchmarks whose strategies have a known level: real engine, scripted participants, no provider."""
import contextlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tests')]
from arena.core import scratch_directory
from arena.experiment import run
from arena_web.data import Store
from arena_web.server import Application, Server
from test_group_comparison import competition


def main():
    if not (ROOT / '.arena/engine.json').is_file():
        raise SystemExit('Build the engine first: python scripts/bootstrap.py')
    with scratch_directory() as tmp:
        store = Store(tmp / 'runs', tmp / 'ui')
        for name, skills in (('strong 1', [8, 2]), ('weak 1', [3, 1]), ('strong 2', [9, 1]), ('weak 2', [2, 4])):
            with contextlib.redirect_stdout(sys.stderr):
                run(competition(skills, name), store.runs / name.replace(' ', '-'))
        app = Application(store)
        server = Server(('127.0.0.1', 0), app)
        print(json.dumps({'url': f'http://127.0.0.1:{server.server_port}'}), flush=True)
        try:
            server.serve_forever(poll_interval=.1)
        except KeyboardInterrupt:
            pass
        finally:
            server.server_close()
            app.jobs.close()


if __name__ == '__main__':
    main()
