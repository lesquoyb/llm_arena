"""Disposable comparison data. All scores are synthetic; no provider or engine."""
from pathlib import Path
import json
import os
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tests')]
from arena.core import scratch_directory, read_json, write_json
from arena_web.data import Store
from arena_web.server import Application, Server
from test_web import fixture


def main():
    with scratch_directory() as tmp:
        store = Store(tmp / 'runs', tmp / 'ui')
        for index, (identifier, score) in enumerate([
            ('baseline', .4), ('missing', None), ('follow-up', .8),
            ('different-protocol', .9), ('different-model-settings', .6),
        ]):
            root = fixture(store, identifier, score, life=700 if identifier == 'different-protocol' else 600)
            metadata = read_json(root / 'experiment.json')
            metadata['config']['name'] = 'Synthetic comparison — ' + identifier
            if identifier == 'different-model-settings':
                metadata['config']['models'][0]['profile'] = 'single-shot'
            write_json(root / 'experiment.json', metadata)
            # Deterministic reference order independent of file-system clock precision.
            os.utime(root / 'experiment.json', (1700000000 + index * 3600,) * 2)
            if identifier == 'missing':
                analysis = read_json(root / 'analysis.json')
                analysis['rows'][0]['failed'] = 1
                write_json(root / 'analysis.json', analysis)
        root = fixture(store, 'not-evaluated')
        (root / 'analysis.json').unlink()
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
