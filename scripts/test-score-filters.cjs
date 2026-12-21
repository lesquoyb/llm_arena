/* Benchmark-wide opponent score filters and model visibility in matrix PNGs. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),artifacts=process.env.ARENA_UI_ARTIFACTS||path.join(root,'runs','score-browser');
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
    await page.waitForFunction(()=>S.overviewProgression?.length&&document.querySelector('[aria-label="Score against"]'));
    const target=page.getByLabel('Score against',{exact:true}),matrix=page.locator('#results-confrontations');
    const data=()=>page.evaluate(()=>{const data=overviewData(S.detail);return{models:data.models.map(row=>[row.model,row.score,row.completed]),history:data.history.map(row=>[row.model,row.generation,row.score]),sessions:data.sessions.map(row=>row.model)};});
    const original=await data();
    const coverage=()=>page.evaluate(()=>matrixCoverage(overviewData(S.detail)));
    assert.deepEqual(await coverage(),{fights:10,failed:0,rounds:3,seeds:1,unknownSeeds:false,repetitions:[1,1]});
    assert.equal(await matrix.locator('[data-matrix-summary]').innerText(),'Results from 3 rounds');
    assert.equal(await matrix.locator('[data-matrix-total]').innerText(),'10 fights');
    assert.match(await matrix.locator('h2').innerText(),/^Match matrix - .+/);
    const openModels=async()=>{if(!await matrix.locator('.matrix-visibility').evaluate(node=>node.open))await matrix.locator('.matrix-visibility > summary').click();};
    await openModels();
    await matrix.locator('[name=matrix-model][value=a]').uncheck();
    assert.equal((await coverage()).fights,0);
    assert(await matrix.getByRole('button',{name:'Export PNG',exact:true}).isDisabled(),'No pair remains in a two-model matrix');
    assert.deepEqual((await data()).models,original.models,'Matrix visibility never changes scores');
    await matrix.getByRole('button',{name:'Show all',exact:true}).click();
    assert(await matrix.locator('[name=matrix-model][value=a]').isChecked());
    await target.selectOption('fixed-passive');
    assert.equal(await page.getByLabel('Overview matches',{exact:true}).inputValue(),'evaluation','A baseline reference automatically selects its recorded evaluations');
    const against=await data();
    assert.equal((await coverage()).fights,68,'Matrix totals do not follow the separate opponent-score filter');
    assert.deepEqual(against.models,[['a',.6,10],['b',.5,10]]);
    assert.equal(await page.locator('#results-ranking h2').innerText(),'Model ranking - Synthetic progression');
    assert.match(await page.locator('#results-progression').innerText(),/Score by round/);
    await openModels();
    await matrix.locator('[name=matrix-model][value=a]').uncheck();
    assert.equal((await coverage()).fights,30,'Only the displayed pairs enter matrix totals');
    const exportMatrix=async()=>matrix.evaluate(node=>{
      const {svg}=prepareChartImage(node,'Matrix',[],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
      return [...doc.querySelectorAll('.overview-matrix th abbr')].map(node=>node.getAttribute('title'));
    });
    assert(!(await exportMatrix()).includes('a'));
    assert((await exportMatrix()).includes('b'));
    const matrixExport=await matrix.evaluate(node=>prepareChartImage(node,'Matrix',[],chartExportCaption(node)).svg);
    assert(matrixExport.includes('Reference test results over 3 rounds')&&matrixExport.includes('30 fights'));
    assert(matrixExport.includes('Repetitions per model')&&matrixExport.includes('Seeds tested'));
    assert(!matrixExport.includes('Each cell')&&!matrixExport.includes('Read the row'));
    const footerLayout=await matrix.evaluate(node=>{
      const sample=node.cloneNode(true);
      sample.querySelector('[data-matrix-total] strong').textContent='155508 fights';
      const values=sample.querySelectorAll('[data-matrix-coverage] dd');
      values[0].textContent='6';values[1].textContent='12';
      const {svg}=prepareChartImage(sample,'Matrix',[],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
      const article=document.importNode(doc.querySelector('article'),true);
      Object.assign(article.style,{position:'fixed',left:'-100000px',top:'0'});
      document.body.append(article);
      try {
        const coverage=article.querySelector('[data-matrix-coverage]'),total=article.querySelector('[data-matrix-total]');
        return {height:coverage.getBoundingClientRect().height,offset:Math.abs(coverage.getBoundingClientRect().top-total.getBoundingClientRect().top),
          labelsInline:[...coverage.children].every(field=>field.getBoundingClientRect().height<=20),
          noOverlap:article.querySelector('.matrix-legend').getBoundingClientRect().top>=coverage.getBoundingClientRect().bottom,
          noWrap:[...coverage.querySelectorAll('[data-matrix-field]')].every(field=>getComputedStyle(field).whiteSpace==='nowrap')};
      } finally {article.remove();}
    });
    assert(footerLayout.height<=20&&footerLayout.offset<4&&footerLayout.labelsInline,'Export keeps repetition/seed values on the same line as their labels and fight total');
    assert(footerLayout.noWrap&&footerLayout.noOverlap,'Multi-digit seed count cannot wrap into the legend');
    const footerDownload=page.waitForEvent('download');
    await matrix.evaluate(node=>{
      const sample=node.cloneNode(true);
      const names=['mistral-codestral-latest','mistral-ministral-14b-latest','mistral-ministral-3b-latest','mistral-ministral-8b-latest','ollama-qwen3-5-4b'];
      const matrix=names.flatMap(who=>names.map(other=>({who,other,score:.27,wins:2452,draws:3427,losses:9565,completed:15444,failures:0,entrants:new Set([who]),opponents:new Set([other]),stages:new Set(['.'])})));
      const template=document.createElement('template');template.innerHTML=overviewMatrix({scope:overviewSettings(),matrix});
      sample.querySelector('.overview-matrix-wrap').replaceWith(template.content.querySelector('.overview-matrix-wrap'));
      sample.querySelector('[data-matrix-total] strong').textContent='155508 fights';
      const values=sample.querySelectorAll('[data-matrix-coverage] dd');values[0].textContent='6';values[1].textContent='12';
      return exportChartPng(sample,{title:'Synthetic matrix footer',context:[],caption:chartExportCaption(node),name:'matrix-footer'});
    });
    await (await footerDownload).saveAs(path.join(artifacts,'matrix-footer.png'));
    await page.getByLabel('Matrix grouping',{exact:true}).selectOption('versions');
    assert.equal((await coverage()).fights,34,'Strategy grouping also includes its displayed same-model comparisons');
    assert(!await matrix.locator('tbody th').evaluateAll(nodes=>nodes.some(node=>node.textContent.trim().startsWith('a'))),'Hidden models remain hidden in strategy-version grouping');
    await matrix.getByRole('button',{name:'Show all',exact:true}).click();
    assert(await matrix.locator('[name=matrix-model][value=a]').isChecked());
    await matrix.getByRole('button',{name:'Hide all',exact:true}).click();
    assert.equal(await matrix.locator('[name=matrix-model]:checked').count(),0);
    assert(await matrix.getByRole('button',{name:'Export PNG',exact:true}).isDisabled());
    await matrix.getByRole('button',{name:'Show all',exact:true}).click();
    const identity=await page.evaluate(()=>{
      const saved=overviewSettings().matrixHidden;
      const data={scope:{matrix:'models'},matrix:[{who:'model-r1',other:'b'}]};
      const models=matrixModels(data);
      overviewSettings().matrixHidden=['model-r1'];
      const remaining=matrixVisibleRows(data).length;
      overviewSettings().matrixHidden=saved;
      return {models,remaining};
    });
    assert(identity.models.includes('model-r1'),'A model name ending in -r1 is not a strategy version');
    assert.equal(identity.remaining,0);
    await page.getByLabel('Matrix grouping',{exact:true}).selectOption('models');
    // Both native and fallback fullscreen preserve the picker and its selection.
    await matrix.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    await openModels();await matrix.locator('[name=matrix-model][value=a]').uncheck();
    assert(await page.evaluate(()=>!!document.fullscreenElement||!!document.querySelector('.chart-expanded')));
    const downloaded=page.waitForEvent('download');
    await matrix.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await downloaded).saveAs(path.join(artifacts,'matrix-hidden.png'));
    assert(!(await exportMatrix()).includes('a'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    await matrix.evaluate(node=>node.requestFullscreen=undefined);
    await matrix.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>!!document.querySelector('.chart-expanded'));
    await openModels();await matrix.locator('[name=matrix-model][value=a]').check();
    assert(await matrix.evaluate(node=>node.classList.contains('chart-expanded')));
    await matrix.getByRole('button',{name:'Exit full screen',exact:true}).click();
    assert(!await page.locator('body').evaluate(node=>node.classList.contains('chart-focus-open')));
    // Prices and error counts use the same scored strategies, not unrelated versions.
    await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
    await page.waitForFunction(()=>S.overviewFaults?.sessions?.length===10);
    const points=await page.evaluate(()=>overviewResourcePoints(S.detail,overviewData(S.detail)).map(row=>({model:row.model,score:row.score,cost:row.cost,errors:row.errors,compilations:row.compilations})));
    assert.deepEqual(points.map(row=>({...row,cost:Number(row.cost.toFixed(8))})),[{model:'a',score:.6,cost:.44,errors:2,compilations:1},{model:'b',score:.5,cost:.1,errors:0,compilations:0}]);
    const resources=page.locator('.resource-chart');
    await resources.locator('[data-resource-axis]').selectOption('cost');
    assert.equal(await resources.locator('circle').count(),2);
    await resources.locator('[data-resource-axis]').selectOption('errors');
    assert.equal(await resources.locator('circle').count(),2,'Zero errors remain measurable in XY');
    const exported=await resources.evaluate(node=>prepareChartImage(node,'Score vs errors',[scoreBasisLabel()],chartExportCaption(node)).svg);
    assert(exported.includes('Against fixed-passive'));
    await page.getByLabel('Analysis',{exact:true}).selectOption('complexity');
    await page.getByLabel('AI complexity display',{exact:true}).selectOption('points');
    assert.equal(await page.locator('.complexity-scatter circle').count(),2);
    const lineage=await page.evaluate(()=>[...lineageScores()].map(([id,row])=>[id,row.points/row.completed]));
    assert(lineage.some(([id,score])=>id==='a-r0'&&score===0));
    assert(lineage.some(([id,score])=>id==='a-r0-g2-feedback'&&score===1));
    await page.getByLabel('Progression comparison',{exact:true}).selectOption('reference_gain');
    assert.deepEqual(await page.evaluate(()=>learningProgressionData(S.detail,'reference_gain').history.filter(row=>row.model==='a').map(row=>row.score)),[0,.5,.5,1,1]);
    await page.getByLabel('Progression comparison',{exact:true}).selectOption('match_score');
    await target.selectOption('b');
    assert.equal(await page.getByLabel('Overview matches',{exact:true}).inputValue(),'competition');
    assert.deepEqual((await data()).models,[['a',.8,10]]);
    assert((await data()).sessions.every(model=>model==='a'));
    await target.selectOption('');
    assert.deepEqual((await data()).models,original.models,'Overall restores original scores');
    await target.selectOption('fixed-passive');
    await page.getByLabel('Competition round',{exact:true}).selectOption('2');
    await page.waitForFunction(()=>document.querySelector('[data-matrix-total]')?.textContent.includes('28 fights'));
    assert.equal((await coverage()).rounds,1);
    assert.equal(await matrix.locator('[data-matrix-summary]').innerText(),'Results from 1 round');
    await page.getByLabel('Competition round',{exact:true}).selectOption('');
    await page.waitForFunction(()=>document.querySelector('[data-matrix-total]')?.textContent.includes('68 fights'));
    // Ranking visibility preserves the measured scores and original rank numbers.
    const ranking=page.locator('#results-ranking');
    const openRankingModels=async()=>{if(!await ranking.locator('.ranking-visibility').evaluate(node=>node.open))await ranking.locator('.ranking-visibility > summary').click();};
    await openRankingModels();
    await ranking.locator('[name=ranking-model][value=a]').uncheck();
    assert.equal(await ranking.locator('.overview-ranking > li').count(),1);
    assert.equal(await ranking.locator('.overview-rank').innerText(),'2');
    assert.match(await ranking.locator('.overview-rank-body').innerText(),/50%/);
    assert.deepEqual((await data()).models,against.models);
    assert.equal((await coverage()).fights,68,'Ranking masks are independent of matrix masks');
    const rankingExport=await ranking.evaluate(node=>{
      const {svg}=prepareChartImage(node,'Model ranking',[],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
      return {names:[...doc.querySelectorAll('.overview-rank-body strong[title]')].map(n=>n.getAttribute('title')),rank:doc.querySelector('.overview-rank').textContent,evidence:!!doc.querySelector('.rank-evidence')};
    });
    assert.deepEqual(rankingExport,{names:['b'],rank:'2',evidence:true});
    await ranking.getByLabel('Compact',{exact:true}).check();
    assert(!await ranking.locator('.rank-evidence').isVisible(),'Compact ranking hides fight/version counts');
    assert.equal(await ranking.locator('.chart-subtitle').innerText(),'Against fixed-passive');
    const compactExport=await ranking.evaluate(node=>{
      const {svg}=prepareChartImage(node,node.querySelector('h2').textContent,['Synthetic progression','3 rounds','Fixed baseline'],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(svg,'image/svg+xml');
      return {title:doc.querySelector('h1').textContent,evidence:!!doc.querySelector('.rank-evidence'),subtitle:doc.querySelector('article > p').textContent,names:[...doc.querySelectorAll('.overview-rank-body strong[title]')].map(n=>n.getAttribute('title'))};
    });
    assert.deepEqual(compactExport,{title:'Model ranking - Synthetic progression',evidence:false,subtitle:'Against fixed-passive',names:['b']});
    const rankingDownload=page.waitForEvent('download');
    await ranking.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await rankingDownload).saveAs(path.join(artifacts,'ranking-hidden.png'));
    await ranking.screenshot({path:path.join(artifacts,'ranking-hidden-desktop.png')});
    await ranking.getByLabel('Compact',{exact:true}).uncheck();
    assert(await ranking.locator('.rank-evidence').isVisible(),'Expanded ranking restores fight/version counts');
    await ranking.getByRole('button',{name:'Hide all',exact:true}).click();
    assert.equal(await ranking.locator('.overview-ranking > li').count(),0);
    assert(await ranking.getByRole('button',{name:'Export PNG',exact:true}).isDisabled());
    assert.equal(await ranking.locator('[name=ranking-model]:checked').count(),0);
    await ranking.getByRole('button',{name:'Show all',exact:true}).click();
    assert.equal(await ranking.locator('[name=ranking-model]:checked').count(),2);
    await ranking.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    await openRankingModels();await ranking.locator('[name=ranking-model][value=a]').uncheck();
    assert(await ranking.evaluate(node=>node===document.fullscreenElement||node.classList.contains('chart-expanded')));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    await page.evaluate(()=>navigate('dashboard'));
    await page.waitForFunction(()=>S.view==='dashboard');
    await page.evaluate(()=>navigate('run',{run:'progression',tab:'summary'}));
    await ranking.locator('.overview-ranking > li').waitFor();
    assert.equal(await ranking.locator('.overview-rank').innerText(),'2','Ranking mask survives navigation');
    await target.selectOption('b');
    assert(await ranking.getByRole('button',{name:'Export PNG',exact:true}).isDisabled(),'Hidden candidate stays hidden after score changes');
    await target.selectOption('fixed-passive');
    assert.equal(await ranking.locator('.overview-rank').innerText(),'2');
    await openRankingModels();await ranking.getByRole('button',{name:'Show all',exact:true}).click();
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1000});
      await page.evaluate(()=>document.activeElement?.blur());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflow at '+width);
      await matrix.screenshot({path:path.join(artifacts,`matrix-context-${width}.png`)});
      await page.screenshot({path:path.join(artifacts,`opponent-scores-${width}.png`),fullPage:true});
    }
    const counted=await page.evaluate(()=>{
      const state=overviewSettings(),saved=state.matrixHidden;state.matrixHidden=[];
      const make=(stage,ids,seeds,count,failed,reps)=>({match:{stage,sides:ids,seeds,count,result:{status:failed?'failed':'completed'}},
        entries:[{id:ids[0],model:'a',replicate:reps[0],side:0},{id:ids[1],model:'b',replicate:reps[1],side:1}]});
      const data={scope:{matrix:'models'},matrix:[{who:'a',other:'b'},{who:'b',other:'a'}],matrixSelected:[
        make('tournament',['a-r0','b-r0'],[101,202],4,false,[0,0]),
        make('g1-tournament',['a-r1','b-r0'],[202,303],2,true,[1,0])]};
      const actual=matrixCoverage(data),text=matrixCoverageText(data),details=matrixCoverageDetails(data),total=matrixFightTotal(data);
      delete data.matrixSelected[1].match.seeds;
      const partial=matrixCoverageDetails(data);
      state.matrixHidden=saved;
      return {actual,text,details,total,partial};
    });
    assert.deepEqual(counted.actual,{fights:6,failed:2,rounds:2,seeds:3,unknownSeeds:false,repetitions:[2,1]});
    assert.equal(counted.text,'Results from 2 rounds');
    assert.match(counted.details,/1–2.*Seeds tested.*3/);
    assert.match(counted.total,/6 fights.*2 failed/);
    assert.match(counted.partial,/2 known/);
    // Twelve long model names fit on desktop; exported names use their own width.
    await page.setViewportSize({width:1440,height:1000});
    const names=await page.evaluate(()=>{
      const names=Array.from({length:12},(_,i)=>i===0?'short':`synthetic-long-provider-model-${String(i+1).padStart(2,'0')}-reasoning-high`);
      S.detail=structuredClone(S.detail);
      S.detail.metadata.config.models=names.map(id=>({id,provider:'openai',model:id}));
      overviewSettings().matrix='models';overviewSettings().matrixHidden=[];
      const cells=names.flatMap(who=>names.map(other=>({who,other,score:.75,wins:7,draws:1,losses:2,completed:10,failures:0,
        entrants:new Set([who]),opponents:new Set([other]),stages:new Set(['.'])})));
      LiveDOM.replace(document.querySelector('#results-confrontations'),confrontationsPanel({scope:overviewSettings(),matrix:cells}));
      return names;
    });
    const dimensions=await matrix.locator('.overview-matrix-wrap').evaluate(node=>({
      scroll:node.scrollWidth,available:node.clientWidth,
      rowHeight:node.querySelector('tbody tr').getBoundingClientRect().height,
      headerTops:[...node.querySelectorAll('thead th abbr')].map(n=>n.getBoundingClientRect().top),
    }));
    assert(dimensions.scroll<=dimensions.available+1,'Twelve models fit without horizontal scrolling on desktop');
    assert(dimensions.rowHeight<=66,'Matrix cells stay compact');
    assert(Math.max(...dimensions.headerTops)-Math.min(...dimensions.headerTops)<1,'Short and wrapped headers start at the same height');
    await matrix.locator('.overview-matrix-wrap').screenshot({path:path.join(artifacts,'matrix-dense-desktop.png')});
    const exportedMatrix=()=>matrix.evaluate(node=>{
      const image=prepareChartImage(node,'Synthetic dense matrix',[],chartExportCaption(node));
      const doc=new DOMParser().parseFromString(image.svg,'image/svg+xml');
      const headers=[...doc.querySelectorAll('.overview-matrix thead th abbr')];
      return {width:image.width,names:headers.map(header=>header.textContent.trim()),fontSizes:headers.map(header=>parseFloat(header.style.fontSize)),alignment:headers.map(header=>header.parentElement.style.verticalAlign)};
    });
    const desktopExport=await exportedMatrix();
    assert.deepEqual(desktopExport.names,names);
    assert(desktopExport.fontSizes.every(size=>size>=12),'Export header text stays readable');
    assert(desktopExport.alignment.every(value=>value==='top'),'PNG headers align at the top too');
    await page.setViewportSize({width:390,height:1000});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Dense matrix scroll stays internal');
    const mobileExport=await exportedMatrix();
    assert.deepEqual(mobileExport,desktopExport,'Export names and dimensions are independent of viewport');
    const denseDownload=page.waitForEvent('download');
    await matrix.getByRole('button',{name:'Export PNG',exact:true}).click();
    await (await denseDownload).saveAs(path.join(artifacts,'matrix-dense-export.png'));
    assert.deepEqual(errors,[]);
    console.log('Score filter browser checks passed: ranking/matrix masks and PNGs, original ranks, navigation, matrix context and top-aligned headers, density, native/fallback fullscreen, global/opponent scores, prices/errors, complexity, lineages, reference gain, reset and mobile.');
  }finally{await browser?.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
