"""Read-only access to earlier frozen fights in a feedback trajectory."""
import json
from .core import ArenaError, digest, read_json

FEEDBACK_NAMES = {'list_past_fights', 'read_past_fight'}
METRICS = ('operations', 'errors', 'operation_limit_hits', 'stack_overflows', 'turns',
           'damage_dealt', 'damage_taken', 'healing_given', 'healing_received', 'ai_turns')
# Characteristics visible to everyone in a standard game, for both teams.
PUBLIC_STATS = ('level', 'life', 'strength', 'wisdom', 'agility', 'resistance', 'science', 'magic',
                'frequency', 'cores', 'ram', 'tp', 'mp')
ACTION_GUIDE = {0: 'Fight started', 4: 'Fight ended', 5: 'Death: entity, killer',
    6: 'New turn: turn number', 7: 'Entity turn started: entity', 8: 'Entity turn ended: entity',
    9: 'Summon: caster, summoned entity, target cell, result',
    10: 'Movement: entity, destination cell, path', 12: 'Chip use: chip template, target cell, result',
    13: 'Equip weapon: weapon template', 16: 'Weapon shot: target cell, result',
    100: 'AP removed: entity, amount', 101: 'Damage: target entity, HP lost, maximum HP lost',
    102: 'MP removed: entity, amount', 103: 'Healing: target entity, HP restored',
    107: 'Erosion: target entity, maximum HP lost', 110: 'Poison damage: target entity, HP lost'}


def allowed(state):
    return state.get('generation', 0) > 0 and state.get('condition') == 'feedback' and bool(state.get('parent'))


def access_for(out, state):
    if state.get("calibration"):
        from .calibration import CalibrationFights
        return CalibrationFights(out, state)
    if not allowed(state): return None
    from .submitted_versions import OwnSubmissions
    return PastFights(out, state['parent'], OwnSubmissions(out, state).versions())


def available_tools(state):
    from .tool_schemas import TOOLS
    if state.get("calibration"):
        names = state["calibration"]["tools"]
        descriptions = {
            'list_past_fights':'List your completed calibration training and previous-version fights from an earlier round in this replicate. Pass round or omit it for the previous round; available_rounds lists options. Every response identifies the round and source version. Paginate with offset/limit and next_offset. Validation and audit fights, future rounds, other replicates and other prompt candidates are inaccessible.',
            'read_past_fight':'Inspect a fight_id from list_past_fights: overview explains results and metrics; actions gives ordered events; turns gives per-entity metrics; logs gives your side only. Character pages use offset/limit and next_offset. Validation and audit records cannot be read.'}
        return [{**tool, 'description':descriptions.get(tool['name'],tool['description'])}
                for tool in TOOLS if tool['name'] in names]
    tools = [tool for tool in TOOLS if tool['name'] not in FEEDBACK_NAMES or allowed(state)]
    if len(state.get('parents', [])) == 2:
        descriptions = {
            'list_submissions': 'List both frozen crossover parents, their round and files.',
            'read_submitted_file': 'Read one frozen parent file. Set parent to 1 or 2 and use the round and path from list_submissions. Follow next_offset.',
            'list_past_fights': 'List tournament results for both crossover parents, from each parent’s own perspective.',
            'read_past_fight': 'Read the selected parent fight returned by list_past_fights. Only that parent’s own logs are accessible.',
        }
        tools = [{**tool, 'description': descriptions.get(tool['name'], tool['description'])} for tool in tools]
    elif state.get('replaces'):
        descriptions = {
            'list_submissions': 'List the frozen selected parent, its round and files.',
            'read_submitted_file': 'Read one frozen parent file. Set parent to 1 and use the round and path from list_submissions. Follow next_offset.',
            'list_past_fights': 'List tournament results for the selected parent, from its own perspective.',
            'read_past_fight': 'Read a parent fight returned by list_past_fights. Only that parent’s own logs are accessible.',
        }
        tools = [{**tool, 'description': descriptions.get(tool['name'], tool['description'])} for tool in tools]
    return tools


def opponent_alias(session):
    """Name shown to a model for an opponent; it hides who wrote it and changes every round."""
    return 'opponent-' + digest(session)[:8]


class PastFights:
    def __init__(self, out, parent, versions=None):
        import re
        previous = re.search(r'-g(\d+)-(?:control|feedback)$', parent)
        self.root, self.parent = out / (f'g{previous[1]}-tournament' if previous else 'tournament'), parent
        self.round = max(row['round'] for row in versions) if versions else int(previous[1])+1 if previous else 1
        self.out = out
        self.versions = versions or [{'round':self.round, 'session':parent}]
        self.available_rounds = sorted({row['round'] for row in self.versions})

    def records(self, number=None, identifier=None, identifiers=None):
        result = {}
        for version in self.versions:
            round_number, parent = version['round'], version['session']
            if number is not None and round_number!=number:continue
            root = self.out / (f'g{round_number-1}-tournament' if round_number > 1 else 'tournament')
            calendar=root/'experiment.json'
            if calendar.is_file():
                # Filter compact fixture metadata before opening result files.
                # Old archives without a calendar retain their bounded-scope fallback.
                from .preparation import local_path
                paths=[local_path(root/'records',match['id']+'.json')
                       for match in read_json(calendar)['schedule']
                       if not match.get('mirror') and parent in match['sides']]
            else:paths=(root/'records').glob('*.json')
            for path in sorted(paths):
                key='fight-' + digest({'parent': parent, 'record': path.name})[:20]
                if identifier is not None and key!=identifier:continue
                if identifiers is not None and key not in identifiers:continue
                from .fight_store import exists as artifact_exists, read_json as read_artifact
                if not artifact_exists(path):continue
                record = read_artifact(path)
                match = record['match']
                if match.get('mirror') or parent not in match['sides']:
                    continue
                record = {**record, 'match':{**match, 'round':round_number}, '_root':root,
                          'own_session':parent, 'own_submission':version.get('submission'), 'source_parent':version.get('parent')}
                result[key] = record
        return result

    def listing(self, number, offset, limit):
        versions=[version for version in getattr(self,'versions',[]) if version['round']==number]
        calendars=[]
        for version in versions:
            root=self.out/(f'g{number-1}-tournament' if number>1 else 'tournament')
            path=root/'experiment.json'
            if not path.is_file():break
            calendars.append((version,root,read_json(path)['schedule']))
        else:
            if versions:
                identifiers=[]
                from .preparation import local_path
                for version,root,schedule in calendars:
                    parent=version['session']
                    paths=sorted(local_path(root/'records',match['id']+'.json') for match in schedule
                                 if not match.get('mirror') and parent in match['sides'])
                    from .fight_store import exists as artifact_exists
                    identifiers.extend('fight-'+digest({'parent':parent,'record':path.name})[:20] for path in paths if artifact_exists(path))
                selected=identifiers[offset:offset+limit]
                records=self.records(number=number,identifiers=set(selected)) if selected else {}
                return [self.overview(key,records[key]) for key in selected if key in records],len(identifiers)
        records=self.records(number=number)
        rows=[self.overview(key,row) for key,row in records.items()]
        return rows[offset:offset+limit],len(rows)

    def overview(self, identifier, record):
        match, result = record['match'], record['result']
        side = match['sides'].index(record.get('own_session', self.parent))
        source = record.get('own_submission')
        source_view = {'round':match.get('round',self.round), 'entrypoint':source['entrypoint'], 'files':sorted(source['files']),
                       'read':{'tool':'read_submitted_file','arguments':{'round':match.get('round',self.round),'path':source['entrypoint']}}} if source else None
        if source_view and record.get('source_parent'):
            source_view['parent'] = record['source_parent']
            source_view['read']['arguments']['parent'] = record['source_parent']
        return {'own_submission':source_view, 'fight_id': identifier, 'round':match.get('round',self.round), 'opponent': opponent_alias(match['sides'][1-side]),
                'own_side': side, 'status': result['status'],
                'result': ('unscored' if result['status'] != 'completed' else 'draw' if result['winner_side'] == -1
                           else 'win' if result['winner_side'] == side else 'loss'),
                'turns': result.get('turns'),
                'own_metrics': {k: v for k, v in result.get('team_metrics', {}).get(str(side), {}).items() if k in METRICS}}

    def summary(self):
        matches = [self.overview(key, row) for key, row in self.records().items()]
        counts = {key: sum(row['result'] == key for row in matches) for key in ('win', 'draw', 'loss', 'unscored')}
        return {'matches': len(matches), 'wins': counts['win'], 'draws': counts['draw'],
                'losses': counts['loss'], 'failures': counts['unscored']}

    def call(self, name, arguments):
        fields = {'round', 'offset', 'limit'} if name == 'list_past_fights' else {'fight_id', 'section', 'offset', 'limit'}
        if set(arguments) - fields:
            raise ArenaError('Unknown feedback tool arguments')
        offset, limit = arguments.get('offset', 0), arguments.get('limit', 20 if name == 'list_past_fights' else 4000)
        if name == 'list_past_fights':
            if type(offset) is not int or offset < 0 or type(limit) is not int or not 1 <= limit <= 100:
                raise ArenaError('Invalid feedback page: offset must be a non-negative integer and limit an integer from 1 to 100')
        else:
            from .model_content import character_page
            offset, limit = character_page(arguments, 4000)
        if name == 'list_past_fights':
            number = arguments.get('round', self.round)
            if type(number) is not int or (number not in self.available_rounds and (self.available_rounds or 'round' in arguments)):
                raise ArenaError('round must identify an earlier round in this track; available rounds: '+', '.join(map(str,self.available_rounds)))
            matches,total=self.listing(number,offset,limit)
            end = min(total, offset+limit)
            return {'round':number, 'available_rounds':self.available_rounds, 'scope': 'Your own selected-round tournament fights in this track; mirrors excluded. Results are from your perspective.',
                    'total': total, 'matches': matches,
                    'next_offset': end if end < total else None}
        identifier=arguments.get('fight_id')
        import re
        if not isinstance(identifier,str) or not re.fullmatch(r'fight-[0-9a-f]{20}',identifier):
            raise ArenaError('Fight is not available to this feedback branch')
        record = self.records(identifier=identifier).get(identifier)
        if record is None:
            raise ArenaError('Fight is not available to this feedback branch')
        section = arguments.get('section', 'overview')
        if section not in {'overview', 'actions', 'turns', 'logs', 'teams'}:
            raise ArenaError('Unknown fight section')
        view = self.overview(arguments['fight_id'], record)
        if section == 'overview':
            content = {**view, 'guide': 'own_side is 0 or 1; runtime entity IDs are listed in actions. HP=health, AP=action points, MP=movement points. operations counts LeekScript work, errors counts script errors. Top-level turns is fight length; own_metrics.turns sums executed entity turns. operation_limit_hits counts script turns that hit their operation cap. Missing metrics are unknown.',
                       'sections': {'teams': 'Both teams as configured for this fight: every leek with its level, characteristics, weapons, chips and components, as visible to all players.',
                                    'actions': 'Ordered combat events with an action argument guide and initial entities.',
                                    'turns': 'Your per-turn and per-leek numeric metrics.',
                                    'logs': 'Only your side debug/error logs; never opposing scripts or logs.'}}
        elif section == 'teams':
            content = fight_teams(record.get('_root', self.root), record['directory'], view['own_side'])
        else:
            from .preparation import local_path
            replay_path = local_path(record.get('_root', self.root), record['directory']) / 'outcome.json'
            from .fight_store import exists as artifact_exists, read_json as read_artifact
            if not artifact_exists(replay_path):
                raise ArenaError('No replay was recorded for this fight; read overview for its status')
            outcome = read_artifact(replay_path)
            if not isinstance(outcome, dict):
                raise ArenaError('No replay was recorded for this fight; read overview for its status')
            side = view['own_side']
            if section == 'logs':
                content = {'own_side': side, 'logs': outcome.get('logs', {}).get(str(side+1), {}),
                           'guide': 'Only your farmer debug/error output. Object keys are public action indices in the fight, not entity IDs or turn numbers. Values are arrays of log entries. Each entry starts [entity_id, log_type]. Types 1/2/3 are debug/warning/error messages: [entity_id, log_type, message, optional_color, optional_file, optional_line]. Types 6/7/8 are system info/warning/error: [entity_id, log_type, trace, error_code, optional_parameters]. Other types are visual/debug controls. Opponent debug output is excluded.'}
            elif section == 'turns':
                content = {'own_side': side, 'metrics': [{k:v for k,v in row.items() if k in (*METRICS, 'turn', 'entity', 'side')}
                           for row in sorted(outcome.get('turn_metrics', []), key=lambda row: (row.get('turn', 0), row.get('entity', 0))) if row.get('side') == side],
                           'guide': 'Each record describes one entity on one turn. damage_taken/dealt and healing are HP; operations is computation, not LLM tokens.'}
            else:
                fight = outcome.get('fight', {})
                events, turn, actor = [], 1, None
                def numeric(value):
                    return type(value) in (int, float, bool) or value is None or isinstance(value, list) and all(numeric(v) for v in value)
                for action in fight.get('actions', []):
                    if not isinstance(action, list) or not action or not all(numeric(v) for v in action) or action[0] in {203, 205}:
                        continue
                    if action[0] == 6 and len(action)>1: turn = action[1]
                    if action[0] == 7 and len(action)>1: actor = action[1]
                    events.append({'turn': turn, 'actor': actor, 'action': ACTION_GUIDE.get(action[0], 'Other public engine action'), 'code': action[0], 'arguments': action[1:]})
                content = {'own_side': side, 'guide': 'Events are chronological. actor is the active entity; team is 1 for side 0, 2 for side 1. Chip/weapon IDs here are replay templates, not runtime item IDs. String debug/chat payloads are excluded.',
                           'entities': [{k:v for k,v in leek.items() if k in {'id','team','cellPos','summon',*PUBLIC_STATS}} for leek in fight.get('leeks', [])], 'events': events}
        from .model_content import compact, page
        return {**page(compact(content),arguments,name,{'fight_id':arguments['fight_id'],'section':section},default=4000),
                'round':view['round'], 'own_submission':view['own_submission']}


def fight_teams(root, directory, own_side):
    """Both rosters of a past fight: public characteristics and equipment, never scripts or entrypoints."""
    from .core import ROOT
    from .equipment import catalog
    from .fight_store import exists, read_json as read_artifact
    from .preparation import local_path
    work = local_path(root, directory)
    if not exists(work / 'scenario.json'):
        raise ArenaError('No team record was kept for this fight; read actions for its initial entities')
    scenario = read_artifact(work / 'scenario.json')
    runtime = {}
    if exists(work / 'outcome.json'):
        outcome = read_artifact(work / 'outcome.json')
        runtime = {leek.get('name'): leek.get('id') for leek in (outcome.get('fight') or {}).get('leeks', []) if not leek.get('summon')}
    data = ROOT / 'docs/leekscript-v1'
    names = {kind: catalog(data, kind, include_special=True) for kind in ('weapons', 'chips')}
    def items(kind, values):
        return [{'id': value, 'name': names[kind].get(str(value), {}).get('name')} for value in values or []]
    teams = []
    for side, members in enumerate(scenario.get('entities') or []):
        teams.append({'side': side, 'yours': side == own_side, 'members': [{
            'entity_id': runtime.get(member.get('name')), 'name': member.get('name'),
            'characteristics': {key: member[key] for key in PUBLIC_STATS if key in member},
            'weapons': items('weapons', member.get('weapons')), 'chips': items('chips', member.get('chips')),
            'components': member.get('components') or []} for member in members]})
    return {'own_side': own_side, 'teams': teams,
            'guide': 'Each team lists its leeks as configured for this fight. Weapon IDs are runtime item IDs and chip IDs are catalog IDs, the same IDs configure_team accepts. entity_id matches the actions section. Components list template IDs with their alteration stats. Scripts and entrypoints are never shown.'}
