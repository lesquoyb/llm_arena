/* Primary progression modes and full-width fullscreen charts on a real local server. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),artifacts=process.env.ARENA_UI_ARTIFACTS||path.join(root,'runs','progression-browser');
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
    await page.waitForFunction(()=>S.overviewProgression?.length&&document.querySelector('#results-progression select'));
    assert.equal((await page.request.get(url+'/reference-progress.js')).status(),200);
    const chart=page.locator('#results-progression'),comparison=page.getByLabel('Progression comparison',{exact:true});
    assert.equal(await comparison.inputValue(),'match_score');
    assert(await comparison.isVisible(),'Modes are visible beside the ranking');
    assert.equal(await page.getByLabel('Analysis',{exact:true}).inputValue(),'goal');
    for(const mode of ['own_initial','own_previous','previous_pool','score_change']){
      await comparison.selectOption(mode);
      assert(await chart.locator('svg.overview-evolution').count()>0,mode+' has a chart');
      for(const display of ['lines','latest','bars']){
        await page.getByLabel('Learning progress display',{exact:true}).selectOption(display);
        assert(display==='latest'?await chart.locator('#overview-evolution-chart table').count()>0:await chart.locator('svg.overview-evolution').count()>0);
      }
    }
    await comparison.selectOption('reference_score');
    const referenceScores=await page.evaluate(()=>learningProgressionData(S.detail,'reference_score').history.filter(row=>row.model==='a').map(row=>[row.generation,row.score,row.complete]));
    assert.deepEqual(referenceScores,[[0,0,true],[1,.5,true],[1,.5,true],[2,1,true],[2,1,true]]);
    const ranking=await page.locator('#results-ranking').innerText();
    await comparison.selectOption('reference_gain');
    assert.equal(await page.locator('#results-ranking').innerText(),ranking,'Metric changes preserve ranking');
    await chart.locator('.chart-method > summary').click();
    assert.match(await chart.innerText(),/first comparable round/);
    await chart.locator('.chart-method > summary').click();
    const gains=await page.evaluate(()=>learningProgressionData(S.detail,'reference_gain').history.filter(row=>row.model==='a').map(row=>[row.generation,row.score,row.baselineGeneration]));
    assert.deepEqual(gains,[[0,0,0],[1,.5,0],[1,.5,0],[2,1,0],[2,1,0]]);
    await page.getByLabel('Learning progress display',{exact:true}).selectOption('lines');
    const line=chart.locator('#overview-evolution-chart svg');
    const width=await line.evaluate(node=>Number(node.dataset.plotWidth));
    await page.setViewportSize({width:1024,height:1080});
    await page.waitForFunction(previous=>Number(document.querySelector('#overview-evolution-chart svg').dataset.plotWidth)!==previous,width);
    assert.match(await line.getAttribute('aria-label'),/Model scores/);
    const legend=chart.locator('.overview-legend [role=button]').first();
    await legend.focus();await page.keyboard.press('Enter');
    assert.equal(await legend.getAttribute('aria-pressed'),'false');
    await page.keyboard.press('Enter');
    const download=page.waitForEvent('download');
    await chart.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await download).saveAs(path.join(artifacts,'reference-gain-export.png'));
    const exported=await chart.evaluate(node=>prepareChartImage(node,'Gain',[],chartExportCaption(node)).svg);
    assert(exported.includes('percentage points')&&exported.includes('first complete comparable round'));
    await page.getByLabel('Competition model',{exact:true}).selectOption('a');
    await page.waitForFunction(()=>learningProgressionData(S.detail,'reference_gain').history.every(row=>row.model==='a')&&document.querySelectorAll('#results-progression .overview-legend span').length===1);
    await page.getByLabel('Competition round',{exact:true}).selectOption('2');
    await page.waitForFunction(()=>document.querySelectorAll('#overview-evolution-chart circle').length===2);
    const filtered=await page.evaluate(()=>learningProgressionData(S.detail,'reference_gain').history.map(row=>[row.generation,row.score,row.baselineGeneration]));
    assert.deepEqual(filtered,[[1,.5,0],[1,.5,0]],'Round filter must retain the earlier baseline');
    await page.getByLabel('Competition round',{exact:true}).selectOption('');
    await page.waitForFunction(()=>document.querySelectorAll('#overview-evolution-chart circle').length===5);
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1000});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Progression overflow at '+width);
      await page.screenshot({path:path.join(artifacts,`reference-progression-${width}.png`),fullPage:true});
    }
    await page.setViewportSize({width:2560,height:1440});
    await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
    await page.locator('[data-resource-axis]').selectOption('ops');
    const resources=page.locator('.resource-chart');
    await resources.locator('.chart-method > summary').click();
    await resources.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    await page.waitForFunction(()=>{
      const svg=document.querySelector('.resource-chart .resource-scatter');
      return svg&&Number(svg.dataset.plotWidth)>2300;
    });
    const dimensions=await resources.evaluate(node=>({outer:node.clientWidth,method:node.querySelector('.chart-method > div').getBoundingClientRect().width,plot:node.querySelector('.resource-scatter').getBoundingClientRect().width}));
    assert(dimensions.method>dimensions.outer*.9,'Explanation uses fullscreen width');
    assert(dimensions.plot>dimensions.outer*.9,'Plot uses fullscreen width');
    await page.screenshot({path:path.join(artifacts,'resources-fullscreen.png')});
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    await comparison.selectOption('match_score');
    await chart.locator('.chart-method > summary').click();
    await chart.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    const full=await chart.evaluate(node=>({outer:node.clientWidth,note:node.querySelector('.chart-note').getBoundingClientRect().width,method:node.querySelector('.chart-method > div').getBoundingClientRect().width}));
    assert(full.note>full.outer*.9&&full.method>full.outer*.9,'Progression notes and methods also use full width');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors,[]);
    console.log('Progression browser checks passed: all historical modes in primary chart, reference-only scores/gains, filters, baseline retention, legends, exports, mobile and full-width fullscreen plots/explanations.');
  }finally{await browser?.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
