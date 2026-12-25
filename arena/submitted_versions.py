"""Read-only access to this trajectory's own frozen earlier source versions."""
import json
import sqlite3
from contextlib import closing
from .core import ArenaError, file_hash
from .preparation import local_path
from .model_content import page

NAMES = {'list_submissions', 'read_submitted_file'}


class OwnSubmissions:
    def __init__(self, out, state):
        self.out, self.state = out, state

    def versions(self):
        if self.state.get('replaces'):
            # Read the authoritative checkpoint without opening a writer.
            result = []
            with closing(sqlite3.connect((self.out/'journal.sqlite').as_uri()+'?mode=ro', uri=True)) as db:
                for index, sid in enumerate(self.state['parents'], 1):
                    row = db.execute("SELECT state FROM sessions WHERE id=?", (sid,)).fetchone()
                    parent = json.loads(row[0]) if row else {}
                    if (parent.get('generation') != self.state['generation'] - 1 or not parent.get('submission')
                            or parent['submission']['sha256'] != self.state['parent_submissions'][index-1]):
                        raise ArenaError('Crossover parent has no frozen submission in the preceding round')
                    result.append({'round':parent['generation']+1,'session':sid,
                                   'parent':index,'submission':parent['submission']})
            return result
        database = self.out/'journal.sqlite'
        if not database.exists(): return []
        seeds = list(self.state.get('calibration',{}).get('previous_sessions',[]))
        if self.state.get('parent'):
            seeds.append(self.state['parent'])
        result, seen = [], set()
        from .sqlite_metrics import connect
        with closing(connect(database.as_uri()+'?mode=ro',uri=True)) as db:
            tables={row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('session_metadata','objects')")}
            while seeds:
                sid = seeds.pop()
                if sid in seen: continue
                seen.add(sid)
                indexed=db.execute("SELECT m.metadata FROM session_metadata m JOIN objects o ON o.id=m.id AND o.kind='Session' AND o.sha256=m.checkpoint_sha256 WHERE m.id=?",(sid,)).fetchone() if tables=={'session_metadata','objects'} else None
                if indexed:
                    value=json.loads(indexed[0])
                    row=tuple(value.get(key) for key in ('model','replicate','generation','parent','submission'))
                else:
                    row = db.execute("SELECT json_extract(state,'$.model'),json_extract(state,'$.replicate'),json_extract(state,'$.generation'),json_extract(state,'$.parent'),json_extract(state,'$.submission') FROM sessions WHERE id=?",(sid,)).fetchone()
                if not row: continue
                model, replicate, generation, parent, info = row
                if model != self.state['model'] or replicate != self.state['replicate'] or generation >= self.state['generation']:
                    raise ArenaError('Source version is outside this trajectory')
                if parent: seeds.append(parent)
                if info: result.append({'round':generation+1,'session':sid,'submission':json.loads(info) if isinstance(info,str) else info})
        return sorted(result,key=lambda r:r['round'])

    def call(self, name, arguments):
        if name == 'list_submissions':
            if set(arguments)-{'offset','limit'}: raise ArenaError('Unknown version-list arguments')
            offset, limit = arguments.get('offset',0), arguments.get('limit',20)
            if type(offset) is not int or offset<0 or type(limit) is not int or not 1<=limit<=100:
                raise ArenaError('Invalid version page')
            rows=self.versions(); selected=rows[offset:offset+limit]
            return {'scope':('Both selected crossover parents; no other sources.' if len(self.state.get('parents', [])) == 2
                             else 'The selected parent; no other sources.' if self.state.get('replaces')
                             else 'Your own submitted code from earlier rounds of this track; no fight results.'),
                    'submissions':[{'round':r['round'], **({'parent':r['parent']} if 'parent' in r else {}),'entrypoint':r['submission']['entrypoint'],'files':sorted(r['submission']['files'])} for r in selected],
                    'next_offset':offset+limit if offset+limit<len(rows) else None}
        if set(arguments)-{'round','parent','path','offset','limit'}: raise ArenaError('Unknown source-version arguments')
        number=arguments.get('round')
        if type(number) is not int or number<1: raise ArenaError('round must be a positive strategy-round number')
        parent = arguments.get('parent')
        if parent is not None and (type(parent) is not int or parent not in (1,2)):
            raise ArenaError('parent must be 1 or 2')
        if self.state.get('replaces') and len(self.state['parents']) == 1 and parent == 2:
            raise ArenaError('This strategy has a single parent; use parent=1')
        row=next((r for r in self.versions() if r['round']==number and r.get('parent')==parent),None)
        if not row: raise ArenaError('That round is not an earlier submission of this track')
        path=arguments.get('path'); expected=row['submission']['files'].get(path)
        if not expected: raise ArenaError('File not present in that submission')
        source=local_path(self.out/'sessions'/row['session']/'submission',path)
        if file_hash(source)!=expected: raise ArenaError('Archived source version changed')
        return {**page(source.read_text(encoding='utf-8'),arguments,name,{'round':number,'path':path}), 'round':number, 'path':path}
