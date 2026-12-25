"""Elo ratings fitted to all results of a finished tournament at once.

This is the Bradley-Terry model by penalized maximum likelihood: the order of
the fights has no influence. Ratings are centred on zero inside their own
tournament, so numbers of two different tournaments are not comparable.
"""
from __future__ import annotations

import csv
import math
from pathlib import Path
import random

from .core import ArenaError, read_json, write_json

SCALE = 400 / math.log(10)
# One virtual draw against an average opponent keeps a perfect or null score finite.
PRIOR_GAMES = 1.0


def tallies(directory):
    """Points and fights per ordered pair and seed, from completed fights only."""
    from .fight_store import release, stage_records
    directory = Path(directory).resolve()
    if not (directory / 'experiment.json').is_file():
        raise ArenaError('Not a tournament directory: ' + str(directory))
    manifest = read_json(directory / 'experiment.json').get('manifest')
    if not manifest:
        raise ArenaError('Not a tournament directory (for a competition, use one of its *tournament folders): ' + str(directory))
    result = {}
    try:
        for _, record in stage_records(directory)[1].values():
            match, outcome = record['match'], record['result']
            if match.get('mirror') or outcome.get('status') != 'completed':
                continue
            a, b = match['sides']
            points = .5 if outcome['winner_side'] == -1 else float(outcome['winner_side'] == 0)
            if a > b:
                a, b, points = b, a, 1 - points
            cell = result.setdefault(match['seed'], {}).setdefault((a, b), [0., 0])
            cell[0] += points
            cell[1] += 1
    finally:
        release(directory)
    return manifest, result


def pool(by_seed, seeds=None):
    """Sum the per-seed tallies; repeated seeds count repeatedly."""
    total = {}
    for seed in by_seed if seeds is None else seeds:
        for pair, (points, played) in by_seed[seed].items():
            cell = total.setdefault(pair, [0., 0])
            cell[0] += points
            cell[1] += played
    return total


def fit(pairs, start=None, tolerance=1e-6, steps=100):
    """{strategy: Elo} for {(a, b): [points of a, fights]}.

    Newton steps solved by conjugate gradients. Updating one strategy at a time
    is far too slow when a few champions meet a large pool.
    """
    played = [(a, b, points, count) for (a, b), (points, count) in pairs.items() if count]
    ids = sorted({sid for row in played for sid in row[:2]})
    if not ids:
        return {}
    index = {sid: position for position, sid in enumerate(ids)}
    edges = [(index[a], index[b], points, count) for a, b, points, count in played]
    strength = [(start or {}).get(sid, 0.) / SCALE for sid in ids]
    everyone = range(len(ids))

    def softplus(value):
        return max(value, 0.) + math.log1p(math.exp(-abs(value)))

    def objective(values):
        """Negative log-likelihood; every strategy also drew PRIOR_GAMES virtual games against 0."""
        total = sum(PRIOR_GAMES * (softplus(value) - .5 * value) for value in values)
        for a, b, points, count in edges:
            gap = values[a] - values[b]
            total += count * softplus(gap) - points * gap
        return total

    current = objective(strength)
    for _ in range(steps):
        gradient, diagonal, weights = [0.] * len(ids), [0.] * len(ids), []
        for i in everyone:
            chance = 1 / (1 + math.exp(-strength[i]))
            gradient[i] = PRIOR_GAMES * (.5 - chance)
            diagonal[i] = PRIOR_GAMES * chance * (1 - chance)
        for a, b, points, count in edges:
            chance = 1 / (1 + math.exp(strength[b] - strength[a]))
            weight = count * chance * (1 - chance)
            gradient[a] += points - count * chance
            gradient[b] -= points - count * chance
            diagonal[a] += weight
            diagonal[b] += weight
            weights.append((a, b, weight))
        step, residual = [0.] * len(ids), gradient[:]
        scaled = [residual[i] / diagonal[i] for i in everyone]
        direction, product = scaled[:], sum(residual[i] * scaled[i] for i in everyone)
        first = product
        for _ in range(4 * len(ids)):
            if product <= 1e-16 * first or product <= 1e-300:
                break
            image = [diagonal[i] * direction[i] for i in everyone]
            for a, b, weight in weights:
                image[a] -= weight * direction[b]
                image[b] -= weight * direction[a]
            size = product / sum(direction[i] * image[i] for i in everyone)
            for i in everyone:
                step[i] += size * direction[i]
                residual[i] -= size * image[i]
                scaled[i] = residual[i] / diagonal[i]
            following = sum(residual[i] * scaled[i] for i in everyone)
            ratio, product = following / product, following
            direction = [scaled[i] + ratio * direction[i] for i in everyone]
        largest, factor = max(map(abs, step)), 1.
        while True:
            proposal = [strength[i] + factor * step[i] for i in everyone]
            value = objective(proposal)
            if value <= current + 1e-9 * (1 + abs(current)) or factor < 1e-6:
                break
            factor /= 2
        strength, current = proposal, value
        if largest * factor < tolerance:
            break
    else:
        raise ArenaError('Elo ratings did not converge')
    mean = sum(strength) / len(strength)
    return {sid: (value - mean) * SCALE for sid, value in zip(ids, strength)}


def ratings(directory, *, resamples=200, seed=0):
    """Ratings with a 95% interval for fight luck, resampling whole seeds."""
    manifest, by_seed = tallies(directory)
    if not by_seed:
        raise ArenaError('This tournament has no completed fight')
    total = pool(by_seed)
    central = fit(total)
    rng, seeds, samples = random.Random(seed), sorted(by_seed), {sid: [] for sid in central}
    if len(seeds) >= 5:
        for _ in range(resamples):
            for sid, value in fit(pool(by_seed, rng.choices(seeds, k=len(seeds))), central, 1e-4).items():
                samples[sid].append(value)
    rows = []
    for strategy in manifest['strategies']:
        sid = strategy['id']
        if sid not in central:
            continue
        cells = [(points, played) if a == sid else (played - points, played)
                 for (a, b), (points, played) in total.items() if sid in (a, b)]
        values = sorted(samples[sid])
        rows.append({'id': sid, 'elo': central[sid],
                     'low': values[int(.025 * len(values))] if values else None,
                     'high': values[min(len(values) - 1, int(.975 * len(values)))] if values else None,
                     'score': sum(points for points, _ in cells) / sum(played for _, played in cells),
                     'fights': sum(played for _, played in cells), 'opponents': len(cells)})
    return sorted(rows, key=lambda row: (-row['elo'], row['id']))


def report(directory, out=None):
    rows = ratings(directory)
    if out:
        out = Path(out)
        out.mkdir(parents=True, exist_ok=True)
        write_json(out / 'elo.json', rows)
        with (out / 'elo.csv').open('w', encoding='utf-8-sig', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
            writer.writeheader()
            writer.writerows(rows)
    return rows
