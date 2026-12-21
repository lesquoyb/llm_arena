/* Capture the README from a disposable synthetic demo, without engine/API calls. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const { chromium } = require(require.resolve('playwright', { paths: [path.join(root, '.arena', 'browser-tests'), root] }));
const output = path.join(root, 'docs', 'assets', 'screenshots');

async function main() {
  fs.mkdirSync(output, { recursive: true });
  const server = spawn(process.env.ARENA_UI_TEST_PYTHON || 'python', [path.join(__dirname, 'readme-browser-fixture.py')], {
    cwd: root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let buffer = '';
      const timer = setTimeout(() => reject(Error('Demo did not start')), 20000);
      server.stdout.on('data', chunk => {
        buffer += chunk;
        if (buffer.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(buffer.split('\n')[0]).url); }
      });
      server.once('exit', code => { clearTimeout(timer); reject(Error('Demo exited: ' + code)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.ARENA_BROWSER_EXECUTABLE ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: 2 });
    const errors = [], forbidden = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/launch', route => { forbidden.push(route.request().url()); return route.abort(); });
    await page.route('**/api/model-test', route => { forbidden.push(route.request().url()); return route.abort(); });
    const file = name => path.join(output, name + '.png');
    const clean = () => page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    const open = async (view, selector, extra = '') => {
      await page.goto(url + '/#view=' + view + extra);
      await page.locator(selector).first().waitFor({ state: 'visible' });
      await clean();
    };
    const run = (tab, selector, extra = '') => open('run', selector, '&run=simple-duel-demo&tab=' + tab + extra);
    await open('dashboard', '.recent-run');
    assert.equal(await page.locator('.recent-run').count(), 1);
    await page.screenshot({ path: file('overview') });
    await open('participants', '.profile-card');
    await page.setViewportSize({ width: 1440, height: 850 });
    await page.screenshot({ path: file('participants') });
    await page.getByRole('button', { name: 'Add participant', exact: true }).click();
    await page.getByLabel('Provider', { exact: true }).selectOption('openai');
    await page.locator('#dialog input[name=model]').waitFor();
    await page.locator('#dialog input[name=id]').fill('my-model');
    await page.locator('#dialog input[name=model]').fill('your-model-id');
    await page.locator('#dialog details.form-disclosure').first().evaluate(node => { node.open = false; });
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.evaluate(() => document.activeElement?.blur());
    await page.locator('#dialog').screenshot({ path: file('add-participant') });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await open('competitions', '[data-action=new-competition]');
    await page.getByRole('button', { name: 'New benchmark', exact: true }).click();
    await page.getByLabel('Benchmark name', { exact: true }).fill('Simple duel comparison');
    await page.getByLabel('Repetitions per model', { exact: true }).fill('2');
    await page.getByLabel('Number of rounds', { exact: true }).fill('3');
    await clean();
    await page.setViewportSize({ width: 1440, height: 1100 });
    await page.screenshot({ path: file('new-competition') });
    await page.locator('#editor-rules > summary').click();
    await page.locator('.roster-disclosure > summary').click();
    // The full card is taller than the viewport. Keep the editor's unrelated
    // fixed save bar from covering fields inside this component-only capture.
    await page.locator('[data-member-build]').first().screenshot({ path: file('character-sheet'), style: '.competition-savebar { visibility: hidden !important; }' });
    await run('summary', '#results-confrontations');
    await page.locator('#results-ranking .overview-ranking li').nth(1).waitFor();
    await page.locator('.results-primary').screenshot({ path: file('ranking-evolution') });
    await page.locator('#results-confrontations').screenshot({ path: file('matrix') });
    await page.getByLabel('Analysis',{exact:true}).selectOption('lineages');
    await page.locator('#strategy-lineages svg.lineage-chart').waitFor();
    await page.mouse.move(1, 1);
    await page.locator('#strategy-lineages').screenshot({ path: file('lineages') });
    await run('conversation', '#conversation-transcript', '&session=mock-repair-r0');
    if (await page.locator('#follow-live').isChecked()) await page.locator('#follow-live').uncheck();
    await page.locator('details.message-shell').evaluateAll(nodes => nodes.forEach((node,index) => { node.open = [5,6,7].includes(index); }));
    await page.locator('#conversation-scroll').evaluate(node => { node.scrollTop = 90; });
    await clean();
    await page.screenshot({ path: file('conversation') });
    await run('code', '#source-content pre', '&session=mock-repair-r0');
    await page.screenshot({ path: file('code-versions'), fullPage: true });
    await run('matches', '.match-card', '&kind=competition&entrant_model=mock-repair&opponent_model=mock-single');
    await page.locator('#replay-board').waitFor();
    await page.locator('#replay-range').evaluate(node => { node.value = 2; node.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.setViewportSize({ width: 1440, height: 2200 });
    await clean();
    const clip = await page.evaluate(() => {
      const start = document.querySelector('.replay-legend').getBoundingClientRect();
      const board = document.querySelector('#replay-board').getBoundingClientRect();
      const end = document.querySelector('#replay-events').getBoundingClientRect();
      return { x: board.x, y: start.y, width: board.width, height: end.bottom - start.top + 16 };
    });
    assert(clip.y >= 0 && clip.y + clip.height <= 2200, 'Replay capture fits the viewport');
    await page.screenshot({ path: file('replay'), clip });
    assert.deepEqual(errors, []);
    assert.deepEqual(forbidden, []);
    console.log('Updated 11 README screenshots from the synthetic demo. No engine or model calls.');
  } finally { await browser?.close(); server.kill(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
