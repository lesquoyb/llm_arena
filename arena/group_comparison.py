"""Compare two groups of finished competitions, for example with and without crossover.

prepare  freeze the best strategy of every competition and the pool of all strategies
fight    provider-free fights: evaluation opponents, whole pool (Elo) and duels
chase    the loser of each duel improves its own code until it beats the winner
report   rebuild the results from whatever is finished
"""
from __future__ import annotations

import copy
import csv
from decimal import Decimal
import itertools
import math
from pathlib import Path
import random
import os
import re
import signal
import subprocess
import sys
from tempfile import TemporaryDirectory
import time

from . import elo, extraction, goal
from .core import (ArenaError, ROOT, copy_submission, digest, integer, load_manifest, read_json, seed_range,
                   source_files, submission, write_json)
from .saved_strategy import validate as validate_saved, write as write_strategy

FIELDS = {'name', 'groups', 'paired', 'through_round', 'pool_seeds', 'duel_seeds', 'draw_margin', 'evaluation', 'chase'}
CHASE_FIELDS = {'model', 'max_conversations', 'win_score', 'max_loss', 'practice', 'held_out', 'practice_seeds',
                'held_out_seeds', 'confirmation_seeds', 'budget_per_session', 'spending', 'parallel_fights', 'sampling_seed'}
PROGRESS = 'chase-progress.json'
EXACT_LIMIT = 200_000
RESAMPLES = 10_000


def _allowed(value, fields, required, name):
    if not isinstance(value, dict) or set(value) - fields or required - set(value):
        raise ArenaError(f'{name} requires {", ".join(sorted(required))} and allows {", ".join(sorted(fields))}')


def load_spec(source):
    """Validate a specification given as a JSON file or as an object with absolute paths."""
    if isinstance(source, dict):
        base, spec = Path.cwd(), copy.deepcopy(source)
    else:
        base, spec = Path(source).resolve().parent, read_json(Path(source).resolve())
    _allowed(spec, FIELDS, {'name', 'groups', 'pool_seeds', 'duel_seeds'}, 'A comparison')
    if not isinstance(spec['name'], str) or not spec['name'].strip():
        raise ArenaError('A comparison needs a name')
    groups = spec['groups']
    if (not isinstance(groups, dict) or len(groups) != 2
            or any(not re.fullmatch(r'[^\W_][^|\x00-\x1f\x7f]{0,39}', name) or name != name.strip() for name in groups)
            or any(not isinstance(runs, list) or not runs for runs in groups.values())):
        raise ArenaError('groups needs exactly two named lists of competition directories')
    spec['groups'] = {name: [str((base / run).resolve()) for run in runs] for name, runs in groups.items()}
    runs = [run for group in spec['groups'].values() for run in group]
    if len(set(runs)) != len(runs):
        raise ArenaError('Each competition belongs to one group and is listed once')
    spec.setdefault('paired', False)
    if type(spec['paired']) is not bool or spec['paired'] and len({len(group) for group in spec['groups'].values()}) != 1:
        raise ArenaError('paired needs groups of the same size, listed in the same order')
    through = spec.setdefault('through_round', {})
    if not isinstance(through, dict) or set(through) - set(groups):
        raise ArenaError('through_round maps group names to their last round')
    for value in through.values():
        integer(value, 1, 10_000, 'through_round')
    spec.setdefault('draw_margin', .05)
    if type(spec['draw_margin']) not in (int, float) or not 0 <= spec['draw_margin'] < .5:
        raise ArenaError('draw_margin must be from 0 to 0.5')
    for name in ('pool_seeds', 'duel_seeds'):
        seed_range(spec[name], name)
    if 'evaluation' in spec:
        _allowed(spec['evaluation'], {'opponents', 'seeds'}, {'opponents', 'seeds'}, 'evaluation')
        seed_range(spec['evaluation']['seeds'], 'evaluation.seeds')
        opponents = spec['evaluation']['opponents']
        if not isinstance(opponents, list) or not opponents:
            raise ArenaError('evaluation needs at least one opponent')
        for row in opponents:
            _allowed(row, {'id', 'path', 'entrypoint', 'strategy'}, {'id'}, 'An evaluation opponent')
            if ('path' in row) == ('strategy' in row) or 'strategy' in row and 'entrypoint' in row:
                raise ArenaError('An evaluation opponent needs a source path or a saved strategy')
            if 'path' in row:
                row['path'] = str((base / row['path']).resolve())
            else:
                validate_saved({'id': row['id'], 'provider': 'mock', 'profile': 'saved-strategy', 'strategy': row['strategy']})
        if len({row['id'] for row in opponents}) != len(opponents):
            raise ArenaError('Evaluation opponent IDs must be distinct')
    if 'chase' in spec:
        chase = spec['chase']
        _allowed(chase, CHASE_FIELDS, {'model', 'max_conversations', 'practice_seeds', 'held_out_seeds', 'confirmation_seeds'}, 'chase')
        for name, default in (('win_score', .55), ('max_loss', .03), ('budget_per_session', {}), ('parallel_fights', 2),
                              ('sampling_seed', 1), ('spending', {'allow_paid_calls': False, 'max_total_usd': 0})):
            chase.setdefault(name, default)
        integer(chase['max_conversations'], 1, 1000, 'max_conversations')
        for name in ('practice', 'held_out'):
            if name in chase:
                integer(chase[name], 1, 1000, 'chase.' + name)
        for name in ('practice_seeds', 'held_out_seeds', 'confirmation_seeds'):
            seed_range(chase[name], name)
        if not isinstance(chase['model'], dict) or chase['model'].get('id') != 'chaser' or 'initial_strategies' in chase['model']:
            raise ArenaError('chase.model is a participant with the neutral id "chaser" and no initial strategy')
    return spec


def _read(out):
    out = Path(out).resolve()
    if not (out / 'comparison.json').is_file():
        raise ArenaError('Not a prepared comparison: ' + str(out))
    value = read_json(out / 'comparison.json')
    if value['sha256'] != digest({key: item for key, item in value.items() if key != 'sha256'}):
        raise ArenaError('The frozen comparison was modified')
    return out, value


def _config(run):
    from .roster import effective
    metadata = read_json(Path(run) / 'experiment.json')
    if 'config' not in metadata:
        raise ArenaError('Not a model competition: ' + str(run))
    return effective(Path(run), metadata['config'])


def _scenario(run):
    return digest(_config(run)['scenario'])


def _met(run):
    """Fingerprints of the fixed opponents a competition showed to its models or used for selection."""
    run, config = Path(run), _config(run)
    met = {model['strategy']['submission']['sha256'] for model in config['models'] if model.get('profile') == 'saved-strategy'}
    return met | {submission(path)['sha256'] for path in (run / 'controls').glob('*') if path.is_dir()}


def _freeze(out, spec, competitions, entries, champions, pool_pairs, duels, duel_pairs, evaluation):
    """Write the three fight schedules and the decisions they came from."""
    choices = [{key: row[key] for key in ('run', 'session', 'id')} for row in entries]
    manifest = extraction.freeze(choices, out / 'pool', seed_range(spec['pool_seeds'], 'pool_seeds'), name=spec['name'] + ' (pool)', pairs=pool_pairs)
    value = read_json(manifest)
    used = {sid for pair in duel_pairs for sid in pair}
    if duel_pairs:
        write_json(out / 'pool/duels.json', {**value, 'name': spec['name'] + ' (duels)', 'seeds': seed_range(spec['duel_seeds'], 'duel_seeds'),
                                             'strategies': [row for row in value['strategies'] if row['id'] in used], 'pairs': duel_pairs})
        load_manifest(out / 'pool/duels.json')
    if evaluation:
        opponents = []
        for index, (row, info) in enumerate(evaluation, 1):
            source = manifest.parent / f'evaluation/{index:03}'
            if 'strategy' in row:
                write_strategy(row['strategy'], source)
            else:
                copy_submission(Path(row['path']), source, info)
            opponents.append({'id': row['id'], 'path': f'evaluation/{index:03}', 'entrypoint': info['entrypoint']})
        write_json(out / 'pool/evaluation.json', {
            **value, 'name': spec['name'] + ' (evaluation)', 'seeds': seed_range(spec['evaluation']['seeds'], 'evaluation.seeds'),
            'strategies': [row for row in value['strategies'] if row['id'] in champions] + opponents,
            'pairs': [[champion, row['id']] for champion in champions for row in opponents]})
        load_manifest(out / 'pool/evaluation.json')
    frozen = {'schema_version': 1, 'spec': spec, 'competitions': competitions,
              'pool': [{'id': row['id'], 'competitions': row['competitions']} for row in entries], 'duels': duels}
    write_json(out / 'comparison.json', {**frozen, 'sha256': digest(frozen)})


def _chase_opponents(chase, competitions, entries, names):
    """Reserve enough opponents for every possible chase before any fight is played.

    A chase draws them from both groups and leaves out what either duellist wrote.
    """
    origin = [({competitions[number]['group'] for number in row['competitions']}, set(row['competitions'])) for row in entries]
    room = {name: min(sum(groups == {name} and not numbers & {a, b} for groups, numbers in origin)
                      for a, first in enumerate(competitions) if first['group'] == names[0]
                      for b, second in enumerate(competitions) if second['group'] == names[1]) for name in names}
    least = min(room.values())
    if least >= 2:
        # Half of them from each group, most of them kept hidden from the model.
        chase.setdefault('practice', 2 * min(3, max(1, least // 4)))
        chase.setdefault('held_out', 2 * min(15, max(1, least - (chase['practice'] + 1) // 2)))
    else:
        chase.setdefault('practice', 2)
        chase.setdefault('held_out', 2)
    for position, name in enumerate(names):
        wanted = sum(chase[key] // 2 + (position < chase[key] % 2) for key in ('practice', 'held_out'))
        if wanted > room[name]:
            raise ArenaError(f"Group {name} has only {room[name]} strategies that neither side of a duel wrote; "
                             f"the chases need {wanted} per group. Lower practice or held_out, or add competitions")


def prepare(source, out):
    """Choose champions once, before any comparison fight, and freeze everything."""
    spec, out = load_spec(source), Path(out).resolve()
    if out.exists():
        raise ArenaError('Output already exists: ' + str(out))
    names = list(spec['groups'])
    scenarios = {_scenario(run) for runs in spec['groups'].values() for run in runs}
    if len(scenarios) != 1:
        raise ArenaError('Compared competitions need the same scenario')
    competitions, pool = [], {}
    for group, runs in spec['groups'].items():
        for block, run in enumerate(runs):
            rows = extraction.candidates(run, spec['through_round'].get(group))
            champion = extraction.choose(rows, 'champion')[0]
            number = len(competitions)
            competitions.append({
                'id': f'c{number + 1:02}', 'group': group, 'block': block, 'run': run, 'champion': None,
                'session': champion['session'], 'round': champion['round'], 'selection_score': champion['score'],
                'score_basis': champion['score_basis'], 'tied': champion['tied'], **extraction.totals(rows)})
            for row in extraction.choose(rows, 'all'):
                # The same code can appear in several competitions that share a first round.
                sha = row['submission']['sha256']
                entry = pool.setdefault(sha, {'run': row['run'], 'session': row['session'], 'competitions': [],
                                              'id': f"c{number + 1:02}-{row['session'][-50:].lstrip('-_')}"})
                entry['competitions'].append(number)
            competitions[-1]['champion'] = pool[champion['submission']['sha256']]['id']
    bases = {row['score_basis'] for row in competitions}
    if len(bases) != 1:
        raise ArenaError('Competitions select their champion on different panels; use the same number of evaluated rounds')
    entries = list(pool.values())
    owners = {row['id']: set(row['competitions']) for row in entries}
    champions = {}
    for number, row in enumerate(competitions):
        champions.setdefault(row['champion'], []).append(number)

    def distinct(pairs):
        return [list(pair) for pair in dict.fromkeys(tuple(sorted(pair)) for pair in pairs)]

    pool_pairs = distinct((champion, other) for champion, numbers in champions.items() for other in owners
                          if other != champion and not owners[other] & set(numbers))
    if 'chase' in spec:
        _chase_opponents(spec['chase'], competitions, entries, names)
    duels = [(a, b) for a, b in itertools.product(range(len(competitions)), repeat=2)
             if competitions[a]['group'] == names[0] and competitions[b]['group'] == names[1]]
    duel_pairs = distinct((competitions[a]['champion'], competitions[b]['champion']) for a, b in duels
                          if competitions[a]['champion'] != competitions[b]['champion'])
    evaluation = []
    if 'evaluation' in spec:
        known = set(pool).union(*(_met(row['run']) for row in competitions))
        for row in spec['evaluation']['opponents']:
            info = row['strategy']['submission'] if 'strategy' in row else submission(Path(row['path']), row.get('entrypoint', 'main.leek'))
            if 'strategy' in row and row['strategy']['scenario_sha256'] not in scenarios:
                raise ArenaError('An evaluation opponent was written for another scenario: ' + row['id'])
            if info['sha256'] in known:
                raise ArenaError('An evaluation opponent already played in a compared competition: ' + row['id'])
            evaluation.append((row, info))
    out.parent.mkdir(parents=True, exist_ok=True)
    # An interrupted preparation leaves nothing behind.
    with TemporaryDirectory(prefix='.arena-comparison-', dir=out.parent) as temporary:
        target = Path(temporary) / 'comparison'
        target.mkdir()
        _freeze(target, spec, competitions, entries, champions, pool_pairs, duels, duel_pairs, evaluation)
        target.rename(out)
    return summary(out)


def _stages(out):
    return [(name, out / 'pool' / file) for name, file in
            (('evaluation', 'evaluation.json'), ('pool', 'manifest.json'), ('duels', 'duels.json')) if (out / 'pool' / file).is_file()]


def summary(out):
    out, value = _read(out)
    fights = {}
    for name, path in _stages(out):
        manifest = read_json(path)
        fights[name] = 2 * len(manifest['pairs']) * len(manifest['seeds'])
    chase = value['spec'].get('chase')
    return {'output': str(out), 'champions': [{key: row[key] for key in ('id', 'group', 'champion', 'round', 'selection_score', 'tied', 'conversations', 'cost_usd')}
                                              for row in value['competitions']],
            'strategies_in_pool': len(value['pool']), 'fights': fights, 'total_fights': sum(fights.values()),
            'max_chase_conversations': len(value['duels']) * chase['max_conversations'] if chase else 0}


def progress(out):
    """Counters of every stage from saved files, cheap enough to poll while a stage runs."""
    out, value = _read(out)
    fights = {}
    for name, path in _stages(out):
        manifest, saved = read_json(path), out / 'fights' / name / 'report.json'
        state = read_json(saved) if saved.is_file() else {}
        fights[name] = {'total': 2 * len(manifest['pairs']) * len(manifest['seeds']), 'completed': state.get('completed', 0),
                        'failed': state.get('failed', 0)}
    done = bool(fights) and all(_complete(out / 'fights' / name) for name in fights)
    chases = []
    if done and 'chase' in value['spec']:
        active = read_json(out / PROGRESS)['active'] if (out / PROGRESS).is_file() else []
        for duel in _duels(out, value):
            state = goal.load(out / 'chases' / duel['id']) or {}
            started = (out / 'chases' / duel['id'] / 'experiment.json').is_file()
            chases.append({**duel, 'started': started, 'running': duel['id'] in active, 'rounds': state.get('rounds', []),
                           'conversations': state.get('conversations', 0), 'cost_usd': state.get('cost_usd', '0'),
                           'status': 'draw' if not duel['winner'] else 'won' if state.get('reached') else 'not won' if state.get('finished') else
                           'unfinished' if started else 'waiting'})
    return {'fights': fights, 'fights_complete': done, 'chases': chases,
            'unfinished': {'fights': sum(row['total'] - row['completed'] for row in fights.values()),
                           'chases': sum(row['status'] in ('unfinished', 'waiting') for row in chases)}}


def fight(out, *, parallel_fights=2, timeout=90):
    """Play or finish every provider-free tournament of a prepared comparison."""
    from .engine import Engine
    from .tournament import run_tournament
    out, _ = _read(out)
    engine, results = Engine(timeout), {}
    engine.allow_updated_runner = True
    try:
        for name, path in _stages(out):
            directory = out / 'fights' / name
            directory.parent.mkdir(exist_ok=True)
            result = run_tournament(engine, load_manifest(path), directory, resume=(directory / 'experiment.json').is_file(),
                                    parallel_fights=parallel_fights)
            results[name] = {key: result[key] for key in ('completed', 'failed', 'pending')}
    finally:
        engine.close()
    return {'fights': results, 'failed': sum(row['failed'] + row['pending'] for row in results.values()), 'report': report(out)}


def _cells(directory):
    """Score of a against b for finished pairs of a partial tournament."""
    matrix = read_json(directory / 'report.json')['matrix']
    return {(a, b): cell['points'] / cell['played'] for a, row in matrix.items() for b, cell in row.items() if cell['played']}


def _complete(directory):
    if not (directory / 'report.json').is_file():
        return False
    value = read_json(directory / 'report.json')
    return not value['pending'] and not value['failed']


def _duels(out, value):
    """Outcome of every champion pair across groups; the margin counts as a draw."""
    cells = _cells(out / 'fights/duels') if (out / 'fights/duels/report.json').is_file() else {}
    rows, margin, names = [], value['spec']['draw_margin'], list(value['spec']['groups'])
    for a, b in value['duels']:
        first, second = value['competitions'][a], value['competitions'][b]
        score = .5 if first['champion'] == second['champion'] else cells.get((first['champion'], second['champion']))
        if score is None:
            continue
        winner = None if abs(score - .5) <= margin + 1e-12 else names[0] if score > .5 else names[1]
        rows.append({'id': f"{first['id']}-{second['id']}", 'first': a, 'second': b, 'score': score, 'winner': winner})
    return rows


def _saved(out, manifest, sid, name):
    row = next(row for row in manifest['strategies'] if row['id'] == sid)
    source = out / 'pool' / row['path']
    return {'id': name, 'provider': 'mock', 'profile': 'saved-strategy', 'strategy': {
        'files': {path: content.decode('utf-8') for path, content in source_files(source).items()},
        'submission': submission(source, row['entrypoint']), 'scenario_sha256': digest(manifest['scenario']),
        'origin': {'run': row['origin']['run'], 'session': row['origin']['session']}}}


def _sample(value, ratings, excluded, count, rng, taken=()):
    """Opponents spread over all levels, as many from each group, that neither side produced."""
    names = list(value['spec']['groups'])
    group = [competition['group'] for competition in value['competitions']]
    chosen = []
    for position, name in enumerate(names):
        wanted = count // 2 + (position < count % 2)
        available = sorted((row['id'] for row in value['pool'] if not excluded & set(row['competitions'])
                            and row['id'] in ratings and row['id'] not in taken and {group[number] for number in row['competitions']} == {name}), key=lambda sid: (ratings[sid], sid))
        if len(available) < wanted:
            raise ArenaError(f'Not enough strategies in group {name} for {count} chase opponents; lower practice or held_out')
        # One opponent per level band.
        for index in range(wanted):
            low, high = index * len(available) // wanted, (index + 1) * len(available) // wanted
            chosen.append(available[rng.randrange(low, high)])
    rng.shuffle(chosen)
    return chosen


def chase_config(out, value, duel):
    """A normal competition: the loser's code restarts from Round 1 against the frozen winner."""
    chase, manifest = value['spec']['chase'], read_json(out / 'pool/manifest.json')
    a, b = duel['first'], duel['second']
    names = list(value['spec']['groups'])
    winner, loser = (a, b) if duel['winner'] == names[0] else (b, a)
    ratings = {row['id']: row['elo'] for row in read_json(out / 'elo.json')}
    rng = random.Random(digest([chase['sampling_seed'], duel['id']]))
    held_out = _sample(value, ratings, {a, b}, chase['held_out'], rng)
    practice = _sample(value, ratings, {a, b}, chase['practice'], rng, held_out)
    champion = lambda number: value['competitions'][number]['champion']
    seeds = seed_range(chase['practice_seeds'], 'practice_seeds')
    model = {**chase['model'], 'initial_strategies': [_saved(out, manifest, champion(loser), 'chaser')['strategy']]}
    return {'schema_version': 2, 'name': f"{value['spec']['name']}: {duel['id']}",
            'models': [model, _saved(out, manifest, champion(winner), 'target'),
                       *(_saved(out, manifest, sid, f'practice-{index:02}') for index, sid in enumerate(practice, 1))],
            'replicates': 1, 'generations': chase['max_conversations'] + 1, 'improvement_conditions': ['feedback'],
            'prompt_language': 'en', 'seeds': seeds, 'final_seeds': seeds, 'include_mirrors': False,
            'scenario': manifest['scenario'], 'budget_per_session': chase['budget_per_session'], 'spending': chase['spending'],
            'parallel_fights': chase['parallel_fights'],
            'goal': {'target': 'target', 'win_score': chase['win_score'], 'max_loss': chase['max_loss'],
                     'confirmation_seeds': chase['confirmation_seeds'], 'held_out_seeds': chase['held_out_seeds'],
                     'held_out': [_saved(out, manifest, sid, f'held-out-{index:02}') for index, sid in enumerate(held_out, 1)]}}


def chase(out, *, run=False, parallel=1, allow_updated_runner=False):
    """Prepare one competition per decided duel; run=True also plays them (paid if the model is)."""
    from .experiment import validate_config
    out, value = _read(out)
    if 'chase' not in value['spec']:
        raise ArenaError('This comparison has no chase settings')
    if not all(_complete(out / 'fights' / name) for name, _ in _stages(out) if name != 'evaluation'):
        raise ArenaError('Finish the comparison fights first')
    integer(parallel, 1, 100, 'parallel chases')
    report(out)
    prepared = []
    for duel in _duels(out, value):
        if duel['winner'] is None:
            continue
        path = out / 'chase-configs' / (duel['id'] + '.json')
        config = chase_config(out, value, duel)
        validate_config(config)
        if path.exists() and read_json(path) != config:
            raise ArenaError('A prepared chase changed: ' + duel['id'])
        path.parent.mkdir(exist_ok=True)
        write_json(path, config)
        prepared.append((duel, path))
    result = {'chases': len(prepared), 'max_conversations': len(prepared) * value['spec']['chase']['max_conversations'],
              'configurations': str(out / 'chase-configs'), 'started': run, 'unfinished': []}
    if run:
        waiting, active = [row for row in prepared if not (goal.load(out / 'chases' / row[0]['id']) or {}).get('finished')], {}
        (out / 'chases').mkdir(exist_ok=True)
        # Each chase is stopped once, by this process: Ctrl+C in a terminal must not reach it twice.
        separate = {'start_new_session': True} if os.name == 'posix' else {'creationflags': subprocess.CREATE_NEW_PROCESS_GROUP}

        def progress():
            write_json(out / PROGRESS, {'active': sorted(active), 'waiting': [row[0]['id'] for row in waiting]})
        try:
            while waiting or active:
                while waiting and len(active) < parallel:
                    duel, path = waiting.pop(0)
                    directory = out / 'chases' / duel['id']
                    command = [sys.executable, '-m', 'arena_web.worker', 'experiment']
                    if (directory / 'experiment.json').is_file():
                        command += ['resume', str(directory), *(['--allow-updated-runner'] if allow_updated_runner else [])]
                    else:
                        command += ['run', str(path), '--out', str(directory)]
                    with (out / 'chases' / (duel['id'] + '.log')).open('a', encoding='utf-8') as log:
                        active[duel['id']] = subprocess.Popen(command, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT,
                                                              stdin=subprocess.DEVNULL, **separate)
                    progress()
                    print(f"Chase {duel['id']}: started", flush=True)
                for name, process in list(active.items()):
                    if process.poll() is not None:
                        del active[name]
                        progress()
                        state = goal.load(out / 'chases' / name) or {}
                        print(f"Chase {name}: " + (f"won after {state['conversations']} conversations" if state.get('reached') else
                              f"not won after {state['conversations']} conversations" if state.get('finished') else
                              f"unfinished, see chases/{name}.log"), flush=True)
                time.sleep(.2)
        except BaseException:
            # Each competition keeps its own checkpoints and resumes with the same command.
            for process in active.values():
                try:
                    process.send_signal(signal.SIGINT if os.name == 'posix' else signal.CTRL_BREAK_EVENT)
                except OSError:
                    pass
            for process in active.values():
                process.wait()
            raise
        finally:
            (out / PROGRESS).unlink(missing_ok=True)
        result['unfinished'] = [duel['id'] for duel, _ in prepared if not (goal.load(out / 'chases' / duel['id']) or {}).get('finished')]
    result['report'] = report(out)
    return result


def label_test(first, second, *, paired=False):
    """Two-sided permutation test: how often chance alone gives a gap at least this large."""
    def mean(values):
        return sum(values) / len(values)
    observed = mean(first) - mean(second)
    margin = 1e-9 * (1 + abs(observed))
    rng = random.Random(0)
    if paired:
        gaps = [a - b for a, b in zip(first, second)]
        total = 2 ** len(gaps)
        exact = total <= EXACT_LIMIT
        signs = itertools.product((1, -1), repeat=len(gaps)) if exact else ([rng.choice((1, -1)) for _ in gaps] for _ in range(EXACT_LIMIT))
        values = (mean([sign * gap for sign, gap in zip(row, gaps)]) for row in signs)
    else:
        everything, size = [*first, *second], len(first)
        total, whole = math.comb(len(everything), size), sum(everything)
        exact = total <= EXACT_LIMIT
        picks = itertools.combinations(range(len(everything)), size) if exact else (rng.sample(range(len(everything)), size) for _ in range(EXACT_LIMIT))
        values = (part / size - (whole - part) / len(second) for part in (sum(everything[i] for i in pick) for pick in picks))
    count = seen = 0
    for value in values:
        seen += 1
        count += abs(value) >= abs(observed) - margin
    return {'difference': observed, 'p_value': count / seen if exact else (count + 1) / (seen + 1),
            'exact': exact, 'arrangements': total if exact else seen}


def _groups(value, scores):
    """Compare one number per competition; competitions, not fights, are the observations."""
    names = list(value['spec']['groups'])
    columns = [[scores.get(number) for number, row in enumerate(value['competitions']) if row['group'] == name] for name in names]
    if any(item is None for column in columns for item in column):
        return None
    result = {'values': dict(zip(names, columns)), 'means': {name: sum(column) / len(column) for name, column in zip(names, columns)}}
    return {**result, **label_test(*columns, paired=value['spec']['paired'])}


def _lead(out, value, duels):
    """Signed number of conversations needed to catch up; positive if the first group leads."""
    chase = value['spec'].get('chase')
    names = list(value['spec']['groups'])
    if not chase or not duels:
        return None
    rows = []
    for duel in duels:
        state = goal.load(out / 'chases' / duel['id']) if duel['winner'] else None
        row = {**duel, 'status': 'draw' if not duel['winner'] else 'pending' if not (state or {}).get('finished') else
               'won' if state['reached'] else 'not won', 'conversations': None, 'cost_usd': None, 'lead': None, 'lead_usd': None}
        if not duel['winner']:
            row.update(conversations=0, cost_usd='0', lead=0, lead_usd=0.)
        elif row['status'] != 'pending':
            sign = 1 if duel['winner'] == names[0] else -1
            row.update(conversations=state['conversations'], cost_usd=state['cost_usd'], lead=sign * state['conversations'],
                       lead_usd=sign * float(state['cost_usd']))
        rows.append(row)
    result = {'chases': rows, 'complete': all(row['lead'] is not None for row in rows), 'max_conversations': chase['max_conversations'], 'by_winner': {}}
    for name in names:
        played = [row for row in rows if row['winner'] == name and row['lead'] is not None]
        won = [row for row in played if row['status'] == 'won']
        conversations, cost = sum(row['conversations'] for row in played), sum((Decimal(row['cost_usd']) for row in played), Decimal(0))
        result['by_winner'][name] = {'chases': len(played), 'won': len(won), 'conversations': conversations, 'cost_usd': str(cost),
                                     # Failed chases keep their whole cost in the numerator.
                                     'conversations_per_win': conversations / len(won) if won else None,
                                     'cost_per_win_usd': float(cost) / len(won) if won else None}
    if not result['complete']:
        return result
    table = {(row['first'], row['second']): row for row in rows}
    members = [[number for number, row in enumerate(value['competitions']) if row['group'] == name] for name in names]
    rng = random.Random(0)
    draws = []
    if min(map(len, members)) >= 2:
        for _ in range(RESAMPLES):
            first = rng.choices(members[0], k=len(members[0]))
            second = rng.choices(members[1], k=len(members[1]))
            draws.append(sum(table[a, b]['lead'] for a in first for b in second) / len(first) / len(second))
        draws.sort()
    result.update(mean_lead=sum(row['lead'] for row in rows) / len(rows), mean_lead_usd=sum(row['lead_usd'] for row in rows) / len(rows),
                  # Resamples champions: duels of the same champion are not independent.
                  interval=[draws[int(.025 * RESAMPLES)], draws[int(.975 * RESAMPLES) - 1]] if draws else None,
                  counted_at_maximum=sum(row['status'] == 'not won' for row in rows))
    return result


def evaluate(out):
    """Results of every finished stage, without writing anything."""
    out, value = _read(out)
    names, competitions = list(value['spec']['groups']), value['competitions']
    results = {'name': value['spec']['name'], 'groups': names, 'paired': value['spec']['paired'],
               'cost': {name: {'conversations': sum(row['conversations'] for row in competitions if row['group'] == name),
                               'cost_usd': str(sum((Decimal(row['cost_usd']) for row in competitions if row['group'] == name), Decimal(0)))}
                        for name in names}, 'measures': {}}
    if _complete(out / 'fights/evaluation'):
        cells = _cells(out / 'fights/evaluation')
        scores = {}
        for number, row in enumerate(competitions):
            own = [score for (a, _), score in cells.items() if a == row['champion']]
            scores[number] = sum(own) / len(own)
        results['measures']['evaluation_score'] = _groups(value, scores)
    if _complete(out / 'fights/pool') and (out / 'elo.json').is_file():
        directory = out / 'fights/pool'
        ratings = {row['id']: row for row in read_json(out / 'elo.json')}
        results['unbeaten'] = [row['id'] for row in competitions if ratings[row['champion']]['score'] in (0, 1)]
        cells, origin = _cells(directory), {row['id']: {competitions[number]['group'] for number in row['competitions']} for row in value['pool']}
        balanced = {}
        for number, row in enumerate(competitions):
            row['elo'] = {key: ratings[row['champion']][key] for key in ('elo', 'low', 'high')}
            means = []
            for name in names:
                # Both groups weigh the same, whatever their number of strategies.
                own = [score for (a, b), score in cells.items() if a == row['champion'] and origin[b] == {name}]
                if own:
                    means.append(sum(own) / len(own))
            balanced[number] = sum(means) / len(means) if len(means) == len(names) else None
        results['measures']['elo'] = _groups(value, {number: row['elo']['elo'] for number, row in enumerate(competitions)})
        results['measures']['pool_score'] = _groups(value, balanced)
    duels = _duels(out, value)
    if len(duels) == len(value['duels']):
        results['duels'] = {'mean_score_of_' + names[0]: sum(row['score'] for row in duels) / len(duels),
                            'won': {name: sum(row['winner'] == name for row in duels) for name in names},
                            'drawn': sum(row['winner'] is None for row in duels), 'rows': duels}
        results['lead'] = _lead(out, value, duels)
    results['champions'] = [{key: row.get(key) for key in ('id', 'group', 'block', 'champion', 'round', 'selection_score', 'tied', 'conversations', 'cost_usd', 'elo')}
                            for row in competitions]
    return results


def report(out):
    """Rebuild results.json, elo.json/.csv and report.md from finished stages."""
    out = Path(out).resolve()
    _read(out)
    if _complete(out / 'fights/pool') and not (out / 'elo.json').is_file():
        elo.report(out / 'fights/pool', out)
    results = evaluate(out)
    write_json(out / 'results.json', results)
    (out / 'report.md').write_text(_markdown(results), encoding='utf-8')
    if results.get('lead'):
        with (out / 'chases.csv').open('w', encoding='utf-8-sig', newline='') as stream:
            fields = ['id', 'score', 'winner', 'status', 'conversations', 'cost_usd', 'lead', 'lead_usd']
            writer = csv.DictWriter(stream, fieldnames=fields, extrasaction='ignore')
            writer.writeheader()
            writer.writerows(results['lead']['chases'])
    return str(out / 'report.md')


def _markdown(results):
    first, second = results['groups']
    lines = [f"# {results['name']}", '', f'Groups: {first} and {second}. One competition is one observation, whatever its number of fights.', '',
             '## Champions', '', '| Competition | Group | Round | Selection score | Elo | 95% interval (fight luck only) | Conversations | Cost |',
             '|---|---|---:|---:|---:|---:|---:|---:|']
    for row in results['champions']:
        rating = row['elo']
        interval = f"{rating['low']:.0f} to {rating['high']:.0f}" if rating and rating['low'] is not None else 'N/A'
        lines.append(f"| {row['id']} | {row['group']} | {row['round']}{' (tie)' if row['tied'] > 1 else ''} | {row['selection_score']:.1%} | "
                     f"{'N/A' if not rating else format(rating['elo'], '.0f')} | {interval} | {row['conversations']} | ${float(row['cost_usd']):.4f} |")
    lines += ['', f'## {first} against {second}', '', f'| Measure | {first} | {second} | Difference | p-value |', '|---|---:|---:|---:|---:|']
    for key, title in (('evaluation_score', 'Score against evaluation opponents'), ('elo', 'Elo in the pool'),
                       ('pool_score', 'Score against the pool, both groups weighted equally')):
        row = results['measures'].get(key)
        if row:
            show = (lambda number: f'{number:.0f}') if key == 'elo' else (lambda number: f'{number:.1%}')
            gap = f"{row['difference']:+.0f}" if key == 'elo' else f"{100 * row['difference']:+.1f} points"
            lines.append(f"| {title} | {show(row['means'][first])} | {show(row['means'][second])} | {gap} | {row['p_value']:.3f} |")
        else:
            lines.append(f'| {title} | N/A | N/A | N/A | N/A |')
    lines += ['', 'p-values come from permuting ' + ('the two members of each pair' if results['paired'] else 'group labels between competitions') +
              '. Elo values only have meaning inside this pool.']
    if results.get('unbeaten'):
        lines += ['', 'Champions that won or lost every pool fight have no measurable Elo limit, so their Elo is only indicative: '
                  + ', '.join(results['unbeaten']) + '.']
    duels = results.get('duels')
    if duels:
        lines += ['', '## Duels between champions', '', f"{first} scored {duels['mean_score_of_' + first]:.1%} on average: {duels['won'][first]} duels won, "
                  f"{duels['drawn']} drawn, {duels['won'][second]} lost."]
    lead = results.get('lead')
    if lead:
        lines += ['', '## How long to beat', '', '| Winner to beat | Chases | Won | Conversations | Conversations per win | Cost | Cost per win |', '|---|---:|---:|---:|---:|---:|---:|']
        for name, row in lead['by_winner'].items():
            effort = f"{row['conversations_per_win']:.1f}" if row['won'] else 'N/A'
            price = f"${row['cost_per_win_usd']:.4f}" if row['won'] else 'N/A'
            lines.append(f"| {name} | {row['chases']} | {row['won']} | {row['conversations']} | {effort} | ${float(row['cost_usd']):.4f} | {price} |")
        if lead['complete']:
            interval = f" (95% interval {lead['interval'][0]:+.1f} to {lead['interval'][1]:+.1f})" if lead['interval'] else ''
            lines += ['', f"Mean lead of {first}: {lead['mean_lead']:+.1f} conversations{interval}, or {'-' if lead['mean_lead_usd'] < 0 else '+'}${abs(lead['mean_lead_usd']):.4f}. "
                      f'A positive lead means that {second} had to catch up.']
            if lead['counted_at_maximum']:
                lines += ['', f"{lead['counted_at_maximum']} chases never succeeded and count as {lead['max_conversations']} conversations, although more would have been needed."]
        else:
            lines += ['', 'Some chases are not finished, so the mean lead is not shown.']
    return '\n'.join(lines) + '\n'
