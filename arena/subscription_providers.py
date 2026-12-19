"""Local subscription-backed CLI adapters with Arena-owned tool execution."""
import json
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

from .core import ArenaError, digest
from .model_content import history_view, message_text, tool_text
from .usage import normalize

SUBSCRIPTIONS = {'claude-code': 'claude', 'codex': 'codex'}
SCHEMA = {'type': 'object', 'additionalProperties': False,
          'properties': {'text': {'type': 'string'}, 'tool_calls': {'type': 'array', 'items': {
              'type': 'object', 'additionalProperties': False,
              'properties': {'name': {'type': 'string'}, 'arguments_json': {'type': 'string'}},
              'required': ['name', 'arguments_json']}}}, 'required': ['text', 'tool_calls']}


def cli_tools_allowed(model):
    """True when the participant lets the CLI keep its own tools and configuration."""
    return (model.get('parameters') or {}).get('cli_tools') is True


def environment():
    # Use the CLI's stored account login, never inherited API keys or Arena secrets.
    forbidden = ('ANTHROPIC_', 'OPENAI_', 'ARENA_', 'CLAUDE_CODE_', 'CODEX_API_', 'CODEX_ACCESS_', 'CLAUDE_CONFIG_DIR')
    return {k: v for k, v in os.environ.items() if not k.upper().startswith(forbidden)}


def executable(provider):
    return shutil.which(SUBSCRIPTIONS[provider])


def authenticated(provider):
    command = executable(provider)
    if not command:
        return False
    try:
        args = ['auth', 'status'] if provider == 'claude-code' else ['login', 'status']
        result = subprocess.run([command, *args], env=environment(), capture_output=True,
                                encoding='utf-8', errors='replace', timeout=10)
        if result.returncode:
            return False
        if provider == 'claude-code':
            value = json.loads(result.stdout)
            return value.get('loggedIn') is True and value.get('authMethod') == 'claude.ai'
        return 'logged in using chatgpt' in (result.stdout + result.stderr).lower()
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return False


def payload(model, history, tools, output_limit):
    messages = []
    for item in history_view(history):
        role = item['role']
        if role == 'tool':
            content = {'call_id': item.get('provider_call_id'), 'name': item.get('name'), 'result': tool_text(item['result'])}
        elif role == 'assistant':
            content = {'text': item.get('native', {}).get('content'), 'tool_calls': item.get('tool_calls', [])}
        else:
            content = message_text(item) if role == 'user' else item.get('content')
        messages.append({'role': role, 'content': content})
    if cli_tools_allowed(model):
        instruction = ('Act as the Arena participant for the supplied conversation. Follow its system instructions. '
                       'Arena actions (documentation, workspace files, analysis, tests, replays, past fights and submission) are only '
                       'available through the supplied Arena tools: request them by returning their names and arguments_json '
                       '(a JSON object encoded as a string). Arena executes these tools and provides results on the next turn. '
                       'You may also use your own CLI tools during this turn, but your working directory is temporary: files '
                       'written there are discarded and are not part of the Arena workspace. Return one JSON object with text '
                       'and tool_calls. Use an empty tool_calls array for a final text answer.')
    else:
        instruction = ('Act as the Arena participant for the supplied conversation. Follow its system instructions. '
                       'Use only the supplied Arena tools by returning their names and arguments_json (a JSON object encoded as a string). '
                       'Arena executes these tools and provides results on the next turn. Do not execute shell commands, read files, '
                       'use network tools or inspect the host environment. Return one JSON object with text and tool_calls. '
                       'Use an empty tool_calls array for a final text answer.')
    if output_limit is not None:
        instruction += f' Aim to stay within {output_limit} output tokens; this is a soft limit.'
    prompt = instruction + '\n' + json.dumps({'messages': messages, 'tools': tools}, ensure_ascii=False)
    return {'model': model['model'], 'prompt': prompt, 'schema': SCHEMA, 'parameters': model.get('parameters', {}),
            'max_output_tokens': output_limit}


def cli_failure(provider, detail):
    from .api_providers import ProviderFailure
    quota = any(word in detail.lower() for word in ('usage limit', 'rate limit', 'quota exceeded', 'out of credits', 'usage_limit_reached', 'rate_limit_exceeded'))
    return ProviderFailure(f'{provider}: {detail.strip()[-1500:] or "CLI failed"}', uncertain=not quota,
                           retryable=quota, diagnostics={'http_status': 429, 'subscription_quota': True} if quota else {})


def respond(model, history, tools, output_limit):
    from .api_providers import ProviderFailure
    from .provider_watchdog import request_control
    provider = model['provider']
    command = executable(provider)
    if not command or not authenticated(provider):
        login = 'claude auth login' if provider == 'claude-code' else 'codex login'
        raise ProviderFailure(f'{provider}: subscription login unavailable. Run {login} and sign in with your account.')
    request = payload(model, history, tools, output_limit)
    effort = request['parameters'].get('reasoning_effort')
    # With CLI tools, the CLI keeps the account's own configuration: built-in tools, MCP servers,
    # customizations and permission or sandbox rules. Without them, only Arena's tools are usable.
    own_tools = cli_tools_allowed(model)
    with tempfile.TemporaryDirectory(prefix='arena-subscription-') as directory:
        schema = Path(directory) / 'response-schema.json'
        schema.write_text(json.dumps(SCHEMA), encoding='utf-8')
        if provider == 'claude-code' and own_tools:
            # stream-json keeps the CLI's internal tool use in the recorded response. Nobody can answer
            # a permission prompt here: refuse such calls at once instead of waiting for the timeout.
            args = ['-p', '--no-session-persistence', '--permission-prompts', 'none', '--output-format', 'stream-json',
                    '--verbose', '--json-schema', json.dumps(SCHEMA), '--model', model['model']]
            if effort:
                # Settings files still load here, and a CLAUDE_CODE_EFFORT_LEVEL in their env would override
                # --effort: pin it through the flag settings, which take precedence over them.
                args += ['--effort', effort, '--settings', json.dumps({'env': {'CLAUDE_CODE_EFFORT_LEVEL': effort}})]
        elif provider == 'claude-code':
            # No settings files either: an effortLevel, a thinking toggle or an env entry there would change
            # the request, and a CLAUDE_CODE_EFFORT_LEVEL in that env would even override --effort.
            args = ['-p', '--safe-mode', '--strict-mcp-config', '--setting-sources', '', '--tools', '',
                    '--no-session-persistence', '--output-format', 'json', '--json-schema', json.dumps(SCHEMA),
                    '--model', model['model']]
            if effort:
                args += ['--effort', effort]
        else:
            if own_tools:
                args = ['exec', '--ephemeral', '--skip-git-repo-check', '--json', '--output-schema', str(schema),
                        '--model', model['model']]
            else:
                args = ['exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only',
                        '--no-subagents', '--json', '--output-schema', str(schema), '--model', model['model'],
                        '-c', 'web_search="disabled"', '-c', 'features.shell_tool=false']
            if effort:
                args += ['-c', 'model_reasoning_effort=' + json.dumps(effort)]
            args += ['-']
        control = request_control.get()
        if control:
            control.check()
        try:
            process = subprocess.Popen([command, *args], cwd=directory, env=environment(), stdin=subprocess.PIPE,
                                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding='utf-8', errors='replace')
        except OSError as exc:
            raise ProviderFailure(f'Unable to launch {provider}: {exc}') from exc
        deadline = time.monotonic() + model.get('timeout_seconds', 300)
        try:
            prompt = request['prompt']
            while True:
                if control:
                    control.check()
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise ProviderFailure(f'{provider} request timed out', uncertain=True, retryable=True)
                try:
                    stdout, stderr = process.communicate(prompt, timeout=min(remaining, .25))
                    break
                except subprocess.TimeoutExpired:
                    prompt = None
        finally:
            if process.poll() is None:
                process.kill()
                process.communicate()
        if process.returncode:
            raise cli_failure(provider, (stdout + '\n' + stderr)[-4000:])
    try:
        if provider == 'claude-code':
            if own_tools:
                events = [json.loads(line) for line in stdout.splitlines() if line.strip()]
                final = next(event for event in reversed(events) if event.get('type') == 'result')
                raw = {'events': events}
            else:
                raw = final = json.loads(stdout)
            if final.get('is_error'):
                raise cli_failure(provider, str(final.get('result', 'CLI error')))
            answer = final.get('structured_output') or json.loads(final['result'])
            usage = normalize('anthropic', final.get('usage'))
            request_id = final.get('session_id')
        else:
            events = [json.loads(line) for line in stdout.splitlines() if line.strip()]
            raw = {'events': events}
            if any(event.get('type') in {'turn.failed', 'error'} for event in events):
                raise cli_failure(provider, json.dumps([event for event in events if event.get('type') in {'turn.failed', 'error'}]))
            if not own_tools and any(event.get('item', {}).get('type') in {'command_execution', 'mcp_tool_call', 'web_search', 'file_change'} for event in events):
                raise ProviderFailure('Codex attempted to use a tool outside Arena', uncertain=True)
            answer = json.loads(next(event['item']['text'] for event in reversed(events)
                                     if event.get('type') == 'item.completed' and event['item'].get('type') == 'agent_message'))
            receipt = next(event.get('usage', {}) for event in reversed(events) if event.get('type') == 'turn.completed')
            usage = normalize('openai-responses', {**receipt, 'input_tokens_details': {'cached_tokens': receipt.get('cached_input_tokens'), 'cache_write_tokens': receipt.get('cache_write_input_tokens')}, 'output_tokens_details': {'reasoning_tokens': receipt.get('reasoning_output_tokens')}})
            request_id = next((event.get('thread_id') for event in events if event.get('type') == 'thread.started'), None)
        calls = [{'id': f'cli-{len(history)}-{index}', 'name': call['name'], 'arguments': json.loads(call['arguments_json'])}
                 for index, call in enumerate(answer['tool_calls'])]
        if not isinstance(answer['text'], str) or any(not isinstance(call['arguments'], dict) for call in calls):
            raise ValueError('Invalid structured result')
    except (ValueError, KeyError, TypeError, StopIteration) as exc:
        raise ProviderFailure(f'{provider}: unreadable structured response', uncertain=True) from exc
    return {'role': 'assistant', 'provider': provider, 'simulated': False,
            'native': {'role': 'assistant', 'content': answer['text']}, 'tool_calls': calls,
            'stop_reason': 'tool_calls' if calls else 'end', 'usage': usage, 'raw': raw,
            'request_id': request_id, 'sent_parameters': request, 'request_sha256': digest(request),
            'model_version': None, 'retries': [], 'api_protocol': 'subscription-cli',
            'cost_usd': '0', 'cost_status': 'subscription_marginal_cost_assumed',
            'adapter_notes': ['Subscription quotas apply; additional usage charges are controlled by account settings. Output cap is advisory.',
                              *(['CLI tools allowed: internal tool use is kept in the raw CLI events and is not counted as Arena tool calls.']
                                if own_tools else [])]}
