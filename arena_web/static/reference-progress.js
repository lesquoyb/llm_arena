/* Reference-only progress from recorded candidate outcomes. No tournament scores. */
(() => {
  function summarize(detail,matches,{model='',replicate='',opponent=''}={}) {
    const config=detail.metadata.config||{},policy=detail.reference_evaluation||{};
    const fixed=new Set((config.models||[]).filter(row=>row.strategy?.origin?.reference).map(row=>row.id));
    const builtin=['fixed-passive','fixed-rush','fixed-single-shot'];
    const optional=(policy.opponents||[]).map(row=>row.id).sort();
    const sessions=detail.sessions.filter(row=>(!row.withdrawn||row.submission)&&!fixed.has(row.model)&&
      (!model||row.model===model)&&(!replicate||Number(row.replicate||0)+1===Number(replicate)));
    const blank=row=>({...row,wins:0,draws:0,losses:0,failures:0,panels:new Map(),coverage:new Map()});
    const rows=new Map(sessions.map(row=>[row.id,blank(row)]));
    const rules=generation=>{
      const scenario={...config.scenario};
      for(const change of [...(detail.roster?.scenario_changes||[])].sort((a,b)=>a.from_generation-b.from_generation)) {
        if(change.from_generation>generation)continue;
        if('stall_turns' in change){if(change.stall_turns==null)delete scenario.stall_turns;else scenario.stall_turns=change.stall_turns;}
      }
      return scenario;
    };
    for(const match of matches) {
      if(match.mirror||match.excluded_from_results||match.kind!=='evaluation')continue;
      const row=rows.get(match.candidate),side=match.candidate_side??match.sides.indexOf(match.candidate);
      if(!row||![0,1].includes(side))continue;
      const opponentId=match.sides[1-side],generation=Number(row.generation||0);
      const added=match.stage.endsWith('-references-panel');
      const expected=(added?optional:builtin).filter(id=>!opponent||id.replace(/@[a-f0-9]{12}$/,'')===opponent);
      // Frozen LLM Round 1 strategies never enter this measure.
      if(!expected.includes(opponentId))continue;
      const seeds=added?(policy.round_seeds?.[generation]||(generation?config.final_seeds:config.seeds)):
        config.final_seeds;
      const panel=added?'selected':'builtin';
      const opponents=[...expected].sort();
      const signature=JSON.stringify([opponents,[...(seeds||[])].map(String).sort(),rules(generation)]);
      row.panels.set(panel,{signature,opponents,seeds:seeds?.length||0});
      const weight=match.count??1,result=match.result||{},winner=result.winner_side;
      if(result.status!=='completed'||![-1,0,1].includes(winner)){row.failures+=weight;continue;}
      row[winner===-1?'draws':winner===side?'wins':'losses']+=weight;
      const key=JSON.stringify([panel,opponentId,side]);
      row.coverage.set(key,(row.coverage.get(key)||0)+weight);
    }
    const groups=new Map();
    for(const row of rows.values()) {
      const generation=Number(row.generation||0),condition=row.condition||'initial';
      const key=JSON.stringify([row.model,generation,condition]);
      if(!groups.has(key))groups.set(key,{model:row.model,generation,condition,replicate:replicate?Number(replicate)-1:0,
        wins:0,draws:0,losses:0,failures:0,complete:true,protocol:[],opponents:new Set()});
      const group=groups.get(key);
      for(const field of ['wins','draws','losses','failures'])group[field]+=row[field];
      let complete=row.panels.size>0&&!row.failures;
      for(const [panel,info] of row.panels)for(const opponent of info.opponents) {
        group.opponents.add(opponent);
        for(const side of [0,1])if(!info.seeds||(row.coverage.get(JSON.stringify([panel,opponent,side]))||0)<info.seeds)complete=false;
      }
      group.complete&&=complete;
      group.protocol.push([Number(row.replicate||0),[...row.panels].map(([key,info])=>[key,info.signature]).sort()]);
    }
    const history=[...groups.values()].map(row=>{
      const completed=row.wins+row.draws+row.losses;
      return {...row,completed,score:completed?(row.wins+.5*row.draws)/completed:null,
        opponent_versions:row.opponents.size,opponents:[...row.opponents].sort(),protocol:JSON.stringify(row.protocol.sort((a,b)=>a[0]-b[0]))};
    });
    for(const row of history) {
      const baseline=history.filter(other=>other.model===row.model&&other.generation<=row.generation&&
        (other.condition==='initial'||other.condition===row.condition)&&other.complete&&other.score!=null&&other.protocol===row.protocol)
        .sort((a,b)=>a.generation-b.generation)[0];
      row.baselineGeneration=baseline?.generation??null;row.baselineScore=baseline?.score??null;
      row.gain=row.complete&&row.score!=null&&baseline?row.score-baseline.score:null;
    }
    return history;
  }
  function historical(detail,matches,{model='',replicate='',opponent=''}={}) {
    const models=new Map((detail.metadata.config?.models||[]).map(row=>[row.id,row]));
    const states=new Map(detail.sessions.map(row=>[row.id,row]));
    const learnable=state=>state&&models.has(state.model)&&models.get(state.model).provider!=='mock';
    const blank=()=>({wins:0,draws:0,losses:0,failures:0,opponents:new Set()});
    const groups=new Map();
    const key=row=>JSON.stringify([row.model,row.generation||0,row.condition||'initial']);
    for(const state of states.values())if(learnable(state)&&state.generation>0&&(!model||state.model===model)&&(!replicate||Number(state.replicate||0)+1===Number(replicate))) {
      if(!groups.has(key(state)))groups.set(key(state),{model:state.model,generation:state.generation,condition:state.condition||'initial',replicate:replicate?Number(replicate)-1:0,
        own_initial:blank(),own_previous:blank(),previous_pool:blank()});
    }
    for(const match of matches) {
      if(match.mirror||match.excluded_from_results||!['evaluation','progression'].includes(match.kind))continue;
      const state=states.get(match.candidate),group=state&&groups.get(key(state));
      if(!group||(replicate&&Number(state.replicate||0)+1!==Number(replicate)))continue;
      const side=match.candidate_side??match.sides.indexOf(match.candidate);
      if(![0,1].includes(side))continue;
      const otherId=match.sides[1-side],other=states.get(otherId);
      if(!learnable(other)||opponent&&other.model!==opponent)continue;
      const same=state.model===other.model,paired=Number(state.replicate||0)===Number(other.replicate||0),prior=(other.generation||0)===state.generation-1;
      const parent=state.parent?otherId===state.parent:same&&paired&&(state.generation===1||state.condition===other.condition);
      const included={own_initial:same&&paired&&!(other.generation||0),own_previous:prior&&same&&paired&&parent,previous_pool:prior};
      for(const [name,include] of Object.entries(included))if(include){
        const row=group[name],result=match.result||{},winner=result.winner_side,weight=match.count??1;
        row.opponents.add(otherId);
        row[result.status!=='completed'||![-1,0,1].includes(winner)?'failures':winner===-1?'draws':winner===side?'wins':'losses']+=weight;
      }
    }
    return [...groups.values()].map(group=>({...group,...Object.fromEntries(['own_initial','own_previous','previous_pool'].map(name=>{
      const {opponents,...row}=group[name],completed=row.wins+row.draws+row.losses;
      return [name,{...row,completed,opponent_versions:opponents.size,score:completed?(row.wins+.5*row.draws)/completed:null}];
    }))}));
  }
  window.ReferenceProgress={summarize,historical};
})();
