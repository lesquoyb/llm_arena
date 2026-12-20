/* Observed cost to reach a score goal. Budgets stop at round boundaries. */
(() => {
  const logical=id=>String(id).replace(/@[a-f0-9]{12}$/,'');
  function summarize(detail,matches,{targets=[],threshold=.5,model='',round='',track='',replicate='',identify}={}) {
    const config=detail.metadata.config||{},states=new Map(detail.sessions.map(s=>[s.id,s]));
    const identity=id=>identify?identify(id):states.get(id)||{id,model:logical(id),generation:0};
    const wanted=[...new Set(targets.map(logical))];
    const horizon=round?Number(round)-1:Infinity;
    const builtIns=new Set((config.models||[]).filter(m=>m.provider==='mock').map(m=>m.id));
    const sessions=detail.sessions.filter(s=>!builtIns.has(s.model)&&!wanted.includes(s.model)&&(!model||s.model===model)&&(s.generation||0)<=horizon);
    const eligible=new Map(sessions.filter(s=>s.submission&&
      (!track||(s.condition||'initial')===track)&&(!replicate||Number(s.replicate||0)+1===Number(replicate)))
      .map(s=>[s.id,s]));
    const candidates=new Map([...eligible.values()].map(s=>[JSON.stringify([s.id,s.generation||0]),{...s,opponents:new Map()}]));
    const tournamentPairs=new Set();
    for(const match of matches)if(match.kind==='competition'&&!match.mirror&&!match.excluded_from_results)for(const side of [0,1]) {
      const session=eligible.get(match.sides[side]);if(!session)continue;
      const stage=String(match.stage||'').match(/(?:^|\/)g(\d+)-/),generation=stage?Number(stage[1]):session.generation||0;
      tournamentPairs.add(JSON.stringify([session.id,generation,logical(identity(match.sides[1-side]).model)]));
    }
    for(const match of matches) {
      if(match.mirror||match.excluded_from_results||match.previous_round_comparison||!['competition','evaluation'].includes(match.kind))continue;
      const candidateSide=match.candidate_side??match.sides.indexOf(match.candidate);
      for(const side of [0,1]) {
        if(match.kind==='evaluation'&&side!==candidateSide)continue;
        const session=eligible.get(match.sides[side]),other=match.sides[1-side],target=logical(identity(other).model);
        if(!session||target===session.model||!wanted.includes(target))continue;
        const stage=String(match.stage||'').match(/(?:^|\/)g(\d+)-/),generation=stage?Number(stage[1]):session.generation||0;
        if(generation<(session.generation||0)||generation>horizon)continue;
        // Prefer the tournament's contemporaneous opponent to historical evals.
        if(match.kind==='evaluation'&&tournamentPairs.has(JSON.stringify([session.id,generation,target])))continue;
        const observation=JSON.stringify([session.id,generation]);
        if(!candidates.has(observation))candidates.set(observation,{...session,generation,opponents:new Map()});
        const row=candidates.get(observation);
        if(!row.opponents.has(target))row.opponents.set(target,{target,wins:0,draws:0,losses:0,failures:0,panels:new Map()});
        const score=row.opponents.get(target),key=JSON.stringify([match.kind,match.stage,other]);
        if(!score.panels.has(key)) {
          const added=String(match.stage).endsWith('-references-panel'),generation=row.generation||0;
          const expected=added?(detail.reference_evaluation?.round_seeds?.[generation]||(generation?config.final_seeds:config.seeds)):
            config.final_seeds||detail.metadata.manifest?.seeds;
          score.panels.set(key,{seeds:(expected||[]).map(String),sides:[new Set(),new Set()],counts:[0,0],unknown:false});
        }
        const panel=score.panels.get(key),result=match.result||{},weight=match.count??1;
        if(result.status!=='completed'||![-1,0,1].includes(result.winner_side)){score.failures+=weight;continue;}
        score[result.winner_side===-1?'draws':result.winner_side===side?'wins':'losses']+=weight;
        if(match.kind==='competition'&&match.starting_sides) {
          for(const position of [0,1]) {
            const observed=match.starting_sides[side===0?position:1-position];
            panel.counts[position]=Math.max(panel.counts[position],observed.completed);
            if(observed.completed&&(!observed.seeds.length||observed.seeds.some(seed=>seed==null)))panel.unknown=true;
            for(const seed of observed.seeds)if(seed!=null)panel.sides[position].add(String(seed));
          }
          continue;
        }
        panel.counts[side]+=weight;
        const seeds=match.seeds??(match.seed==null?[]:[match.seed]);
        if(!seeds.length||seeds.some(seed=>seed==null))panel.unknown=true;
        for(const seed of seeds)if(seed!=null)panel.sides[side].add(String(seed));
      }
    }
    for(const row of candidates.values()) {
      row.scores=wanted.map(target=>{
        const score=row.opponents.get(target);
        if(!score)return {target,score:null,completed:0,complete:false};
        const completed=score.wins+score.draws+score.losses;
        const complete=!score.failures&&[...score.panels.values()].every(panel=>{
          const expected=panel.seeds.length?panel.seeds:[...new Set(panel.sides.flatMap(seeds=>[...seeds]))];
          return !panel.unknown&&expected.length>0&&[0,1].every(side=>panel.counts[side]>=expected.length&&expected.every(seed=>panel.sides[side].has(seed)));
        });
        return {target,score:completed?(score.wins+.5*score.draws)/completed:null,completed,complete,failures:score.failures};
      });
      row.complete=wanted.length>0&&row.scores.every(s=>s.complete);
      row.reached=row.complete&&row.scores.every(s=>s.score>threshold);
      row.worstScore=row.complete?Math.min(...row.scores.map(s=>s.score)):null;
    }
    return [...new Set(sessions.map(s=>s.model))].map(model=>{
      const versions=[...candidates.values()].filter(s=>s.model===model);
      const successes=versions.filter(s=>s.reached).sort((a,b)=>(a.generation||0)-(b.generation||0)||b.worstScore-a.worstScore||a.id.localeCompare(b.id));
      const first=successes[0],last=versions.sort((a,b)=>(b.generation||0)-(a.generation||0)||(b.worstScore??-1)-(a.worstScore??-1)||a.id.localeCompare(b.id))[0];
      const through=first?.generation??Math.max(0,...sessions.filter(s=>s.model===model).map(s=>s.generation||0),...versions.map(s=>s.generation||0));
      // Include failed/withdrawn preparations, every repetition and both tracks.
      const budget=sessions.filter(s=>s.model===model&&(s.generation||0)<=through);
      const status=first?'reached':!versions.length||versions.some(s=>!s.complete)?'incomplete':'not_reached';
      return {model,status,generation:first?.generation??null,through,strategy:first||last||null,budget};
    });
  }
  window.CostToBeat={summarize};
})();
