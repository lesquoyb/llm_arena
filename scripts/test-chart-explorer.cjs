/* One active analysis, common controls and retained scientific views. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),artifacts=process.env.ARENA_UI_ARTIFACTS||path.join(root,'runs','chart-explorer-browser');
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
    await page.waitForFunction(()=>S.overviewProgression?.length&&document.querySelector('[data-chart-explorer-select]'));
    const analysis=page.getByLabel('Analysis',{exact:true}),explorer=page.locator('[data-chart-explorer=run-analysis]');
    const choices=await analysis.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value));
    assert.deepEqual(choices,['goal','resources','total-cost','total-tokens','variability','complexity','lineages','length','errors']);
    assert.equal(await explorer.locator(':scope > [data-chart-pane]:visible').count(),1);
    const scales=await page.evaluate(()=>[niceChartScale(15,4,{integer:true}),niceChartScale(3.2,4,{integer:true}),niceChartScale(.037)]);
    assert.deepEqual(scales.map(scale=>scale.ticks),[[0,5,10,15],[0,1,2,3,4],[0,.01,.02,.03,.04]],'Axes use natural steps without rounding tick positions');
    await analysis.selectOption('resources');
    await page.getByLabel('Resource chart display',{exact:true}).selectOption('bars');
    const price=page.locator('.resource-chart').getByLabel('Price decimals',{exact:true});
    await price.selectOption('1');
    assert((await page.locator('.resource-chart .resource-amount').allTextContents()).some(text=>text.includes('$0.4')));
    assert(Math.abs(await page.evaluate(()=>overviewResourcePoints(S.detail,overviewData(S.detail)).find(row=>row.model==='a').cost)-.44)<1e-12,'Precision never changes the resource data');
    assert.equal(await page.locator('#cost-to-beat').getByLabel('Price decimals',{exact:true}).inputValue(),'1');
    await price.selectOption('0');
    const rounded=await page.evaluate(()=>[chartMoney(.000004),chartMoney(0),chartMoney(null)]);
    assert.deepEqual(rounded,['<$1','$0','Unknown'],'Rounded tiny positive prices remain distinct from true zero');
    const priceExport=await page.locator('.resource-chart').evaluate(node=>prepareChartImage(node,'Prices',[],chartExportCaption(node)).svg);
    assert(priceExport.includes('&lt;$1')&&!priceExport.includes('data-chart-price-decimals'),'PNG uses the chosen precision without the settings control');
    await price.selectOption('auto');
    await page.getByLabel('Resource chart display',{exact:true}).selectOption('points');
    const ranking=await page.locator('#results-ranking .overview-ranking').innerText();
    for(const choice of choices){
      await analysis.selectOption(choice);
      assert.equal(await explorer.locator(':scope > [data-chart-pane]:visible').count(),1);
      const pane=explorer.locator(`[data-chart-pane="${choice}"]`);
      assert(await pane.isVisible());
      assert.equal(await analysis.inputValue(),choice);
      assert.equal(await page.locator('#results-ranking .overview-ranking').innerText(),ranking);
      const chart=pane.locator('.overview-card,.resource-chart').first();
      await page.waitForFunction(id=>{
        const node=document.querySelector(`[data-chart-pane="${id}"]`);
        return node&&!node.textContent.includes('Loading');
      },choice);
      if(await chart.locator('[data-action=export-chart]').count()&&!await chart.locator('[data-action=export-chart]').isDisabled()){
        const data=await chart.evaluate(node=>{
          const image=prepareChartImage(node,node.querySelector('h2,h3').textContent,[],chartExportCaption(node));
          return {hasData:image.svg.includes('foreignObject'),hasToolbar:image.svg.includes('class="chart-toolbar"')};
        });
        assert(data.hasData&&!data.hasToolbar,'Only the selected chart data is exported: '+choice);
      }
    }
    await analysis.selectOption('complexity');
    await page.getByLabel('AI complexity display',{exact:true}).selectOption('points');
    await page.getByLabel('AI complexity measure',{exact:true}).selectOption('lines');
    await analysis.selectOption('resources');
    await page.getByLabel('Resource chart display',{exact:true}).selectOption('bars');
    await analysis.selectOption('complexity');
    assert.equal(await page.getByLabel('AI complexity display',{exact:true}).inputValue(),'points');
    assert.equal(await page.getByLabel('AI complexity measure',{exact:true}).inputValue(),'lines');
    await page.getByLabel('Competition round',{exact:true}).selectOption('2');
    assert.equal(await analysis.inputValue(),'complexity');
    assert(await page.locator('#ai-complexity').isVisible());
    await page.getByLabel('Competition round',{exact:true}).selectOption('');
    await page.getByRole('button',{name:'repetition variability',exact:true}).click();
    assert.equal(await analysis.inputValue(),'variability');
    assert(await analysis.evaluate(node=>node===document.activeElement),'Ranking shortcut focuses the analysis selector');
    await analysis.focus();await page.keyboard.press('Home');await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    assert.equal(await analysis.inputValue(),'resources','Native keyboard navigation changes the active analysis');
    const resource=page.locator('.resource-chart');
    await resource.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    const fullscreen=await resource.evaluate(node=>({padding:parseFloat(getComputedStyle(node).paddingLeft),background:getComputedStyle(node).backgroundColor}));
    assert(fullscreen.padding>=12&&fullscreen.background!=='rgba(0, 0, 0, 0)','Full screen retains its surface and padding');
    await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1100});
      for(const choice of ['goal','resources','complexity']){
        await analysis.selectOption(choice);
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflow: '+width+'/'+choice);
        const nav=explorer.locator('.chart-explorer-nav');await nav.scrollIntoViewIfNeeded();
        await explorer.screenshot({path:path.join(artifacts,`${choice}-${width}.png`)});
        const controls=await explorer.locator('[data-chart-pane]:visible .chart-toolbar select').evaluateAll(nodes=>nodes.map(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height})));
        assert(controls.every(control=>control.width>=150&&control.height>=40),'Controls remain usable at '+width+'/'+choice);
      }
    }
    await page.setViewportSize({width:1440,height:1000});
    await page.evaluate(()=>navigate('dashboard'));await page.waitForFunction(()=>S.view==='dashboard');
    await page.evaluate(()=>navigate('run',{run:'progression',tab:'summary'}));await analysis.waitFor();
    assert.equal(await analysis.inputValue(),'complexity','Selection survives navigation within the run');
    // Export the reported model names through the real SVG -> image -> PNG path.
    // Inspect serialized text geometry too: a trailing version must stay in its chip.
    await analysis.selectOption('resources');
    const legendLabels=['Claude Haiku 5.5','Deepseek V4.1 flash','Gemini 2.5 flash lite','GPT6 Luna','Mistral Small 4'];
    await page.evaluate(labels=>{
      S.resourceMetric='cost';S.resourceView='points';
      const costs=[.0713,.0791,.0374,.016,.0387],scores=[1,1,.75,1,.25];
      const points=labels.map((label,i)=>({model:label,label,cost:costs[i],score:scores[i],color:seriesColor(i)}));
      LiveDOM.replace(document.querySelector('.resource-chart'),resourcePanel(points,'overview'));
    },legendLabels);
    for(const width of [1440,390]){
      await page.setViewportSize({width,height:1000});
      await page.waitForFunction(()=>Number(document.querySelector('.resource-scatter').dataset.plotWidth)===chartPlotWidth(document.querySelector('#overview-resource-chart'),340));
      const geometry=await resource.evaluate(node=>{
        const exported=prepareChartImage(node,'Score vs mean cost ($) - Synthetic legend check',[],chartExportCaption(node));
        const xml=new DOMParser().parseFromString(exported.svg,'image/svg+xml');
        const stage=document.createElement('div');
        Object.assign(stage.style,{position:'fixed',left:'-100000px',top:'0'});
        stage.append(document.importNode(xml.querySelector('article'),true));document.body.append(stage);
        try{
          const items=[...stage.querySelectorAll('.chart-legend > span')].map(item=>{
            const range=document.createRange();range.selectNodeContents(item.lastChild);
            const lines=[...range.getClientRects()],bounds=item.getBoundingClientRect();
            return {label:item.textContent,lines:lines.length,contained:lines.every(line=>line.left>=bounds.left-1&&line.right<=bounds.right+1&&line.bottom<=bounds.bottom+1)};
          });
          const legend=stage.querySelector('.chart-legend').getBoundingClientRect(),article=stage.firstChild.getBoundingClientRect();
          return {items,insideImage:legend.bottom-article.top<=exported.height};
        }finally{stage.remove();}
      });
      assert.deepEqual(geometry.items.map(item=>item.label),legendLabels);
      assert(geometry.items.every(item=>item.lines===1&&item.contained),'Full legend names stay on one line inside their exported chip: '+width);
      assert(geometry.insideImage,'Wrapped legend rows fit in the exported image: '+width);
      const download=page.waitForEvent('download');
      await resource.evaluate(node=>exportChartPng(node,{title:'Score vs mean cost ($) - Synthetic legend check',context:[],name:'resource-legend',caption:chartExportCaption(node)}));
      await (await download).saveAs(path.join(artifacts,`resource-legend-${width}.png`));
    }
    // The same switcher keeps workspace scores/resources from stacking.
    await page.evaluate(()=>{
      const group={runs:['progression'],models:['a','b'].map((name,index)=>({name,score:.6-index*.1,round:1,condition:'initial',wins:6,draws:0,losses:4,failed:0,conversations:1,mean_cost_usd:.2,total_cost_usd:.2})),scenario:{},internal_matches:0};
      document.querySelector('#main').innerHTML=workspacePerformance(group);
    });
    const workspace=page.getByLabel('Performance view',{exact:true});
    assert.equal(await workspace.inputValue(),'scores');
    await workspace.selectOption('resources');assert(await page.locator('.resource-chart').isVisible());
    await workspace.selectOption('details');assert.equal(await page.locator('[data-chart-pane=details] tbody tr').count(),2);
    assert.equal(await page.locator('[data-chart-explorer=workspace-analysis] > [data-chart-pane]:visible').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Chart explorer passed: one active view, every analysis/export retained, keyboard/focus, filters/navigation, independent settings, fullscreen, workspace views, intact exported legend names and 1440/390/320 layouts.');
  }finally{await browser?.close();server.kill();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
