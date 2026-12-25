"""Group comparisons for the web interface: create, follow and read them."""
from __future__ import annotations

from pathlib import Path
import re
import shutil
import time
from uuid import uuid4

from arena import group_comparison
from arena.core import ArenaError, digest, integer, read_json
from arena.reference_strategies import CATALOG, built_in

FOLDER = 'comparisons'
# Blocks far from the usual competition seeds, so comparison fights are new to every strategy.
SEEDS = {'pool': 100_001, 'duels': 200_001, 'evaluation': 300_001, 'practice': 400_001, 'held_out': 500_001, 'confirmation': 600_001}
DOWNLOADS = {'report.md', 'results.json', 'elo.csv', 'chases.csv'}


def competition_type(config):
    population = config.get('evolutionary')
    if not population:
        return 'standard'
    if population.get('parents') == 1:
        return 'one parent'
    return 'crossover between models' if population.get('cross_models') else 'crossover'


class Comparisons:
    def __init__(self, store, jobs):
        self.store, self.jobs = store, jobs
        self._results = {}

    def _identifier(self, path):
        """Competition ID of a folder below the runs directory, else None."""
        path = Path(path)
        if path.is_relative_to(self.store.runs) and (path / 'experiment.json').is_file():
            return path.relative_to(self.store.runs).as_posix()
        return None

    def _job(self, identifier):
        return next((row for row in self.jobs.listing() if row['run'] == identifier), None)

    def options(self):
        """What the creation form can offer: scored competitions and evaluation opponents."""
        rows, listing = [], self.store.listing()
        for row in listing:
            if row.get('error') or row['archived'] or row['kind'] != 'experiment' or row['comparison']:
                continue
            root = self.store.run_path(row['id'])
            config = group_comparison._config(root)
            basis = ('fixed panel' if (root / 'analysis.json').is_file() else
                     'round 1 tournament' if (root / 'tournament/report.json').is_file() else None)
            fixed = [model for model in config['models'] if model.get('profile') == 'saved-strategy']
            starts = [value['origin'].get('run') for model in config['models'] for value in model.get('initial_strategies', [])[:1]]
            rows.append({
                'id': row['id'], 'name': row['name'], 'created_at': row['created_at'], 'complete': row['complete'],
                'running': self.jobs.running(row['id'])[0] is not None, 'type': competition_type(config), 'score_basis': basis,
                'rounds': config.get('generations', 1), 'replicates': config['replicates'],
                'models': [model['id'] for model in config['models'] if model not in fixed],
                'scenario_sha256': digest(config['scenario']), 'start': starts[0] if starts else None,
                'met': sorted(group_comparison._met(root)
                              | {'reference:' + model['strategy']['origin']['reference'] for model in fixed if built_in(model)})})
        from arena.core import ROOT, submission
        opponents = [{'id': 'reference:' + row['id'], 'name': row['name'], 'description': row['description'], 'scenario_sha256': None,
                      'reference': True, 'run': None,
                      'sha256': submission(ROOT / 'examples/strategies' / row['id'])['sha256']} for row in CATALOG]
        names = self.store.participant_names()
        sources = {row['id']: row['name'] for row in listing if row.get('name')}
        for model in self.store.catalog():
            if model.get('profile') != 'saved-strategy' or built_in(model):
                continue
            origin = model['strategy'].get('origin') or {}
            opponents.append({'id': 'participant:' + model['id'], 'name': names.get(model['id'], model['id']),
                              'description': 'Saved from ' + sources.get(origin.get('run'), str(origin.get('run', 'an earlier competition'))),
                              'reference': bool(origin.get('reference')), 'run': origin.get('run'),
                              'scenario_sha256': model['strategy']['scenario_sha256'], 'sha256': model['strategy']['submission']['sha256']})
        return {'competitions': rows, 'opponents': opponents}

    def _opponent(self, identifier, scenario):
        from arena.reference_strategies import participant
        kind, _, name = str(identifier).partition(':')
        if kind == 'reference':
            return {'id': name, 'strategy': participant(name, name, scenario)['strategy']}
        model = next((model for model in self.store.catalog() if kind == 'participant' and model['id'] == name
                      and model.get('profile') == 'saved-strategy'), None)
        if model is None:
            raise ArenaError('Unknown evaluation opponent: ' + str(identifier))
        return {'id': name, 'strategy': model['strategy']}

    def specification(self, data):
        """Translate the form into the file format documented for the command line."""
        groups = data['groups']
        if not isinstance(groups, list) or len(groups) != 2 or any(not isinstance(row.get('runs'), list) or not row['runs'] for row in groups):
            raise ArenaError('Choose at least one competition for each group')
        names = [str(row.get('name', '')).strip() for row in groups]
        if names[0].casefold() == names[1].casefold():
            raise ArenaError('Give the two groups different names')
        spec = {'name': str(data.get('name') or '').strip() or ' against '.join(names), 'paired': data.get('paired') is True,
                'groups': {name: [str(self.store.run_path(run)) for run in row['runs']] for name, row in zip(names, groups)},
                'through_round': {name: row['through_round'] for name, row in zip(names, groups) if row.get('through_round') is not None},
                'draw_margin': data.get('draw_margin', .05)}
        for run in (run for row in groups for run in row['runs']):
            if self.jobs.running(run)[0] is not None:
                raise ArenaError('Wait until this competition has finished: ' + run)

        used = {seed for runs in spec['groups'].values() for run in runs for config in [group_comparison._config(run)]
                for seed in [*config['seeds'], *config.get('final_seeds', [])]}
        shift = 0
        while any(first + shift <= seed < first + shift + 100_000 for first in SEEDS.values() for seed in used):
            shift += 1_000_000

        def seeds(name, count):
            integer(count, 1, 2_000, name + ' repetitions')
            return {'first': SEEDS[name] + shift, 'count': count}
        spec.update(pool_seeds=seeds('pool', data['pool_count']), duel_seeds=seeds('duels', data['duel_count']))
        if data.get('evaluation'):
            scenario = group_comparison._config(next(iter(spec['groups'].values()))[0])['scenario']
            spec['evaluation'] = {'seeds': seeds('evaluation', data['evaluation']['count']),
                                  'opponents': [self._opponent(identifier, scenario) for identifier in data['evaluation']['opponents']]}
        if data.get('chase'):
            chase = data['chase']
            model = next((model for model in self.store.catalog() if model['id'] == chase.get('participant')), None)
            if model is None or model.get('profile') == 'saved-strategy':
                raise ArenaError('Choose the participant that will improve the losing strategies')
            budget = chase.get('budget', 'none')
            if budget == 'inherit':
                budget = group_comparison._config(next(iter(spec['groups'].values()))[0])['budget_per_session']
            paid = model['provider'] != 'mock'
            limit = chase.get('max_total_usd')
            spec['chase'] = {
                'model': {**model, 'id': 'chaser'}, 'max_conversations': chase['max_conversations'],
                'win_score': chase['win_score'], 'max_loss': chase['max_loss'],
                **{key: chase[key] for key in ('practice', 'held_out') if chase.get(key) is not None},
                'practice_seeds': seeds('practice', chase['practice_count']), 'held_out_seeds': seeds('held_out', chase['held_out_count']),
                'confirmation_seeds': seeds('confirmation', chase['confirmation_count']),
                'budget_per_session': budget if isinstance(budget, dict) else {}, 'parallel_fights': chase.get('parallel_fights', 2),
                'spending': {'allow_paid_calls': True, **({} if limit is None else {'max_total_usd': limit})} if paid
                            else {'allow_paid_calls': False, 'max_total_usd': 0}}
        return spec

    def create(self, data):
        spec = self.specification(data)
        replaced = data.get('replaces')
        if replaced:
            self._unplayed(replaced)
        identifier = f"{FOLDER}/{time.strftime('%Y%m%d-%H%M%S', time.gmtime())}-{uuid4().hex[:8]}"
        group_comparison.prepare(spec, self.store.runs / identifier)
        if replaced:
            self.discard(replaced)
        return {'comparison': identifier}

    def _unplayed(self, identifier):
        root = self.store.comparison_path(identifier)
        if self.jobs.running(identifier)[0] is not None or any((root / name).exists() for name in ('fights', 'chases', 'results.json')):
            raise ArenaError('This comparison has already been played. Its settings and results are kept')
        return root

    def discard(self, identifier):
        """Only an unplayed selection can go: it holds copies, never results."""
        with self.jobs.lock:
            shutil.rmtree(self._unplayed(identifier))
        return {'deleted': identifier}

    def _evaluate(self, root):
        files = [root / 'elo.json', *(root / 'fights').glob('*/report.json'), *(root / 'chases').glob('*/goal.json')]
        stamp = sorted((path.as_posix(), path.stat().st_mtime_ns) for path in files if path.is_file())
        saved = self._results.get(root)
        if saved is None or saved[0] != stamp:
            saved = self._results[root] = (stamp, group_comparison.evaluate(root))
        return saved[1]

    def listing(self):
        rows = []
        for root in self.store.comparison_paths():
            identifier = root.relative_to(self.store.runs).as_posix()
            row = {'id': identifier, 'created_at': (root / 'comparison.json').stat().st_mtime}
            try:
                value, progress, job = read_json(root / 'comparison.json'), group_comparison.progress(root), self._job(identifier)
                names = list(value['spec']['groups'])
                results = self._evaluate(root)
                row.update(name=value['spec']['name'], groups=[{'name': name, 'competitions': len(value['spec']['groups'][name])} for name in names],
                           stage=self._stage(value, progress), job=job, elo=results['measures'].get('elo'),
                           mean_lead=(results.get('lead') or {}).get('mean_lead'), max_conversations=(value['spec'].get('chase') or {}).get('max_conversations'))
            except (ArenaError, OSError, ValueError, KeyError) as error:
                row.update(name=identifier, error=str(error))
            rows.append(row)
        return {'comparisons': sorted(rows, key=lambda row: row['created_at'], reverse=True)}

    @staticmethod
    def _stage(value, progress):
        if not progress['fights_complete']:
            return 'fights'
        return 'chases' if 'chase' in value['spec'] and progress['unfinished']['chases'] else 'finished'

    def _settings(self, value):
        """The form values that recreate this comparison."""
        spec, chase = value['spec'], value['spec'].get('chase')
        catalog = {digest({**model, 'id': 'chaser'}): model['id'] for model in self.store.catalog()}

        def opponent(row):
            return ('reference:' if built_in(row) else 'participant:') + row['id']
        return {'name': spec['name'], 'paired': spec['paired'], 'draw_margin': spec['draw_margin'],
                'groups': [{'name': name, 'runs': [run for run in map(self._identifier, runs) if run],
                            'through_round': spec['through_round'].get(name)} for name, runs in spec['groups'].items()],
                'pool_count': spec['pool_seeds']['count'], 'duel_count': spec['duel_seeds']['count'],
                'evaluation': {'opponents': [opponent(row) for row in spec['evaluation']['opponents']],
                               'count': spec['evaluation']['seeds']['count']} if 'evaluation' in spec else None,
                'chase': {**{key: chase[key] for key in ('max_conversations', 'win_score', 'max_loss', 'practice', 'held_out', 'budget_per_session', 'parallel_fights')},
                          'participant': catalog.get(digest(chase['model'])), 'max_total_usd': chase['spending'].get('max_total_usd'),
                          **{name + '_count': chase[name + '_seeds']['count'] for name in ('practice', 'held_out', 'confirmation')}} if chase else None}

    def detail(self, identifier):
        root = self.store.comparison_path(identifier)
        value, progress = read_json(root / 'comparison.json'), group_comparison.progress(root)
        chase, manifest = value['spec'].get('chase'), self.store.json(root / 'pool/manifest.json')
        origins = {row['id']: row['origin'] for row in manifest['strategies']}
        results, names = self._evaluate(root), list(value['spec']['groups'])
        listed = {row['id']: row for row in self.store.listing()}
        competitions = []
        for row, shown in zip(value['competitions'], results['champions']):
            run, origin = self._identifier(row['run']), origins[row['champion']]
            source = next(item for item in manifest['strategies'] if item['id'] == row['champion'])['origin']
            competitions.append({**shown, 'run': run, 'name': (listed.get(run) or {}).get('name') or Path(row['run']).name,
                                 'session': row['session'], 'model': source['variant'], 'model_name': origin['model']})
        ranking = []
        if (root / 'elo.json').is_file():
            numbers = {row['id']: row['competitions'] for row in value['pool']}
            champions = {row['champion'] for row in value['competitions']}
            for row in sorted(read_json(root / 'elo.json'), key=lambda row: -row['elo']):
                owners = [value['competitions'][number] for number in numbers[row['id']]]
                ranking.append({**{key: row.get(key) for key in ('id', 'elo', 'low', 'high', 'score')}, 'champion': row['id'] in champions,
                                'groups': sorted({owner['group'] for owner in owners}, key=names.index),
                                'competitions': [owner['id'] for owner in owners], 'round': origins[row['id']]['round'],
                                'model': origins[row['id']]['variant'], 'session': origins[row['id']]['session'],
                                'run': self._identifier(owners[0]['run'])})
        chases = [{**row, 'run': f"{identifier}/chases/{row['id']}" if row['started'] else None,
                   'rounds': [{'round': item['round'], 'score': item['target']['score'], 'change': item['held_out']['change'], 'cost_usd': item['cost_usd']}
                              for item in row['rounds']]} for row in progress['chases']]
        waiting = progress['unfinished']['chases']
        plan = None
        if chase:
            from arena.endpoints import optional_local_key
            settings = self._settings(value)['chase']
            plan = {**settings, 'provider': chase['model']['provider'], 'model': chase['model'].get('model', chase['model'].get('profile')),
                    'paid': chase['model']['provider'] != 'mock', 'key': None if optional_local_key(chase['model']) else chase['model'].get('api_key_env'),
                    'unfinished': waiting, 'most_conversations': waiting * chase['max_conversations'] - sum(
                        len(row['rounds']) - 1 for row in chases if row['status'] == 'unfinished' and row['rounds'])}
        return {'id': identifier, 'created_at': (root / 'comparison.json').stat().st_mtime, 'name': value['spec']['name'], 'groups': names,
                'paired': value['spec']['paired'], 'through_round': value['spec']['through_round'], 'draw_margin': value['spec']['draw_margin'],
                'evaluation': [row['id'] for row in value['spec'].get('evaluation', {}).get('opponents', [])],
                'strategies': len(value['pool']), 'competitions': competitions, 'duels': len(value['duels']), 'stage': self._stage(value, progress),
                'fights': progress['fights'], 'chases': chases, 'chase': plan, 'results': {key: item for key, item in results.items() if key != 'champions'},
                'ranking': ranking, 'settings': self._settings(value), 'job': self._job(identifier),
                'played': (root / 'fights').exists(), 'downloads': sorted(name for name in DOWNLOADS if (root / name).is_file())}

    def launch(self, data):
        return self.jobs.compare(data['id'], data['stage'], parallel=data.get('parallel', 2), confirm_paid=data.get('confirm_paid', False), ceiling=data.get('ceiling'))

    def download(self, identifier, name):
        if name not in DOWNLOADS:
            raise ArenaError('Unknown comparison file')
        path = self.store.comparison_path(identifier) / name
        if not path.is_file():
            raise ArenaError('This file does not exist yet')
        return path

    def log(self, identifier, duel):
        if not re.fullmatch(r'c\d+-c\d+', str(duel)):
            raise ArenaError('Unknown chase')
        path = self.store.comparison_path(identifier) / 'chases' / (duel + '.log')
        if not path.is_file():
            raise ArenaError('This chase has not started')
        return {'content': self.jobs.tail(path)}
