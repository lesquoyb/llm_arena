/* Reference progress arithmetic from synthetic recorded outcomes; no engine. */
const assert=require('node:assert/strict');
global.window={};require('../arena_web/static/reference-progress.js');
const {summarize,historical}=window.ReferenceProgress;delete global.window;
const refs=['easy@aaaaaaaaaaaa','hard@bbbbbbbbbbbb'];
function fixture(repetitions=1) {
  const detail={metadata:{config:{models:[{id:'a',provider:'openai'}],scenario:{life:600},seeds:[101],final_seeds:[101]}},
    reference_evaluation:{opponents:refs.map(id=>({id})),round_seeds:{0:[101],1:[101],2:[101]}},sessions:[]};
  const matches=[];
  for(let replicate=0;replicate<repetitions;replicate++)for(let generation=0;generation<3;generation++){
    const sid=`a-r${replicate}`+(generation?`-g${generation}-feedback`:'');
    detail.sessions.push({id:sid,model:'a',generation,condition:generation?'feedback':'initial',replicate,submission:{}});
    for(let i=0;i<refs.length;i++)for(const side of [0,1]){
      const win=generation===0?i===0:generation===1?!(i===1&&side===1):true;
      matches.push({candidate:sid,candidate_side:side,kind:'evaluation',stage:`evaluations/g${generation}-references-panel`,
        sides:side?[refs[i],sid]:[sid,refs[i]],result:{status:'completed',winner_side:win?side:1-side}});
    }
  }
  return {detail,matches};
}
const row=(rows,generation)=>rows.find(row=>row.generation===generation);
{
  const {detail,matches}=fixture();
  matches.push({...matches[0],kind:'competition',count:100});
  matches.push({...matches[0],kind:'training',count:100});
  matches.push({...matches[0],mirror:true,count:100});
  matches.push({...matches[0],sides:['a-r0','other-llm-r0'],count:100});
  const result=summarize(detail,matches);
  assert.equal(row(result,0).score,.5);
  assert.equal(row(result,1).score,.75);
  assert.equal(row(result,1).gain,.25);
  assert.equal(row(result,2).gain,.5);
  assert.equal(row(result,1).baselineGeneration,0);
  assert.equal(row(result,1).completed,4);
  assert.equal(row(result,1).complete,true);
}
{
  const {detail,matches}=fixture();
  matches.splice(7,1); // One starting side of Round 2 is absent.
  const result=summarize(detail,matches);
  assert.equal(row(result,1).score,1);
  assert.equal(row(result,1).complete,false);
  assert.equal(row(result,1).gain,null);
  assert.equal(row(result,2).baselineGeneration,0);
}
{
  const {detail,matches}=fixture();
  matches[4].result={status:'failed'};
  const result=summarize(detail,matches);
  assert.equal(row(result,1).failures,1);
  assert.equal(row(result,1).gain,null);
}
{
  const {detail,matches}=fixture();
  detail.reference_evaluation.round_seeds[0]=[202];
  const result=summarize(detail,matches);
  assert.equal(row(result,1).baselineGeneration,1,'A different seed cohort starts its own baseline');
  assert.equal(row(result,2).baselineGeneration,1);
  assert.equal(row(result,2).gain,.25);
  detail.roster={scenario_changes:[{from_generation:2,stall_turns:20}]};
  assert.equal(row(summarize(detail,matches),2).baselineGeneration,2,'Changed rules cannot use an old baseline');
}
{
  const {detail,matches}=fixture(2);
  const second=matches.filter(match=>match.candidate.includes('-r1'));
  for(const match of second)match.result.winner_side=1-match.candidate_side;
  const all=summarize(detail,matches),one=summarize(detail,matches,{replicate:'1'}),two=summarize(detail,matches,{replicate:'2'});
  assert.equal(row(all,1).score,.375);
  assert.equal(row(one,1).gain,.25);
  assert.equal(row(two,0).score,0);
  assert.equal(row(two,1).gain,0,'Zero scores are measured values');
  assert.equal(row(two,1).completed,4);
  assert.equal(summarize(detail,matches,{model:'missing'}).length,0);
}
{
  const {detail,matches}=fixture();
  detail.reference_evaluation.opponents[0].id='easy@cccccccccccc';
  const result=summarize(detail,matches);
  assert.equal(row(result,0).complete,false,'Old reference versions are not mixed with the selected panel');
  assert.equal(row(result,1).gain,null);
}
console.log('Reference progress checks passed: candidate-only scores, comparable baselines, sides, failures, missing coverage, seed/rule/version changes and repetitions.');
{
  const {detail,matches}=fixture();
  const selected=summarize(detail,matches,{opponent:'easy'});
  assert.equal(row(selected,0).score,1);
  assert.equal(row(selected,0).completed,2);
  assert.equal(row(selected,1).gain,0);
  assert.equal(row(selected,1).complete,true,'A selected reference requires its own two sides, not the other references');
  assert.equal(row(summarize(detail,matches,{opponent:'other-model'}),1).score,null);
}
{
  const detail={metadata:{config:{models:[{id:'a',provider:'openai'},{id:'b',provider:'gemini'}]}},sessions:[
    {id:'a0',model:'a',generation:0,replicate:0},{id:'a0-r1',model:'a',generation:0,replicate:1},
    {id:'b0',model:'b',generation:0,replicate:0},
    {id:'a1',model:'a',generation:1,condition:'feedback',replicate:0,parent:'a0'},
    {id:'a1-r1',model:'a',generation:1,condition:'feedback',replicate:1,parent:'a0-r1'}]};
  const fight=(candidate,other,winner)=>({candidate,candidate_side:0,sides:[candidate,other],kind:'evaluation',result:{status:'completed',winner_side:winner}});
  const matches=[fight('a1','a0',0),fight('a1','b0',1),fight('a1-r1','a0-r1',1),fight('a1','a0-r1',0)];
  assert.equal(historical(detail,matches)[0].own_initial.score,.5);
  assert.equal(historical(detail,matches,{replicate:'1'})[0].own_initial.score,1);
  assert.equal(historical(detail,matches,{replicate:'2'})[0].own_initial.score,0);
  assert.equal(historical(detail,matches,{opponent:'b'})[0].own_initial.score,null);
  assert.equal(historical(detail,matches,{opponent:'b'})[0].previous_pool.score,0);
}
console.log('Opponent targeting checks passed: reference cohorts, historical parents/pools and selected repetitions.');
