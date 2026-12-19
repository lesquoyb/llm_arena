/* Creation and launch regression checks. All archives are synthetic; launches are intercepted. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const artifacts = process.env.ARENA_UI_ARTIFACTS || path.join(root, 'runs', 'benchmark-browser');

async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = spawn(process.env.ARENA_UI_TEST_PYTHON || 'python', [path.join(__dirname, 'ui-browser-fixture.py')], {
    cwd: root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let text = '';
      const timer = setTimeout(() => reject(Error('Fixture did not start')), 20000);
      server.stdout.on('data', chunk => { text += chunk; if (text.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(text.split('\n')[0]).url); } });
      server.once('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.ARENA_BROWSER_EXECUTABLE ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE } : {}) });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [], launches = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/api/launch', async route => {
      launches.push(route.request().postDataJSON());
      await route.fulfill({ json: { id: 'intercepted-job', run: 'one', status: 'running' } });
    });
    const create = async () => {
      await page.goto(url + '/#view=competitions');
      await page.getByRole('button', { name: 'New benchmark', exact: true }).click();
      await page.getByRole('heading', { name: 'New benchmark', exact: true }).waitFor();
    };
    await create();
    assert.equal((await page.request.get(url + '/benchmark.css')).status(), 200);
    assert.deepEqual(await page.locator('details.benchmark-options').evaluateAll(nodes => nodes.map(n => n.open)), [false, false, false, false, false]);
    assert(await page.getByLabel('Repetitions per model').isVisible());
    assert(await page.getByLabel('Parallel model requests', { exact: true }).isHidden());
    assert(await page.getByLabel('Maximum turns', { exact: true }).isHidden());
    // Relocating advanced controls must preserve the scientific defaults.
    const initial = await page.evaluate(() => {
      const actual = readCompetition(document.querySelector('#competition-form'));
      const expected = structuredClone(S.editConfig || S.boot.default_config);
      expected.parallel_requests ??= 1; expected.parallel_fights ??= 2; expected.request_order ??= 'models'; expected.final_seeds ??= []; expected.include_mirrors ??= false;
      const keys = ['replicates', 'generations', 'parallel_requests', 'parallel_fights', 'request_order', 'budget_per_session', 'seeds', 'final_seeds', 'include_mirrors'];
      return keys.map(key => [key, actual[key], expected[key]]);
    });
    for (const [key, actual, expected] of initial) assert.deepEqual(actual, expected, 'Changed default: ' + key);
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Page overflow at ' + width);
      await page.screenshot({ path: path.join(artifacts, `editor-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: path.join(artifacts, 'creation-desktop.png') });
    const workspace = await page.evaluate(async () => {
      const saved = await api('/api/workspace', { name: 'Flow campaign', description: '' }, true);
      await refreshBoot(); await renderRoute(); return saved.id;
    });
    await page.getByLabel('Benchmark name').fill('Keep this experiment');
    await page.getByLabel('Repetitions per model').fill('3');
    await page.getByLabel('Number of rounds').fill('4');
    await page.locator('#competition-form [name=workspace_id]').selectOption(workspace);
    await page.getByRole('button', { name: 'Add participant', exact: true }).click();
    await page.getByRole('dialog').locator('input[name=id]').fill('inline-strategy');
    await page.getByRole('button', { name: 'Save participant', exact: true }).click();
    await page.locator('input[name=participant][value=inline-strategy]:checked').waitFor();
    assert.equal(await page.getByLabel('Benchmark name').inputValue(), 'Keep this experiment');
    assert.equal(await page.getByLabel('Repetitions per model').inputValue(), '3');
    assert.equal(await page.getByLabel('Number of rounds').inputValue(), '4');
    assert.equal(await page.locator('#competition-form [name=workspace_id]').inputValue(), workspace);
    // The primary action reviews a saved draft directly, without leaving the sheet or starting work.
    await page.getByRole('button', { name: 'Review & launch', exact: true }).click();
    await page.getByRole('heading', { name: 'Review benchmark', exact: true }).waitFor();
    assert.equal(launches.length, 0);
    const savedId = await page.evaluate(() => S.editDraft);
    assert(await page.getByRole('dialog').getByText('No LLM calls', { exact: false }).isVisible());
    await page.screenshot({ path: path.join(artifacts, 'review-desktop.png') });
    await page.getByRole('button', { name: 'Back to settings', exact: true }).click();
    await page.getByLabel('Benchmark name').fill('Keep this experiment revised');
    await page.getByRole('button', { name: 'Review & launch', exact: true }).click();
    await page.getByRole('heading', { name: 'Review benchmark', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => S.editDraft), savedId, 'Review must not duplicate drafts');
    assert.equal(launches.length, 0);
    await page.getByRole('button', { name: 'Start benchmark', exact: true }).click();
    await page.waitForFunction(() => S.view === 'run');
    assert.equal(launches.length, 1);
    assert.equal(launches[0].draft_id, savedId);
    assert.equal(launches[0].confirm_paid, false);
    assert.match(launches[0].expected_config_sha256, /^[a-f0-9]{64}$/);
    // Add a non-mock test profile. The intercepted launch never reaches an engine or provider.
    await page.evaluate(async () => {
      await api('/api/participant', { spec: { id: 'review-api', provider: 'openai', model: 'fixture-model', api_key_env: 'ARENA_BENCHMARK_TEST_KEY', max_output_tokens: 128,
        pricing: { date: '2026-10-15', currency: 'USD', input_per_million: '1', output_per_million: '2' } } }, true);
      await refreshBoot();
    });
    await create();
    await page.getByLabel('Benchmark name').fill('Paid review only');
    await page.locator('input[name=participant][value=review-api]').check();
    await page.locator('input[name=participant][value=mock-repair]').uncheck();
    await page.locator('input[name=participant][value=mock-single]').uncheck();
    await page.locator('#competition-form [name=max_total_usd]').fill('0.75');
    await page.getByRole('button', { name: 'Review & launch', exact: true }).click();
    await page.getByRole('heading', { name: 'Review benchmark', exact: true }).waitFor();
    assert.equal(launches.length, 1);
    const consent = page.locator('input[name=confirm_paid]');
    assert(await consent.isVisible()); assert(await consent.evaluate(n => n.required));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(artifacts, 'review-mobile.png') });
    await page.getByRole('button', { name: 'Start benchmark', exact: true }).click();
    assert.equal(launches.length, 1, 'No paid launch before explicit consent');
    await consent.check();
    await page.getByRole('button', { name: 'Start benchmark', exact: true }).click();
    await page.waitForFunction(() => S.view === 'run');
    assert.equal(launches.length, 2);
    assert.equal(launches[1].confirm_paid, true); assert.equal(Number(launches[1].ceiling), .75);
    // Validation of an advanced field opens its disclosure and returns focus to the actual problem.
    await create();
    await page.locator('#editor-learning > summary').click();
    await page.getByLabel('Parallel model requests', { exact: true }).fill('');
    await page.locator('#editor-learning > summary').click();
    await page.getByRole('button', { name: 'Review & launch', exact: true }).click();
    assert(await page.locator('#editor-learning').evaluate(n => n.open));
    await page.getByLabel('Parallel model requests', { exact: true }).fill('1');
    await page.route('**/api/competition', route => route.fulfill({ status: 400, json: { error: 'Fix the test configuration.' } }));
    await page.getByRole('button', { name: 'Review & launch', exact: true }).click();
    await page.locator('#competition-error:not([hidden])').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'competition-error');
    assert((await page.locator('#competition-error').innerText()).includes('Fix the test configuration'));
    assert.equal(launches.length, 2);
    assert.deepEqual(errors, []);
    console.log('Benchmark flow checks passed: focused defaults, mobile layout, inline participant creation, preserved edits/workspace, draft reuse, explicit paid consent, config hashes and actionable validation. Launches were intercepted.');
  } finally { await browser?.close(); server.kill(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
