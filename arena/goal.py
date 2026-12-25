"""Keep improving one existing strategy until it beats a frozen opponent.

One competition measures one pursuit: how many conversations a model needs to
bring the losing code of a duel above a win score against its fixed target,
without losing ground against opponents it never meets.
"""
from pathlib import Path

from .core import ArenaError, digest, read_json, seed_range, submission, write_json

FIELDS = {'target', 'win_score', 'max_loss', 'confirmation_seeds', 'held_out', 'held_out_seeds'}
RESULT = 'goal.json'


def _fraction(value, name):
    if type(value) not in (int, float) or not 0 <= value < 1:
        raise ArenaError(f'{name} must be a number from 0 to 1')


def _saved(model):
    return model.get('provider') == 'mock' and model.get('profile') == 'saved-strategy'


def chaser(config):
    return next(model for model in config['models'] if not _saved(model))


def validate(config):
    from .saved_strategy import validate as validate_saved
    goal = config['goal']
    if not isinstance(goal, dict) or set(goal) != FIELDS:
        raise ArenaError('goal requires ' + ', '.join(sorted(FIELDS)))
    learners = [model for model in config['models'] if not _saved(model)]
    if len(learners) != 1 or config['replicates'] != 1 or not learners[0].get('initial_strategies'):
        raise ArenaError('A goal needs exactly one generating participant with one initial strategy and one repetition')
    if (config.get('evolutionary') or config.get('improvement_conditions') != ['feedback']
            or config.get('generations', 1) in (None, 1)):
        raise ArenaError('A goal needs a standard competition with a fixed number of feedback rounds')
    participants = {model['id']: model for model in config['models'] if _saved(model)}
    if goal['target'] not in participants:
        raise ArenaError('The goal target must be a saved strategy of this competition')
    _fraction(goal['win_score'], 'win_score')
    _fraction(goal['max_loss'], 'max_loss')
    held_out = goal['held_out']
    if not isinstance(held_out, list) or not held_out:
        raise ArenaError('A goal needs at least one held-out opponent')
    met = {model['strategy']['submission']['sha256'] for model in participants.values()}
    met.add(learners[0]['initial_strategies'][0]['submission']['sha256'])
    identifiers = set()
    for model in held_out:
        if not isinstance(model, dict) or not _saved(model) or not isinstance(model.get('id'), str) or not model['id']:
            raise ArenaError('Held-out opponents must be saved strategies')
        info = validate_saved(model, config['scenario'])['submission']
        if model['id'] in identifiers or model['id'] in participants:
            raise ArenaError('Held-out opponent IDs must be distinct')
        if info['sha256'] in met:
            raise ArenaError('A held-out opponent already takes part in this competition: ' + model['id'])
        identifiers.add(model['id'])
    visible = set(config['seeds']) | set(config.get('final_seeds', []))
    hidden = [seed for index in range(config['generations'])
              for seed in seed_range(goal['confirmation_seeds'], 'confirmation_seeds', index)]
    if visible & {*hidden, *seed_range(goal['held_out_seeds'], 'held_out_seeds')}:
        raise ArenaError('Confirmation and held-out seeds must differ from the combat seeds shown to the model')


def _session(identifier, generation):
    return f'{identifier}-r0' + (f'-g{generation}-feedback' if generation else '')


def _frozen(out, model):
    """Write a frozen opponent once; it is never a conversation of this run."""
    from .preparation import local_path
    value = model['strategy']
    info = value['submission']
    source = out / 'goal' / (model['id'] + '-' + info['sha256'][:12])
    for name, content in value['files'].items():
        path = local_path(source, name)
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding='utf-8', newline='')
    if submission(source, info['entrypoint']) != info:
        raise ArenaError('A frozen goal opponent changed: ' + model['id'])
    return {'id': model['id'], 'path': source, 'submission': info, 'fixed_reference': True}


def _score(records, session):
    from .analysis import score
    value = score([row for row in records.values() if row['session'] == session])
    return {key: value[key] for key in ('score', 'wins', 'draws', 'losses', 'completed', 'failed')}


def _visible_score(out, config, generation):
    """Score against the practice opponents the model can inspect, target excluded."""
    path = out / (f'g{generation}-tournament' if generation else 'tournament') / 'report.json'
    if not path.is_file():
        return None
    row = read_json(path)['matrix'].get(_session(chaser(config)['id'], generation), {})
    target = _session(config['goal']['target'], generation)
    cells = [cell for opponent, cell in row.items() if opponent != target and cell['played']]
    return sum(cell['points'] for cell in cells) / sum(cell['played'] for cell in cells) if cells else None


def load(out):
    path = Path(out) / RESULT
    return read_json(path) if path.is_file() else None


def check(engine, config, out, journal, generation):
    """Measure the current version on fresh fights and record whether it reached the goal."""
    from .evolution import references
    from .extraction import spent
    goal, model = config['goal'], chaser(config)
    session = _session(model['id'], generation)
    states = journal.metadata()
    info = states[session]['submission']
    entrant = {'id': session, 'path': out / 'sessions' / session / 'submission', 'submission': info,
               'model': model['id'], 'generation': generation}
    target = _frozen(out, next(row for row in config['models'] if row['id'] == goal['target']))
    # New seeds every round: a lucky block of fights cannot be retried.
    duel = _score(references(engine, {**config, 'final_seeds': seed_range(goal['confirmation_seeds'], 'confirmation_seeds', generation)},
                             out, journal, [entrant], f'g{generation}-goal', [target]), session)
    # Same opponents and seeds every round: the change from the first version is paired.
    others = _score(references(engine, {**config, 'final_seeds': seed_range(goal['held_out_seeds'], 'held_out_seeds')},
                               out, journal, [entrant], f'g{generation}-goal-held-out',
                               [_frozen(out, row) for row in goal['held_out']]), session)
    signature = digest(goal)
    saved = load(out)
    rounds = [row for row in (saved or {}).get('rounds', []) if row['generation'] < generation] if (saved or {}).get('goal_sha256') == signature else []
    complete = not duel['failed'] and not others['failed'] and duel['completed'] and others['completed']
    start = rounds[0]['held_out']['score'] if rounds else others['score']
    change = others['score'] - start if complete and start is not None else None
    learned = [row for row in states.values() if row['model'] == model['id'] and row.get('generation', 0) <= generation]
    rounds.append({
        'round': generation + 1, 'generation': generation, 'session': session,
        # The provided first version needed no conversation.
        'conversations': generation,
        'cost_usd': str(sum(spent(row) for row in learned)),
        'target': duel, 'held_out': {**others, 'change': change},
        'practice_score': _visible_score(out, config, generation),
        'reached': bool(complete and duel['score'] > goal['win_score'] and change >= -goal['max_loss'] - 1e-12)})
    current = rounds[-1]
    result = {'goal_sha256': signature, 'target': goal['target'], 'win_score': goal['win_score'], 'max_loss': goal['max_loss'],
              'maximum_conversations': config['generations'] - 1, 'rounds': rounds, 'reached': current['reached'],
              'conversations': current['conversations'], 'cost_usd': current['cost_usd'], 'incomplete': not complete,
              'finished': bool(complete and (current['reached'] or generation == config['generations'] - 1))}
    write_json(out / RESULT, result)
    return result


def briefing(config, out, generation):
    """Extra instructions for the version prepared for this round (generation >= 1)."""
    from .feedback import opponent_alias
    goal, saved = config['goal'], load(out)
    if not saved:
        raise ArenaError('The goal has no measured starting version')
    aliases = ', '.join(f'{opponent_alias(_session(goal["target"], index))} in Round {index + 1}' for index in range(generation))
    lines = ['', '## Goal of this competition',
             'Your code lost to one frozen opponent, called the target. Keep improving your own code until it beats the target, '
             'without becoming weaker against everyone else. The target and your other opponents never change.',
             f'- Target: score more than {goal["win_score"]:.1%} against it (win=1, draw=0.5, loss=0), measured on new fights.',
             f'- Everyone else: do not lose more than {goal["max_loss"] * 100:g} points of score compared with your Round 1 version. '
             'This is measured against opponents you never meet, so a trick that only works on the target is not enough.',
             f'In list_past_fights, the target is {aliases}.', 'Measured so far:']
    for row in saved['rounds']:
        if row['generation'] >= generation:
            continue
        lines.append(f'- Round {row["round"]}{" (the version you started from)" if not row["generation"] else ""}: '
                     f'{row["target"]["score"]:.1%} against the target on {row["target"]["completed"]} new fights'
                     + (f'; {row["practice_score"]:.1%} against the other opponents you meet.' if row['practice_score'] is not None else '.'))
    return '\n'.join(lines) + '\n'
