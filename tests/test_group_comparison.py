import contextlib
import copy
import io
import json
from pathlib import Path
import random
import unittest
from unittest import mock

from arena import cli, elo, extraction, group_comparison
from arena.core import ArenaError, ROOT, digest, load_manifest, parse_seeds, read_json, scratch_directory, seed_range, submission, write_json
from arena.experiment import run
from arena.tournament import report, schedule

ENGINE = (ROOT/'.arena/engine.json').exists()
RUSH = (ROOT/'examples/strategies/rush/main.leek').read_text(encoding='utf-8')


def code(skill, tag):
    """A strategy that only plays `skill` turns out of 10."""
    return f'// {tag}\nif (getTurn() % 10 < {skill}) {{\n{RUSH}\n}}\n'


def frozen(text, scenario):
    with scratch_directory() as directory:
        (directory/'main.leek').write_text(text, encoding='utf-8', newline='')
        info = submission(directory)
    return {'files': {'main.leek': text}, 'submission': info, 'scenario_sha256': digest(scenario), 'origin': {'run': 'x', 'session': 'y'}}


def competition(skills, tag):
    c = read_json(ROOT/'configs/offline-complete.json')
    c['scenario']['max_turns'] = 40
    c.update(name=tag, generations=1, include_mirrors=False, replicates=len(skills), parallel_fights=4, seeds=[101], final_seeds=[],
             models=[{'id': 'writer', 'provider': 'mock', 'profile': 'single-shot',
                      'initial_strategies': [frozen(code(skill, f'{tag}-{index}'), c['scenario']) for index, skill in enumerate(skills)]}])
    return c


def quiet(function, *args, **options):
    with contextlib.redirect_stdout(io.StringIO()) as output:
        value = function(*args, **options)
    return value, output.getvalue()


class EloTests(unittest.TestCase):
    def test_recovers_known_strengths_with_few_champions_and_a_large_pool(self):
        rng = random.Random(1)
        truth = {f's{index:03}': rng.gauss(0, 150) for index in range(100)}
        pairs = {}
        for champion in list(truth)[::20]:
            for other in truth:
                if other != champion and (other, champion) not in pairs:
                    chance = 1 / (1 + 10 ** ((truth[other] - truth[champion]) / 400))
                    pairs[champion, other] = [float(sum(rng.random() < chance for _ in range(60))), 60]
        ratings, mean = elo.fit(pairs), sum(truth.values()) / len(truth)
        for champion in list(truth)[::20]:
            self.assertAlmostEqual(ratings[champion], truth[champion] - mean, delta=20)
        flipped = {(b, a): [played - points, played] for (a, b), (points, played) in pairs.items()}
        for sid, value in elo.fit(flipped).items():
            self.assertAlmostEqual(value, ratings[sid], places=3)

    def test_known_gap_and_finite_perfect_score(self):
        even = elo.fit({('a', 'b'): [50., 100]})
        self.assertAlmostEqual(even['a'], even['b'])
        # 10 wins for 1 loss is 400 points by definition.
        ten = elo.fit({('a', 'b'): [10_000., 11_000]})
        self.assertAlmostEqual(ten['a'] - ten['b'], 400, delta=1)
        perfect = elo.fit({('a', 'b'): [20., 20]})
        self.assertTrue(400 < perfect['a'] - perfect['b'] < 2000)
        self.assertEqual(elo.fit({}), {})


class PermutationTests(unittest.TestCase):
    def test_exact_values(self):
        test = group_comparison.label_test([4, 5, 6], [1, 2, 3])
        self.assertEqual((test['difference'], test['arrangements'], test['exact']), (3, 20, True))
        self.assertAlmostEqual(test['p_value'], 2 / 20)
        paired = group_comparison.label_test([2, 3, 4, 5], [1, 2, 3, 4], paired=True)
        self.assertAlmostEqual(paired['p_value'], 2 / 16)
        self.assertEqual(group_comparison.label_test([1, 1], [1, 1])['p_value'], 1)

    def test_large_groups_are_sampled(self):
        with mock.patch.object(group_comparison, 'EXACT_LIMIT', 500):
            test = group_comparison.label_test(list(range(10, 20)), list(range(10)))
        self.assertFalse(test['exact'])
        self.assertLess(test['p_value'], .01)


class ChosenPairsTests(unittest.TestCase):
    def manifest(self, directory, **extra):
        strategies = [{'id': name, 'path': str(ROOT/'examples/strategies'/name)} for name in ('rush', 'passive', 'turret')]
        path = directory/'manifest.json'
        write_json(path, {'name': 'pairs', 'seeds': [1, 2], 'strategies': strategies,
                          'scenario': read_json(ROOT/'configs/offline-complete.json')['scenario'], **extra})
        return path

    def test_only_listed_pairs_are_played_on_both_sides(self):
        with scratch_directory() as directory:
            chosen = load_manifest(self.manifest(directory, pairs=[['rush', 'passive'], ['turret', 'rush']]))
            matches = schedule(chosen)
            self.assertEqual(len(matches), 8)
            self.assertNotIn({'passive', 'turret'}, [set(match['sides']) for match in matches])
            full = {match['id'] for match in schedule(load_manifest(self.manifest(directory)))}
            self.assertLess({match['id'] for match in matches}, full)
            for pairs in ([], [['rush', 'rush']], [['rush', 'other']], [['rush', 'passive'], ['passive', 'rush']], [['rush']]):
                with self.subTest(pairs=pairs), self.assertRaisesRegex(ArenaError, 'pairs must list'):
                    load_manifest(self.manifest(directory, pairs=pairs))

    def test_standings_keep_only_listed_cells(self):
        with scratch_directory() as directory:
            manifest = load_manifest(self.manifest(directory, pairs=[['rush', 'passive']]))
            matches = schedule(manifest)
            metrics = {str(side): {'operations': 1, 'errors': 0, 'operation_limit_hits': 0} for side in (0, 1)}
            records = {match['id']: {'match': match, 'result': {'status': 'completed', 'winner_side': match['sides'].index('rush'), 'team_metrics': metrics}}
                       for match in matches}
            (directory/'t').mkdir()
            value = report(directory/'t', verified_records=records, experiment={'manifest': manifest, 'schedule': matches})
            self.assertEqual(value['matrix'], {'rush': {'passive': {'points': 4, 'played': 4}}, 'passive': {'rush': {'points': 0, 'played': 4}}, 'turret': {}})
            self.assertIn('| rush | passive | 100.0% | 4 |', (directory/'t/report.md').read_text(encoding='utf-8'))


class SeedTests(unittest.TestCase):
    def test_ranges_and_blocks(self):
        self.assertEqual(parse_seeds('1001-1003,2000'), [1001, 1002, 1003, 2000])
        for text in ('', 'a', '3,3', '5-4'):
            with self.subTest(text=text), self.assertRaises(ArenaError):
                parse_seeds(text)
        block = {'first': 100, 'count': 3}
        self.assertEqual(seed_range(block, 'x', 0) + seed_range(block, 'x', 1), list(range(100, 106)))


@unittest.skipUnless(ENGINE, 'Build engine')
class ComparisonTests(unittest.TestCase):
    """Strategies have a known level, so every conclusion of the chain can be checked."""

    def test_complete_comparison_from_champions_to_chases(self):
        with scratch_directory() as directory:
            groups = {'strong': [[8, 2], [9, 1]], 'weak': [[3, 1], [2, 4]]}
            for group, members in groups.items():
                for index, skills in enumerate(members):
                    self.assertFalse(quiet(run, competition(skills, f'{group}{index}'), directory/f'{group}{index}')[0]['incomplete'])
            seeds = lambda first, count: {'first': first, 'count': count}
            spec = {'name': 'Known levels', 'groups': {group: [f'{group}0', f'{group}1'] for group in groups},
                    'pool_seeds': seeds(1001, 2), 'duel_seeds': seeds(2001, 2),
                    'evaluation': {'opponents': [{'id': 'turret', 'path': str(ROOT/'examples/strategies/turret')}], 'seeds': seeds(3001, 2)},
                    'chase': {'model': {'id': 'chaser', 'provider': 'mock', 'profile': 'single-shot'}, 'max_conversations': 1,
                              'practice': 2, 'held_out': 2, 'practice_seeds': seeds(4001, 1), 'held_out_seeds': seeds(5001, 1),
                              'confirmation_seeds': seeds(6001, 3)}}
            write_json(directory/'spec.json', spec)
            out = directory/'comparison'
            prepared, _ = quiet(group_comparison.prepare, directory/'spec.json', out)
            self.assertEqual([row['champion'] for row in prepared['champions']], ['c01-writer-r0', 'c02-writer-r0', 'c03-writer-r0', 'c04-writer-r1'])
            self.assertEqual(prepared['strategies_in_pool'], 8)
            # 4 champions x 6 foreign strategies, minus the 6 champion pairs counted twice.
            self.assertEqual(prepared['fights'], {'evaluation': 4*4, 'pool': 18*4, 'duels': 4*4})
            pool = read_json(out/'pool/manifest.json')
            self.assertFalse(any(a[:3] == b[:3] for a, b in pool['pairs']))
            with self.assertRaisesRegex(ArenaError, 'Finish the comparison fights first'):
                group_comparison.chase(out)
            finished, _ = quiet(group_comparison.fight, out, parallel_fights=4)
            self.assertEqual(finished['failed'], 0)
            results = read_json(out/'results.json')
            self.assertGreater(results['measures']['elo']['difference'], 0)
            self.assertGreater(results['measures']['pool_score']['difference'], 0)
            self.assertAlmostEqual(results['measures']['elo']['p_value'], 2 / 6)
            self.assertEqual(results['duels']['won'], {'strong': 4, 'weak': 0})

            planned, _ = quiet(group_comparison.chase, out)
            self.assertEqual((planned['chases'], planned['max_conversations'], planned['started']), (4, 4, False))
            self.assertFalse((out/'chases').exists())
            config = read_json(out/'chase-configs/c01-c03.json')
            chaser, target = config['models'][0], config['models'][1]
            text = lambda sid: (out/'pool'/next(row for row in pool['strategies'] if row['id'] == sid)['path']/'main.leek').read_text(encoding='utf-8')
            self.assertEqual(chaser['initial_strategies'][0]['files']['main.leek'], text('c03-writer-r0'))
            self.assertEqual(target['strategy']['files']['main.leek'], text('c01-writer-r0'))
            others = [model['strategy']['files']['main.leek'] for model in [*config['models'][2:], *config['goal']['held_out']]]
            self.assertEqual(len(set(others)), 4)
            allowed = {text(row['id']) for row in pool['strategies'] if row['id'][:3] in {'c02', 'c04'}}
            self.assertEqual(set(others), allowed)
            self.assertEqual({model['id'] for model in config['models']}, {'chaser', 'target', 'practice-01', 'practice-02'})

            # The mock always rewrites the full-strength strategy: every chase succeeds at once.
            played, _ = quiet(group_comparison.chase, out, run=True, parallel=4)
            self.assertEqual(played['unfinished'], [], [path.read_text(encoding='utf-8')[-2000:] for path in (out/'chases').glob('*.log')])
            lead = read_json(out/'results.json')['lead']
            self.assertTrue(lead['complete'])
            self.assertEqual((lead['mean_lead'], lead['interval']), (1, [1, 1]))
            self.assertEqual(lead['by_winner']['strong'], {'chases': 4, 'won': 4, 'conversations': 4, 'cost_usd': '0',
                                                           'conversations_per_win': 1, 'cost_per_win_usd': 0})
            self.assertIn('How long to beat', (out/'report.md').read_text(encoding='utf-8'))
            # Failures keep their cost and enter the mean at the maximum.
            for path in (out/'chases').glob('*/goal.json'):
                write_json(path, {**read_json(path), 'reached': False})
            group_comparison.report(out)
            lead = read_json(out/'results.json')['lead']
            self.assertEqual((lead['by_winner']['strong']['won'], lead['by_winner']['strong']['conversations_per_win'], lead['counted_at_maximum']), (0, None, 4))

            value = read_json(out/'comparison.json')
            value['competitions'][0]['champion'] = 'c01-writer-r1'
            write_json(out/'comparison.json', value)
            with self.assertRaisesRegex(ArenaError, 'was modified'):
                group_comparison.report(out)

    def test_extraction_shared_start_and_command_line(self):
        with scratch_directory() as directory:
            source = directory/'first'
            quiet(run, competition([2, 9, 5], 'first'), source)
            # The next competition starts from the same strategies; only improvements cost a conversation.
            c = competition([1, 1, 1], 'second')
            c['models'][0].pop('initial_strategies')
            c.update(generations=3, final_seeds=[101], evolutionary={'replace': 1, 'cross_models': False}, improvement_conditions=['feedback'])
            write_json(directory/'second.json', c)
            code_, _ = quiet(cli.main, ['experiment', 'start-from', str(directory/'second.json'), '--run', str(source), '--out', str(directory/'shared.json')])
            self.assertEqual(code_, 0)
            shared = read_json(directory/'shared.json')
            self.assertEqual([row['submission'] for row in shared['models'][0]['initial_strategies']],
                             [submission(source/'sessions'/f'writer-r{index}'/'submission') for index in range(3)])
            quiet(run, shared, directory/'second')
            rows = extraction.candidates(directory/'second')
            self.assertEqual(extraction.totals(rows)['conversations'], 2)
            self.assertEqual(sum(row['conversation'] for row in rows), 2)
            self.assertEqual(len(extraction.choose(rows, 'last')), 3)
            self.assertEqual({row['round'] for row in extraction.candidates(directory/'second', 1)}, {1})
            code_, output = quiet(cli.main, ['extract', str(source), str(directory/'second'), '--seeds', '1001-1002', '--out', str(directory/'bundle')])
            self.assertEqual(code_, 0)
            chosen = json.loads(output)['strategies']
            self.assertEqual(chosen[0]['session'], 'writer-r1')
            self.assertEqual(load_manifest(directory/'bundle/manifest.json')['seeds'], [1001, 1002])
            code_, _ = quiet(cli.main, ['tournament', str(directory/'bundle/manifest.json'), '--out', str(directory/'t'), '--parallel-fights', '4'])
            self.assertEqual(code_, 0)
            code_, output = quiet(cli.main, ['elo', str(directory/'t'), '--out', str(directory/'ratings')])
            self.assertEqual(code_, 0)
            self.assertEqual(json.loads(output), read_json(directory/'ratings/elo.json'))
            self.assertEqual(quiet(cli.main, ['elo', str(source)])[0], 2)

    def test_invalid_specifications(self):
        base = {'name': 'x', 'groups': {'a': ['r1'], 'b': ['r2']}, 'pool_seeds': {'first': 100, 'count': 1}, 'duel_seeds': {'first': 200, 'count': 1}}
        with scratch_directory() as directory:
            def load(change):
                value = copy.deepcopy(base)
                change(value)
                write_json(directory/'spec.json', value)
                return group_comparison.load_spec(directory/'spec.json')
            self.assertEqual(Path(load(lambda v: None)['groups']['a'][0]), (directory/'r1').resolve())
            named = load(lambda v: v.update(groups={'avec croisement': ['r1'], '2 parents (Opus)': ['r2']}))
            self.assertEqual(list(named['groups']), ['avec croisement', '2 parents (Opus)'])
            # The web interface passes an object and the content of a saved strategy.
            scenario = read_json(ROOT/'configs/offline-complete.json')['scenario']
            opponent = {'id': 'rush', 'strategy': frozen(RUSH, scenario)}
            evaluation = {'opponents': [opponent], 'seeds': {'first': 300, 'count': 1}}
            self.assertEqual(group_comparison.load_spec({**base, 'evaluation': evaluation})['evaluation'], evaluation)
            for message, change in (
                    ('exactly two', lambda v: v['groups'].update(c=['r3'])),
                    ('one group', lambda v: v['groups'].update(b=['r1'])),
                    ('exactly two', lambda v: v.update(groups={'a|b': ['r1'], 'b': ['r2']})),
                    ('source path or a saved strategy', lambda v: v.update(evaluation={**evaluation, 'opponents': [{**opponent, 'path': 'x'}]})),
                    ('distinct', lambda v: v.update(evaluation={**evaluation, 'opponents': [opponent, opponent]})),
                    ('same size', lambda v: (v.update(paired=True), v['groups'].update(b=['r2', 'r3']))),
                    ('first and count', lambda v: v.update(pool_seeds=[1])),
                    ('neutral id', lambda v: v.update(chase={'model': {'id': 'loser'}, 'max_conversations': 1, 'practice': 1, 'held_out': 1,
                        **{name: {'first': 300, 'count': 1} for name in ('practice_seeds', 'held_out_seeds', 'confirmation_seeds')}}))):
                with self.subTest(message=message), self.assertRaisesRegex(ArenaError, message):
                    load(change)


if __name__ == '__main__':
    unittest.main()
