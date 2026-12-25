"""Portable, immutable source participants. No inference calls are needed."""
import hashlib
from pathlib import PurePosixPath
from .core import ArenaError, digest, submission
from .preparation import local_path


def validate(model, scenario=None):
    if set(model) != {'id','provider','profile','strategy'} or model.get('profile') != 'saved-strategy':
        raise ArenaError('Invalid saved strategy participant')
    value=model['strategy']
    if not isinstance(value,dict) or set(value) != {'files','submission','scenario_sha256','origin'}:
        raise ArenaError('Invalid frozen strategy data')
    files=value['files']
    if not isinstance(files,dict) or not 1 <= len(files) <= 129:
        raise ArenaError('Invalid frozen source files')
    for name, content in files.items():
        path=PurePosixPath(name)
        if (not isinstance(content,str) or path.is_absolute() or '..' in path.parts or '\\' in name or ':' in name
                or str(path)!=name or not (name.endswith('.leek') or name=='team.json')):
            raise ArenaError('Invalid frozen source path or content')
    if sum(name.endswith('.leek') for name in files) > 128:
        raise ArenaError('Frozen strategy exceeds file quota')
    if sum(len(text.encode('utf-8')) for text in files.values()) > 2_000_000:
        raise ArenaError('Frozen strategy exceeds source quota')
    hashes={name:hashlib.sha256(text.encode('utf-8')).hexdigest() for name,text in files.items()}
    info=value['submission']
    if not isinstance(info,dict) or info.get('files')!=hashes or info.get('sha256')!=digest(hashes) or info.get('entrypoint') not in files or not info['entrypoint'].endswith('.leek'):
        raise ArenaError('Frozen strategy fingerprint mismatch')
    if scenario is not None and value['scenario_sha256']!=digest(scenario):
        raise ArenaError('Saved strategy '+model['id']+' requires its original scenario. Clone its source competition before selecting it.')
    return value


def write(value, directory):
    """Write a frozen strategy as source files and check its fingerprint."""
    for name,content in value['files'].items():
        path=local_path(directory,name)
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(content,encoding='utf-8',newline='')
    if submission(directory,value['submission']['entrypoint']) != value['submission']:
        raise ArenaError('Restored strategy differs from frozen submission')


def validate_initial(model, replicates, scenario):
    """Existing strategies that replace a generating model's Round 1 conversations."""
    values=model['initial_strategies']
    if not isinstance(values,list) or len(values)!=replicates:
        raise ArenaError(f"{model['id']}: initial_strategies needs one frozen strategy per repetition")
    for value in values:
        validate({'id':model['id'],'provider':'mock','profile':'saved-strategy','strategy':value},scenario)


def starting(model, state):
    """The frozen strategy this conversation submits as is, or None if the model must write it."""
    if model.get('profile')=='saved-strategy' and model.get('provider')=='mock':return model
    if model.get('initial_strategies') and state.get('generation',0)==0:
        return {'id':model['id'],'provider':'mock','profile':'saved-strategy',
                'strategy':model['initial_strategies'][state['replicate']]}
    return None


def restore(model, tools, state, sid, journal, original_scenario=None, *, permanent=True):
    # The strategy is bound to the competition's frozen scenario; audited
    # per-round rule changes (tools.scenario) do not unbind it.
    value=validate(model,tools.scenario if original_scenario is None else original_scenario)
    from .experiment import workspace_files
    existing=workspace_files(tools.workspace)
    if any(value['submission']['files'].get(name)!=sha for name,sha in existing.items()):
        raise ArenaError('Saved strategy workspace was changed')
    write(value,tools.workspace)
    state['workspace_files']=workspace_files(tools.workspace)
    result=tools.call('submit',{'entrypoint':value['submission']['entrypoint']},'call-0-tool-0')
    if 'submission' not in result:
        raise ArenaError('Could not restore saved strategy')
    state['submission']=result['submission'];state['status']='submitted'
    state['saved_strategy_origin']=value['origin']
    state['history'].append({'role':'user','content':'A frozen strategy was restored and submitted without a model call. Its code and team remain unchanged in every round.' if permanent else
                             'An existing strategy was submitted as Round 1 without a model call. Later rounds improve it.','origin':value['origin']})
    journal.save(sid,state,'saved_strategy_restored',result)
