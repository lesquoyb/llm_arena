/* Browser regression checks for result exploration; no engine or model API calls. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const artifacts = process.env.ARENA_UI_ARTIFACTS || path.join(root, 'runs', 'chart-browser');

async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = spawn(process.env.ARENA_UI_TEST_PYTHON || 'python', [path.join(__dirname, 'ui-browser-fixture.py')], {
    cwd: root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(Error('Fixture server did not start')), 20000);
      server.stdout.on('data', chunk => {
        text += chunk;
        if (text.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(text.split('\n')[0]).url); }
      });
      server.once('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.ARENA_BROWSER_EXECUTABLE ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const open = async (run = 'overview') => {
      await page.goto(url + '/#view=run&run=' + run + '&tab=summary');
      await page.waitForFunction(id => S.run === id && S.detail?.id === id && document.querySelector('#results-progression'), run);
      if (run === 'overview') await page.waitForFunction(() => document.querySelector('.overview-scope')?.textContent.includes('36 fights'));
    };
    await open();
    assert.equal((await page.request.get(url + '/run.css')).status(), 200);
    assert.equal(await page.locator('#run-chrome .tabs button').first().innerText(), 'Summary');
    const chartColors = await page.locator('#results-ranking .overview-bar > span').evaluateAll(nodes => nodes.map(n => n.style.background));
    const scores = await page.locator('#results-ranking .overview-ranking').innerText();
    // These are display preferences: real chart identities and values stay fixed.
    for (const palette of ['mineral', 'forest', 'graphite']) {
      await page.locator('#run-chrome .action-menu > summary').click();
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await page.locator(`[data-action="run-appearance"][data-palette="${palette}"]`).click();
      assert.equal(await page.locator('body').getAttribute('data-run-palette'), palette);
      assert.equal(await page.locator(`[data-action="run-appearance"][data-palette="${palette}"]`).getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await page.locator('#results-ranking .overview-bar > span').evaluateAll(nodes => nodes.map(n => n.style.background)), chartColors);
      assert.equal(await page.locator('#results-ranking .overview-ranking').innerText(), scores);
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0,0); });
      await page.setViewportSize({ width: 1440, height: 1800 });
      await page.screenshot({ path: path.join(artifacts, `palette-${palette}.png`) });
      const pairs = await page.evaluate(() => {
        const body=getComputedStyle(document.body), heading=getComputedStyle(document.querySelector('.run-heading'));
        const control=getComputedStyle(document.querySelector('#run-filters select'));
        return [
          ['body', body.color, body.backgroundColor],
          ['muted', body.getPropertyValue('--muted'), body.backgroundColor],
          ['header', heading.color, heading.backgroundColor],
          ['header secondary', body.getPropertyValue('--run-band-muted'), heading.backgroundColor],
          ['selection', body.getPropertyValue('--blue'), body.getPropertyValue('--blue-soft')],
          ['action', '#fff', body.getPropertyValue('--blue')],
          ['control border', control.borderTopColor, control.backgroundColor, 3],
        ];
      });
      const luminance = value => {
        const rgb=value.trim().startsWith('#') ? value.trim().slice(1).match(value.trim().length===4?/./g:/../g).map(v=>parseInt(v.length===1?v+v:v,16)) : value.match(/[\d.]+/g).slice(0,3).map(Number);
        return rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
      };
      for(const [label,fg,bg,minimum=4.5] of pairs) {
        const a=luminance(fg),b=luminance(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
        assert(ratio>=minimum, `${palette} ${label} contrast: ${ratio.toFixed(2)}`);
      }
      const theme = await page.evaluate(() => {
        const style=getComputedStyle(document.body);
        return [style.backgroundColor,style.getPropertyValue('--blue').trim()];
      });
      // The selected palette follows the user into profile management and creation.
      for (const [view,marker] of [['participants','#participant-cards'],['editor','#competition-form']]) {
        await page.goto(url + '/#view=' + view);
        await page.locator(marker).waitFor();
        assert.deepEqual(await page.evaluate(() => {
          const style=getComputedStyle(document.body);
          return [style.backgroundColor,style.getPropertyValue('--blue').trim()];
        }), theme, `${palette} stays consistent on ${view}`);
        for(const width of [1440,390,320]) {
          await page.setViewportSize({width,height:900});
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), `${view} overflow at ${width}`);
          if(view==='participants')assert(await page.locator('.profile-card').evaluateAll(nodes=>nodes.every(node=>{
            const box=node.getBoundingClientRect();
            return [...node.querySelectorAll('button')].every(button=>{
              const rect=button.getBoundingClientRect();return rect.left>=box.left-1&&rect.right<=box.right+1;
            });
          })), 'Profile actions stay within their row');
        }
      }
      await page.setViewportSize({width:1440,height:1000});
      await open();
    }
    await page.reload();
    await page.locator('#results-ranking').waitFor();
    assert.equal(await page.locator('body').getAttribute('data-run-palette'), 'graphite');
    // Fine-grained filters remain shared in the URL, with their state visible while folded.
    await page.locator('#run-filter-more > summary').click();
    await page.getByLabel('Competition track', { exact: true }).selectOption('feedback');
    await page.waitForFunction(() => runScope().track === 'feedback' && location.hash.includes('filter_track=feedback') && document.querySelector('#run-filter-more summary')?.textContent.toLowerCase().includes('feedback'));
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await page.waitForFunction(() => !runScope().track && document.querySelector('.overview-scope')?.textContent.includes('36 fights'));
    await page.locator('#run-chrome .action-menu > summary').click();
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.locator('[data-action="run-appearance"][data-palette="mineral"]').click();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    const stylesheet = await page.request.get(url + '/charts.css');
    assert.equal(stylesheet.status(), 200);
    assert(stylesheet.headers()['content-type'].includes('text/css'));
    assert.equal(await page.locator('[data-chart-explorer=run-analysis] > [data-chart-pane]:visible').count(),1);
    assert(await page.locator('#results-confrontations').evaluate(n => n.compareDocumentPosition(document.querySelector('.results-analysis')) & Node.DOCUMENT_POSITION_FOLLOWING));
    assert((await page.locator('.rank-evidence').first().innerText()).includes('20 fights'));
    assert((await page.locator('.rank-evidence').first().innerText()).includes('3 strategy versions'));
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => {
        const svg = document.querySelector('#overview-evolution-chart svg');
        const region = svg?.parentElement;
        return svg && svg.getBoundingClientRect().width >= region.clientWidth - 1;
      });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page overflow at ' + width);
      const mark = page.locator('#overview-evolution-chart rect[data-chart-label]').first();
      await mark.focus();
      assert((await page.locator('#chart-tooltip').innerText()).includes('fights'));
      const matrix = page.locator('.overview-matrix-wrap');
      const sticky = await matrix.locator('tbody th').first().boundingBox();
      await matrix.evaluate(n => { n.scrollLeft = 100; });
      const moved = await matrix.locator('tbody th').first().boundingBox();
      assert(Math.abs(sticky.x - moved.x) <= 1, 'Row labels must remain visible while scrolling');
      await matrix.evaluate(n => { n.scrollLeft = 0; });
      await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
      await page.screenshot({ path: path.join(artifacts, `results-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const legend = page.locator('#results-progression .overview-legend [role=button]').first();
    await legend.focus(); await page.keyboard.press('Enter');
    assert.equal(await legend.getAttribute('aria-pressed'), 'false');
    assert(await page.locator('#results-progression .chart-hidden').count() > 0);
    await page.keyboard.press('Enter');
    assert.equal(await legend.getAttribute('aria-pressed'), 'true');
    await page.getByLabel('Evolution display', { exact: true }).selectOption('lines');
    await page.locator('#overview-evolution-chart circle').first().waitFor();
    const before = await page.locator('#overview-evolution-chart svg').boundingBox();
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.waitForFunction(old => document.querySelector('#overview-evolution-chart svg').getBoundingClientRect().width !== old, before.width);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('#results-progression').getByRole('button', { name: 'Full screen', exact: true }).click();
    await page.waitForFunction(() => document.fullscreenElement || document.querySelector('.chart-expanded'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.chart-expanded'));
    assert.equal(await page.locator('#results-progression [data-action=expand-chart] svg').count(), 1);
    const exported = await page.locator('#results-ranking').evaluate(chart => prepareChartImage(chart, 'Ranking', []).svg);
    assert(exported.includes('20 fights'), 'Export retains sample counts');
    const download = page.waitForEvent('download', { timeout: 20000 });
    await page.locator('#results-ranking').getByRole('button', { name: 'Export PNG', exact: true }).click();
    const png = await download;
    const file = path.join(artifacts, 'ranking.png'); await png.saveAs(file);
    assert.equal(fs.readFileSync(file).subarray(1, 4).toString(), 'PNG');
    await page.getByRole('button', { name: 'repetition variability', exact: true }).click();
    assert.equal(await page.getByLabel('Analysis',{exact:true}).inputValue(),'variability');
    await page.getByLabel('Overview matches', { exact: true }).selectOption('evaluation');
    assert.equal(await page.getByLabel('Analysis',{exact:true}).inputValue(),'variability','Analysis selection survives filters');
    await page.getByLabel('Overview matches', { exact: true }).selectOption('competition');
    await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
    assert((await page.locator('#overview-resource-chart').innerText()).includes('No complete measurements'));
    // Synthetic measurements exercise zero, unknown and positive costs without API calls.
    await page.evaluate(() => {
      S.resourceView = undefined; S.resourceMetric = undefined;
      const points = [0, .02, .1, null].map((cost, i) => ({ model: 'model-' + i, label: 'Model ' + i, score: .4 + i * .1, cost, tools: i + 1, ops: i * 2, reference: false, totals: { cost } }));
      const host = document.querySelector('#overview-resource-chart').closest('.resource-chart');
      LiveDOM.replace(host, resourcePanel(points, 'overview'));
    });
    assert.equal(await page.getByLabel('Resource chart display').inputValue(), 'points');
    assert.equal(await page.locator('#overview-resource-chart circle').count(), 3);
    assert((await page.locator('#overview-resource-chart').innerText()).includes('1 entry with missing measurements'));
    await page.getByLabel('Resource chart display').selectOption('bars');
    assert.equal(await page.locator('.resource-score-row').count(), 2);
    assert(!(await page.locator('#overview-resource-chart').innerText()).includes('Infinity'));
    await page.getByLabel('Resource chart display').selectOption('points');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Analysis',{exact:true}).selectOption('length');
    await page.locator('#fight-lengths svg.length-histogram').waitFor();
    assert(await page.locator('#fight-lengths svg.length-histogram').evaluate(n => n.getBoundingClientRect().width >= 480));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.getByLabel('Analysis',{exact:true}).selectOption('resources');
    await page.locator('#overview-resource-chart circle').first().focus();
    assert((await page.locator('#chart-tooltip').innerText()).includes('Model 0'));
    await page.locator('.resource-chart').screenshot({ path: path.join(artifacts, 'resources-mobile.png') });
    // Dense histories choose lines, while absent rounds stay visibly disconnected.
    const geometry = await page.evaluate(() => {
      overviewSettings().evolution = 'auto';
      const row = { model: 'unlisted-model', condition: 'feedback', score: .5, completed: 10 };
      const dense = { history: Array.from({ length: 5 }, (_, generation) => ({ ...row, generation })) };
      const gap = { history: [{ ...row, generation: 0 }, { ...row, generation: 2, score: .8 }] };
      const doc = new DOMParser().parseFromString(overviewEvolutionLines(gap), 'text/html');
      return { mode: overviewEvolutionMode(dense), paths: doc.querySelectorAll('path[data-chart-model]').length, points: doc.querySelectorAll('circle').length };
    });
    assert.deepEqual(geometry, { mode: 'lines', paths: 0, points: 2 });
    // Complexity XY keeps score on X, including true zero values, across measures.
    await open('one');
    await page.waitForFunction(()=>document.querySelector('.overview-scope')?.textContent.includes('1 fights'));
    await page.getByLabel('Analysis',{exact:true}).selectOption('complexity');
    const complexity=page.locator('#ai-complexity');
    const complexityDisplay=page.getByLabel('AI complexity display',{exact:true});
    const complexityMeasure=page.getByLabel('AI complexity measure',{exact:true});
    assert.equal(await complexityDisplay.inputValue(),'bars');
    await complexityDisplay.selectOption('points');
    await complexity.locator('.complexity-scatter circle').first().waitFor();
    const expected=await page.evaluate(()=>{
      const data=overviewData(S.detail),scores=new Map(data.models.map(row=>[row.model,row.score]));
      return data.complexity.filter(row=>Number.isFinite(row.operations_per_turn)&&Number.isFinite(scores.get(row.model)))
        .map(row=>({model:row.model,score:scores.get(row.model),value:row.operations_per_turn}));
    });
    assert(expected.length>0,'Fixture must have paired score and engine work');
    assert.equal(await complexity.locator('circle').count(),expected.length);
    await page.setViewportSize({width:1440,height:1000});
    await page.waitForFunction(()=>{
      const svg=document.querySelector('.complexity-scatter');
      return Number(svg.dataset.plotWidth)===chartPlotWidth(svg.closest('#complexity-plot'),340);
    });
    const positions=await complexity.locator('.complexity-scatter').evaluate(svg=>({
      width:Number(svg.dataset.plotWidth),
      points:[...svg.querySelectorAll('circle')].map(dot=>({model:dot.dataset.chartModel,x:Number(dot.getAttribute('cx')),y:Number(dot.getAttribute('cy'))})),
    }));
    const maximum=await page.evaluate(values=>niceChartScale(Math.max(...values)*1.05).max,expected.map(row=>row.value));
    for(const point of positions.points){
      const row=expected.find(row=>row.model===point.model);
      assert(Math.abs(point.x-(70+(positions.width-94)*row.score))<.01,'Score must determine X');
      assert(Math.abs(point.y-(270-232*row.value/maximum))<.01,'Selected measure must determine Y');
    }
    const point=complexity.locator('circle').first();
    await point.focus();
    assert.match(await page.locator('#chart-tooltip').innerText(),/score .*%.*Engine operations \/ turn/);
    const complexityLegend=complexity.locator('.chart-legend [role=button]').first();
    await complexityLegend.focus();await page.keyboard.press('Enter');
    assert.equal(await complexityLegend.getAttribute('aria-pressed'),'false');
    assert.equal(await complexity.locator('circle.chart-hidden').count(),1);
    await page.keyboard.press('Enter');
    await complexity.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('.chart-expanded'));
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.chart-expanded'));
    await complexity.screenshot({path:path.join(artifacts,'complexity-xy.png')});
    const complexityDownload=page.waitForEvent('download');
    await complexity.getByRole('button',{name:'Export PNG',exact:true}).click();
    const complexityPng=await complexityDownload;
    const complexityFile=path.join(artifacts,'complexity-xy-export.png');
    await complexityPng.saveAs(complexityFile);
    assert.equal(fs.readFileSync(complexityFile).subarray(1,4).toString(),'PNG');
    for(const metric of ['operations_per_fight','lines','functions','limit_hits_per_fight']){
      await complexityMeasure.selectOption(metric);
      assert.equal(await complexityDisplay.inputValue(),'points');
      const count=await page.evaluate(metric=>{
        const data=overviewData(S.detail),scores=new Map(data.models.map(row=>[row.model,row.score]));
        return data.complexity.filter(row=>Number.isFinite(scores.get(row.model))&&Number.isFinite(row[metric])&&row[metric]>=0).length;
      },metric);
      assert.equal(await complexity.locator('circle').count(),count,metric+' uses paired recorded measurements');
      if(!count)assert.match(await complexity.innerText(),/No models with both a score/);
    }
    // Current competition filters update both axes without leaving XY mode.
    await page.getByLabel('Competition model',{exact:true}).selectOption('mock-repair');
    await page.waitForFunction(()=>document.querySelectorAll('#ai-complexity circle').length===1);
    assert.equal(await complexityDisplay.inputValue(),'points');
    assert.equal(await complexity.locator('circle').count(),1);
    await page.getByLabel('Competition model',{exact:true}).selectOption('');
    await page.waitForFunction(()=>document.querySelectorAll('#ai-complexity circle').length===2);
    await complexityMeasure.selectOption('operations_per_turn');
    await page.getByText('Chart exported as PNG.',{exact:true}).waitFor({state:'hidden'});
    for(const width of [390,320]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Complexity XY overflow at '+width);
      await page.waitForFunction(()=>{
        const svg=document.querySelector('.complexity-scatter');
        return Number(svg.dataset.plotWidth)===chartPlotWidth(svg.closest('#complexity-plot'),340);
      });
      assert(await complexity.locator('.complexity-scatter').evaluate(svg=>svg.getBoundingClientRect().width>=340));
      const needsScroll=await complexity.locator('.evolution-scroll').evaluate(node=>node.scrollWidth>node.clientWidth+1);
      assert.equal(await complexity.locator('.chart-scroll-hint').isVisible(),needsScroll);
      await complexity.screenshot({path:path.join(artifacts,`complexity-xy-${width}.png`)});
    }
    await complexityDisplay.selectOption('bars');
    assert(await complexity.locator('.complexity-row').count()>0);
    assert.equal(await complexity.locator('circle').count(),0);
    const sparse=await page.evaluate(()=>{
      const data={models:[{model:'zero',score:0},{model:'high',score:1},{model:'unknown',score:null},{model:'no-measure',score:.5}],
        complexity:[{model:'zero',operations_per_turn:0},{model:'high',operations_per_turn:100},{model:'unknown',operations_per_turn:1},{model:'no-measure',operations_per_turn:null}]};
      const doc=new DOMParser().parseFromString(complexityScatter(data,'operations_per_turn',600),'text/html');
      const measures=Object.keys(COMPLEXITY_MEASURES).map(metric=>{
        const rows=data.complexity.map(row=>({...row,[metric]:row.operations_per_turn}));
        const plot=new DOMParser().parseFromString(complexityScatter({...data,complexity:rows},metric,600),'text/html');
        return [...plot.querySelectorAll('circle')].map(dot=>dot.dataset.chartModel).sort();
      });
      return {labels:[...doc.querySelectorAll('circle')].map(dot=>dot.dataset.chartModel),note:doc.querySelector('.chart-note').textContent,
        measures,empty:complexityScatter({models:[],complexity:data.complexity},'operations_per_turn',600)};
    });
    assert.deepEqual(sparse.labels.sort(),['high','zero']);
    assert.match(sparse.note,/2 models/);
    assert.match(sparse.empty,/No models with both a score/);
    for(const labels of sparse.measures)assert.deepEqual(labels,['high','zero']);
    await open('threads');
    await page.locator('#results-ranking .overview-empty').waitFor();
    assert.equal(await page.locator('.results-primary .overview-empty').count(), 2);
    assert.deepEqual(errors, []);
    console.log('Chart checks passed: responsive plots, primary hierarchy, evidence, legends, tooltips, fullscreen, PNG export, complexity XY with score on X, filters and measures, resource edge cases, sparse rounds and empty results.');
  } finally { await browser?.close(); server.kill(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
