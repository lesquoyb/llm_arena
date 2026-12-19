/* Real server + synthetic archives: selection, arithmetic, missing data and export. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const artifacts = process.env.ARENA_UI_ARTIFACTS || path.join(root, 'runs', 'comparison-browser');

async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = spawn(process.env.ARENA_UI_TEST_PYTHON || 'python', [path.join(__dirname, 'comparison-browser-fixture.py')], {
    cwd: root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('Fixture startup timed out')), 20000);
      server.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(output.split('\n')[0]).url); }
      });
      server.once('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.ARENA_BROWSER_EXECUTABLE ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const selection = id => page.locator(`[name=compare-run][value="${id}"]`);
    const compare = async () => {
      const response = page.waitForResponse(r => r.url().endsWith('/api/aggregate'));
      await page.getByRole('button', { name: 'Compare selected runs', exact: true }).click();
      assert.equal((await response).status(), 200);
      await page.waitForFunction(() => !S.compareBusy && !document.querySelector('#compare-picker').open);
    };
    const picker = page.locator('#compare-picker');
    const expandPicker = async () => { if (!await picker.evaluate(n => n.open)) await picker.locator(':scope > summary').click(); };
    await page.goto(url + '/#view=compare');
    await page.locator('#compare-search').waitFor();
    assert(await page.getByRole('button', { name: 'Compare selected runs' }).isDisabled());
    await page.locator('#compare-search').fill('baseline');
    assert.equal(await page.locator('.compare-run-row:visible').count(), 1);
    await page.getByRole('button', { name: 'Select shown', exact: true }).click();
    await page.locator('#compare-search').fill('follow-up');
    await selection('follow-up').check();
    assert(await selection('baseline').isChecked(), 'Filtering must preserve selection');
    await page.locator('#compare-mode').selectOption('provided');
    assert.equal(await page.locator('.compare-run-row:visible').count(), 0);
    assert(await page.locator('#compare-no-runs').isVisible());
    await page.locator('#compare-mode').selectOption('mock');
    assert.equal(await page.locator('.compare-run-row:visible').count(), 1);
    await page.locator('#compare-mode').selectOption('');
    await page.locator('#compare-search').fill('');
    await page.screenshot({path: path.join(artifacts, 'selection.png'), fullPage:true});
    await compare();
    const scores = page.locator('.compare-scores');
    assert.match(await scores.innerText(), /40%/);
    assert.match(await scores.innerText(), /80%/);
    assert.match(await scores.innerText(), /\+40 pp\s+higher/);
    const reference = page.getByLabel('Reference run for comparison group 1', {exact:true});
    assert.equal(await reference.inputValue(), 'baseline');
    assert.equal(await scores.locator('thead th').nth(1).locator('small').innerText(),'baseline');
    await scores.locator('.compare-sort').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await scores.locator('thead th').nth(1).getAttribute('aria-sort'),'descending');
    await reference.selectOption('follow-up');
    assert.match(await scores.innerText(), /−40 pp\s+lower/);
    assert.match(await scores.locator('thead th').nth(1).innerText(), /follow-up/);
    await reference.selectOption('baseline');
    const history=page.locator('.comparison-disclosure').filter({has:page.locator('summary', {hasText:'Score history & chart'})});
    await history.locator(':scope > summary').click();
    const legend=history.locator('.chart-legend [role=button]').first();
    await legend.focus(); await page.keyboard.press('Enter');
    assert.equal(await legend.getAttribute('aria-pressed'), 'false');
    await page.keyboard.press('Enter');
    const download=page.waitForEvent('download');
    await history.getByRole('button', {name:'Export PNG'}).click();
    const exported=await download;
    assert(!exported.suggestedFilename().includes('undefined'));
    const png=path.join(artifacts, 'history.png'); await exported.saveAs(png);
    assert(fs.statSync(png).size > 10000);
    await history.locator(':scope > summary').click();
    await page.getByText('Chart exported as PNG.',{exact:true}).waitFor({state:'hidden'});
    await page.screenshot({path:path.join(artifacts,'comparison-desktop.png'),fullPage:true});
    for (const width of [1024,390,320]) {
      await page.setViewportSize({width,height:1000});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth+1), `Page overflow at ${width}`);
      const sticky=await scores.locator('tbody th').first().boundingBox();
      await page.locator('.compare-score-scroll').evaluate(n=>n.scrollLeft=n.scrollWidth);
      const shifted=await scores.locator('tbody th').first().boundingBox();
      assert(Math.abs(sticky.x-shifted.x)<1, `Sticky row label moved at ${width}`);
      await page.locator('.compare-score-scroll').evaluate(n=>n.scrollLeft=0);
      await page.screenshot({path:path.join(artifacts,`comparison-${width}.png`),fullPage:true});
    }
    await page.setViewportSize({width:1440,height:1100});
    await expandPicker();
    await selection('missing').check();
    assert(await page.locator('#comparison-stale').isVisible());
    await compare();
    assert.match(await scores.innerText(), /No complete score/);
    const cells=await scores.locator('tbody td').allTextContents();
    assert(cells.some(value=>value.includes('0 complete conversations')&&value.includes('1 incomplete')&&!value.includes('0%')));
    await reference.selectOption('missing');
    assert.match(await scores.innerText(), /No reference score/);
    assert.equal(await page.locator('.comparison-chart polyline').count(), 0, 'History must not bridge a missing run');
    assert.equal(await page.locator('.comparison-chart circle').count(), 2);
    await reference.selectOption('baseline');
    await expandPicker();
    await selection('different-model-settings').check();
    await selection('different-protocol').check();
    await selection('not-evaluated').check();
    await compare();
    assert.equal(await page.locator('.comparison-group').count(), 2);
    assert.match(await page.locator('#comparison-result').innerText(), /Scores are compared only within each group/);
    assert.equal(await scores.first().locator('tbody tr').count(), 2, 'Different participant settings must stay separate');
    await scores.first().locator('.compare-sort').last().click();
    assert.match(await scores.first().locator('tbody tr').first().innerText(),/single-shot/);
    assert.equal(await scores.first().locator('thead th').last().getAttribute('aria-sort'),'descending');
    assert.match(await page.locator('.comparison-excluded').innerText(), /not-evaluated/);
    assert.match(await page.locator('.comparison-excluded').innerText(), /No results against the fixed-strategy panel/);
    await page.screenshot({path:path.join(artifacts,'protocols-and-missing.png'),fullPage:true});
    await page.goto(url+'/#view=dashboard');
    await page.getByRole('heading', {name:'Overview',exact:true}).waitFor();
    await page.goto(url+'/#view=compare');
    await page.locator('.comparison-group').first().waitFor();
    assert.equal(await page.locator('.compare-chip').count(),6);
    assert.equal(await page.locator('.compare-chip:visible').count(),4,'Large selections stay compact');
    await page.locator('.compare-chip[data-run="missing"]').click();
    assert(await page.locator('#comparison-stale').isVisible());
    assert(!await selection('missing').isChecked());
    await page.getByRole('button',{name:'Clear selection',exact:true}).click();
    assert(await page.getByRole('button',{name:'Compare selected runs',exact:true}).isDisabled());
    await selection('baseline').check();
    await page.route('**/api/aggregate',route=>route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:'Comparison fixture error'})}));
    await page.getByRole('button',{name:'Compare selected runs',exact:true}).click();
    await page.locator('#compare-error').waitFor();
    assert.match(await page.locator('#compare-error').innerText(),/Comparison fixture error/);
    assert(await selection('baseline').isChecked());
    assert(await page.locator('#compare-error').evaluate(n=>n===document.activeElement));
    await page.unroute('**/api/aggregate');
    await compare();
    assert.match(await page.locator('.compare-difference-note').innerText(),/Add another compatible run/);
    await expandPicker();
    await page.getByRole('button',{name:'Clear selection',exact:true}).click();
    await selection('not-evaluated').check();
    await compare();
    assert(await page.getByRole('heading',{name:'No comparable results yet',exact:true}).isVisible());
    assert.deepEqual(errors,[]);
    console.log('Comparison browser checks passed: filtering, retained selection, reference differences, missing scores, incompatible protocols, settings variants, PNG export, mobile, recovery.');
  } finally {
    if(browser) await browser.close();
    server.kill('SIGINT');
    await Promise.race([new Promise(resolve=>server.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);
    if(server.exitCode===null)server.kill('SIGKILL');
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
