from __future__ import annotations

import itertools
import time
from pathlib import Path

from .core import ArenaError, copy_submission, digest, file_hash, file_lock, make_scenario, read_json, submission, write_json
from .engine import Engine


def schedule(manifest: dict) -> list[dict]:
    ids = [s["id"] for s in manifest["strategies"]]
    pairs = ([tuple(pair) for pair in manifest["pairs"]] if manifest.get("pairs")
             else list(itertools.combinations(ids, 2)))
    if manifest.get("include_mirrors", False):
        pairs.extend((s, s) for s in ids)
    matches = []
    for a, b in pairs:
        for seed in manifest["seeds"]:
            # A mirror has no distinct reverse fixture.
            for sides in ([(a, b), (b, a)] if a != b else [(a, a)]):
                match = {"sides": list(sides), "seed": seed, "mirror": a == b}
                match["id"] = digest(match)[:20]
                matches.append(match)
    return matches


def verification_context(root, experiment=None):
    experiment=experiment or read_json(root/'experiment.json')
    engines=[experiment['engine']]
    for archive in sorted((root/'history').glob('*.json')):
        prior=read_json(archive)
        if prior.get('sha256')!=digest({k:v for k,v in prior.items() if k!='sha256'}):
            raise ArenaError('Tournament history was modified')
        engines.append(prior['engine'])
    strategies={s['id']:s for s in experiment['manifest']['strategies']}
    for name,source in strategies.items():
        if submission(root/'submissions'/name,source['submission']['entrypoint'])!=source['submission']:
            raise ArenaError('Archived submission changed: '+name)
    from .verification_cache import VerificationCache
    from .scenario_cache import ScenarioCache
    from .fight_store import FightStore
    return {'experiment':experiment,'engines':engines,'strategies':strategies,'hashes':VerificationCache(root),'scenarios':ScenarioCache(experiment['manifest']['scenario']),'engine_binding':digest(engines),'scenario_binding':digest(experiment['manifest']['scenario']),
            'store':FightStore.at(root)}


def verify_record(root: Path, record: dict, *, context=None):
    if record['result']['status']!='completed':return
    context=context or verification_context(root)
    work=root/record['directory']
    expected=[context['strategies'][s]['submission'] for s in record['match']['sides']]
    store=context.get('store')
    if store is not None and store.exists(record['directory']+'/result.json'):
        if 'scenarios' in context:scenario,scenario_hash=context['scenarios'].get(expected,record['match']['seed'])
        else:
            scenario=make_scenario(context['experiment']['manifest']['scenario'],[s['entrypoint'] for s in expected],record['match']['seed'],[s.get('team') for s in expected])
            scenario_hash=digest(scenario)
        from .fight_store import verify_stored_fight
        verify_stored_fight(store,record['directory'],record['result'],expected,scenario,scenario_hash,lambda engine:engine in context['engines'])
        return
    hashes=context.get('hashes')
    binding=digest({'validation_version':2,'match':record['match'],'result':record['result'],'sources':[(info['entrypoint'],info['sha256']) for info in expected],
                    'scenario_config':context.get('scenario_binding') or digest(context['experiment']['manifest']['scenario'])})
    if hashes and hashes.checked_receipt(work,binding,engine_accepts=lambda key,engine:engine in context['engines']):return
    if 'scenarios' in context:scenario,scenario_hash=context['scenarios'].get(expected,record['match']['seed'])
    else:
        scenario=make_scenario(context['experiment']['manifest']['scenario'],[s['entrypoint'] for s in expected],record['match']['seed'],[s.get('team') for s in expected])
        scenario_hash=digest(scenario)
    directories={}
    def track(directory):
        from .verification_cache import fingerprint
        directories[directory]=fingerprint(directory,directory=True)
    hasher=context['hashes'].hash if 'hashes' in context else file_hash
    if hasher(work/'outcome.json')!=record['result']['outcome_sha256']:
        raise ArenaError(f'Stored outcome was modified: {work}')
    for name in ('result.json','provenance.json','scenario.json'):hasher(work/name)
    if read_json(work/'result.json')!=record['result']:
        raise ArenaError(f'Stored result was modified: {work}')
    provenance=read_json(work/'provenance.json')
    if (provenance['engine'] not in context['engines'] or provenance['submissions']!=expected or
            provenance['scenario_sha256']!=scenario_hash or read_json(work/'scenario.json')!=scenario):
        raise ArenaError('Stored match provenance or scenario was modified')
    for side,info in enumerate(expected,1):
        from .core import verify_source_files
        verify_source_files(work/'strategies'/str(side),info,hasher,track)

    if hashes:
        files=[work/name for name in ('outcome.json','result.json','provenance.json','scenario.json')]
        files.extend(work/'strategies'/str(side)/name for side,info in enumerate(expected,1) for name in info['files'])
        hashes.remember_receipt(work,binding,files,directories,engine=provenance['engine'])


def scoring_record(record):
    result=record['result']
    slim={key:result[key] for key in ('status','winner_side','turns') if key in result}
    if result.get('team_metrics') is not None:
        slim['team_metrics']={side:{key:metrics[key] for key in ('operations','errors','operation_limit_hits')}
                              for side,metrics in result['team_metrics'].items()}
    return {'match':record['match'],'result':slim,'retry_pending':record.get('retry_pending',False)}


def run_tournament(engine: Engine, manifest: dict, out: Path, resume: bool = False, *, allow_extend=False, priority_ids=None, reference_ids=None, parallel_fights=1, verified_cache=None) -> dict:
    from .fight_store import release
    with file_lock(out.parent / ("." + out.name + ".lock")):
        try:
            return _run_tournament(engine, manifest, out, resume, allow_extend=allow_extend, priority_ids=priority_ids, reference_ids=reference_ids, parallel_fights=parallel_fights, verified_cache=verified_cache)
        finally:
            release(out)


def _run_tournament(engine: Engine, manifest: dict, out: Path, resume: bool = False, *, allow_extend=False, priority_ids=None, reference_ids=None, parallel_fights=1, verified_cache=None) -> dict:
    matches = schedule(manifest)
    # Absolute source locations are metadata, not part of the experiment identity.
    frozen = {**manifest, "strategies": [{k: v for k, v in s.items() if k != "path"} for s in manifest["strategies"]]}
    provenance = {"schema_version": 1, "manifest": frozen, "engine": engine.identity,
                  "timeout_seconds": engine.timeout, "schedule": matches}
    identity = digest(provenance)
    if out.exists():
        if not resume or not (out / "experiment.json").exists():
            raise ArenaError("Output already exists; use --resume for the same experiment or a new output path")
        old = read_json(out / "experiment.json")
        if old != {**provenance, "sha256": identity}:
            old_rows = {s['id']:s for s in old['manifest']['strategies']}
            new_rows = {s['id']:s for s in frozen['strategies']}
            old_base = {**old, 'manifest':{k:v for k,v in old['manifest'].items() if k != 'strategies'}}
            new_base = {**provenance, 'manifest':{k:v for k,v in frozen.items() if k != 'strategies'}}
            for value in (old_base,new_base):
                value.pop('sha256',None);value.pop('schedule',None)
            from .recovery import engine_compatible
            updated = bool(getattr(engine, 'allow_updated_runner', False) and engine_compatible(old['engine'], engine.identity))
            if updated:
                old_base['engine'] = new_base['engine']
            extending = allow_extend and old_rows.keys() < new_rows.keys()
            matches_by_id={match['id']:match for match in matches}
            if ((not extending and not (updated and old_rows == new_rows)) or old_base != new_base
                    or any(new_rows[key] != row for key,row in old_rows.items())
                    or old.get('sha256') != digest({k:v for k,v in old.items() if k != 'sha256'})
                    or any(matches_by_id.get(match['id'])!=match for match in old['schedule'])):
                raise ArenaError("Cannot resume: configuration, sources, engine or timeout changed")
            # Retain the original schedule/provenance before admitting newly
            # recovered entrants. Existing sources and completed matches stay put.
            archive = out / 'history' / (old['sha256'] + '.json')
            if archive.exists() and read_json(archive) != old:
                raise ArenaError('Tournament history was modified')
            write_json(archive,old)
            write_json(out / 'experiment.json',{**provenance,'sha256':identity})
    else:
        if resume:
            raise ArenaError("Cannot resume an experiment that does not exist")
        out.mkdir(parents=True)
        write_json(out / "experiment.json", {**provenance, "sha256": identity})
    strategies = {s["id"]: s for s in manifest["strategies"]}
    for name, s in strategies.items():
        target = out / "submissions" / name
        if target.exists():
            if submission(target, s["submission"]["entrypoint"]) != s["submission"]:
                raise ArenaError(f"Archived submission changed: {name}")
        else:
            copy_submission(Path(s["path"]), target, s["submission"])
    from .roster import snapshot
    roster = snapshot(out.parent)
    withdrawn = set((roster or {}).get('withdrawn', []))
    excluded = {s['id'] for s in manifest['strategies'] if s.get('model', s['id']) in withdrawn}
    priority_ids=set(priority_ids or [])
    reference_ids=set(reference_ids or [])
    execution=sorted(matches,key=lambda match:-sum(side in priority_ids for side in match['sides']))
    from .activity import operation, poll_provider_failures, provider_work_ready
    verified_cache=verified_cache if verified_cache is not None else {}
    context=verified_cache.get('__context__')
    if context and context['identity']==identity:verification=context['verification']
    else:
        verification=verification_context(out)
        verified_cache['__context__']={'identity':identity,'verification':verification}
    known={};completed=set();retry_counts={}
    def deferred():
        value=read_json(out/'report.json') if (out/'report.json').exists() else {'completed':0,'failed':0,'pending':len(matches)}
        return {**value,'deferred':True}
    audit_started=time.time();last_audit=0;checked=0
    from .fight_store import FightStore
    store=FightStore.at(out,create=True)
    if verification.get('store') is None:verification['store']=store
    paths={path.stem:path for path in (out/'records').glob('*.json')}
    paths.update({Path(name).stem:name for name in store.list('records')})
    audits=[]
    for match in execution:
        cached=verified_cache.get(match['id'])
        if cached and cached['match']==match:
            known[match['id']]=cached;completed.add(match['id']);checked+=1
        elif match['id'] in paths:audits.append((match,paths[match['id']]))
        else:checked+=1
    def check(item):
        match,path=item;stored=isinstance(path,str)
        record=store.get_json(path) if stored else verification['hashes'].read_record(path)
        if record['match']!=match:raise ArenaError('Stored match metadata mismatch')
        verify_record(out,record,context=verification)
        if record['result']['status']=='completed' and not stored:verification['hashes'].remember_record(path,record)
        if not stored and record['result']['status']=='completed' and all(side in reference_ids for side in match['sides']):
            from .reference_cache import seed as seed_reference
            seed_reference(engine,[strategies[side]['submission'] for side in match['sides']],manifest['scenario'],match['seed'],out/record['directory'])
        return match,record
    def accept(value):
        nonlocal checked,last_audit
        match,record=value;checked+=1
        known[match['id']]=scoring_record(record)
        if record.get('retry_pending'):retry_counts[match['id']]=record.get('retry_attempt',0)+1
        if record['result']['status']=='completed':
            completed.add(match['id']);verified_cache[match['id']]=known[match['id']]
        if time.monotonic()-last_audit>=.5 or checked==len(matches):
            from .activity import activity_path
            write_json(activity_path(out.parent),{'kind':'checking_fights','started_at':audit_started,
                'generation':max((s.get('generation',0) for s in strategies.values()),default=0),
                'checked_records':checked,'total_records':len(matches)})
            last_audit=time.monotonic()
    from .audit_pool import scan
    with operation(out.parent,'checking_fights',generation=max((s.get('generation',0) for s in strategies.values()),default=0),checked_records=checked,total_records=len(matches)):
        paused=scan(audits,check,accept,interrupted=lambda:(poll_provider_failures() or provider_work_ready()))
    verification['hashes'].flush()
    write_json(out/'verification-performance.json',{'seconds':time.time()-audit_started,**verification['hashes'].stats()})
    if paused:return deferred()
    def jobs():
        for index,match in enumerate(execution,1):
            poll_provider_failures()
            if match['id'] in completed or any(side in excluded for side in match['sides']):continue
            base=out/'matches'/match['id'];attempt=1
            while (base/f'attempt-{attempt}').exists() or store.list(f"matches/{match['id']}/attempt-{attempt}"):attempt+=1
            print(f"[{index}/{len(matches)}] {match['sides'][0]} vs {match['sides'][1]}, seed {match['seed']}",flush=True)
            yield {'match':match,'work':base/f'attempt-{attempt}','record_path':out/'records'/f"{match['id']}.json",
                   'participants':match['sides'],'seed':match['seed'],'_retry':retry_counts.get(match['id'],0)}
    def record_for(job,result):
        return {'match':job['match'],'directory':job['work'].relative_to(out).as_posix(),'result':result,
                'retry_attempt':job.get('_retry',0),
                'retry_pending':result.get('status') in {'timeout','engine_error'} and job.get('_retry',0)<2,
                **({'timings':dict(job['timings'])} if job.get('timings') else {})}
    def execute(job):
        from .reference_cache import fight as cached_reference_fight
        from .fight_phases import callback, phase
        def update(name):job.update(phase=name,phase_started_at=time.time())
        token=callback.set(update);started=time.monotonic()
        try:
            sides=job['participants']
            fight=cached_reference_fight if all(side in reference_ids for side in sides) else lambda engine,*args:engine.fight(*args)
            from .fight_store import scratch
            with scratch() as folder:
                result=fight(engine,[out/'submissions'/side for side in sides],
                             [strategies[side]['submission'] for side in sides],manifest['scenario'],job['seed'],folder)
                phase('archiving_result')
                store.ingest(job['work'].relative_to(out).as_posix(),folder)
            work_seconds=time.monotonic()-started
            phase('verifying_result');verification_started=time.monotonic()
            verify_record(out,record_for(job,result),context=verification)
            job['timings']={'work_seconds':work_seconds,'verification_seconds':time.monotonic()-verification_started}
            phase('ready_to_save')
            return result
        finally:callback.reset(token)
    def retry_job(job):
        from .fight_store import attempt_path
        base=job.get('_attempt_base',job['work'])
        return {**job,'work':attempt_path(store,out,base),'_attempt_base':base,'phase':'preparing','phase_started_at':time.time()}
    last_report=0;report_seconds=0
    def publish(markdown=False,timing=None):
        started=time.monotonic();verification['hashes'].flush()
        if timing is not None:timing['verification_cache_flush_seconds']=time.monotonic()-started
        started=time.monotonic();value=report(out,verified_records=known,experiment=verification['experiment'],markdown=markdown)
        if timing is not None:timing['standings_report_seconds']=time.monotonic()-started
        return value
    def save(job,result):
        nonlocal last_report,report_seconds
        record=record_for(job,result)
        started=time.monotonic();store.put_json('records/'+job['record_path'].name,record)
        job.setdefault('timings',{})['record_write_seconds']=time.monotonic()-started
        known[job['match']['id']]=scoring_record(record)
        if result['status']=='completed':
            verified_cache[job['match']['id']]=known[job['match']['id']]
        # Rebuilding the standings of a very large schedule must not slow the fights down.
        if time.monotonic()-last_report>=max(.5,10*report_seconds):
            started=time.monotonic();publish(timing=job['timings']);last_report=time.monotonic();report_seconds=last_report-started
            job['timings']['report_publication_seconds']=last_report-started
    publish()
    from .fight_pool import run as run_fights
    run_fights(jobs(),execute,save,limit=parallel_fights,out=out.parent,kind='tournament_fight',
               generation=max((s.get('generation',0) for s in strategies.values()),default=0),retry=retry_job)
    result=publish(markdown=True)
    verification['hashes'].release()
    verification['scenarios'].values.clear()
    return result


def report(out: Path, *, verified_records=None, experiment=None, markdown=True) -> dict:
    experiment = experiment or read_json(out / "experiment.json")
    verification=verification_context(out,experiment) if verified_records is None else None
    ids = [s["id"] for s in experiment["manifest"]["strategies"]]
    rows = {s: {"id": s, "played": 0, "wins": 0, "draws": 0, "losses": 0,
                "failures": 0, "operations": 0, "errors": 0, "operation_limit_hits": 0} for s in ids}
    pairs = experiment["manifest"].get("pairs")
    if pairs:
        # A partial schedule keeps only the cells it can fill.
        matrix = {sid: {} for sid in ids}
        for a, b in pairs:
            matrix[a][b] = {"points": 0, "played": 0}
            matrix[b][a] = {"points": 0, "played": 0}
    else:
        matrix = {a: {b: {"points": 0, "played": 0} for b in ids if a != b} for a in ids}
    mirrors = []
    from .roster import snapshot
    roster = snapshot(out.parent)
    withdrawn = set((roster or {}).get('withdrawn', []))
    excluded = {s['id'] for s in experiment['manifest']['strategies'] if s.get('model', s['id']) in withdrawn}
    from .reference_evaluation import ranking_exclusions
    reference_models = ranking_exclusions(out.parent)
    unranked = {s['id'] for s in experiment['manifest']['strategies'] if s.get('model', s['id']) in reference_models}
    missing = failed = completed = cancelled = retry_pending = 0
    for match in experiment["schedule"]:
        if verified_records is None:
            from .fight_store import FightStore
            stored=FightStore.at(out)
            record=stored.get_json(f"records/{match['id']}.json") if stored else None
            path=out/'records'/f"{match['id']}.json"
            if record is None:record=read_json(path) if path.exists() else None
        else:record=verified_records.get(match['id'])
        if any(side in excluded for side in match['sides']) and (record is None or record['result']['status']!='completed'):
            cancelled+=1;continue
        if record is None:missing+=1;continue
        if record['match']!=match:raise ArenaError('Stored match metadata mismatch')
        if verified_records is None:verify_record(out,record,context=verification)
        r = record["result"]
        sides = match["sides"]
        if r["status"] != "completed":
            retry_pending+=bool(record.get('retry_pending'))
            failed += 1
            if not match["mirror"] and not unranked.intersection(sides):
                for s in sides:
                    rows[s]["failures"] += 1
            continue
        completed += 1
        if unranked.intersection(sides):
            continue
        if match["mirror"]:
            mirrors.append({"strategy": sides[0], "seed": match["seed"], "winner_side": r["winner_side"], "turns": r["turns"]})
            continue
        for side, s in enumerate(sides):
            row = rows[s]
            row["played"] += 1
            kind = "draws" if r["winner_side"] == -1 else "wins" if r["winner_side"] == side else "losses"
            row[kind] += 1
            for key in ("operations", "errors", "operation_limit_hits"):
                row[key] += r["team_metrics"][str(side)][key]
            cell = matrix[s][sides[1 - side]]
            cell["played"] += 1
            cell["points"] += {"wins": 1, "draws": 0.5, "losses": 0}[kind]
    for row in rows.values():
        row["score"] = (row["wins"] + row["draws"] * 0.5) / row["played"] if row["played"] else None
    if unranked:
        ids = [sid for sid in ids if sid not in unranked]
        matrix = {sid: {opponent: cell for opponent, cell in matrix[sid].items() if opponent not in unranked} for sid in ids}
    standings = sorted((rows[sid] for sid in ids),
                       key=lambda r: (-(r["score"] if r["score"] is not None else -1), r["id"]))
    result = {"completed": completed, "failed": failed, "pending": missing, "cancelled":cancelled,"retry_pending":retry_pending,
              "withdrawn_strategies":sorted(excluded),
              "standings": standings, "matrix": matrix, "mirrors": mirrors}
    write_json(out / "report.json", result)
    if verification:verification['hashes'].flush()
    if not markdown:return result
    lines = [f"# {experiment['manifest'].get('name', 'Tournament')}", "",
             f"Completed: {completed} · Failed: {failed} · Pending: {missing}", "",
             "Mirrors are excluded. Process failures are unscored; runtime AI errors retain the game result.", "",
             "| Strategy | Played | W | D | L | Score | Operations | Errors | Ops limit hits | Failures |",
             "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for r in standings:
        score = f"{r['score']:.1%}" if r["score"] is not None else "N/A"
        lines.append(f"| {r['id']} | {r['played']} | {r['wins']} | {r['draws']} | {r['losses']} | {score} | {r['operations']} | {r['errors']} | {r['operation_limit_hits']} | {r['failures']} |")
    if pairs:
        lines += ["", "## Head-to-head score", "", "| Strategy | Opponent | Score | Fights |", "|---|---|---:|---:|"]
        for a, b in pairs:
            cell = matrix.get(a, {}).get(b)
            if cell and cell["played"]:
                lines.append(f"| {a} | {b} | {cell['points'] / cell['played']:.1%} | {cell['played']} |")
    else:
        lines += ["", "## Head-to-head score", "", "| Strategy | " + " | ".join(ids) + " |", "|---|" + "---:|" * len(ids)]
        for a in ids:
            cells = []
            for b in ids:
                cell = matrix[a].get(b)
                cells.append(f"{cell['points'] / cell['played']:.1%} ({cell['played']})" if cell and cell["played"] else "N/A")
            lines.append("| " + a + " | " + " | ".join(cells) + " |")
    lines += ["", f"Mirror diagnostics: {len(mirrors)} (details in report.json).", "",
              "These are strategy-level descriptive scores; model-level inference requires independent generation replicates."]
    (out / "report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return result
