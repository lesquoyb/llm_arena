/* Real server, engine and jobs with scripted participants: a whole group comparison done with the mouse. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const artifacts = process.env.ARENA_UI_ARTIFACTS || path.join(root, 'runs', 'group-comparison-browser');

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
    const shot = name => page.screenshot({ path: path.join(artifacts, name + '.png'), fullPage: true });
    const button = name => page.getByRole('button', { name, exact: true });
    const put = (run, group) => page.locator(`[data-group-run="${run}"][value="${group}"]`).check({ force: true });
    const number = (name, value) => page.locator(`[name=${name}]`).fill(String(value));

    // Creation, reached from the Compare page.
    await page.goto(url + '/#view=compare');
    await page.getByRole('link', { name: 'Two groups of benchmarks' }).click();
    await button('Create a comparison').click();
    await page.locator('#group-form').waitFor();
    assert.equal(await page.locator('.group-run').count(), 4);
    await page.locator('#group-search').fill('strong');
    assert.equal(await page.locator('.group-run:visible').count(), 2);
    await put('strong-1', 0); await put('strong-2', 0);
    await page.locator('#group-search').fill('');
    await put('weak-1', 1); await put('weak-2', 0); await put('weak-2', 1);
    assert.equal(await page.locator('.group-choice input:checked[value="0"]').count(), 2);
    await page.locator('[name=group_name_0]').fill('stronger start');
    await page.locator('[name=group_name_1]').fill('départ faible');
    assert.equal(await page.locator('#group-selection').innerText(), '2 in stronger start, 2 in départ faible');
    assert(await page.locator('[name=opponent]:checked').count() > 1, 'Unmet reference opponents are chosen from the start');
    await page.locator('[name=paired]').check();
    assert.equal(await page.locator('.group-pairs tbody tr').count(), 2);
    const second = () => page.locator('.group-pairs tbody tr').first().locator('td').nth(2).innerText();
    const before = await second();
    await page.locator('[data-action=group-pair-down]').first().click();
    assert.notEqual(await second(), before);
    await page.locator('[name=paired]').uncheck();
    await page.locator('[name=chase_participant]').selectOption('mock-repair');
    assert(await page.locator('#group-spending').isHidden(), 'A scripted participant has no spending limit');
    await number('chase_max_conversations', 2);
    await page.locator('#group-chase-more > summary').click();
    for (const [name, value] of [['chase_confirmation', 10], ['chase_held_out_fights', 2], ['chase_practice_fights', 2], ['chase_practice', 2], ['chase_held_out', 2]]) await number(name, value);
    await page.locator('#group-fights > summary').click();
    for (const [name, value] of [['duel_fights', 200], ['pool_fights', 6], ['evaluation_fights', 2]]) await number(name, value);
    await page.locator('[name=name]').fill('Known levels');
    await shot('form');
    await button('Create comparison').click();
    await page.locator('.group-stages').waitFor();
    assert.equal(await page.locator('h1').innerText(), 'Known levels');
    assert.equal(await page.locator('#group-elo').count(), 0, 'Nothing is shown before the fights');
    await shot('created');

    // Settings can change until the first fight.
    await button('Change settings').click();
    await page.locator('#group-form').waitFor();
    assert.equal(await page.locator('.group-choice input:checked[value="0"]').count(), 2);
    assert.equal(await page.locator('[name=chase_participant]').inputValue(), 'mock-repair');
    await page.locator('[name=name]').fill('Known levels, second try');
    await button('Save changes').click();
    await page.getByRole('heading', { name: 'Known levels, second try' }).waitFor();
    await page.goto(url + '/#view=groups');
    await page.locator('.group-row').waitFor();
    assert.equal(await page.locator('.group-row').count(), 1, 'Changing settings replaces the comparison');
    await page.locator('.group-row h2 a').click();

    // Fights: stop, continue, then results without reloading the page.
    await button('Start fights').click();
    await page.locator('#dialog [name=parallel]').fill('4');
    await page.locator('#dialog').getByRole('button', { name: 'Start fights' }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('.group-progress progress')].some(bar => bar.value > 0), null, { timeout: 30000 });
    await button('Stop').click();
    await page.getByRole('button', { name: /^Continue \(/ }).waitFor({ timeout: 25000 });
    await shot('stopped');
    await page.getByRole('button', { name: /^Continue \(/ }).click();
    await page.locator('#dialog').getByRole('button', { name: 'Start fights' }).click();
    await page.locator('#group-elo').waitFor({ timeout: 120000 });
    await button('Start…').waitFor({ timeout: 60000 });
    assert.equal(await page.locator('.group-tile strong').nth(1).innerText(), '4 – 0');
    assert.match(await page.locator('.group-tile strong').first().innerText(), /^stronger start \+/);
    assert.equal(await page.locator('#group-elo .group-dot').count(), 4);
    assert.equal(await page.locator('#group-duels .group-cell[data-side=first]').count(), 4);
    assert.equal(await page.locator('#group-chases').count(), 0);
    assert.equal(await button('Change settings').count(), 0, 'A played comparison is frozen');
    await shot('fights');

    // The losers catch up at once: this participant always writes the full-strength strategy.
    await button('Start…').click();
    assert.match(await page.locator('#dialog').innerText(), /no model call and no charge/);
    assert.equal(await page.locator('#dialog [name=confirm_paid]').count(), 0);
    await page.locator('#dialog [name=parallel]').fill('4');
    await page.locator('#dialog').getByRole('button', { name: 'Start', exact: true }).click();
    await page.locator('.group-lead h3').waitFor({ timeout: 180000 });
    assert.equal(await page.locator('.group-lead h3').innerText(), 'stronger start is 1 conversation ahead on average');
    assert.equal(await page.locator('.group-stage[data-state=done]').count(), 3);
    await button('Conversations to catch up').click();
    assert.deepEqual(await page.locator('.group-cell').allInnerTexts(), ['1', '1', '1', '1']);
    await page.locator('#group-chases [data-chart-model="first-1"]').hover();
    await page.getByText('After 1 conversation: 4 of 4 attempts had beaten stronger start (100%)').waitFor();
    assert.equal(await page.locator('.group-spark').count(), 4);
    await page.locator('details.action-menu summary').click();
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'report.md' }).click()]);
    assert.match(fs.readFileSync(await file.path(), 'utf8'), /How long to beat/);
    await page.locator('details.action-menu summary').click();
    const [image] = await Promise.all([page.waitForEvent('download'), page.locator('#group-chases .chart-actions button').last().click()]);
    await image.saveAs(path.join(artifacts, 'how-long-to-beat-export.png'));
    await shot('finished');
    await page.locator('[data-action=group-chase-log]').first().click();
    await page.locator('#dialog .run-log').waitFor();
    await page.locator('#dialog').getByRole('button', { name: /close/i }).first().click();

    // Narrow screens keep every section inside the page.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'The page must not scroll sideways');
    await shot('mobile');
    await page.setViewportSize({ width: 1280, height: 1000 });

    // One attempt is a normal benchmark, with its goal on top.
    await page.getByRole('link', { name: 'Open', exact: true }).first().click();
    await page.locator('#goal-progress').waitFor();
    assert.match(await page.locator('#goal-progress h2').innerText(), /^Caught up after 1 conversation/);
    assert.equal(await button('Resume').count(), 0, 'A finished attempt has nothing left to play');
    await page.locator('#competition-activity', { hasText: 'Completed' }).waitFor();
    await shot('attempt');
    await page.getByRole('link', { name: 'Back to the comparison' }).click();
    await page.locator('.group-stages').waitFor();

    // Its fights and attempts stay out of the other lists.
    await page.goto(url + '/#view=competitions');
    await page.getByText('strong 1').first().waitFor();
    assert.equal(await page.locator('a[href*="comparisons%2F"]').count(), 0);

    // A new benchmark can start from the Round 1 strategies of another one.
    await button('New benchmark').first().click();
    await page.locator('#competition-form').waitFor();
    await page.locator('#editor-learning > summary').click();
    await page.locator('[name=round_one]').selectOption('strong-1');
    await button('Calculate schedule').or(page.locator('#editor-schedule > summary')).first().click();
    await button('Calculate schedule').click();
    await page.getByText('Both competitions need the same scenario').first().waitFor();
    assert.deepEqual(errors.filter(message => !/status of 400/.test(message)), []);
    console.log('Group comparison browser test passed');
  } catch (error) {
    await page?.screenshot({ path: path.join(artifacts, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser?.close();
    server.kill('SIGINT');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
