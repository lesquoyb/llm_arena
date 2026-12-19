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

    def test_missing_login_does_not_make_generation(self):
        with patch('arena.subscription_providers.executable', return_value='claude'), patch('arena.subscription_providers.authenticated', return_value=False), patch('subprocess.Popen') as popen:
            with self.assertRaisesRegex(ProviderFailure, 'claude auth login'):
                APIProvider(model('claude-code')).respond([], [], None)
            popen.assert_not_called()


if __name__ == '__main__':
    unittest.main()
