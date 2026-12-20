/* Goal arithmetic on recorded outcomes: no API, engine or prices fetched. */
const assert=require('node:assert/strict');
global.window={};require('../arena_web/static/cost-to-beat.js');
const {summarize}=window.CostToBeat;delete global.window;
function fixture(){
  const detail={metadata:{config:{models:[{id:'a',provider:'openai'}],seeds:[101],final_seeds:[101]}},sessions:[]},matches=[];
  for(let generation=0;generation<3;generation++)for(const condition of generation?['control','feedback']:['initial']){
    const id=`a-r0${generation?'-g'+generation+'-'+condition:''}`;
    detail.sessions.push({id,model:'a',generation,condition,replicate:0,submission:{},calls:1,cost_spent:String(generation+1)});
    for(const target of ['easy','hard'])for(const side of [0,1]){
      const win=generation===2||generation===1&&target==='easy';
      matches.push({kind:'evaluation',stage:`evaluations/g${generation}-panel`,candidate:id,candidate_side:side,seed:101,
        sides:side?[target,id]:[id,target],result:{status:'completed',winner_side:win?side:1-side}});
    }
  }
  return {detail,matches};
}
const run=(f,options={})=>summarize(f.detail,f.matches,{targets:['easy','hard'],...options})[0];
{
  const f=fixture(),row=run(f);
  assert.equal(row.status,'reached');assert.equal(row.generation,2);
  assert.equal(row.budget.reduce((sum,s)=>sum+Number(s.cost_spent),0),11,'Includes previous rounds, both tracks and all preparations');
  assert.equal(run(f,{targets:['easy']}).generation,1,'One target can be reached sooner');
  assert.equal(run(f,{round:'2'}).status,'not_reached','Never averages a strong opponent away');
  assert.equal(run(f,{track:'feedback'}).budget.length,5,'Track selects the successful strategy, not an artificially smaller budget');
  assert.equal(run(f,{threshold:1}).status,'not_reached','Threshold is strictly exceeded');
  f.detail.sessions.push({id:'failed-r1',model:'a',generation:1,status:'generation_failed',cost_spent:'7',replicate:1});
  assert.equal(run(f).budget.reduce((sum,s)=>sum+Number(s.cost_spent),0),18,'Failed repetitions remain in budget');
  f.detail.sessions.push({id:'future',model:'a',generation:3,cost_spent:'100',submission:{}});
  assert(!run(f).budget.some(s=>s.id==='future'),'Spending after success is excluded');
  assert.deepEqual(summarize(f.detail,f.matches,{targets:['a']}),[],'Opponent models cannot beat themselves');
}
{
  const f=fixture();f.matches=f.matches.filter(m=>!(m.stage.includes('g2-')&&m.sides.includes('hard')&&m.candidate_side===1));
  assert.equal(run(f).status,'incomplete','One-sided wins never count as a completed goal');
}
{
  const f=fixture();f.detail.metadata.config.final_seeds.push(202);
  assert.equal(run(f).status,'incomplete','Missing scheduled seeds are not success');
}
{
  const f=fixture();f.matches=f.matches.map(m=>({...m,seeds:[m.seed],count:1}));
  assert.equal(run(f).status,'reached','Grouped and individual fights agree');
  f.matches=f.matches.map(m=>m.stage.includes('g2-')?{...m,result:{status:'failed'}}:m);
  assert.equal(run(f).status,'incomplete','Technical failures never confirm a goal');
}
{
  const f=fixture();
  f.matches=f.matches.map(m=>({...m,sides:m.sides.map(id=>id==='easy'?id+'@aaaaaaaaaaaa':id)}));
  assert.equal(run(f).status,'reached','Versioned references share their logical target');
}
{
  const f=fixture();
  f.matches=f.matches.filter(m=>!m.stage.includes('g2-'));
  const first=f.detail.sessions[0].id;
  for(const target of ['easy','hard'])for(const side of [0,1])f.matches.push({kind:'evaluation',stage:'evaluations/g2-panel',candidate:first,candidate_side:side,seed:101,
    sides:side?[target,first]:[first,target],result:{status:'completed',winner_side:side}});
  assert.equal(run(f).generation,2,'Later observations of frozen strategies cannot backdate success');
  assert.notEqual(run(f,{round:'2'}).status,'reached','Round limit excludes future observations');
}
{
  const f=fixture();
  f.matches=f.matches.map(m=>({...m,kind:'training'}));
  assert.equal(run(f).status,'incomplete','Preparation tests never satisfy a goal');
}
{
  const f=fixture(),candidate=f.detail.sessions[0].id;
  for(const side of [0,1])f.matches.push({kind:'competition',stage:'tournament',seed:101,
    sides:side?['easy',candidate]:[candidate,'easy'],result:{status:'completed',winner_side:side}});
  assert.equal(run(f,{targets:['easy']}).generation,0,'Complete tournament results take priority over historical evaluation opponents');
  f.matches=f.matches.map(m=>m.kind==='competition'?{...m,result:{status:'failed'}}:m);
  assert.notEqual(run(f,{targets:['easy'],round:'1'}).status,'reached','A failed tournament does not fall back to easier evaluation fights');
}
{
  const f=fixture(),candidate=f.detail.sessions[0].id;
  f.matches=[{kind:'competition',stage:'tournament',sides:[candidate,'easy'],count:2,seeds:[101],result:{status:'completed',winner_side:0},
    starting_sides:[{completed:1,seeds:[101]},{completed:1,seeds:[101]}]}];
  assert.equal(run(f,{targets:['easy']}).generation,0,'Canonical groups preserve both actual starting sides');
  f.matches[0].starting_sides[1]={completed:0,seeds:[]};
  assert.notEqual(run(f,{targets:['easy']}).status,'reached','A canonical group with one side still cannot satisfy the goal');
}
console.log('Cost-to-beat arithmetic passed: per-opponent goals, cumulative round budgets, failures, tracks/repetitions, seeds/sides, aliases, grouped results, protocol priority, future observations and missing coverage.');
