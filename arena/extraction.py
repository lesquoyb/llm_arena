"""Pick strategies from finished competitions and freeze them for new fights."""
from __future__ import annotations

from pathlib import Path
import re
from tempfile import TemporaryDirectory

from .core import (ArenaError, STATE_ROOT, copy_submission, digest, load_manifest, read_json, source_files, submission,
                   write_json)
from .usage import amount

SELECTIONS = ('champion', 'last', 'all')


def freeze(selection, out, seeds, catalog=None, **extra):
    """Copy selected frozen submissions into a provider-free tournament bundle.

    selection is a list of {run, session, id?} or the path of such a JSON file.
    Extra fields (name, pairs) go to the manifest.
    """
    from arena_web.data import Store
    if catalog is None:
        path = STATE_ROOT / 'ui/participants.json'
        catalog = read_json(path) if path.is_file() else []
    base = Path.cwd()
    if not isinstance(selection, list):
        base = Path(selection).resolve().parent
        selection = read_json(Path(selection).resolve())
    if not isinstance(selection, list) or len(selection) < 2:
        raise ArenaError('Select at least two {run, session} objects')
    prepared, scenario, stores = [], None, {}
    with TemporaryDirectory(prefix='arena-freeze-reader-') as temporary:
        for index, choice in enumerate(selection, 1):
            root = (base / choice['run']).resolve()
            if root not in stores:
                from .roster import effective
                metadata = read_json(root / 'experiment.json')
                store = Store(root.parent, Path(temporary))
                stores[root] = (metadata, effective(root, metadata['config']), store,
                                store.states(root, ('model', 'generation', 'condition', 'replicate', 'submission', 'provider_parameter_overrides')))
            metadata, config, store, states = stores[root]
            if scenario is not None and digest(scenario) != digest(config['scenario']):
                raise ArenaError('Selected submissions have different scenarios; evaluate those in separate bundles')
            scenario = config['scenario']
            state = states.get(choice['session']) or {}
            info = state.get('submission')
            if not info:
                raise ArenaError('No frozen submission: ' + choice['session'])
            source = root / 'sessions' / choice['session'] / 'submission'
            if submission(source, info['entrypoint']) != info:
                raise ArenaError('Submitted source changed')
            model = next(m for m in config['models'] if m['id'] == state['model'])
            identifier = choice.get('id') or f'p{index:03}-' + choice['session'][:40] + '-' + info['sha256'][:8]
            origin = {'run': root.name, 'run_id': digest({'path': str(root), 'identity': metadata})[:20], 'session': choice['session'],
                      'variant': state['model'], 'provider': model['provider'], 'model': model.get('model', model.get('profile')),
                      'parameters': {**model.get('parameters', {}), **(state.get('provider_parameter_overrides') or {})},
                      'round': (state.get('generation') or 0) + 1, 'condition': state.get('condition') or 'initial', 'replicate': state['replicate'],
                      'model_size_billion': store.model_size(model, catalog=catalog)}
            prepared.append((identifier, source, info, origin))
    identifiers = [row[0] for row in prepared]
    if len(set(identifiers)) != len(identifiers) or any(not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}', value) for value in identifiers):
        raise ArenaError('Strategy IDs must be unique and contain 1–64 letters, digits, underscores or hyphens')
    out = Path(out).resolve()
    out.mkdir(parents=True, exist_ok=False)
    strategies = []
    for identifier, source, info, origin in prepared:
        # Local paths are generated, never derived from a participant-supplied identifier.
        target = out / 'strategies' / f'{len(strategies) + 1:03}'
        copy_submission(source, target, info)
        strategies.append({'id': identifier, 'path': target.relative_to(out).as_posix(), 'entrypoint': info['entrypoint'], 'origin': origin})
    manifest = out / 'manifest.json'
    write_json(manifest, {'name': 'Frozen strategy benchmark', 'seeds': seeds, 'include_mirrors': False,
                          'scenario': scenario, 'strategies': strategies, **extra})
    load_manifest(manifest)
    return manifest


def spent(state):
    """Whole price of a conversation, including attempts restarted from scratch."""
    return amount(state.get('cost_spent') or '0') + amount(state.get('discarded_attempt_cost_usd') or '0')


def candidates(root, through_round=None):
    """Every strategy a model produced in a competition, with its selection score and cost.

    Saved opponents and strategies merely carried to the next round are left out.
    """
    from arena_web.data import Store
    from .roster import effective
    root = Path(root).resolve()
    if not (root / 'journal.sqlite').is_file():
        raise ArenaError('Not a competition directory: ' + str(root))
    config = effective(root, read_json(root / 'experiment.json')['config'])
    saved = {model['id'] for model in config['models'] if model.get('profile') == 'saved-strategy'}
    with TemporaryDirectory(prefix='arena-extract-reader-') as temporary:
        states = Store(root.parent, Path(temporary)).states(root, (
            'model', 'generation', 'condition', 'replicate', 'submission', 'validity', 'status', 'manual_frozen',
            'cost_spent', 'discarded_attempt_cost_usd', 'saved_strategy_origin', 'parents'))
    scores, basis = {}, None
    if (root / 'analysis.json').is_file():
        basis = 'fixed panel'
        scores = {row['session']: row['score'] for row in read_json(root / 'analysis.json')['rows'] if row['panel'] == 'all'}
    elif (root / 'tournament/report.json').is_file():
        basis = 'round 1 tournament'
        scores = {row['id']: row['score'] for row in read_json(root / 'tournament/report.json')['standings']}
    playing = {sid: state for sid, state in states.items() if state['model'] not in saved
               and not (through_round and (state.get('generation') or 0) >= through_round)}
    last = max(((state.get('generation') or 0) for state in playing.values()), default=0)
    surviving = set()
    for sid, state in playing.items():
        if (state.get('generation') or 0) == last:
            # A strategy carried through selection is attributed to the conversation that wrote it.
            while states[sid].get('manual_frozen'):
                sid = states[sid]['parents'][0]
            surviving.add(sid)
    rows = []
    for sid, state in playing.items():
        number = (state.get('generation') or 0) + 1
        if state.get('manual_frozen'):
            continue
        rows.append({'run': str(root), 'session': sid, 'model': state['model'], 'round': number, 'replicate': state['replicate'],
                     'condition': state.get('condition') or 'initial', 'valid': state.get('validity') == 'valid',
                     'submission': state.get('submission'), 'score': scores.get(sid), 'score_basis': basis,
                     'surviving': sid in surviving,
                     # A provided starting strategy was not written here.
                     'conversation': state.get('saved_strategy_origin') is None,
                     'cost_usd': str(spent(state))})
    return sorted(rows, key=lambda row: (row['round'], row['session']))


def choose(rows, mode='champion'):
    """Champion: best valid score, then the earliest round, then the session name."""
    if mode not in SELECTIONS:
        raise ArenaError('Choose champion, last or all')
    submitted = [row for row in rows if row['submission']]
    if mode == 'champion':
        eligible = [row for row in submitted if row['valid'] and row['score'] is not None]
        if not eligible:
            raise ArenaError('No valid scored strategy in ' + (rows[0]['run'] if rows else 'this competition'))
        best = max(row['score'] for row in eligible)
        tied = [row for row in eligible if row['score'] == best]
        return [{**tied[0], 'tied': len(tied)}]
    if mode == 'last':
        return [row for row in submitted if row['surviving']]
    unique = {}
    for row in submitted:
        unique.setdefault(row['submission']['sha256'], row)
    return list(unique.values())


def totals(rows):
    written = [row for row in rows if row['conversation']]
    return {'conversations': len(written), 'cost_usd': str(sum((amount(row['cost_usd']) for row in written), amount('0')))}


def frozen_strategy(root, sid, info, scenario_sha256, origin):
    """The portable form used by saved participants and initial strategies."""
    source = Path(root) / 'sessions' / sid / 'submission'
    if submission(source, info['entrypoint']) != info:
        raise ArenaError('Submitted source changed: ' + sid)
    return {'files': {path: content.decode('utf-8') for path, content in source_files(source).items()},
            'submission': info, 'scenario_sha256': scenario_sha256, 'origin': origin}


def start_from(config, run):
    """Give every generating participant the Round 1 strategies it wrote in another competition."""
    from .experiment import validate_config
    from .roster import effective
    run = Path(run).resolve()
    rows = {(row['model'], row['replicate']): row for row in candidates(run, 1)}
    source = effective(run, read_json(run / 'experiment.json')['config'])
    if digest(source['scenario']) != digest(config['scenario']):
        raise ArenaError('Both competitions need the same scenario')
    models, started = [], 0
    for model in config['models']:
        if model.get('profile') != 'saved-strategy' and any(name == model['id'] for name, _ in rows):
            starts = []
            for replicate in range(config['replicates']):
                row = rows.get((model['id'], replicate))
                if row is None or not row['submission']:
                    raise ArenaError(f"{model['id']}: repetition {replicate + 1} has no Round 1 strategy in {run.name}")
                starts.append(frozen_strategy(run, row['session'], row['submission'], digest(source['scenario']),
                                              {'run': run.name, 'session': row['session']}))
            model, started = {**model, 'initial_strategies': starts}, started + 1
        models.append(model)
    if not started:
        raise ArenaError('No participant of this configuration wrote strategies in ' + run.name)
    result = {**config, 'models': models}
    validate_config(result)
    return result


def extract(runs, out, seeds, mode='champion', through_round=None):
    """Freeze the chosen strategies of several competitions into one tournament bundle."""
    selected, index = [], []
    for number, run in enumerate(dict.fromkeys(Path(run).resolve() for run in runs), 1):
        rows = candidates(run, through_round)
        for row in choose(rows, mode):
            identifier = f"c{number:02}-{row['session'][-50:].lstrip('-_')}"
            selected.append({'run': row['run'], 'session': row['session'], 'id': identifier})
            index.append({'id': identifier, **{key: value for key, value in row.items() if key != 'submission'},
                          'strategy_sha256': row['submission']['sha256'], 'competition': totals(rows)})
    manifest = freeze(selected, out, seeds)
    write_json(manifest.parent / 'index.json', index)
    return {'manifest': str(manifest), 'strategies': index}
