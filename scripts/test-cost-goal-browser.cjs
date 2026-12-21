/* Synthetic goal UI, cumulative API spend and PNG contracts; no paid calls. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),artifacts=process.env.ARENA_UI_ARTIFACTS||path.join(root,'runs','cost-goal-browser');
async function main(){
  fs.mkdirSync(artifacts,{recursive:true});
  const server=spawn(process.env.ARENA_UI_TEST_PYTHON||'python',[path.join(__dirname,'progression-browser-fixture.py')],{cwd:root,env:{...process.env,PYTHONUTF8:'1'},stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    const url=await new Promise((resolve,reject)=>{
      let output='';const timer=setTimeout(()=>reject(Error('Fixture startup timed out')),20000);
      server.stdout.on('data',chunk=>{output+=chunk;if(output.includes('\n')){clearTimeout(timer);resolve(JSON.parse(output.split('\n')[0]).url);}});
      server.once('exit',code=>{clearTimeout(timer);reject(Error('Fixture exited '+code));});
    });
    browser=await chromium.launch({headless:true,...(process.env.ARENA_BROWSER_EXECUTABLE?{executablePath:process.env.ARENA_BROWSER_EXECUTABLE}:{})});
    const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url+'/#view=run&run=progression&tab=summary');
    await page.waitForFunction(()=>S.overviewProgression?.length&&document.querySelector('#cost-to-beat'));
    assert.equal((await page.request.get(url+'/cost-to-beat.js')).status(),200);
    const progression=page.locator('#results-progression');
    const exportInfo=locator=>locator.evaluate(node=>{
      const {svg,width,height}=prepareChartImage(node,node.querySelector('h2,h3').textContent,['unwanted context'],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
      return {width,height,title:doc.querySelector('h1').textContent,subtitle:doc.querySelector('article > p').textContent,text:doc.documentElement.textContent,goalControls:!!doc.querySelector('.cost-goal-controls'),progressionControls:!!doc.querySelector('.progression-choice'),evidence:!!doc.querySelector('.cost-goal-evidence')};
    });
    for(const mode of ['match_score','own_initial','own_previous','previous_pool','score_change','reference_score','reference_gain']){
      await page.getByLabel('Progression comparison',{exact:true}).selectOption(mode);
      const info=await exportInfo(progression);
      assert.equal(info.title,'Progression - Synthetic progression');
      assert.equal(info.subtitle,await progression.locator('.chart-subtitle').innerText());
      assert(!info.subtitle.includes('historical comparisons and reference gains')&&!info.subtitle.includes('unwanted'));
      assert(!info.progressionControls,'PNG excludes the comparison picker and its orphan label');
    }
    await page.getByLabel('Analysis',{exact:true}).selectOption('goal');
    const goal=page.locator('#cost-to-beat'),resources=page.locator('.resource-chart');
    const values=()=>page.evaluate(()=>costToBeatData(S.detail).rows.map(r=>({model:r.model,status:r.status,generation:r.generation,cost:Number(r.cost.value?.toFixed(6)),partial:r.cost.partial})));
    assert.deepEqual(await values(),[{model:'a',status:'reached',generation:2,cost:2.2,partial:false},{model:'b',status:'not_reached',generation:null,cost:.5,partial:false}]);
    const goalInfo=await exportInfo(goal);
    assert.equal(goalInfo.title,'Cost to beat - Synthetic progression');
    assert(goalInfo.subtitle.includes('each of:')&&goalInfo.subtitle.includes('fixed-rush'));
    assert(goalInfo.text.includes('Reached · R3')&&goalInfo.text.includes('Not reached · R3'));
    assert(!goalInfo.goalControls,'PNG excludes the opponent and threshold controls');
    assert(!goalInfo.evidence&&goalInfo.height<260&&goalInfo.width<=700,'Compact PNG keeps short rows, totals and outcomes without strategy details');
    const measure=page.getByLabel('Resources to beat measure',{exact:true});
    await measure.selectOption('time');
    assert.match(await goal.locator('[data-goal-model=a] .cost-goal-amount').innerText(),/5 s/);
    assert.equal((await exportInfo(goal)).title,'Time to beat - Synthetic progression');
    await measure.selectOption('tools');
    assert.match(await goal.locator('[data-goal-model=a] .cost-goal-amount').innerText(),/15 calls/);
    await measure.selectOption('tokens');
    assert.match(await goal.locator('[data-goal-model=a] .cost-goal-amount').innerText(),/Unknown/,'Missing token usage never becomes zero');
    await page.evaluate(()=>{
      window.originalGoalSessions=structuredClone(S.detail.sessions);
      for(const session of S.detail.sessions)Object.assign(session,{token_usage_known:true,input_tokens:100,output_tokens:20,test_matches:2,replay_reads:1});
      refreshCostToBeat();
    });
    for(const [metric,text] of [['tokens','600 tokens'],['tests','10 fights'],['replays','5 reads']]){
      await measure.selectOption(metric);
      assert((await goal.locator('[data-goal-model=a] .cost-goal-amount').innerText()).includes(text));
    }
    await page.evaluate(()=>{delete S.detail.sessions.find(s=>s.model==='a').replay_reads;refreshCostToBeat();});
    assert.match(await goal.locator('[data-goal-model=a] .cost-goal-amount').innerText(),/4 reads \+/,'Known subtotal remains visibly partial');
    const archived=await page.evaluate(()=>goalResourceTotals([{calls:1,status:'submitted',token_usage_known:true,input_tokens:100,output_tokens:20,
      cost_spent:'.5',discarded_attempt_cost_usd:'.2',attempt:1,wall_seconds:30,steps:3,test_matches:2,replay_reads:1,
      discarded_resources:Object.fromEntries(Object.entries({wall_seconds:60,steps:5,test_matches:4,replay_reads:2,input_tokens:500,output_tokens:50}).map(([key,value])=>[key,{value,partial:false}]))}]));
    assert.deepEqual(Object.fromEntries(Object.entries(archived).map(([key,value])=>[key,value.value])),{cost:.7,tokens:670,time:90,tools:8,tests:6,replays:3});
    assert(Object.values(archived).every(value=>!value.partial),'Archived attempts are included exactly once');
    await page.evaluate(()=>{S.detail.sessions=window.originalGoalSessions;refreshCostToBeat();});
    await measure.selectOption('cost');
    await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
    await page.getByLabel('Resource chart display',{exact:true}).selectOption('bars');
    for(const view of ['bars','points']){
      await page.getByLabel('Resource chart display',{exact:true}).selectOption(view);
      const info=await exportInfo(resources);
      assert(info.title.endsWith(' - Synthetic progression'));
      assert.equal(info.subtitle,'Against other models');
    }
    assert.equal((await exportInfo(page.locator('#model-usage-cost'))).title,'Total estimated API cost - Synthetic progression');
    await page.getByLabel('Score against',{exact:true}).selectOption('fixed-passive');
    assert.equal((await exportInfo(resources)).subtitle,'Against fixed-passive');
    await page.getByLabel('Analysis',{exact:true}).selectOption('goal');
    await goal.locator('.cost-goal-picker > summary').click();
    const capture=async(locator,name)=>{
      await locator.evaluate(node=>{
        node.scrollIntoView({block:'start'});
        const sticky=[...document.querySelectorAll('header,#run-filters')].filter(el=>['sticky','fixed'].includes(getComputedStyle(el).position));
        window.scrollBy(0,-Math.max(0,...sticky.map(el=>el.getBoundingClientRect().bottom))-12);
      });
      await locator.screenshot({path:path.join(artifacts,name)});
    };
    await goal.getByRole('button',{name:'Clear',exact:true}).click();
    assert(await goal.getByRole('button',{name:'Export PNG',exact:true}).isDisabled());
    assert.equal(await goal.locator('[name=cost-goal-target]:checked').count(),0);
    await goal.locator('[name=cost-goal-target][value=b]').check();
    assert.deepEqual((await values()).map(row=>[row.model,row.generation,row.cost]),[['a',1,1]],'LLM target uses contemporaneous tournament opponents');
    await goal.locator('[name=cost-goal-target][value=fixed-passive]').check();
    assert.equal((await values())[0].generation,2,'A model plus a fixed reference must each be beaten');
    await goal.locator('[name=cost-goal-target][value=b]').uncheck();
    await goal.locator('[name=cost-goal-target][value=fixed-rush]').check();
    assert.equal(await goal.locator('[name=cost-goal-target]:checked').count(),2);
    assert.equal((await values())[0].generation,2);
    await page.getByLabel('Goal score threshold',{exact:true}).selectOption('0.75');
    assert.equal((await values())[0].cost,2.2);
    // Recorded spend from unsuccessful/discarded attempts remains in the total.
    await page.evaluate(()=>{
      S.detail.sessions.push({id:'failed-spend',model:'a',generation:1,replicate:1,condition:'feedback',calls:1,status:'generation_failed',cost_spent:'.15',discarded_attempt_cost_usd:'.25'});
      refreshCostToBeat();
    });
    assert.equal((await values())[0].cost,2.6);
    await page.evaluate(()=>{S.detail.sessions.at(-1).in_flight=true;refreshCostToBeat();});
    assert.equal((await values())[0].partial,true);
    await page.evaluate(()=>{S.detail.sessions.pop();refreshCostToBeat();});
    await page.getByLabel('Competition round',{exact:true}).selectOption('2');
    assert.equal((await values()).find(row=>row.model==='a').status,'not_reached');
    assert.equal((await values()).find(row=>row.model==='a').cost,1,'Earlier rounds stay in the cumulative budget');
    await page.getByLabel('Competition round',{exact:true}).selectOption('');
    await goal.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    await page.getByLabel('Goal score threshold',{exact:true}).selectOption('0.5');
    assert(await goal.evaluate(node=>node===document.fullscreenElement||node.classList.contains('chart-expanded')));
    const download=page.waitForEvent('download');
    await goal.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await download).saveAs(path.join(artifacts,'cost-to-beat-export.png'));
    await measure.selectOption('time');
    const timeDownload=page.waitForEvent('download');
    await goal.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await timeDownload).saveAs(path.join(artifacts,'time-to-beat-export.png'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    await goal.locator('.cost-goal-picker > summary').click();
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1000});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Goal UI overflow at '+width);
      await capture(goal,`cost-to-beat-${width}.png`);
      await capture(progression,`progression-${width}.png`);
      await capture(progression.locator('.overview-section-head'),`progression-heading-${width}.png`);
      await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
      await capture(resources,`costs-${width}.png`);
      await page.getByLabel('Analysis',{exact:true}).selectOption('goal');
    }
    const mobile=await exportInfo(goal);assert(mobile.text.includes('Reached · R3')&&mobile.text.includes('fixed-rush'));
    assert.equal(mobile.width,goalInfo.width,'Compact PNG width is independent of viewport');
    await page.evaluate(()=>navigate('dashboard'));await page.waitForFunction(()=>S.view==='dashboard');
    await page.evaluate(()=>navigate('run',{run:'progression',tab:'summary'}));
    await goal.waitFor({state:'attached'});
    assert.deepEqual(await page.evaluate(()=>costToBeatTargets(S.detail)),['fixed-passive','fixed-rush'],'Targets persist per run');
    assert.equal(await page.evaluate(()=>overviewSettings().costGoalMetric),'time','Selected resource persists per run');
    assert.deepEqual(errors,[]);
    console.log('Goal browser checks passed: progression/cost titles and comparison-only exports, cumulative multi-opponent goals, six resources, compact exports, archived counters, threshold, incomplete totals, failed/discarded spend, round limits, fullscreen, PNG, navigation and mobile.');
  }finally{await browser?.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
