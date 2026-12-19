"""Subscription CLI contracts without network calls or real account credentials."""
import json
import unittest
from unittest.mock import patch, Mock

from arena.api_providers import APIProvider, ProviderFailure, request_snapshot
from arena.subscription_providers import authenticated, environment


def model(provider):
    return {'id': provider, 'provider': provider, 'model': 'example', 'timeout_seconds': 5}


def process_result(stdout):
    process = Mock(returncode=0)
    process.communicate.return_value = (stdout, '')
    process.poll.return_value = 0
    return process


class SubscriptionProviderTests(unittest.TestCase):
    def test_api_keys_are_removed_from_cli_environment(self):
        with patch.dict('os.environ', {'OPENAI_API_KEY': 'key', 'ANTHROPIC_API_KEY': 'key', 'ARENA_SECRET': 'key',
                                       'CODEX_API_KEY': 'key', 'CODEX_HOME': 'account'}, clear=True):
            self.assertEqual(environment(), {'CODEX_HOME': 'account'})

    def test_login_requires_subscription(self):
        with patch('arena.subscription_providers.executable', return_value='claude'), patch('subprocess.run') as run:
            run.return_value.returncode = 0
            run.return_value.stdout = json.dumps({'loggedIn': True, 'authMethod': 'api_key'})
            self.assertFalse(authenticated('claude-code'))
            run.return_value.stdout = json.dumps({'loggedIn': True, 'authMethod': 'claude.ai'})
            self.assertTrue(authenticated('claude-code'))

    def test_claude_response_and_tool_replay(self):
        answer = {'text': '', 'tool_calls': [{'name': 'arena_probe', 'arguments_json': '{"value":"ok"}'}]}
        raw = {'structured_output': answer, 'session_id': 'claude-session',
               'usage': {'input_tokens': 10, 'output_tokens': 4, 'cache_read_input_tokens': 2, 'cache_creation_input_tokens': 1}}
        history = [{'role': 'user', 'content': 'Call arena_probe'}]
        with patch('arena.subscription_providers.authenticated', return_value=True), patch('arena.subscription_providers.executable', return_value='claude'), patch('subprocess.Popen', return_value=process_result(json.dumps(raw))) as popen:
            result = APIProvider(model('claude-code')).respond(history, [], None)
            self.assertEqual(result['tool_calls'][0]['arguments'], {'value': 'ok'})
            self.assertEqual(result['usage']['input_tokens'], 13)
            self.assertIn('--safe-mode', popen.call_args.args[0])
            self.assertIn('--no-session-persistence', popen.call_args.args[0])
            args = popen.call_args.args[0]
            self.assertEqual(args[args.index('--setting-sources') + 1], '')
        history += [result, {'role': 'tool', 'name': 'arena_probe', 'provider_call_id': result['tool_calls'][0]['id'], 'result': {'value': 'ok'}}]
        snapshot = request_snapshot(model('claude-code'), history, [], None)
        self.assertEqual(snapshot['endpoint'], 'local:subscription/claude-code')
        self.assertIn('arena_probe', snapshot['body']['prompt'])
        self.assertEqual(snapshot['headers'], {})

    def test_codex_structured_response_and_usage(self):
        events = [{'type': 'thread.started', 'thread_id': 'thread'},
                  {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps({'text': 'OK', 'tool_calls': []})}},
                  {'type': 'turn.completed', 'usage': {'input_tokens': 20, 'cached_input_tokens': 5, 'output_tokens': 2, 'reasoning_output_tokens': 1}}]
        with patch('arena.subscription_providers.authenticated', return_value=True), patch('arena.subscription_providers.executable', return_value='codex'), patch('subprocess.Popen', return_value=process_result('\n'.join(map(json.dumps, events)))) as popen:
            result = APIProvider(model('codex')).respond([{'role': 'user', 'content': 'Reply OK'}], [], None)
            self.assertEqual(result['native']['content'], 'OK')
            self.assertEqual(result['usage']['cached_input_tokens'], 5)
            self.assertEqual(result['usage']['reasoning_tokens'], 1)
            self.assertIn('read-only', popen.call_args.args[0])
            self.assertIn('--ephemeral', popen.call_args.args[0])

    def test_cli_tools_lift_claude_restrictions_and_keep_internal_events(self):
        answer = {'text': '', 'tool_calls': [{'name': 'arena_probe', 'arguments_json': '{"value":"ok"}'}]}
        events = [{'type': 'system', 'subtype': 'init', 'session_id': 'claude-session'},
                  {'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'name': 'WebSearch', 'input': {'query': 'leekscript'}}]}},
                  {'type': 'result', 'is_error': False, 'structured_output': answer, 'session_id': 'claude-session',
                   'usage': {'input_tokens': 10, 'output_tokens': 4}}]
        allowed = {**model('claude-code'), 'parameters': {'cli_tools': True, 'reasoning_effort': 'high'}}
        with patch('arena.subscription_providers.authenticated', return_value=True), patch('arena.subscription_providers.executable', return_value='claude'), patch('subprocess.Popen', return_value=process_result('\n'.join(map(json.dumps, events)))) as popen:
            result = APIProvider(allowed).respond([{'role': 'user', 'content': 'Call arena_probe'}], [], None)
        args = popen.call_args.args[0]
        for flag in ('--safe-mode', '--strict-mcp-config', '--tools'):
            self.assertNotIn(flag, args)
        self.assertEqual(args[args.index('--output-format') + 1], 'stream-json')
        self.assertIn('--verbose', args)
        self.assertEqual(args[args.index('--permission-prompts') + 1], 'none')
        self.assertEqual(args[args.index('--effort') + 1], 'high')
        self.assertNotIn('--setting-sources', args)
        self.assertEqual(json.loads(args[args.index('--settings') + 1]), {'env': {'CLAUDE_CODE_EFFORT_LEVEL': 'high'}})
        self.assertEqual(result['tool_calls'][0]['arguments'], {'value': 'ok'})
        self.assertEqual(result['request_id'], 'claude-session')
        self.assertEqual(result['raw']['events'][1]['message']['content'][0]['name'], 'WebSearch')
        self.assertIn('CLI tools allowed', result['adapter_notes'][-1])
        self.assertIn('discarded', popen.return_value.communicate.call_args.args[0])

    def test_cli_tools_lift_codex_restrictions(self):
        events = [{'type': 'thread.started', 'thread_id': 'thread'},
                  {'type': 'item.completed', 'item': {'type': 'web_search', 'query': 'leekscript'}},
                  {'type': 'item.completed', 'item': {'type': 'command_execution', 'command': 'ls'}},
                  {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps({'text': 'OK', 'tool_calls': []})}},
                  {'type': 'turn.completed', 'usage': {'input_tokens': 20, 'output_tokens': 2}}]
        allowed = {**model('codex'), 'parameters': {'cli_tools': True, 'reasoning_effort': 'high'}}
        with patch('arena.subscription_providers.authenticated', return_value=True), patch('arena.subscription_providers.executable', return_value='codex'), patch('subprocess.Popen', return_value=process_result('\n'.join(map(json.dumps, events)))) as popen:
            result = APIProvider(allowed).respond([{'role': 'user', 'content': 'Reply OK'}], [], None)
        args = popen.call_args.args[0]
        self.assertEqual(args[args.index('model_reasoning_effort="high"') - 1], '-c')
        self.assertEqual(result['native']['content'], 'OK')
        self.assertEqual(result['raw']['events'][1]['item']['type'], 'web_search')
        for value in ('--ignore-user-config', '--sandbox', 'read-only', '--no-subagents', 'web_search="disabled"', 'features.shell_tool=false'):
            self.assertNotIn(value, args)
        self.assertIn('--ephemeral', args)

    def test_codex_tools_outside_arena_are_rejected_by_default(self):
        events = [{'type': 'item.completed', 'item': {'type': 'web_search', 'query': 'leekscript'}},
                  {'type': 'item.completed', 'item': {'type': 'agent_message', 'text': json.dumps({'text': 'OK', 'tool_calls': []})}},
                  {'type': 'turn.completed', 'usage': {'input_tokens': 20, 'output_tokens': 2}}]
        with patch('arena.subscription_providers.authenticated', return_value=True), patch('arena.subscription_providers.executable', return_value='codex'), patch('subprocess.Popen', return_value=process_result('\n'.join(map(json.dumps, events)))):
            with self.assertRaisesRegex(ProviderFailure, 'outside Arena'):
                APIProvider(model('codex')).respond([{'role': 'user', 'content': 'Reply OK'}], [], None)

    def test_prompt_states_which_tools_may_be_used(self):
        from arena.subscription_providers import payload
        history = [{'role': 'user', 'content': 'Start'}]
        restricted = payload(model('claude-code'), history, [], None)['prompt']
        allowed = payload({**model('claude-code'), 'parameters': {'cli_tools': True}}, history, [], None)['prompt']
        self.assertIn('Do not execute shell commands', restricted)
        self.assertNotIn('Do not execute shell commands', allowed)
        self.assertIn('not part of the Arena workspace', allowed)

    def test_cli_tools_parameter_must_be_a_boolean(self):
        from arena.core import ROOT, ArenaError, read_json
        from arena.experiment import validate_config

        def config(value):
            result = read_json(ROOT / 'configs/offline-complete.json')
            result['models'] = [{'id': 'subscription', 'provider': 'claude-code', 'model': 'sonnet',
                                 'api_key_env': 'ARENA_SUBSCRIPTION_UNUSED', 'parameters': {'cli_tools': value, 'reasoning_effort': 'high'},
                                 'pricing': {'date': '2026-12-19', 'currency': 'USD', 'input_per_million': '0', 'output_per_million': '0'}}]
            result['spending'] = {'allow_paid_calls': True, 'max_total_usd': '1'}
            result['budget_per_session'].update(max_input_tokens=1_000_000, max_output_tokens=100_000, max_cost_usd='1')
            return result

        validate_config(config(True))
        validate_config(config(False))
        with self.assertRaisesRegex(ArenaError, 'cli_tools must be true or false'):
            validate_config(config('yes'))

    def test_cli_tools_require_an_explicit_reasoning_effort(self):
        from arena.core import ArenaError
        from arena.reasoning import validate_effort, validate_retry_effort

        for provider in ('claude-code', 'codex'):
            restricted = {**model(provider), 'parameters': {}}
            allowed = {**model(provider), 'parameters': {'cli_tools': True}}
            validate_effort(restricted, None)
            validate_effort(allowed, 'high')
            with self.assertRaisesRegex(ArenaError, 'Choose a reasoning effort'):
                validate_effort(allowed, None)
            with self.assertRaisesRegex(ArenaError, 'Choose a reasoning effort'):
                validate_retry_effort(allowed, {}, 'provider-default')

    def test_missing_login_does_not_make_generation(self):
        with patch('arena.subscription_providers.executable', return_value='claude'), patch('arena.subscription_providers.authenticated', return_value=False), patch('subprocess.Popen') as popen:
            with self.assertRaisesRegex(ProviderFailure, 'claude auth login'):
                APIProvider(model('claude-code')).respond([], [], None)
            popen.assert_not_called()


if __name__ == '__main__':
    unittest.main()
