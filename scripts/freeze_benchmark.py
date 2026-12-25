"""Copy selected frozen submissions into a provider-free tournament bundle."""
import argparse
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from arena.core import ArenaError, write_json
from arena.extraction import freeze
from arena_web.data import Store


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('selection',type=Path,nargs='?',help='JSON array of {run,session,id?}; run paths are relative to this file')
    parser.add_argument('--initial-from',nargs='+',type=Path,help='Select all frozen initial-round submissions from these runs; record missing submissions')
    parser.add_argument('--out',type=Path,required=True,help='New bundle directory')
    parser.add_argument('--seeds',required=True,help='Comma-separated evaluation seeds; use held-out seeds for the final benchmark')
    args=parser.parse_args()
    if bool(args.selection)==bool(args.initial_from): parser.error('Choose a selection file or --initial-from runs')
    seeds=[int(v.strip()) for v in args.seeds.split(',')]
    if args.selection:
        print(freeze(args.selection,args.out,seeds))
    else:
        selected=[];missing=[]
        with TemporaryDirectory(prefix='arena-initial-selection-') as temporary:
            for root in args.initial_from:
                root=root.resolve();store=Store(root.parent,Path(temporary)/'ui')
                states=store.states(root,('model','generation','status','submission'))
                if not states: raise ArenaError('No generated sessions in '+str(root))
                for sid,state in states.items():
                    if state.get('generation',0)!=0: continue
                    if state.get('submission'): selected.append({'run':str(root),'session':sid})
                    else: missing.append({'run':str(root),'session':sid,'status':state.get('status')})
            selection=Path(temporary)/'selection.json';write_json(selection,selected)
            result=freeze(selection,args.out,seeds)
            write_json(args.out.resolve()/'omissions.json',missing)
            print(json.dumps({'manifest':str(result),'strategies':len(selected),'missing_submissions':len(missing)},indent=2))
