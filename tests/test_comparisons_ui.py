"""Group comparisons through the web interface: same HTTP contracts as the page, no model call."""
import copy
from pathlib import Path
import shutil
import time
import unittest
from unittest import mock

from arena.core import ArenaError, ROOT, read_json, scratch_directory, write_json
from arena.engine import Engine
from arena.experiment import run
from arena_web.data import Store
from arena_web.server import Application
from test_group_comparison import ENGINE, competition, quiet

PAID = {'id': 'paid', 'provider': 'openai', 'model': 'test-model', 'api_key_env': 'ARENA_COMPARISON_TEST_KEY',
        'pricing': {'date': '2026-10-16', 'currency': 'USD', 'input_per_million': '1', 'output_per_million': '2'}}


@unittest.skipUnless(ENGINE, 'Build engine')
class ComparisonInterfaceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.scratch = scratch_directory()
        cls.source = cls.scratch.__enter__()
        cls.addClassCleanup(cls.scratch.__exit__, None, None, None)
        for name, skills in (('strong-1', [8, 2]), ('strong-2', [9, 1]), ('weak-1', [3, 1]), ('weak-2', [2, 4])):
            quiet(run, competition(skills, name), cls.source / name)

    def setUp(self):
        scratch = scratch_directory()
        base = scratch.__enter__()
        self.addCleanup(scratch.__exit__, None, None, None)
        shutil.copytree(self.source, base / 'runs')
        self.store = Store(base / 'runs', base / 'ui')
        self.app = Application(self.store)
        self.addCleanup(self.app.jobs.close)
        self.form = {'name': 'Known levels', 'paired': False, 'draw_margin': .05, 'pool_count': 1, 'duel_count': 3,
                     'groups': [{'name': 'départ fort', 'runs': ['strong-1', 'strong-2'], 'through_round': None},
                                {'name': 'weak (start)', 'runs': ['weak-1', 'weak-2'], 'through_round': None}],
                     'evaluation': {'opponents': ['reference:turret'], 'count': 1},
                     'chase': {'participant': 'mock-repair', 'max_conversations': 1, 'win_score': .55, 'max_loss': .5, 'budget': 'none',
                               'practice': None, 'held_out': None, 'practice_count': 1, 'held_out_count': 1, 'confirmation_count': 5}}

    def create(self, **changes):
        return self.app.post('/api/comparison', {**copy.deepcopy(self.form), **changes})['comparison']

    def detail(self, identifier):
        return self.app.get('/api/comparison', {'id': [identifier]})

    def wait(self, identifier):
        deadline = time.monotonic() + 120
        while self.app.jobs.running(identifier)[0] is not None:
            self.assertLess(time.monotonic(), deadline)
            time.sleep(.1)
        self.app.jobs.watcher.join(10)

    def test_create_change_and_discard(self):
        options = self.app.get('/api/comparison/options', {})
        self.assertEqual({(row['id'], row['type'], row['running'], row['replicates']) for row in options['competitions']},
                         {(name, 'standard', False, 2) for name in ('strong-1', 'strong-2', 'weak-1', 'weak-2')})
        self.assertIn('reference:turret', [row['id'] for row in options['opponents']])
        first = self.create()
        detail = self.detail(first)
        self.assertEqual((detail['groups'], detail['stage'], detail['played'], detail['duels']), (['départ fort', 'weak (start)'], 'fights', False, 4))
        self.assertEqual([row['name'] for row in detail['competitions']], ['strong-1', 'strong-2', 'weak-1', 'weak-2'])
        self.assertEqual((detail['chase']['participant'], detail['chase']['paid'], detail['chase']['practice'], detail['chase']['held_out']),
                         ('mock-repair', False, 2, 2))
        # The page sends these settings back to duplicate or change a comparison.
        settings = detail['settings']
        self.assertEqual(settings['groups'], self.form['groups'])
        self.assertEqual(settings['evaluation'], self.form['evaluation'])
        second = self.create(**{**settings, 'name': 'Changed', 'replaces': first})
        self.assertEqual([row['name'] for row in self.app.get('/api/comparisons', {})['comparisons']], ['Changed'])
        with self.assertRaises(ArenaError):
            self.detail(first)
        self.app.post('/api/comparison/discard', {'id': second})
        self.assertEqual(self.app.get('/api/comparisons', {})['comparisons'], [])
        self.assertEqual(len(self.store.listing()), 4)

    def test_invalid_choices_leave_nothing_behind(self):
        metadata = read_json(self.store.runs / 'weak-2/experiment.json')
        metadata['config']['scenario']['max_turns'] += 1
        write_json(self.store.runs / 'weak-2/experiment.json', metadata)
        groups = lambda first, second: [{'name': 'a', 'runs': first}, {'name': 'b', 'runs': second}]
        for message, changes in (
                ('same scenario', {}),
                ('at least one competition', {'groups': groups(['strong-1'], [])}),
                ('different names', {'groups': [{'name': 'A', 'runs': ['strong-1']}, {'name': 'a ', 'runs': ['weak-1']}]}),
                ('listed once', {'groups': groups(['strong-1'], ['strong-1'])}),
                ('same size', {'paired': True, 'groups': groups(['strong-1', 'strong-2'], ['weak-1'])}),
                ('Unknown reference strategy', {'groups': groups(['strong-1'], ['weak-1']), 'evaluation': {'opponents': ['reference:none'], 'count': 1}}),
                ('will improve the losing', {'groups': groups(['strong-1'], ['weak-1']), 'chase': {**self.form['chase'], 'participant': 'nobody'}}),
                ('add competitions', {'groups': groups(['strong-1'], ['weak-1'])})):
            with self.subTest(message=message), self.assertRaisesRegex(ArenaError, message):
                self.create(**changes)
        with self.assertRaises(ArenaError):
            self.create(groups=groups(['../ui'], ['weak-1']))
        folder = self.store.runs / 'comparisons'
        self.assertEqual([path.name for path in folder.iterdir()] if folder.exists() else [], [])

    def test_paid_chases_need_the_displayed_limit_to_be_confirmed(self):
        self.store.save_participant(PAID, 'secret-value')
        identifier = self.create(chase={**self.form['chase'], 'participant': 'paid', 'max_total_usd': 2})
        chase = self.detail(identifier)['chase']
        self.assertEqual((chase['paid'], chase['max_total_usd'], chase['key'], chase['participant']), (True, 2, PAID['api_key_env'], 'paid'))
        frozen = read_json(self.store.runs / identifier / 'comparison.json')['spec']['chase']
        self.assertEqual(frozen['spending'], {'allow_paid_calls': True, 'max_total_usd': 2})
        launch = {'id': identifier, 'stage': 'chases', 'parallel': 1}
        with mock.patch('arena.engine.Engine', return_value=Engine()), mock.patch('arena_web.jobs.subprocess.Popen') as process:
            process.return_value.poll.return_value = None
            process.return_value.wait.return_value = 0
            for confirmation in ({}, {'confirm_paid': True}, {'confirm_paid': 'true', 'ceiling': 2}, {'confirm_paid': False, 'ceiling': 2}, {'confirm_paid': True, 'ceiling': 3}):
                with self.subTest(confirmation=confirmation), self.assertRaisesRegex(ArenaError, 'Confirm the spending limit'):
                    self.app.post('/api/comparison/launch', {**launch, **confirmation})
            process.assert_not_called()
            job = self.app.post('/api/comparison/launch', {**launch, 'confirm_paid': True, 'ceiling': 2})
            command, options = process.call_args.args[0], process.call_args.kwargs
        self.assertEqual((job['mode'], job['run']), ('comparison_chases', identifier))
        self.assertIn('--run', command)
        self.assertEqual(options['env'][PAID['api_key_env']], 'secret-value')
        self.assertNotIn('secret-value', ' '.join(map(str, command)))
        for path in [*self.store.runs.rglob('*.json'), *(self.store.state / 'jobs').rglob('*')]:
            if path.is_file():
                self.assertNotIn(b'secret-value', path.read_bytes(), path)

    def test_fights_then_chases(self):
        identifier = self.create()
        with self.assertRaisesRegex(ArenaError, 'fights or chases'):
            self.app.post('/api/comparison/launch', {'id': identifier, 'stage': 'other'})
        self.app.post('/api/comparison/launch', {'id': identifier, 'stage': 'fights', 'parallel': 4})
        with self.assertRaisesRegex(ArenaError, 'already running'):
            self.app.post('/api/comparison/launch', {'id': identifier, 'stage': 'fights', 'parallel': 4})
        with self.assertRaisesRegex(ArenaError, 'already been played'):
            self.app.post('/api/comparison/discard', {'id': identifier})
        self.wait(identifier)
        detail = self.detail(identifier)
        self.assertEqual((detail['job']['status'], detail['stage'], detail['results']['duels']['won']), ('completed', 'chases', {'départ fort': 4, 'weak (start)': 0}))
        self.assertGreater(detail['results']['measures']['elo']['difference'], 0)
        self.assertEqual((detail['chase']['unfinished'], detail['chase']['most_conversations']), (4, 4))
        self.assertEqual({row['status'] for row in detail['chases']}, {'waiting'})

        self.app.post('/api/comparison/launch', {'id': identifier, 'stage': 'chases', 'parallel': 4})
        playing, deadline = [], time.monotonic() + 60
        while not playing and time.monotonic() < deadline:
            playing = [row for row in self.app.jobs.listing() if row.get('comparison') == identifier]
            time.sleep(.05)
        # Every running chase is followed as a competition of its own, but belongs to the comparison job.
        self.assertTrue(playing)
        self.assertEqual(self.app.jobs.running(playing[0]['run'])[1]['run'], identifier)
        self.wait(identifier)
        detail = self.detail(identifier)
        self.assertEqual((detail['job']['status'], detail['stage']), ('completed', 'finished'))
        self.assertEqual({row['status'] for row in detail['chases']}, {'won'})
        self.assertEqual(detail['results']['lead']['mean_lead'], 1)
        self.assertEqual(detail['downloads'], ['chases.csv', 'elo.csv', 'report.md', 'results.json'])
        chase = self.app.get('/api/run', {'run': [detail['chases'][0]['run']]})
        self.assertEqual((chase['comparison'], chase['goal']['reached'], chase['goal']['conversations']), (identifier, True, 1))
        self.assertTrue(self.app.get('/api/comparison/log', {'id': [identifier], 'duel': [detail['chases'][0]['id']]})['content'])
        with self.assertRaises(ArenaError):
            self.app.get('/api/comparison/log', {'id': [identifier], 'duel': ['../../ui']})
        self.assertTrue(self.app.comparisons.download(identifier, 'report.md').is_file())
        for name in ('comparison.json', '../report.md'):
            with self.subTest(name=name), self.assertRaisesRegex(ArenaError, 'Unknown comparison file'):
                self.app.comparisons.download(identifier, name)
        owned = {row['id'] for row in self.store.listing() if row['comparison'] == identifier}
        self.assertEqual(owned, {f'{identifier}/fights/{name}' for name in ('evaluation', 'pool', 'duels')} | {row['run'] for row in detail['chases']})
        self.assertNotIn(identifier, [row['id'] for row in self.app.get('/api/comparison/options', {})['competitions']])

    def test_a_strategy_taken_from_a_conversation_serves_as_a_reference(self):
        source = next(row['id'] for row in self.store.detail('strong-1')['sessions'] if row.get('submission'))
        self.app.post('/api/participant/import', {'run': 'strong-1', 'session': source, 'id': 'champion', 'reference': True})
        scenario = self.store.detail('weak-1')['metadata']['config']['scenario']

        def choose(run, selected=('champion',), evaluate=False):
            return self.app.post('/api/run/reference-evaluation', {'run': run, 'selected': list(selected), 'rounds': [0], 'excluded': [],
                                                                   'automatic': False, 'evaluate': evaluate})
        choose('weak-1', evaluate=True)
        self.wait('weak-1')
        detail = self.store.detail('weak-1')
        [opponent] = detail['reference_evaluation']['opponents']
        self.assertEqual((opponent['label'], opponent['reference']), ('champion', 'saved'))
        fights = self.store.fight_page('weak-1', {'kind': 'reference_strategies'}, {})['matches']
        self.assertTrue(fights)
        self.assertTrue(all(opponent['id'] in row['sides'] and row['result']['status'] == 'completed' for row in fights))
        # The benchmark keeps its reference after it leaves the saved profiles; others can no longer choose it.
        self.app.post('/api/participant/use-as-reference', {'id': 'champion', 'enabled': False})
        choose('weak-1')
        with self.assertRaisesRegex(ArenaError, 'Unknown reference'):
            choose('weak-2')
        self.app.post('/api/participant/use-as-reference', {'id': 'champion', 'enabled': True})
        path = self.store.runs / 'weak-2/experiment.json'
        metadata = read_json(path)
        metadata['config']['scenario'] = {**scenario, 'max_turns': scenario['max_turns'] + 1}
        write_json(path, metadata)
        with self.assertRaisesRegex(ArenaError, 'champion requires its original scenario'):
            choose('weak-2')
        # Comparisons list it with the built-in references and say which benchmark wrote it.
        [row] = [row for row in self.app.get('/api/comparison/options', {})['opponents'] if row['id'] == 'participant:champion']
        self.assertEqual((row['reference'], row['run'], row['description']), (True, 'strong-1', 'Saved from strong-1'))
        groups = [{'name': name, 'runs': [run], 'through_round': None} for name, run in (('strong', 'strong-2'), ('weak', 'weak-1'))]
        evaluation = {'opponents': ['participant:champion', 'reference:turret'], 'count': 1}
        identifier = self.create(groups=groups, evaluation=evaluation, chase=None)
        self.assertEqual(self.detail(identifier)['settings']['evaluation'], evaluation)

    def test_a_competition_can_start_from_the_first_round_of_another(self):
        config = competition([1, 1], 'second')
        del config['models'][0]['initial_strategies']
        config.update(generations=2, improvement_conditions=['feedback'], final_seeds=[201])
        planned = self.app.post('/api/plan', {'config': config, 'start_from': 'strong-1'})
        self.assertEqual(planned['model_conversations'], 2)
        self.assertEqual(self.app.post('/api/plan', {'config': config})['model_conversations'], 4)
        saved = self.app.post('/api/competition', {'config': config, 'start_from': 'strong-1'})['config']
        starts = saved['models'][0]['initial_strategies']
        self.assertEqual([row['origin'] for row in starts], [{'run': 'strong-1', 'session': f'writer-r{number}'} for number in range(2)])
        # Saving again without a source keeps them; another source replaces them.
        self.assertEqual(self.app.post('/api/competition', {'config': saved})['config']['models'][0]['initial_strategies'], starts)
        changed = self.app.post('/api/competition', {'config': saved, 'start_from': 'weak-1'})['config']['models'][0]['initial_strategies']
        self.assertEqual(changed[0]['origin']['run'], 'weak-1')
        with self.assertRaisesRegex(ArenaError, 'repetition 3 has no Round 1 strategy'):
            self.app.post('/api/plan', {'config': {**config, 'replicates': 3}, 'start_from': 'strong-1'})


if __name__ == '__main__':
    unittest.main()
