"""Synthetic multi-round archive for progression UI checks; no model/engine calls."""
from pathlib import Path
import json
import sys

ROOT=Path(__file__).resolve().parent.parent
sys.path[:0]=[str(ROOT),str(ROOT/'tests')]
from arena.core import scratch_directory,read_json,write_json,submission
from arena.experiment import Journal
from arena_web.data import Store
from arena_web.server import Application,Server


def main():
    with scratch_directory() as tmp:
        store=Store(tmp/'runs',tmp/'ui')
        root=store.runs/'progression'
        config=read_json(ROOT/'configs/offline-complete.json')
        config.update(name='Synthetic progression',generations=3,replicates=1,seeds=[101],final_seeds=[101],compare_previous_round=True)
        config['models']=[{'id':name,'provider':'openai','model':'synthetic-model','api_key_env':'FIXTURE_KEY'} for name in ['a','b']]
        write_json(root/'experiment.json',{'config':config})
        journal=Journal(root)
        def sid(model,generation,condition='feedback'):
            return f'{model}-r0'+(f'-g{generation}-{condition}' if generation else '')
        for generation in range(3):
            for model in ['a','b']:
                for condition in (['initial'] if generation==0 else ['control','feedback']):
                    state={'model':model,'replicate':0,'generation':generation,'condition':condition,'history':[],
                           'status':'submitted','calls':1,'steps':3,'wall_seconds':1,
                           'cost_spent':f'{.2*(generation+1) if model=="a" else .1:.2f}'}
                    source=root/'sessions'/sid(model,generation,condition)/'submission'
                    source.mkdir(parents=True,exist_ok=True)
                    (source/'main.leek').write_text(f'var round = {generation}\n',encoding='utf-8')
                    state['submission']=submission(source)
                    if generation:state['parent']=sid(model,generation-1,condition)
                    journal.save(sid(model,generation,condition),state,'synthetic_fixture',{})
                    for _ in range(2):
                        journal.save(sid(model,generation,condition),state,'tool_reserved',{'name':'read_file','arguments':{}})
                        journal.save(sid(model,generation,condition),state,'tool_result',{'error':'Synthetic missing file'} if model=='a' else {'content':'Synthetic content'})
                    journal.save(sid(model,generation,condition),state,'tool_reserved',{'name':'analyze','arguments':{}})
                    journal.save(sid(model,generation,condition),state,'tool_result',{'status':'invalid' if model=='a' else 'valid'})
        journal.db.close()
        count=0
        def fight(stage,candidate,opponent,side,win,reference=True):
            nonlocal count
            count+=1
            base=root/stage
            work=base/f'matches/{count}/attempt-1'
            result={'status':'completed','winner_side':side if win else 1-side,'turns':2,'elapsed_seconds':.1,
                    'team_metrics':{'0':{'operations':100,'errors':0},'1':{'operations':200,'errors':0}}}
            write_json(work/'result.json',result)
            sides=[candidate,opponent] if side==0 else [opponent,candidate]
            record={'match':{'sides':sides,'seed':101,'mirror':False},'directory':work.relative_to(base).as_posix(),'result':result}
            if reference:record.update(session=candidate,opponent=opponent,side=side,seed=101)
            write_json(base/f'records/{count}.json',record)
        for generation in range(3):
            for condition in (['initial'] if generation==0 else ['control','feedback']):
                for model in ['a','b']:
                    current=sid(model,generation,condition)
                    for index,reference in enumerate(['fixed-passive','fixed-rush','fixed-single-shot']):
                        for side in [0,1]:
                            win=(generation==2 or (generation==1 and side==0)) if model=='a' else side==0
                            fight(f'evaluations/g{generation}-panel',current,reference,side,win)
                    if generation:
                        fight(f'evaluations/g{generation}-panel',current,sid(model,0),0,True)
                        fight(f'evaluations/g{generation}-panel',current,sid('b' if model=='a' else 'a',0),1,False)
                        if generation>=2:
                            for opponent in ['a','b']:
                                fight(f'evaluations/g{generation}-previous',current,sid(opponent,generation-1,condition),0,model=='a')
                for side in [0,1]:
                    fight('tournament' if generation==0 else f'g{generation}-tournament',sid('a',generation,condition),sid('b',generation,condition),side,generation>0,False)
        write_json(root/'report.json',{'simulated':False,'sessions':10,'cost_usd':'0'})
        app=Application(store)
        server=Server(('127.0.0.1',0),app)
        print(json.dumps({'url':f'http://127.0.0.1:{server.server_port}'}),flush=True)
        try:server.serve_forever(poll_interval=.1)
        except KeyboardInterrupt:pass
        finally:server.server_close();app.jobs.close()


if __name__=='__main__':main()
