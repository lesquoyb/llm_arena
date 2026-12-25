"""Paired G1 branches and shared reference evaluation; opponents stay private."""
from __future__ import annotations
import copy
import time
from pathlib import Path
from .core import ROOT, ArenaError, copy_submission, digest, make_scenario, read_json, submission, write_json
from .preparation import Preparation


def feedback_for(sid, tournament):
    from .feedback import PastFights
    return PastFights(tournament.parent, sid).summary()


def references(engine, config, out, journal, entrants, label, panel, *, incremental=False, pairs=None):
    """Both positions, identical reference opponents and final seeds for each branch."""
    root = out / "evaluations" / label
    root.mkdir(parents=True, exist_ok=True)
    from .scenario_rules import generation_of, scenario_for
    # g0-panel keeps the original rules; later evaluations use their round's rules.
    scenario_config=scenario_for(config,generation_of(label))
    from .fight_store import FightStore
    store=FightStore.at(root,create=True)
    stage=root.relative_to(out).as_posix()
    def inner(artifact_dir):
        # Records keep run-relative artifact paths; the store is stage-relative.
        if not artifact_dir.startswith(stage+'/'):raise ArenaError('Invalid stored fight path')
        return artifact_dir[len(stage)+1:]
    # A completed evaluation is sealed: the same entrants, panel, seeds and
    # rules over an unchanged set of records reuse results.json instead of
    # re-checking every fight on each resume.
    from .core import file_hash
    from .run_memory import shared
    seal_path=root/'seal.json'
    from .fight_store import stage_fingerprint
    listing=lambda:stage_fingerprint(root)
    fingerprint=lambda s:s['submission'].get('sha256') or digest(s['submission'])
    seal_signature=digest({'version':1,'entrants':sorted((s['id'],fingerprint(s)) for s in entrants),
                           'panel':sorted((s['id'],fingerprint(s)) for s in panel),
                           'seeds':config['final_seeds'],'scenario':scenario_config,'incremental':incremental,
                           **({'pairs':[(a['id'], b['id']) for a,b in pairs]} if pairs is not None else {})})
    if seal_path.is_file() and (root/'results.json').is_file():
        seal=read_json(seal_path)
        if (seal.get('signature')==seal_signature and seal.get('records')==listing()
                and seal.get('results_sha256')==file_hash(root/'results.json')):
            sealed=read_json(root/'results.json')
            shared(out,'reference_results')[label]=dict(sealed)
            from .fight_store import release
            release(root)
            return sealed
    expected_keys=set()
    models={model['id']:model for model in config.get('models',[])}
    def fixed(source):
        if source.get('fixed_reference'):return True
        if source.get('model') in models:return models[source['model']].get('provider')=='mock'
        return source['id'] in {'fixed-rush','fixed-single-shot','fixed-passive'}
    from .run_memory import shared
    verified=shared(out,'verified_reference_records')
    from .scenario_cache import ScenarioCache
    scenarios=ScenarioCache(scenario_config)
    from .core import verify_source_files
    from .core import file_hash
    from .verification_cache import VerificationCache
    hashes=getattr(journal,'verification',None)
    if not isinstance(hashes,VerificationCache):hashes=None
    hasher=hashes.hash if hashes else file_hash
    accepted_engines={};validated_infos=set()
    def accepts_engine(key,provenance):
        from .recovery import engine_compatible
        if key not in accepted_engines:
            accepted_engines[key]=provenance==engine.identity or (getattr(engine,'allow_updated_runner',False) and engine_compatible(provenance,engine.identity))
        return accepted_engines[key]
    scenario_binding=digest(scenario_config)
    def validate_record(record,sources,seed):
        work=out/record['artifact_dir'];infos=[source['submission'] for source in sources]
        name=inner(record['artifact_dir'])
        if store.exists(name+'/result.json'):
            from .fight_store import verify_stored_fight
            scenario,scenario_hash=scenarios.get(infos,seed)
            verify_stored_fight(store,name,record['result'],infos,scenario,scenario_hash,
                                lambda provenance:accepts_engine(digest(provenance),provenance))
            return
        binding=digest({'validation_version':2,'record':{key:record[key] for key in ('session','opponent','seed','side','result','artifact_dir')},
                        'sources':[(info['entrypoint'],info['sha256']) for info in infos],'scenario_config':scenario_binding})
        if hashes and hashes.checked_receipt(work,binding,engine_accepts=accepts_engine):return
        for index,info in enumerate(infos,1):
            identity=digest(info)
            if identity not in validated_infos:
                if submission(work/'strategies'/str(index),info['entrypoint'])!=info:raise ArenaError('Reference source changed')
                validated_infos.add(identity)
        scenario,scenario_hash=scenarios.get(infos,seed)
        directories={}
        def track(directory):
            from .verification_cache import fingerprint
            directories[directory]=fingerprint(directory,directory=True)
        if hasher(work/'outcome.json')!=record['result']['outcome_sha256']:raise ArenaError('Reference outcome changed')
        for name in ('result.json','scenario.json','provenance.json'):hasher(work/name)
        if read_json(work/'result.json')!=record['result']:raise ArenaError('Reference result changed')
        provenance=read_json(work/'provenance.json')
        from .recovery import engine_compatible
        accepted=provenance['engine']==engine.identity or (getattr(engine,'allow_updated_runner',False) and engine_compatible(provenance['engine'],engine.identity))
        if not accepted or provenance['submissions']!=infos or provenance.get('scenario_sha256')!=scenario_hash or read_json(work/'scenario.json')!=scenario:raise ArenaError('Reference provenance changed')
        for index,source in enumerate(sources,1):verify_source_files(work/'strategies'/str(index),source['submission'],hasher,track)
        if hashes:
            files=[work/name for name in ('outcome.json','result.json','scenario.json','provenance.json')]
            files.extend(work/'strategies'/str(index)/name for index,source in enumerate(sources,1) for name in source['submission']['files'])
            hashes.remember_receipt(work,binding,files,directories,engine=provenance['engine'])
    # results.json mirrors every record of this evaluation (tens of MB on long
    # runs). Keep it in process memory and rewrite it only when it changes.
    mirrors=shared(out,'reference_results')
    if incremental:
        saved=mirrors.get(label)
        results=dict(saved) if saved is not None else read_json(root / 'results.json') if (root / 'results.json').exists() else {}
    else:results={}
    def stamp(path):
        try:value=path.stat()
        except FileNotFoundError:return None
        return value.st_mtime_ns,value.st_size
    pair_count = len(entrants)*len(panel) if pairs is None else len(pairs)
    progress={'label':label,'total':pair_count*len(config['final_seeds'])*2,
              'checked':0,'reused':0,'completed':0,'failed':0}
    def jobs():
        from itertools import product
        for entrant, opponent in product(entrants, panel) if pairs is None else pairs:
            for seed in config["final_seeds"]:
                for side in (0, 1):
                    from .activity import poll_provider_failures
                    poll_provider_failures()
                    sources = [entrant, opponent] if side == 0 else [opponent, entrant]
                    reference_only=all(fixed(source) for source in sources)
                    key = digest({"entrant": entrant["id"], "opponent": opponent["id"], "seed": seed, "side": side})[:24]
                    expected_keys.add(key)
                    progress['checked']+=1
                    record={}
                    cached = root / "records" / (key + ".json")
                    stored_name='records/'+key+'.json'
                    stored_sha=store.sha256(stored_name)
                    memo=verified.get(str(cached))
                    if isinstance(memo,tuple) and memo[1]==(stored_sha or stamp(cached)):
                        # Verified earlier in this process and unchanged on disk.
                        results[key]=memo[2]
                        progress['reused']+=1
                        continue
                    if stored_sha or cached.exists():
                        record = store.get_json(stored_name) if stored_sha else hashes.read_record(cached) if hashes else read_json(cached)
                        work = out / record["artifact_dir"]
                        if (record['session'],record['opponent'],record['seed'],record['side'])!=(entrant['id'],opponent['id'],seed,side):raise ArenaError('Reference match metadata changed')
                        if record["result"]["status"] == "completed" and (memo[0] if isinstance(memo,tuple) else memo)==digest(record):
                            results[key]=record
                            progress['reused']+=1
                            continue
                        if record["result"]["status"] == "completed":
                            validate_record(record,sources,seed)
                            if hashes and not stored_sha:hashes.remember_record(cached,record)
                            if reference_only and not stored_sha:
                                from .reference_cache import seed as seed_reference
                                seed_reference(engine,[source['submission'] for source in sources],scenario_config,seed,work)
                        else:
                            cached = None
                    if cached and (stored_sha or cached.exists()):
                        verified[str(cached)]=(digest(record),stored_sha or stamp(cached),record)
                        results[key]=record
                        progress['reused']+=1
                        continue
                    from .fight_store import attempt_path
                    work=attempt_path(store,root,root/'matches'/key)
                    yield {'entrant':entrant,'opponent':opponent,'sources':sources,'reference_only':reference_only,
                           'key':key,'work':work,'side':side,'seed':seed,
                           '_retry':record.get('retry_attempt',0)+1 if cached is None and record.get('retry_pending') else 0,'participants':[source['id'] for source in sources]}
    def execute(job):
        from .reference_cache import fight as cached_reference_fight
        from .fight_phases import callback
        import time
        def update(name):job.update(phase=name,phase_started_at=time.time())
        token=callback.set(update)
        try:
            fight=cached_reference_fight if job['reference_only'] else lambda engine,*args:engine.fight(*args)
            from .fight_store import scratch
            with scratch() as folder:
                result=fight(engine,[Path(source['path']) for source in job['sources']],
                             [source['submission'] for source in job['sources']],scenario_config,job['seed'],folder)
                update('archiving_result')
                store.ingest(job['work'].relative_to(root).as_posix(),folder)
            if result['status']=='completed':
                update('verifying_result')
                validate_record({'session':job['entrant']['id'],'opponent':job['opponent']['id'],'seed':job['seed'],'side':job['side'],'result':result,'artifact_dir':job['work'].relative_to(out).as_posix()},job['sources'],job['seed'])
            return result
        finally:callback.reset(token)
    def save(job,result):
        record={'session':job['entrant']['id'],'opponent':job['opponent']['id'],'seed':job['seed'],
                'side':job['side'],'result':result,'artifact_dir':job['work'].relative_to(out).as_posix(),
                'retry_attempt':job.get('_retry',0),'retry_pending':result.get('status') in {'timeout','engine_error'} and job.get('_retry',0)<2}
        record_path=root/'records'/(job['key']+'.json')
        store.put_json('records/'+job['key']+'.json',record)
        if result['status']=='completed':
            verified[str(record_path)]=(digest(record),store.sha256('records/'+job['key']+'.json'),record)
        # The record is stored with its content hash. Journaling a copy of
        # every fight as a separate artifact file doubled the evidence on disk.
        previous=results.get(job['key'])
        if previous and job.get('_published_in_batch'):
            progress['completed' if previous['result']['status']=='completed' else 'failed']-=1
        job['_published_in_batch']=True
        progress['completed' if result['status']=='completed' else 'failed']+=1
        results[job['key']]=record
    def retry_job(job):
        from .fight_store import attempt_path
        base=job.get('_attempt_base',job['work'])
        return {**job,'work':attempt_path(store,root,base),'_attempt_base':base,'phase':'preparing'}
    from .fight_pool import run as run_fights
    run_fights(jobs(),execute,save,limit=config.get('_parallel_fights',config.get('parallel_fights',1)),out=out,
               kind='previous_round_fight' if label.endswith('-previous') else 'reference_fight',
               generation=max((entrant.get('generation',0) for entrant in entrants),default=0),retry=retry_job,batch_progress=progress)
    if mirrors.get(label)!=results or not (root / "results.json").exists():
        write_json(root / "results.json", results)
    mirrors[label]=dict(results)
    if expected_keys and all((results.get(key) or {}).get('result',{}).get('status')=='completed' for key in expected_keys):
        write_json(seal_path,{'signature':seal_signature,'records':listing(),'results_sha256':file_hash(root/'results.json'),
                              'fights':len(expected_keys)})
    from .fight_store import release
    release(root)
    if hashes:
        hashes.flush()
        if not incremental:hashes.release(root,records=False)
    return results


def run_generation(config, out, journal, engine, initial, interrupt=None, retry_session=None, allow_extend=False, generation=1, roots=None):
    from .experiment import run_session, PROMPT, initial_state
    from .analysis import analyze_evolution
    from .roster import active
    from .preparation_reuse import restore_generation
    restore_generation(config, out, journal, generation)
    models = {m["id"]: m for m in config["models"]}
    initial_states = {s["id"]: journal.state(s["id"]) for s in initial}
    branches = []
    roots = roots if roots is not None else initial
    panel = [dict(s, path=s["path"]) for s in roots]
    for name in ("rush", "single-shot", "passive"):
        source = ROOT / "examples/strategies" / name
        target = out / "controls" / name
        info = submission(source)
        if not target.exists():
            copy_submission(source, target, info)
        elif submission(target) != info:
            raise ArenaError("Frozen control changed")
        panel.append({"id": "fixed-" + name, "path": target, "submission": info})
    from .greedy import evaluate as evaluate_ready, entrants as ready_entrants
    evaluated = set()
    panel.sort(key=lambda source:not source['id'].startswith('fixed-'))
    def evaluate_available(fight_journal):
        evaluate_ready(engine, config, out, fight_journal, generation)
        for entrant in ready_entrants(fight_journal, out, generation):
            if not active(config,entrant): continue
            if entrant['id'] not in evaluated:
                collected=references(engine, config, out, fight_journal, [entrant], f'g{generation}-panel', panel, incremental=True)
                expected=len(panel)*len(config['final_seeds'])*2
                if sum(record['session']==entrant['id'] and record['result']['status']=='completed' for record in collected.values())>=expected:
                    evaluated.add(entrant['id'])
    tasks=[];candidates=[]
    if config.get('evolutionary'):
        from .population import populate
        label = 'g0-panel' if generation == 1 else f'g{generation-1}-panel'
        records = references(engine, config, out, journal, initial, label, panel)
        expected = len(initial) * len(panel) * len(config['final_seeds']) * 2
        if len(records) != expected or any(row['result']['status'] != 'completed' for row in records.values()):
            result = analyze_evolution(config, out, journal.states(), roots, [],
                records if generation == 1 else read_json(out/'evaluations/g0-panel/results.json'),
                records, None)
            result.update(contemporaries=None, selection_pending=True, incomplete=True,
                          selections=[read_json(out/'selection'/f'g{index}.json') for index in range(1, generation)])
            return result
        tasks, candidates = populate(config, out, journal, initial, models, records, panel, generation, retry_session)
    for parent in [] if config.get('evolutionary') else initial:
        parent_state = initial_states[parent["id"]]
        if parent_state["status"] == "needs_reconciliation":
            continue
        for condition in config["improvement_conditions"]:
            if generation > 1 and condition != parent_state.get('condition'): continue
            root = parent_state.get('lineage_root', parent['id'])
            sid = root + f"-g{generation}-" + condition
            permitted = not retry_session or sid == retry_session or parent['id'] == retry_session or root == retry_session
            ancestor = parent['id']
            while retry_session and not permitted and ancestor:
                permitted = ancestor == retry_session
                ancestor = (journal.state(ancestor) or {}).get('parent')
            existing = journal.state(sid)
            if existing is None or existing.get('retry_parent_refresh'):
                if not permitted:
                    continue
                state = copy.deepcopy(parent_state)
                state.update(generation=generation, condition=condition, parent=parent["id"], lineage_root=root, participant_revision=config.get('_roster_revision',0),
                             parent_checkpoint_sha256=digest(parent_state), status="running",
                             calls=0, completed_calls=0, steps=0, test_matches=0, wall_seconds=0, pending=None, cursor=0,
                             discarded_attempt_cost_usd="0", attempt=0,
                             in_flight=False, money_reserved="0", reservation_unbounded=False, cost_spent="0", input_tokens=0, output_tokens=0, diagnostic_calls=0, diagnostic_cost_usd="0")
                from .scenario_rules import round_config
                # The briefing states the rules in force for this round.
                state['history'] = initial_state(sid, models[parent_state['model']], round_config(config, generation))['history']
                state['message_times'] = []
                state['history_policy'] = 'fresh-round'
                state.pop('request_history_start', None)
                state.pop('attempt_started_at',None)
                state.pop('context_recoveries', None)
                state["token_usage_known"] = False
                state["missing_usage_calls"] = 0
                state.pop("submission", None)
                state.pop("saved_strategy_origin", None)
                state.pop("reserved", None)
                state.pop("assessment_sha256", None)
                state.pop("validity", None)
                state.pop("failure", None)
                state.pop("budget_stop", None)
                state.pop("retry_parent_refresh", None)
                state.pop("retry_count", None)
                state.pop('manual_frozen', None)
                state.pop('automatic_retries_paused',None)
                state.pop("submission_reminders", None)
                prompt_path = ROOT / "prompts" / ("feedback.md" if condition == "feedback" else "control.md")
                message = state['history'][0]
                from .round_context import phase, source_context, progress_line
                from .submitted_versions import OwnSubmissions
                versions = OwnSubmissions(out, state).versions()
                message['previous_submission'] = source_context(versions[-1])
                message.update(generation=generation,condition=condition,
                    content=phase(generation+1, config.get('generations', 2)) + f" {generation} competition rounds have elapsed.\n"
                        + prompt_path.read_text(encoding='utf-8') + '\nPreparation rules:\n' + PROMPT)
                if config['scenario'].get('team_selection'):
                    message['content'] += '\n' + (ROOT / 'prompts/team-revision.md').read_text(encoding='utf-8')
                    if condition == 'feedback':
                        message['content'] += (ROOT / 'prompts/team-feedback.md').read_text(encoding='utf-8')
                if condition == "feedback":
                    counts = feedback_for(parent["id"], out / "tournament")
                    state["previous_round_feedback"] = counts
                    message["content"] += ("\nUse list_past_fights to choose a fight, then read_past_fight to inspect its overview, actions, "
                                           f"your per-turn metrics or your debug/error logs. The default is Round {generation}; pass round to list_past_fights for an earlier round of this track.\n")
                    message['content'] += 'Performance across your own earlier rounds in this track:\n' + '\n'.join(
                        progress_line(v['round'], feedback_for(v['session'], out / 'tournament')) for v in versions)
                    write_json(out / "feedback" / (sid + ".json"), counts)
                    from .goal import briefing, chaser
                    if config.get('goal') and parent_state['model'] == chaser(config)['id']:
                        message['content'] += briefing(config, out, generation)
                copy_submission(Path(parent["path"]), out / "sessions" / sid / "workspace", parent["submission"])
                from .experiment import workspace_files
                state['workspace_files'] = workspace_files(out / 'sessions' / sid / 'workspace')
                journal.save(sid, state, "branch_created", {"parent": parent["id"],
                                                          "checkpoint_sha256": state["parent_checkpoint_sha256"],
                                                          "condition": condition})
            if condition in config.get('_frozen_tracks',{}).get(parent_state['model'], []):
                state = journal.state(sid)
                if not state.get('submission'):
                    target = out/'sessions'/sid/'submission'
                    if target.exists():
                        if submission(target,parent['submission']['entrypoint']) != parent['submission']:
                            raise ArenaError('An existing frozen source differs from the requested manual freeze')
                    else:
                        copy_submission(Path(parent['path']),target,parent['submission'])
                    for call in (state.get('pending') or {}).get('tool_calls',[])[state.get('cursor',0):]:
                        state['history'].append({'role':'tool','name':call['name'],'provider_call_id':call.get('id'),
                                                 'result':{'error':'Not executed: this track was manually frozen at its previous submitted strategy'}})
                    state.update(status='submitted',submission=parent['submission'],pending=None,cursor=0,reserved=None,
                                 manual_frozen={'from_session':parent['id'],'submission_sha256':parent['submission']['sha256'],
                                                'roster_revision':config.get('_roster_revision',0)})
                    state.pop('failure',None)
                    journal.save(sid,state,'track_frozen',state['manual_frozen'])
            if permitted:tasks.append((sid,models[parent_state['model']]))
            candidates.append(sid)
    from .parallel import prepare
    compare_previous=config.get('_compare_previous_round',config.get('compare_previous_round',False)) and generation>=2
    def submitted(fight_journal):
        states=fight_journal.metadata()
        return [{'id':sid,'path':out/'sessions'/sid/'submission','submission':states[sid]['submission'],'model':states[sid]['model'],
                 'replicate':states[sid]['replicate'],'parent':states[sid]['parent'],'generation':generation,'condition':states[sid]['condition']}
                for sid in candidates if (states.get(sid) or {}).get('submission')]
    def round_signature(fight_journal):
        from .core import digest
        return digest(sorted((source['id'],source['submission']['sha256']) for source in submitted(fight_journal)))
    def round_fights(fight_journal):
        # Same engine work as below, run on the fight coordinator while
        # conversations stay recoverable. The main thread then only reuses it.
        evaluate_ready(engine, config, out, fight_journal, generation, final=True)
        references(engine, config, out, fight_journal, roots, "g0-panel", panel)
        current=submitted(fight_journal)
        references(engine, config, out, fight_journal, current, f"g{generation}-panel", panel)
        if compare_previous:
            learned=[source for source in initial if models[source['model']]['provider']!='mock']
            contenders=[source for source in current if models[source['model']]['provider']!='mock']
            if contenders and learned:
                references(engine,config,out,fight_journal,contenders,f'g{generation}-previous',learned,incremental=True)
    prepare(tasks,config,out,journal,engine,interrupt,evaluate_available,independent_fights=True,independent_validation=True,
            round_fights=(round_fights,round_signature))
    evaluate_ready(engine, config, out, journal, generation)
    baseline = references(engine, config, out, journal, roots, "g0-panel", panel)
    for sid in candidates:
        state = journal.state(sid)
        if "submission" in state:
            directory = out / "sessions" / sid
            cached = directory / "assessment.json"
            from .core import file_hash
            if cached.exists():
                if state.get("assessment_sha256") and file_hash(cached) != state["assessment_sha256"]:
                    raise ArenaError("G1 assessment changed")
                assessment = read_json(cached)
            else:
                from .activity import operation
                with operation(out,'validation',participants=[sid],generation=generation):
                    assessment = engine.analyze(directory / "submission", state["submission"]["entrypoint"],
                                                Preparation._attempt(directory / "assessment"))
                write_json(cached, assessment)
            assessment_hash=file_hash(cached)
            changed=state.get('validity')!=assessment['status'] or state.get('assessment_sha256')!=assessment_hash
            state["validity"] = assessment["status"]
            state["assessment_sha256"] = assessment_hash
            if changed:journal.save(sid, state, "submission_assessment", assessment)
            branches.append({"id": sid, "path": out / "sessions" / sid / "submission",
                             "submission": state["submission"], "model": state["model"],
                             "replicate": state["replicate"], "parent": state["parent"], "generation": generation, "condition": state["condition"]})
    for parent_sid, parent_summary in ([] if config.get('evolutionary') else list(journal.metadata().items())):
        # Metadata is enough to select parents; only missing branches need a full checkpoint.
        if not active(config,parent_summary) or parent_summary.get("generation", 0) != generation-1 or "submission" in parent_summary:
            continue
        parent_state = journal.state(parent_sid)
        for condition in config["improvement_conditions"]:
            if generation > 1 and condition != parent_state.get('condition'): continue
            root = parent_state.get('lineage_root', parent_sid)
            sid = root + f"-g{generation}-" + condition
            if journal.state(sid) is None:
                skipped = copy.deepcopy(parent_state)
                skipped.update(parent=parent_sid, generation=generation, lineage_root=root, condition=condition, status="no_submission",
                               calls=0, completed_calls=0, steps=0, test_matches=0, cost_spent="0", money_reserved="0",
                               discarded_attempt_cost_usd="0",attempt=0,
                               input_tokens=0, output_tokens=0, token_usage_known=False, missing_usage_calls=0, diagnostic_calls=0, diagnostic_cost_usd="0")
                skipped.pop("budget_stop", None)
                journal.save(sid, skipped, "branch_unavailable", {"reason": "No G0 submission"})
    contemporaries = evaluate_ready(engine, config, out, journal, generation, final=True)
    evolved = references(engine, config, out, journal, branches, f"g{generation}-panel", panel)
    if config.get('_compare_previous_round',config.get('compare_previous_round',False)) and generation>=2:
        learned=[source for source in initial if models[journal.state(source['id'])['model']]['provider']!='mock']
        candidates=[source for source in branches if models[source['model']]['provider']!='mock']
        if candidates and learned:
            references(engine,config,out,journal,candidates,f'g{generation}-previous',learned,incremental=True)
    result = analyze_evolution(config, out, journal.states(), roots, branches, baseline, evolved, contemporaries)
    result["contemporaries"] = contemporaries
    write_json(out / "evolution.json", result)
    return result


def run_evolution(config, out, journal, engine, initial, interrupt=None, retry_session=None, allow_extend=False):
    """Two persistent improvement tracks, with a tournament barrier between rounds."""
    import itertools
    from .analysis import analyze_evolution
    from .roster import active
    previous, branches, evolved, tournaments = initial, [], {}, []
    indices = range(1, config.get('generations', 1)) if config.get('generations', 1) is not None else itertools.count(1)
    for generation in indices:
        generation_retry = retry_session if retry_session and generation <= (journal.state(retry_session) or {}).get('generation',0) else None
        result = run_generation(config, out, journal, engine, previous, interrupt, generation_retry, allow_extend, generation, initial)
        if result.get('selection_pending'):
            return result
        states = journal.states()
        current = [{'id':sid,'path':out/'sessions'/sid/'submission','submission':s['submission'],
                    'model':s['model'],'replicate':s['replicate'],'parent':s['parent'],
                    'condition':s['condition'],'generation':generation}
                   for sid,s in states.items() if active(config,s) and s.get('generation')==generation and 'submission' in s]
        branches.extend(current)
        evolved.update(read_json(out/'evaluations'/f'g{generation}-panel/results.json'))
        if result['contemporaries']: tournaments.append(result['contemporaries'])
        combined = dict(result['contemporaries'] or {})
        for key in ('completed','failed','pending'):
            combined[key] = sum(t.get(key,0) for t in tournaments)
        result = analyze_evolution(config,out,states,initial,branches,
            read_json(out/'evaluations/g0-panel/results.json'), evolved, combined)
        result.update(contemporaries=combined, completed_rounds=generation+1)
        if config.get('evolutionary'):
            result['selections'] = [read_json(out/'selection'/f'g{index}.json') for index in range(1, generation+1)]
        write_json(out/'evolution.json',result)
        if (out/'report.json').exists():
            from .experiment import token_totals
            summary = read_json(out/'report.json')
            summary.update(evolution=result, generation=generation, sessions=len(states),
                with_submission=sum('submission' in s for s in states.values()),
                no_submission=sum('submission' not in s for s in states.values()),
                model_calls=sum(s['calls'] for s in states.values()),
                tool_calls=sum(s['steps'] for s in states.values()),
                **{key:result[key] for key in ('cost_usd','known_cost_subtotal_usd','reserved_usd','incomplete')},
                **token_totals(config,states))
            write_json(out/'report.json',summary)
        # Preserve a resumable boundary if any model needs recovery. Do not silently
        # exclude it from all future rounds or spin forever with an empty panel.
        if (not current or len(current) != len(config['improvement_conditions'])*len(initial)
                or any(active(config,s) and s.get('generation',0)<=generation and 'submission' not in s for s in states.values())
                or result.get('incomplete')):
            break
        if config.get('goal'):
            from .goal import check
            goal = check(engine, config, out, journal, generation)
            if goal['incomplete'] or goal['reached']:
                break
        previous = current
    return result
