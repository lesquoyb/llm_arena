import contextlib
import copy
import io
import json
import unittest

from arena.core import ArenaError, ROOT, digest, read_json, scratch_directory, submission
from arena.experiment import Journal, plan, run, validate_config

ENGINE = (ROOT/'.arena/engine.json').exists()


def frozen(name, scenario, extra=''):
    source = ROOT/'examples/strategies'/name
    text = (source/'main.leek').read_text(encoding='utf-8') + extra
    with scratch_directory() as directory:
        (directory/'main.leek').write_text(text, encoding='utf-8', newline='')
        info = submission(directory)
    return {'files': {'main.leek': text}, 'submission': info, 'scenario_sha256': digest(scenario),
            'origin': {'run': 'fixture', 'session': name}}


def saved(identifier, *args, **options):
    return {'id': identifier, 'provider': 'mock', 'profile': 'saved-strategy', 'strategy': frozen(*args, **options)}


def config(start='passive', target='single-shot', generations=4, profile='repair-and-submit'):
    c = read_json(ROOT/'configs/offline-complete.json')
    c['scenario']['max_turns'] = 40
    scene = c['scenario']
    c.update(generations=generations, improvement_conditions=['feedback'], include_mirrors=False, replicates=1, parallel_fights=4,
             seeds=[101], final_seeds=[101],
             models=[{'id': 'chaser', 'provider': 'mock', 'profile': profile, 'initial_strategies': [frozen(start, scene)]},
                     saved('target', target, scene), saved('practice', 'turret', scene)],
             goal={'target': 'target', 'win_score': .55, 'max_loss': .03,
                   'confirmation_seeds': {'first': 5001, 'count': 5}, 'held_out_seeds': {'first': 9001, 'count': 2},
                   'held_out': [saved('unseen', 'evasive', scene)]})
    return c


class GoalConfigurationTests(unittest.TestCase):
    def test_valid_configuration_counts_only_model_conversations(self):
        c = config()
        validate_config(c)
        p = plan(c)
        self.assertEqual(p['model_conversations'], 3)
        self.assertEqual(p['provided_initial_strategies'], 1)
        self.assertEqual(p['max_goal_matches'], 2*4*(5+2))

    def test_standard_and_population_conversation_counts(self):
        c = read_json(ROOT/'configs/offline-complete.json')
        c.update(models=c['models'][:1], replicates=6, generations=5, improvement_conditions=['feedback'])
        self.assertEqual(plan(c)['model_conversations'], 30)
        c.update(generations=9, evolutionary={'replace': 3, 'cross_models': False})
        self.assertEqual(plan(c)['model_conversations'], 30)

    def test_rejects_leaks_and_incompatible_settings(self):
        def broken(message, change):
            c = config()
            change(c)
            with self.subTest(message=message), self.assertRaisesRegex(ArenaError, message):
                validate_config(c)
        broken('one frozen strategy per repetition', lambda c: c['models'][0].update(initial_strategies=[]))
        broken('fingerprint', lambda c: c['models'][0]['initial_strategies'][0]['files'].update({'main.leek': 'x'}))
        broken('original scenario', lambda c: c['scenario'].update(max_turns=9))
        broken('exactly one generating participant', lambda c: c['models'].append({'id': 'b', 'provider': 'mock', 'profile': 'single-shot'}))
        broken('exactly one generating participant', lambda c: c['models'][0].pop('initial_strategies'))
        broken('saved strategy of this competition', lambda c: c['goal'].update(target='chaser'))
        broken('already takes part', lambda c: c['goal']['held_out'].append({**c['models'][2], 'id': 'copy'}))
        broken('already takes part', lambda c: c['goal']['held_out'].append(saved('copy', 'passive', c['scenario'])))
        broken('differ from the combat seeds', lambda c: c['goal'].update(held_out_seeds={'first': 100, 'count': 2}))
        # Seeds of a later confirmation block must stay hidden too.
        broken('differ from the combat seeds', lambda c: c.update(final_seeds=[5016]))
        broken('fixed number of feedback rounds', lambda c: c.update(improvement_conditions=['control']))
        broken('win_score', lambda c: c['goal'].update(win_score=1.2))
        broken('goal requires', lambda c: c['goal'].pop('max_loss'))


@unittest.skipUnless(ENGINE, 'Build engine')
class GoalRunTests(unittest.TestCase):
    def execute(self, c, out, **options):
        with contextlib.redirect_stdout(io.StringIO()):
            return run(c, out, **options)

    def test_stops_at_the_first_confirmed_win_and_resumes_without_new_calls(self):
        c = config()
        with scratch_directory() as directory:
            out = directory/'run'
            report = self.execute(c, out)
            goal = report['goal']
            self.assertFalse(report['incomplete'])
            self.assertTrue(goal['reached'] and goal['finished'])
            self.assertEqual(goal['conversations'], 1)
            self.assertEqual([row['conversations'] for row in goal['rounds']], [0, 1])
            self.assertFalse(goal['rounds'][0]['reached'])
            self.assertEqual(goal['rounds'][1]['target']['completed'], 10)
            self.assertGreater(goal['rounds'][1]['target']['score'], .55)
            # The mock writes the rush strategy, so later rounds would be possible: they must not exist.
            self.assertEqual(report['generation'], 1)
            journal = Journal(out)
            try:
                start, first = journal.state('chaser-r0'), journal.state('chaser-r0-g1-feedback')
                target = journal.state('target-r0')
            finally:
                journal.db.close()
            self.assertEqual((start['calls'], start['submission']), (0, c['models'][0]['initial_strategies'][0]['submission']))
            self.assertIn('Later rounds improve it', json.dumps(start['history']))
            self.assertIn('unchanged in every round', json.dumps(target['history']))
            self.assertGreater(first['calls'], 0)
            self.assertNotIn('saved_strategy_origin', first)
            text = first['history'][0]['content']
            from arena.feedback import opponent_alias
            self.assertIn(opponent_alias('target-r0') + ' in Round 1', text)
            self.assertIn('Goal of this competition', text)
            # Neither identifiers nor hidden opponents reach the model.
            for secret in ('unseen', 'evasive', 'practice-r0', 'target-r0'):
                self.assertNotIn(secret, text)
            again = self.execute(c, out, resume=True)
            self.assertEqual(again['model_calls'], report['model_calls'])
            self.assertEqual(again['goal'], goal)

    def test_keeps_a_failed_pursuit_with_its_whole_cost(self):
        # The mock rewrites the rush code each time: it cannot beat an identical opponent.
        c = config(start='single-shot', target='rush', generations=3)
        with scratch_directory() as directory:
            report = self.execute(c, directory/'run')
        goal = report['goal']
        self.assertFalse(goal['reached'])
        self.assertTrue(goal['finished'])
        self.assertEqual((goal['conversations'], len(goal['rounds'])), (2, 3))

    def test_beating_only_the_target_is_not_enough(self):
        c = config()
        with scratch_directory() as directory:
            out = directory/'run'
            self.execute(c, out)
            from unittest import mock
            from arena import goal as module
            from arena.analysis import score
            real = module._score
            def worse(records, session):
                value = real(records, session)
                if any(row['opponent'] == 'unseen' for row in records.values()):
                    value['score'] = .8 if session == 'chaser-r0' else .76
                return value
            other = directory/'weaker'
            with mock.patch.object(module, '_score', worse):
                result = self.execute({**c, 'generations': 2}, other)['goal']
            self.assertGreater(result['rounds'][1]['target']['score'], .55)
            self.assertAlmostEqual(result['rounds'][1]['held_out']['change'], -.04)
            self.assertFalse(result['reached'])

    def test_a_version_that_already_wins_needs_no_conversation(self):
        c = config(start='rush', target='passive')
        with scratch_directory() as directory:
            report = self.execute(c, directory/'run')
        self.assertTrue(report['goal']['reached'])
        self.assertEqual((report['goal']['conversations'], report['model_calls']), (0, 0))


@unittest.skipUnless(ENGINE, 'Build engine')
class SharedStartTests(unittest.TestCase):
    def test_both_competition_types_can_start_from_the_same_strategies(self):
        c = config()
        c.pop('goal')
        scene = c['scenario']
        starts = [frozen('rush', scene, f'\n// start {index}\n') for index in range(4)]
        c.update(models=[{'id': 'writer', 'provider': 'mock', 'profile': 'repair-and-submit', 'initial_strategies': starts}],
                 replicates=4, generations=2)
        with scratch_directory() as directory, contextlib.redirect_stdout(io.StringIO()):
            for name, extra, calls in (('standard', {}, 4), ('population', {'evolutionary': {'replace': 2, 'cross_models': False}}, 2)):
                variant = {**copy.deepcopy(c), **extra}
                out = directory/name
                report = run(variant, out)
                self.assertFalse(report['incomplete'])
                self.assertEqual(plan(variant)['model_conversations'], calls)
                journal = Journal(out)
                try:
                    states = journal.states()
                finally:
                    journal.db.close()
                self.assertEqual([states[f'writer-r{index}']['submission'] for index in range(4)],
                                 [start['submission'] for start in starts])
                self.assertEqual(sum(bool(state['calls']) for state in states.values()), calls)


if __name__ == '__main__':
    unittest.main()
