/* Real server and engine with scripted participants: a strategy from a conversation becomes a reference strategy. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const artifacts = process.env.ARENA_UI_ARTIFACTS || path.join(root, 'runs', 'saved-references-browser');

async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = spawn(process.env.ARENA_UI_TEST_PYTHON || 'python', [path.join(__dirname, 'group-comparison-browser-fixture.py')], {
    cwd: root, env: { ...process.env, PYTHONUTF8: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  let browser, page;
  try {
    const url = await new Promise((resolve, reject) => {
      let output = '';
      const timer = setTimeout(() => reject(Error('Fixture startup timed out')), 120000);
      server.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes('\n')) { clearTimeout(timer); resolve(JSON.parse(output.split('\n')[0]).url); }
      });
      server.once('exit', code => { clearTimeout(timer); reject(Error('Fixture exited ' + code)); });
    });
    browser = await chromium.launch({ headless: true, ...(process.env.ARENA_BROWSER_EXECUTABLE ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE } : {}) });
    page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const shot = name => page.screenshot({ path: path.join(artifacts, name + '.png') });
    const button = name => page.getByRole('button', { name, exact: true });
    const dialog = page.locator('#dialog');
    const boot = async () => (await page.request.get(url + '/api/bootstrap')).json();
    const detail = async run => (await page.request.get(url + '/api/run?run=' + run)).json();
    const card = id => page.locator('.profile-card').filter({ has: page.locator(`[data-action=edit-participant][data-id="${id}"]`) });

    // From a conversation to a saved strategy.
    const source = (await detail('strong-1')).sessions.find(row => row.submission).id;
    const save = async (id, reference) => {
      await page.goto(url + '/#' + new URLSearchParams({ view: 'run', run: 'strong-1', tab: 'conversation', session: source }));
      await page.getByText('Conversation actions', { exact: true }).click();
      await button('Save as participant').click();
      await dialog.locator('[name=id]').fill(id);
      if (reference) await dialog.locator('[name=reference]').check();
      await button('Save participant').click();
      await dialog.waitFor({ state: 'hidden' });
    };
    await save('champion', false);
    await save('direct', true);

    // Both ways to turn it into a reference strategy, and back.
    await page.goto(url + '/#view=participants');
    assert.match(await card('direct').innerText(), /Reference strategy/i);
    assert.match(await card('champion').innerText(), /Saved strategy/i);
    assert.equal(await card('mock-repair').locator('[data-action=use-as-reference]').count(), 0);
    await card('champion').getByRole('button', { name: 'Use as reference' }).click();
    await card('champion').getByText('Reference strategy', { exact: true }).waitFor();
    await card('direct').getByRole('button', { name: 'Configure' }).click();
    await dialog.getByRole('button', { name: 'Stop using as reference' }).click();
    await card('direct').getByText('Saved strategy', { exact: true }).waitFor();
    await shot('participants');
    await button('Add reference strategy').click();
    await dialog.locator('.reference-choice').first().waitFor();
    assert.equal(await dialog.locator('.reference-choice').count(), 1, 'Only strategies that are not references yet');
    await shot('add-reference');
    await dialog.locator('.reference-choice').getByRole('button', { name: 'Use as reference' }).click();
    await card('direct').getByText('Reference strategy', { exact: true }).waitFor();
    await button('Add reference strategy').click();
    await dialog.getByRole('button', { name: 'Add participant' }).click();
    await card('reference-passive').getByText('Reference strategy', { exact: true }).waitFor();
    assert.equal(await card('reference-passive').locator('[data-action=use-as-reference]').count(), 0, 'Built-in references stay references');

    // Real fights against it in an existing benchmark, outside standings.
    const menu = async (run, name, action) => {
      await page.goto(url + '/#' + new URLSearchParams({ view: 'run', run, tab: 'summary' }));
      await page.getByRole('heading', { name, exact: true }).waitFor();
      await page.locator('#run-chrome summary').filter({ hasText: 'More' }).first().click();
      await page.locator(`[data-action=${action}]:visible`).first().click();
    };
    const standings = JSON.stringify((await detail('weak-1')).standings);
    await menu('weak-1', 'weak 1', 'run-reference-strategies');
    await dialog.locator('[data-form=reference-evaluation]').waitFor();
    await dialog.locator('[name=reference][value=champion]').check();
    await shot('reference-dialog');
    await dialog.locator('button[name=evaluate]').click();
    const fights = async () => (await (await page.request.get(url + '/api/matches?' + new URLSearchParams({ page: '1', run: 'weak-1', kind: 'reference_strategies' }))).json()).matches || [];
    for (let i = 0; i < 120 && !((await fights()).length && !(await boot()).jobs.some(job => ['running', 'starting'].includes(job.status))); i++) await page.waitForTimeout(500);
    const played = await fights();
    assert(played.length && played.every(row => row.result.status === 'completed' && row.sides.some(id => id.startsWith('champion@'))));
    assert.equal(JSON.stringify((await detail('weak-1')).standings), standings, 'Reference fights never change the standings');
    await page.goto(url + '/#' + new URLSearchParams({ view: 'run', run: 'weak-1', tab: 'matches', kind: 'reference_strategies' }));
    await page.getByRole('heading', { name: /champion/ }).first().waitFor();
    await shot('fights');

    // Choice of references for a copy of the benchmark that wrote it.
    await menu('strong-1', 'strong 1', 'clone-run');
    await page.locator('#competition-form').waitFor();
    for (const section of await page.locator('details', { has: page.locator('[name=evaluation_reference]') }).all())
      if (!await section.evaluate(node => node.open)) await section.locator('> summary').click();
    await page.locator('[name=evaluation_reference][value=champion]').check();
    await page.locator('#editor-schedule').evaluate(node => { node.open = true; });
    await button('Calculate schedule').click();
    await page.waitForFunction(() => document.querySelector('#plan-preview').innerText.length > 10);
    // Untouched rules stay exactly those of the copied benchmark, so its strategies and Round 1 still match; a change is kept.
    const rules = () => page.evaluate(() => readCompetition(document.querySelector('#competition-form')).scenario);
    const saved = (await detail('strong-1')).metadata.config.scenario;
    assert.deepEqual(await rules(), saved);
    const turns = page.locator('#competition-form [name=max_turns]');
    await turns.evaluate((node, value) => { node.value = value; }, saved.max_turns - 1);
    assert.equal((await rules()).max_turns, saved.max_turns - 1);
    await turns.evaluate((node, value) => { node.value = value; }, saved.max_turns);
    assert.deepEqual(await rules(), saved);
    await page.locator('#editor-learning > summary').click();
    await page.locator('[name=round_one]').selectOption('strong-2');
    await page.locator('#plan-preview').evaluate(node => { node.textContent = ''; });
    await button('Calculate schedule').click();
    await page.waitForFunction(() => document.querySelector('#plan-preview').innerText.length > 10);
    await page.locator('[name=evaluation_reference][value=champion]').scrollIntoViewIfNeeded();
    await shot('benchmark-form');

    // Two groups of benchmarks: chosen from the start, unless one of them wrote it.
    await page.goto(url + '/#view=group-editor');
    await page.locator('#group-form').waitFor();
    const put = (run, group) => page.locator(`[data-group-run="${run}"][value="${group}"]`).check({ force: true });
    const opponent = page.locator('[name=opponent][value="participant:champion"]');
    await put('strong-2', 0); await put('weak-2', 1);
    assert(await opponent.isChecked());
    await put('strong-1', 0);
    assert(await opponent.isDisabled());
    assert.match(await page.locator('.group-opponent', { has: opponent }).innerText(), /Written in one of these benchmarks/);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url + '/#view=participants');
    await card('champion').waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Participants fit a phone');
    await shot('participants-mobile');
    assert.deepEqual(errors, []);
    console.log('Saved reference checks passed: conversation to reference, both directions, real unscored fights, benchmark form, group comparison, mobile.');
  } catch (error) {
    if (page) await page.screenshot({ path: path.join(artifacts, 'failure.png') }).catch(() => {});
    throw error;
  } finally {
    if (browser) await browser.close();
    server.kill('SIGINT');
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
