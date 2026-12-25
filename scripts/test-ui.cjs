/* Browser-only development check. Production needs neither Node nor Playwright. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { chromium } = require("playwright");
const root = path.resolve(__dirname, "..");
const python =
  process.env.ARENA_UI_TEST_PYTHON ||
  (fs.existsSync(path.join(root, ".venv", "bin", "python"))
    ? path.join(root, ".venv", "bin", "python")
    : "python");
const artifacts =
  process.env.ARENA_UI_ARTIFACTS || path.join(root, "runs", "ui-browser");
// Builds and equipment sit in a collapsed roster disclosure that re-renders closed.
async function openBenchmarkOptions(page) {
  await page.locator('details.benchmark-options').first().waitFor({state:'attached'});
  for(const id of ['editor-learning','editor-rules','editor-limits','editor-source','editor-schedule']) {
    const details=page.locator('#'+id);
    if(!await details.evaluate(node=>node.open))await details.locator(':scope > summary').click();
  }
}
async function openRoster(page) {
  const roster = page.locator("details.roster-disclosure");
  if (!(await roster.evaluate((el) => el.open)))
    await roster.locator(":scope > summary").click();
}
// Conversation messages and session details render collapsed, and the view can
// re-render after navigation. Keep opening them until the expected text is visible.
async function reveal(page, text, containers = "details.message-shell") {
  await page.waitForFunction(
    ([wanted, selector]) => {
      for (const details of document.querySelectorAll(selector)) details.open = true;
      return [...document.querySelectorAll("main *")].some(
        (el) => el.textContent.trim() === wanted && el.checkVisibility(),
      );
    },
    [text, containers],
  );
}
async function revealMessage(page, text) {
  await reveal(page, text);
}
async function openAllMessages(page) {
  await page.locator("details.message-shell").first().waitFor({ state: "attached" });
  await page.evaluate(() => {
    for (const shell of document.querySelectorAll("details.message-shell")) shell.open = true;
  });
}
// Conversation actions sit in a collapsed toolbar menu.
async function conversationAction(page, name) {
  const menu = page.locator("#session-toolbar details.action-menu");
  if (!(await menu.evaluate((el) => el.open))) await menu.locator(":scope > summary").click();
  await menu.getByRole("button", { name, exact: true }).click();
}
async function main() {
  fs.mkdirSync(artifacts, { recursive: true });
  const server = spawn(
    python,
    [path.join(__dirname, "ui-browser-fixture.py")],
    {
      cwd: root,
      env: { ...process.env, PYTHONUTF8: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let browser;
  try {
    const url = await new Promise((resolve, reject) => {
      let text = "";
      const timer = setTimeout(
        () => reject(Error("Fixture server did not start")),
        20000,
      );
      server.stdout.on("data", (chunk) => {
        text += chunk.toString();
        if (text.includes("\n")) {
          clearTimeout(timer);
          try {
            resolve(JSON.parse(text.split("\n")[0]).url);
          } catch (error) {
            reject(error);
          }
        }
      });
      server.once("exit", (code) =>
        reject(Error("Fixture server exited " + code)),
      );
    });
    browser = await chromium.launch({
      headless: true,
      ...(process.env.ARENA_BROWSER_EXECUTABLE
        ? { executablePath: process.env.ARENA_BROWSER_EXECUTABLE }
        : {}),
      args: ["--no-sandbox"],
    });
    const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      }),
      errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (r) => {
      if (!r.url().startsWith(url))
        errors.push("Unexpected external request: " + r.url());
    });
    await page.goto(url);
    assert.equal(await page.locator("html").getAttribute("lang"), "en");
    await page
      .getByRole("heading", { name: "Overview", exact: true })
      .waitFor();
    await page.screenshot({
      path: path.join(artifacts, "dashboard.png"),
      fullPage: true,
    });
    // Review opens only failed conversations, while retaining the all-conversations view.
    await page.goto(url + "/#view=run&run=threads&tab=summary");
    await page.getByRole("button", { name: "Review & retry", exact: true }).click();
    const attentionList = page.locator("#overview-conversations");
    assert.equal(await page.getByLabel("Conversations shown").inputValue(), "attention");
    assert.equal(await attentionList.locator("tbody tr").count(), 1);
    assert((await attentionList.innerText()).includes("Provider HTTP 429"));
    assert((await attentionList.innerText()).includes("mock-single"));
    await page.getByLabel("Conversations shown").selectOption("all");
    assert.equal(await attentionList.locator("tbody tr").count(), 3);
    await page.getByRole("button", { name: "Review & retry", exact: true }).click();
    assert.equal(await attentionList.locator("tbody tr").count(), 1);

    await page.goto(url + "/#view=run&run=overview&tab=summary");
    await page.locator(".overview-matrix").waitFor();
    // Pool feedback tracks by model without turning branches into independent repetitions.
    await page.evaluate(() => {
      window.__originalDetail = S.detail;
      S.detail = structuredClone(S.detail);
      S.detail.metadata.config.models.forEach(model => model.provider = "openai");
      S.repetitionMetric = "cost";
      LiveDOM.replace(document.querySelector("#repetition-variance"), repetitionVariance(S.detail, overviewData(S.detail)));
    });
    assert.equal(await page.locator(".repetition-point").count(), 9);
    await page.getByLabel('Analysis',{exact:true}).selectOption('variability');
    await page.getByLabel("Repetition grouping").selectOption("model");
    assert.equal(await page.locator(".repetition-point").count(), 3);
    assert((await page.locator("#repetition-variance").innerText()).includes("Feedback tracks pooled"));
    assert((await page.locator(".repetition-point").first().locator("..").getAttribute("aria-label")).includes("Average of 3 conversations"));
    await page.getByLabel("Repetition grouping").selectOption("separate");
    assert.equal(await page.locator(".repetition-point").count(), 9);
    await page.evaluate(() => { S.detail = window.__originalDetail; delete window.__originalDetail; S.repetitionMetric = undefined; S.repetitionRounds = undefined; });
    // Large counts and many models must remain inside their own matrix cells.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.evaluate(() => {
        const names = Array.from({ length: 12 }, (_, i) => `long-provider-model-name-${i}`);
        const matrix = names.flatMap(who => names.map(other => ({ who, other,
          score: 0.5, wins: 12345678, draws: 12345678, losses: 12345678,
          completed: 37037034, failures: 12345678,
          entrants: new Set([who]), opponents: new Set([other]), stages: new Set(["."]) })));
        document.querySelector(".overview-matrix-wrap").outerHTML = overviewMatrix({
          scope: { source: "competition", matrix: "models", round: "all" }, matrix });
      });
      const overflow = await page.locator(".overview-matrix td a").evaluateAll(links =>
        links.filter(link => {
          const cell = link.closest("td").getBoundingClientRect(), box = link.getBoundingClientRect();
          return box.left < cell.left - 1 || box.right > cell.right + 1;
        }).map(link => link.textContent));
      assert.deepEqual(overflow, [], `Matrix counts overflow cells at viewport ${width}`);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator(".overview-matrix-wrap").screenshot({ path: path.join(artifacts, `matrix-large-${width}.png`) });
    }
    assert.deepEqual(errors, []);
    if (process.env.ARENA_UI_FOCUS === "review-matrix") {
      console.log("Browser checks passed: failed-conversation review, pooled model repetitions, large matrix counts on desktop and mobile.");
      return;
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(url);
    await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
    await page
      .getByRole("link", { name: "Participants", exact: false })
      .click();
    if (process.env.ARENA_UI_FOCUS === "openai-provider") {
      await page.getByRole("button", { name: "Providers & bulk add" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Protocol").selectOption("openai-compatible");
      assert(await dialog.locator('[name="endpoint"]').evaluate(input => input.required));
      await dialog.getByLabel("Protocol").selectOption("openai");
      assert(await dialog.locator('[name="endpoint"]').isHidden());
      assert(await dialog.locator('[name="endpoint"]').isDisabled());
      assert.equal(await dialog.locator('[name="api_key_env"]').inputValue(), "ARENA_OPENAI_KEY");
      await dialog.getByLabel("Provider name").fill("Official");
      await dialog.locator('[name="secret"]').fill("API");
      const rejected = page.waitForResponse(r => r.url().endsWith("/api/provider"));
      await dialog.getByRole("button", { name: "Save connection" }).click();
      assert.match(await (await rejected).text(), /actual OpenAI API key/);
      await dialog.locator('[name="secret"]').fill("");
      const saved = page.waitForResponse(r => r.url().endsWith("/api/provider") && r.ok());
      await dialog.getByRole("button", { name: "Save connection" }).click();
      assert.equal((await saved).request().postDataJSON().spec.endpoint, undefined);
      assert.deepEqual(errors, []);
      console.log("Browser checks passed: official endpoint omitted, compatible endpoint required, placeholder rejected.");
      return;
    }
    await page.getByRole("button", { name: "Add participant" }).click();
    if (process.env.ARENA_UI_FOCUS === "subscription-tools") {
      const dialog=page.getByRole('dialog');
      await dialog.getByLabel('Provider', {exact:true}).selectOption('codex');
      await dialog.locator('[name=id]').fill('browser-cli');
      await dialog.getByLabel('Model ID or CLI alias').fill('fixture-model');
      const tools=dialog.getByLabel('Let the CLI use its own tools', {exact:true});
      const effort=dialog.getByLabel('Reasoning effort', {exact:true});
      assert(!await tools.isChecked());
      assert(!await effort.evaluate(node=>node.required));
      await tools.check();
      assert(await effort.evaluate(node=>node.required));
      assert(!await effort.evaluate(node=>node.checkValidity()));
      await effort.selectOption('high');
      const saved=page.waitForResponse(r=>r.url().endsWith('/api/participant')&&r.ok());
      await dialog.getByRole('button',{name:'Save participant',exact:true}).click();
      assert.deepEqual((await saved).request().postDataJSON().spec.parameters,{reasoning_effort:'high',cli_tools:true});
      const card=page.locator('.profile-card').filter({has:page.locator('.card-title[data-id="browser-cli"]')});
      assert.match(await card.innerText(),/CLI tools\s+Allowed/);
      await card.getByRole('button',{name:'Configure',exact:true}).click();
      assert(await tools.isChecked());
      assert.equal(await effort.inputValue(),'high');
      assert(await effort.evaluate(node=>node.required));
      await tools.uncheck();
      assert(!await effort.evaluate(node=>node.required));
      await effort.selectOption('');
      const resaved=page.waitForResponse(r=>r.url().endsWith('/api/participant')&&r.ok());
      await dialog.getByRole('button',{name:'Save participant',exact:true}).click();
      assert.deepEqual((await resaved).request().postDataJSON().spec.parameters,{});
      assert.deepEqual(errors,[]);
      console.log('Browser checks passed: CLI tool preference, required explicit effort, saved settings and participant summary.');
      return;
    }
    if (process.env.ARENA_UI_FOCUS === "anthropic-effort") {
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Provider", { exact: true }).selectOption("anthropic");
      await dialog.locator('[name="id"]').fill("browser-claude");
      await dialog.getByLabel("Exact model ID").fill("claude-sonnet-4-6");
      const effort = dialog.getByLabel("Reasoning effort");
      assert(await effort.locator('option[value="xhigh"]').evaluate(option => option.disabled));
      await dialog.getByLabel("Exact model ID").fill("claude-sonnet-5-5");
      await effort.selectOption("xhigh");
      await dialog.locator('[name="input_price"]').fill("0");
      await dialog.locator('[name="output_price"]').fill("0");
      await dialog.locator("summary").filter({ hasText: "Advanced settings" }).click();
      await dialog.locator('[name="max_output_tokens"]').fill("4096");
      const saved = page.waitForResponse(r => r.url().endsWith("/api/participant") && r.ok());
      await dialog.getByRole("button", { name: /Save/ }).click();
      assert.deepEqual((await saved).request().postDataJSON().spec.parameters.output_config, { effort: "xhigh" });
      await page.getByRole("button", { name: "browser-claude", exact: true }).click();
      assert.equal(await page.getByRole("dialog").getByLabel("Reasoning effort").inputValue(), "xhigh");
      await dialog.getByLabel("Provider", { exact: true }).selectOption("openai-compatible");
      assert.deepEqual(JSON.parse(await dialog.locator('[name="parameters"]').inputValue()), {});
      assert.equal(await dialog.getByLabel("Reasoning effort").inputValue(), "");
      assert.deepEqual(errors, []);
      console.log("Browser checks passed: Anthropic effort can be selected, saved and reopened.");
      return;
    }
    await page.locator('#dialog [name="id"]').fill("browser-api");
    await page.getByLabel("Provider", { exact: true }).selectOption("openai");
    assert.equal(
      await page.locator('#dialog [name="id"]').inputValue(),
      "browser-api",
    );
    await page.locator("#dialog").evaluate((el) => {
      el.style.width = "240px";
      el.style.maxHeight = "260px";
    });
    const modalTip = page.locator("#dialog .help-tip").first();
    await modalTip.focus();
    await modalTip.locator(".help-bubble").waitFor({ state: "visible" });
    const tooltipGeometry = await modalTip.evaluate((anchor) => {
      const bubble = anchor.querySelector(".help-bubble"),
        rect = bubble.getBoundingClientRect(),
        modal = anchor.closest("dialog").getBoundingClientRect();
      const points = [
        [rect.left + 2, rect.top + 2],
        [rect.right - 2, rect.top + 2],
        [rect.left + 2, rect.bottom - 2],
        [rect.right - 2, rect.bottom - 2],
      ];
      const outside = points.find(
        ([x, y]) =>
          x < modal.left ||
          x > modal.right ||
          y < modal.top ||
          y > modal.bottom,
      );
      return {
        open: bubble.matches(":popover-open"),
        withinViewport:
          rect.left >= 0 &&
          rect.top >= 0 &&
          rect.right <= innerWidth &&
          rect.bottom <= innerHeight,
        outsideVisible: Boolean(
          outside &&
            document.elementFromPoint(...outside)?.closest(".help-bubble") ===
              bubble,
        ),
      };
    });
    assert(
      tooltipGeometry.open &&
        tooltipGeometry.withinViewport &&
        tooltipGeometry.outsideVisible,
      "Tooltip must paint outside the modal without clipping",
    );
    await page.keyboard.press("Escape");
    assert(
      await page.locator("#dialog").evaluate((el) => el.open),
      "Escape dismisses the tooltip before the dialog",
    );
    await page.locator("#dialog").evaluate((el) => {
      el.style.width = "";
      el.style.maxHeight = "";
    });
    await page.setViewportSize({ width: 375, height: 700 });
    await modalTip.click();
    assert(
      await modalTip.locator(".help-bubble").evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          r.top >= 0 &&
          r.bottom <= innerHeight
        );
      }),
    );
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 1000 });
    const icon = await page.request.get(url + "/favicon.png");
    assert.equal(icon.status(), 200);
    assert.equal(icon.headers()["content-type"], "image/png");
    assert((await icon.body()).length > 1000);
    await page.route("**/api/models", async (route) => {
      const payload = route.request().postDataJSON();
      assert.equal(payload.provider, "openai");
      await route.fulfill({
        json: {
          models: [
            {
              id: "fixture-model",
              name: "Catalog model " + "long model name ".repeat(15),
            },
            { id: "other-model", name: "Other model" },
          ],
          excluded: [{ id: "image-model", reason: "Image generation only" }],
          truncated: false,
        },
      });
    });
    await page.getByRole("button", { name: "Load models" }).click();
    await page.getByLabel("Search models").fill("fixture");
    assert.equal(await page.locator(".model-option").count(), 1);
    const modelFits = await page
      .locator(".model-option strong")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
    assert(modelFits, "Long model names must wrap without horizontal clipping");
    await page.locator(".model-option").click();
    await page.getByText("Excluded models", { exact: true }).click();
    await page
      .locator("#excluded-model-list")
      .getByText("Image generation only", { exact: false })
      .waitFor();
    assert.equal(
      await page.getByLabel("Exact model ID").inputValue(),
      "fixture-model",
    );
    assert.equal(
      await page.getByLabel("Maximum input per call").inputValue(),
      "",
    );
    assert.equal(
      await page.getByLabel("Maximum output per call").inputValue(),
      "",
    );
    // Seeds, limits and retries live in the collapsed advanced settings.
    await page.getByRole("dialog").locator("summary").filter({ hasText: "Advanced settings" }).click();
    await page.getByLabel("Model seed").fill("42");
    assert.equal(
      await page
        .getByLabel("Input price / million")
        .evaluate((el) => el.closest("label").querySelectorAll("small").length),
      0,
    );
    await page.getByLabel("Input price / million").fill("1.25");
    await page.getByLabel("Output price / million").fill("2.5");
    await page.getByLabel("Cache read price / million").fill("0.125");
    await page
      .getByLabel("API key (this server session only)")
      .fill("browser-only-secret");
    await page.route(
      "**/api/participant",
      (route) =>
        route.fulfill({
          status: 400,
          json: { error: "Fixture validation error: choose a valid model" },
        }),
      { times: 1 },
    );
    await page.getByRole("button", { name: "Save participant" }).click();
    await page.locator("#dialog-error").waitFor({ state: "visible" });
    assert(
      await page
        .locator("#dialog-error")
        .evaluate((el) => el.closest("dialog").open),
    );
    assert(
      (await page.locator("#dialog-error").textContent()).includes(
        "Fixture validation error",
      ),
    );
    assert.equal(
      await page.locator('#dialog [name="id"]').inputValue(),
      "browser-api",
    );
    await page.getByRole("button", { name: "Save participant" }).click();
    await page.getByText("browser-api", { exact: true }).waitFor();
    const boot = await page.request.get(url + "/api/bootstrap");
    const bootData = await boot.json();
    assert(!JSON.stringify(bootData).includes("browser-only-secret"));
    assert.equal(
      bootData.participants.find((p) => p.spec.id === "browser-api").spec
        .parameters.seed,
      42,
    );
    await page.getByRole("button", { name: "Add participant" }).click();
    await page.getByLabel("Provider", { exact: true }).selectOption("gemini");
    assert.equal(
      await page.getByLabel("API key environment variable").inputValue(),
      "ARENA_GEMINI_KEY",
    );
    assert.equal(await page.getByLabel("Model seed").inputValue(), "0");
    await page.getByLabel("Provider", { exact: true }).selectOption("anthropic");
    assert.equal(await page.getByLabel("Model seed").count(), 0);
    await page.getByRole("dialog").locator("summary").filter({ hasText: "Advanced settings" }).click();
    await page
      .getByText("Seed: not available in the Anthropic API.", { exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("link", { name: "Benchmarks", exact: false })
      .click();
    await page.getByRole("button", { name: "New benchmark" }).click();
    await openBenchmarkOptions(page);
    await page.getByLabel("Benchmark name").fill("Configuration navigateur");
    if (process.env.ARENA_UI_FOCUS === "improvement-tracks") {
      await page.locator('[name="generations"]').fill("3");
      const withFeedback = page.getByLabel("With feedback", { exact: true });
      const withoutFeedback = page.getByLabel("Without feedback", { exact: true });
      for (const tracks of [["control"], ["feedback"], ["control", "feedback"], []]) {
        await withFeedback.setChecked(tracks.includes("feedback"));
        await withoutFeedback.setChecked(tracks.includes("control"));
        const planned = page.waitForResponse(response =>
          response.url().endsWith("/api/plan") && response.request().method() === "POST");
        await page.getByRole("button", { name: "Calculate schedule", exact: true }).click();
        const response = await planned;
        assert.deepEqual(response.request().postDataJSON().config.improvement_conditions, tracks);
        assert.equal(response.ok(), tracks.length > 0);
      }
      assert.deepEqual(errors, []);
      console.log("Browser checks passed: independent improvement tracks.");
      return;
    }
    await page.getByLabel("Repetitions per model").fill("3");
    await page.locator('[name="generations"]').fill("2");
    await page.getByLabel("Competition type").selectOption("evolutionary");
    await page.getByLabel("Replacements per model per round").fill("1");
    const populationPlan = page.waitForResponse(response =>
      response.url().endsWith("/api/plan") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Calculate schedule", exact: true }).click();
    const plannedPopulation = await populationPlan;
    assert(plannedPopulation.ok(), JSON.stringify(await plannedPopulation.json()));
    assert.deepEqual(plannedPopulation.request().postDataJSON().config.evolutionary,
      { replace: 1, cross_models: false });
    await page.getByText("New descendants per round (after Round 1)").waitFor();
    await page.getByLabel("Parents per replacement").selectOption("1");
    const singleParentPlan = page.waitForResponse(response =>
      response.url().endsWith("/api/plan") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Calculate schedule", exact: true }).click();
    const plannedSingleParent = await singleParentPlan;
    assert(plannedSingleParent.ok(), JSON.stringify(await plannedSingleParent.json()));
    assert.deepEqual(plannedSingleParent.request().postDataJSON().config.evolutionary,
      { replace: 1, cross_models: false, parents: 1 });
    if (process.env.ARENA_UI_FOCUS === "population") {
      assert.deepEqual(errors, []);
      console.log("Browser checks passed: evolutionary competition configuration and schedule.");
      return;
    }
    await page.getByLabel("Competition type").selectOption("standard");
    await page.getByLabel("Repetitions per model").fill("2");
    await page.locator('[name="generations"]').fill("4");
    await page
      .getByLabel("Round stopping rule", { exact: true })
      .selectOption("manual");
    assert(
      await page.locator('[name="generations"]').isDisabled(),
    );
    await page
      .getByLabel("Round stopping rule", { exact: true })
      .selectOption("fixed");
    await page.locator('[name="generations"]').fill("1");
    const realisticStats = page.getByLabel(
      "Realistic stats (capital, components and alterations)",
    );
    assert(await realisticStats.isChecked());
    assert.equal(await page.getByLabel("Maximum turns").inputValue(), "1000");
    assert.equal(await page.locator('[name="team_size"]').inputValue(), "1");
    assert.equal(
      await page.getByLabel("Level (all members)").inputValue(),
      "300",
    );
    assert.equal(
      await page.locator('[name="member_0_strength"]').inputValue(),
      "600",
    );
    assert.equal(
      await page.locator('[name="weapons"]').inputValue(),
      "37, 45, 151, 153",
    );
    const componentPicker = page.locator(
      '[data-member-build="0"] [data-kind="components"]',
    );
    // Builds and equipment sit in a collapsed roster disclosure.
    await openRoster(page);
    await componentPicker.locator("summary").first().click();
    const initialCapital = await page
      .locator(".member-stat-summary")
      .first()
      .innerText();
    await componentPicker.locator('input[value="313"]').check();
    assert.equal(
      await page.locator('[name="member_0_ram"]').inputValue(),
      "10",
    );
    assert.equal(
      await page.locator(".member-stat-summary").first().innerText(),
      initialCapital,
    );
    assert(
      (await page.locator(".equipment-capacity").first().innerText()).includes(
        "10 chip slots",
      ),
    );
    await componentPicker.locator('input[value="317"]').check();
    assert.equal(
      await page.locator('[name="member_0_resistance"]').inputValue(),
      "-30",
    );
    assert.equal(await page.locator('[name="member_0_mp"]').inputValue(), "7");
    await page.locator('[data-stat-slider="mp"]').evaluate((n) => {
      n.value = "8";
      n.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await page.locator('[name="member_0_mp"]').inputValue(), "8");
    await componentPicker.locator('input[value="317"]').uncheck();
    assert.equal(await page.locator('[name="member_0_mp"]').inputValue(), "7");
    await page.locator('[name="member_0_mp"]').fill("6");
    await page.locator('[name="member_0_mp"]').dispatchEvent("change");
    await componentPicker.locator('input[value="313"]').uncheck();
    assert.equal(await page.locator('[name="member_0_ram"]').inputValue(), "6");
    assert.equal(
      await page.locator(".member-stat-summary").first().innerText(),
      initialCapital,
    );
    await componentPicker.locator("summary").first().click();
    const mpHelp = await page
      .locator('[data-stat-row="mp"] .help-bubble')
      .first()
      .innerText();
    assert(mpHelp.includes("Next +1: 80 capital"));
    await page.locator('[name="member_0_strength"]').fill("400");
    await page.locator('[data-stat-slider="mp"]').evaluate((n) => {
      n.value = "7";
      n.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await page.locator('[name="member_0_mp"]').inputValue(), "7");
    assert(
      (await page.locator(".member-stat-summary").first().innerText()).includes(
        "320 capital remaining",
      ),
    );
    await page.screenshot({
      path: path.join(artifacts, "character-sheet.png"),
      fullPage: true,
    });
    const bootstrap = await (
      await page.request.get(url + "/api/bootstrap")
    ).json();
    const baseLeek = bootstrap.default_config.scenario.entity;
    const leeks = Array.from({ length: 4 }, (_, i) => ({
      id: 100 + i,
      name: `Fixture public ${i + 1}`,
      level: i === 0 ? 301 : 300,
      ...Object.fromEntries(
        Object.entries(baseLeek)
          .filter(
            ([key, value]) => key !== "level" && typeof value === "number",
          )
          .map(([key, value]) => [
            "total_" + key,
            value +
              (key === "life" ? (i === 0 ? -1 : -4) : key === "ram" ? 5 : 0),
          ]),
      ),
      components: [{ template: 313, stats: { ram: 1, life: -4 } }],
      weapons: [{ template: i === 1 ? 45 : 37 }],
      chips: i === 1 ? [{ template: 3 }] : [],
    }));
    const composition = {
      id: 9,
      name: "Fixture composition",
      talent: 1000,
      leeks: leeks.map((l) => ({ id: l.id })),
    };
    const snapshot = {
      fetched_at: "2026-10-15T00:00:00+00:00",
      rank: 1,
      ranking_entry: { id: 8, name: "Fixture team" },
      team: { id: 8, compositions: [composition] },
      composition,
      leeks,
    };
    await page
      .getByText("Refresh or replace the saved Dream team", { exact: true })
      .click();
    await page
      .getByLabel("Public team snapshot JSON", { exact: true })
      .fill(JSON.stringify(snapshot));
    await page
      .getByRole("button", { name: "Import snapshot", exact: true })
      .click();
    await page
      .locator('[name="member_3_level"]')
      .waitFor({ state: "attached" });
    assert.equal(
      await page.locator('[name="member_0_level"]').inputValue(),
      "301",
    );
    await openRoster(page);
    await page.locator('[data-action="character-tab"][data-index="1"]').click();
    assert.equal(
      await page.locator('[name="member_1_level"]').inputValue(),
      "300",
    );
    assert.equal(
      await page.locator('[name="member_1_weapons"]').inputValue(),
      "45",
    );
    assert.equal(
      await page.locator('[name="member_1_chips"]').inputValue(),
      "3",
    );
    assert(!(await realisticStats.isChecked()));
    const publishedStats = await page
      .locator("input[data-stat]")
      .evaluateAll((inputs) => inputs.map((input) => input.value));
    const conversionResponse = page.waitForResponse((response) =>
      response.url().endsWith("/api/stats/realistic"),
    );
    await realisticStats.check();
    const conversionResult = await conversionResponse;
    assert(
      conversionResult.ok(),
      JSON.stringify(await conversionResult.json()),
    );
    await page
      .locator('#member-stat-builds[data-mode="realistic-v1"]')
      .waitFor();
    assert.deepEqual(
      await page
        .locator("input[data-stat]")
        .evaluateAll((inputs) => inputs.map((input) => input.value)),
      publishedStats,
      "Public totals and altered instances must survive realistic validation",
    );
    assert(
      (await page.locator("#stats-validation").innerText()).includes(
        "All final stats preserved",
      ),
    );
    await realisticStats.uncheck();
    assert(
      Number(
        await page
          .locator('[data-member-build="1"] [data-stat-slider="mp"]')
          .getAttribute("max"),
      ) < 100,
      "Imported builds need useful slider ranges",
    );
    await page
      .locator('[data-action="preset-simple"]')
      .click();
    await page
      .locator('[data-action="preset-dream"]')
      .click();
    await page
      .locator('[name="member_3_level"]')
      .waitFor({ state: "attached" });
    assert.equal(
      await page.locator('[name="member_0_level"]').inputValue(),
      "301",
    );
    await page
      .locator('[data-action="preset-llm"]')
      .click();
    await page.locator('[name="team_mode"]').waitFor();
    assert.equal(
      await page.locator('[name="team_mode"]').inputValue(),
      "participant",
    );
    assert.equal(await page.locator('[name="team_size"]').inputValue(), "4");
    assert.equal(
      await page.locator('[name="member_0_level"]').inputValue(),
      "300",
    );
    assert(await realisticStats.isChecked());
    assert(
      (await page.locator("#preset-status").innerText()).includes(
        "validate_team",
      ),
    );
    const teamPlanRequest = page.waitForRequest(
      (request) =>
        request.url().endsWith("/api/plan") && request.method() === "POST",
    );
    await page
      .getByRole("button", { name: "Calculate schedule", exact: true })
      .click();
    const plannedTeam = (await teamPlanRequest).postDataJSON().config.scenario;
    assert.equal(plannedTeam.team_selection.require_capital, true);
    assert.equal(plannedTeam.preset, "llm-team");
    await page
      .locator("#plan-preview")
      .getByText("Conversations", { exact: true })
      .waitFor();
    await page.getByLabel("Team setup").selectOption("fixed");
    assert(await page.locator("#fixed-roster").isVisible());
    const fixedRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/plan"),
    );
    await page.getByRole("button", { name: "Calculate schedule" }).click();
    const fixedScenario = (await fixedRequest).postDataJSON().config.scenario;
    assert.equal(fixedScenario.preset, "custom");
    assert.equal(fixedScenario.team_selection, undefined);
    await page
      .locator('[data-action="preset-simple"]')
      .click();
    await page.locator('[name="member_0_strength"]').waitFor({ state: "attached" });
    await openRoster(page);
    assert.equal(await page.locator("[data-member-build]").count(), 1);
    await page.locator('[name="team_size"]').fill("2");
    await page.locator('[name="team_size"]').press("Tab");
    await page.getByLabel("Level (all members)").fill("100");
    await page.getByLabel("Level (all members)").press("Tab");
    const highLevelWeapon = page.locator(
      '.equipment-picker[data-name="weapons"] .equipment-check[value="48"]',
    );
    const highLevelChip = page.locator(
      '.equipment-picker[data-name="chips"] .equipment-check[value="76"]',
    );
    assert(await highLevelWeapon.isDisabled());
    assert(await highLevelChip.isDisabled());

    await realisticStats.uncheck();
    assert(await highLevelWeapon.isEnabled());
    assert(await highLevelChip.isEnabled());
    await page.locator('[name="member_0_strength"]').fill("100000");
    await realisticStats.check();
    await page.waitForFunction(() =>
      document
        .querySelector("#stats-validation")
        ?.textContent.includes("validation failed"),
    );
    assert(!(await realisticStats.isChecked()));
    assert(await highLevelWeapon.isEnabled());
    assert.equal(
      await page.locator('[name="member_0_strength"]').inputValue(),
      "100000",
    );
    // A failed validation preserves the build. Supply a valid level-100 build explicitly.
    const validLevel100 = {
      life: 597,
      strength: 100,
      wisdom: 0,
      agility: 0,
      resistance: 0,
      science: 0,
      magic: 0,
      frequency: 100,
      cores: 5,
      ram: 6,
      tp: 12,
      mp: 5,
    };
    for (const i of [0, 1]) {
      await page
        .locator(`[data-action="character-tab"][data-index="${i}"]`)
        .click();
      for (const [key, value] of Object.entries(validLevel100))
        await page.locator(`[name="member_${i}_${key}"]`).fill(String(value));
    }
    await page.locator('[data-action="character-tab"][data-index="0"]').click();
    await realisticStats.check();
    await page
      .locator('#member-stat-builds[data-mode="realistic-v1"]')
      .waitFor();
    assert(await highLevelWeapon.isDisabled());
    assert(await highLevelChip.isDisabled());
    assert.equal(
      await page.locator('[name="member_0_strength"]').inputValue(),
      "100",
    );
    const defaultWeaponPicker = page.locator(
      '.equipment-picker[data-name="weapons"]',
    );
    await defaultWeaponPicker.locator(":scope > summary").click();
    await defaultWeaponPicker.locator('.equipment-check[value="38"]').check();
    await defaultWeaponPicker.locator(":scope > summary").click();
    await page.getByLabel("Level (all members)").fill("7");
    await page.getByLabel("Level (all members)").press("Tab");
    assert.equal(await page.locator('[name="weapons"]').inputValue(), "37");
    assert(
      (await page.locator("#equipment-removals").innerText()).includes(
        "Removed",
      ),
    );
    await page.getByLabel("Level (all members)").fill("100");
    await page.getByLabel("Level (all members)").press("Tab");
    await page.locator('[name="member_0_strength"]').fill("200");
    await page.locator('[data-action="character-tab"][data-index="1"]').click();
    await page.locator('[name="member_1_strength"]').fill("0");
    await page.locator('[name="member_1_wisdom"]').fill("200");
    assert.equal(
      await page.locator('[name="member_0_strength"]').inputValue(),
      "200",
    );
    assert.equal(
      await page.locator('[name="member_1_wisdom"]').inputValue(),
      "200",
    );
    assert(
      (
        await page
          .locator('[data-stat-row="mp"] .stat-cost')
          .first()
          .innerText()
      ).includes("capital"),
    );
    await page.locator('[name="member_1_chips"]').evaluate((el) => {
      el.value = "3";
    });
    await page.locator('[data-action="character-tab"][data-index="0"]').click();
    await page.locator('[name="member_0_strength"]').fill("400");
    const invalidStats = await page
      .locator("#competition-form")
      .evaluate((form) =>
        [...form.querySelectorAll("input")]
          .filter((n) => !n.validity.valid)
          .map((n) => ({
            name: n.name,
            value: n.value,
            min: n.min,
            max: n.max,
            error: n.validationMessage,
          })),
      );
    assert.deepEqual(
      invalidStats,
      [],
      "Stat inputs must be valid before checking the shared capital budget",
    );
    await page
      .getByRole("button", { name: "Save configuration", exact: true })
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector("#competition-error")
        ?.textContent.toLowerCase()
        .includes("capital"),
    );
    await page.locator('[name="member_0_strength"]').fill("200");
    await page
      .getByRole("button", { name: "Official rules and scope", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("heading", {
        name: "Realistic stats and per-leek builds",
        exact: true,
      })
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();

    for (const name of [
      "Model calls",
      "Tool calls",
      "Preparation matches",
      "Preparation time (seconds)",
      "API spending limit per conversation",
      "API spending limit for the experiment",
    ]) {
      assert.equal(
        await page.getByLabel(name, { exact: false }).inputValue(),
        "",
      );
    }
    assert(
      (await page.locator(".equipment-capacity").first().innerText()).includes(
        "3 weapon slots · 6 chip slots",
      ),
    );
    await page.getByLabel("Team setup").selectOption("participant");
    const specialChip = page.locator(
      '.equipment-picker[data-name="team_allowed_chips"] .equipment-check[value="418"]',
    );
    assert.equal(
      await specialChip.count(),
      0,
      "Boss chips must be absent from selectors",
    );
    assert(await page.locator("#fixed-roster").isHidden());
    assert.equal(
      await page.getByLabel("Competition weapon cap per member").count(),
      0,
    );
    assert.equal(await page.locator('[name="team_allowed_chips"]').count(), 0);
    const independentRequest = page.waitForRequest((request) =>
      request.url().endsWith("/api/plan"),
    );
    await page.getByRole("button", { name: "Calculate schedule" }).click();
    const independent = (await independentRequest).postDataJSON().config
      .scenario;
    assert.equal(independent.team_selection.independent_builds, true);
    assert.equal(independent.team_selection.require_capital, true);
    assert.equal(independent.team_selection.max_weapons, 4);
    assert.equal(independent.team_selection.max_chips, 50);
    assert.equal(independent.team_size, 4);
    assert.equal(independent.team_selection.allowed_weapons, undefined);
    await page.getByLabel("Team setup").selectOption("fixed");
    assert(await page.locator("#fixed-roster").isVisible());
    assert((await page.locator(".help-tip").count()) > 10);
    await page.locator(".help-tip:visible").first().focus();
    await page
      .locator(".help-tip:visible")
      .first()
      .locator(".help-bubble")
      .waitFor({ state: "visible" });
    await page
      .getByRole("button", { name: "Settings guide", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("heading", { name: "Advanced benchmark settings", exact: true })
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    assert.equal(
      await page.getByLabel("Benchmark name").inputValue(),
      "Configuration navigateur",
    );

    const savedComponents = page.locator(
      '[data-member-build="0"] [data-kind="components"]',
    );
    await savedComponents.locator(":scope > summary").click();
    await savedComponents.locator('input[value="313"]').check();
    assert.equal(
      await page.locator('[name="member_0_ram"]').inputValue(),
      "10",
    );
    await page.getByRole("button", { name: "Calculate schedule" }).click();
    await page
      .locator("#plan-preview")
      .getByText("Conversations", { exact: true })
      .waitFor();
    assert((await page.locator("#plan-preview").innerText()).includes("4"));
    await page.getByLabel("Repetitions per model").fill("1");
    await page.getByLabel("Maximum turns").fill("1");
    await page.locator('[name="include_mirrors"]').uncheck();
    await page.getByRole("button", { name: "Save configuration" }).click();
    const configRow = page
      .locator("article.draft-card")
      .filter({ hasText: "Configuration navigateur" });
    await configRow.waitFor();
    const configured = (
      await (await page.request.get(url + "/api/bootstrap")).json()
    ).drafts.find((d) => d.config.name === "Configuration navigateur").config;
    assert.deepEqual(configured.budget_per_session, {});
    assert.equal(configured.scenario.stats_mode, "realistic-v1");
    assert.equal(configured.scenario.member_stats[0].capital.strength, 100);
    assert.equal(configured.scenario.member_stats[1].capital.wisdom, 100);
    assert.deepEqual(configured.scenario.member_stats[0].components, [313]);
    assert.deepEqual(configured.scenario.member_stats[1].components, []);
    assert.equal(configured.scenario.entity.ram, 10);
    assert.equal(configured.scenario.member_stats[0].capital.ram, 0);
    assert.deepEqual(configured.scenario.member_stats[0].chips, []);
    assert.deepEqual(configured.scenario.member_stats[1].chips, [3]);
    assert.equal(configured.scenario.team_selection, undefined);

    await configRow.getByRole("button", { name: "Launch" }).click();
    assert(
      (await page.getByRole("dialog").innerText()).includes("No LLM calls"),
    );
    assert.equal(
      await page.getByRole("dialog").locator("[name=confirm_paid]").count(),
      0,
    );
    if (process.env.ARENA_UI_LIVE_ENGINE === "1") {
      await page
        .getByRole("button", { name: "Start benchmark", exact: true })
        .click();
      await page.waitForFunction(
        async () => {
          const run = new URLSearchParams(location.hash.slice(1)).get("run");
          if (!run) return false;
          const response = await fetch("/api/runs"),
            data = await response.json();
          const job = data.jobs.find((j) => j.run === run);
          if (job?.status === "failed") throw Error("Real UI job failed");
          return job?.status === "completed";
        },
        null,
        { timeout: 120000, polling: 1000 },
      );
      await page.waitForFunction(
        () =>
          document.querySelector(".overview-kpis > div:first-child strong")
            ?.textContent === "2",
      );
      await page.screenshot({
        path: path.join(artifacts, "live-competition.png"),
        fullPage: true,
      });
      await page.getByRole("button", { name: "Run log", exact: true }).click();
      await page
        .getByRole("button", { name: "Copy log", exact: true })
        .waitFor();
      await page.getByRole("button", { name: "Copy log", exact: true }).click();
      assert(
        !(await page.locator("#toast").innerText()).includes(
          "Clipboard unavailable",
        ),
      );
      await page.getByRole("button", { name: "Close", exact: true }).click();
      console.log(
        "Real engine competition launched and monitored through browser.",
      );
    } else
      await page.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("link", { name: "Benchmarks", exact: false })
      .click();
    await page.getByRole("button", { name: "New benchmark" }).click();
    await openBenchmarkOptions(page);
    await page
      .getByLabel("Benchmark name")
      .fill("Configuration API non lancée");
    await page.locator("[name=participant][value=mock-repair]").uncheck();
    await page.locator("[name=participant][value=mock-single]").uncheck();
    await page.locator("[name=participant][value=browser-api]").check();
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page
      .locator("article.draft-card")
      .filter({ hasText: "Configuration API non lancée" })
      .getByRole("button", { name: "Launch" })
      .click();
    const paid = page.getByRole("dialog").locator("[name=confirm_paid]");
    await paid.waitFor();
    assert.equal(await paid.isChecked(), false);
    assert.equal(await paid.getAttribute("required"), "");
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.goto(
      url +
        "/#view=run&run=feedback-view&tab=conversation&session=mock-repair-r0-g1-feedback",
    );
    await revealMessage(page, "Tournament feedback supplied to the model");
    assert(
      (await page.locator(".chat-message.user").first().innerText()).includes(
        "Round 2 instruction: improve with feedback",
      ),
    );
    assert(
      (await page.locator(".game-brief").innerText()).includes(
        "opponent-anonymous",
      ),
    );
    assert.equal(await page.locator(".chat-message.user").count(), 1);
    await page
      .getByRole("button", { name: "Initial history", exact: true })
      .click();
    await page
      .getByText("Original Round 1 instruction", { exact: true })
      .first()
      .waitFor();
    await page
      .getByRole("button", { name: "Round 2 instruction", exact: true })
      .click();
    await revealMessage(page, "Tournament feedback supplied to the model");
    await page
      .getByLabel("Conversation", { exact: true })
      .selectOption("mock-repair-r0-g1-control");
    await page
      .getByText("Round 2 instruction: improve with control", { exact: true })
      .first()
      .waitFor();
    assert.equal(
      await page
        .getByText("Tournament feedback supplied to the model", { exact: true })
        .count(),
      0,
    );
    await page.goto(url + "/#view=run&run=diagnostics&tab=conversation");
    // The diagnostics panel and its reports are collapsed and re-render once loaded.
    const diagnosticsPanels =
      "details.conversation-session-info, [data-session-diagnostics] details";
    for (const expected of [
      "Strategy submitted",
      "The submitted strategy does not compile.",
      "main.leek:15:8",
      "1 compilation error · 1 warning",
    ])
      await reveal(page, expected, diagnosticsPanels);
    await page
      .locator("[data-session-diagnostics]")
      .getByText("Unknown variable or function: moveResult", { exact: false })
      .first()
      .waitFor({ state: "attached" });
    await page.goto(url + "/#view=run&run=tool-transcript&tab=conversation");
    await reveal(page, "Read documentation: authoring.md");
    await page.getByText(/Partial read; next offset 8/).waitFor();
    assert.equal(await page.locator(".provider-output.reasoning").count(), 3);
    for (let i = 0; i < 3; i++) {
      const reasoning = page.locator(".provider-output.reasoning").nth(i);
      await reasoning.locator("summary").click();
      await reasoning
        .locator("pre")
        .filter({ hasText: "Reasoning step " + (i + 1) })
        .waitFor();
    }
    const excerpt = page.locator('[data-file-exchange="2"]');
    await excerpt.locator("summary").click();
    await excerpt.locator("pre").filter({ hasText: "Use var." }).waitFor();
    const write = page.locator('[data-file-exchange="6"]');
    await write.locator("summary").click();
    await write
      .locator("pre")
      .first()
      .filter({ hasText: "-var a = 1" })
      .waitFor();
    await write
      .locator("pre")
      .first()
      .filter({ hasText: "+var a = 2" })
      .waitFor();
    await write.getByText("Complete written file", { exact: true }).click();
    assert.equal(await write.locator("details pre").innerText(), "var a = 2\n");
    await page.goto(url + "/#view=run&run=outputs&tab=conversation");
    await reveal(page, "Visible answer");
    assert.equal(await page.locator(".provider-output[open]").count(), 0);
    assert.equal(await page.locator(".provider-output.reasoning").count(), 3);
    await page
      .getByText("Provider-reported tool activity · remote_search", {
        exact: true,
      })
      .waitFor();
    await page
      .getByText("Provider block · future_block", { exact: true })
      .waitFor();
    await page
      .getByText(
        "42 reasoning tokens reported; no readable reasoning text returned.",
        { exact: true },
      )
      .waitFor();
    let outputRequests = 0;
    const watchOutput = (request) => {
      if (request.url().includes("/api/message-output?")) outputRequests++;
    };
    page.on("request", watchOutput);
    const reasoning = page.locator(".provider-output.reasoning").first();
    assert.equal(await reasoning.locator("pre").innerText(), "");
    await reasoning.locator("summary").click();
    await page.waitForFunction(() =>
      document
        .querySelector(".provider-output.reasoning pre")
        ?.textContent.startsWith("Exposed reasoning example"),
    );
    assert.equal(outputRequests, 1);
    await reasoning.locator("summary").click();
    await reasoning.locator("summary").click();
    assert.equal(outputRequests, 1);
    const remote = page.locator(".provider-output").filter({
      has: page.getByText("Provider-reported tool activity · remote_search", {
        exact: true,
      }),
    });
    await remote.locator("summary").click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".provider-output pre")].some((n) =>
        n.textContent.includes("unknown-mcp-server"),
      ),
    );
    const toolResult = page.locator(".provider-output.tool_result");
    assert.equal(await toolResult.locator("pre").innerText(), "");
    await toolResult.locator("summary").click();
    await page.waitForFunction(() =>
      document
        .querySelector(".provider-output.tool_result pre")
        ?.textContent.includes("WHOLE_TOOL_OUTPUT"),
    );
    // The complete provider response is archived outside the checkpoint and
    // loaded on demand from the message's full record.
    const records = page.locator("[data-message-record] > summary");
    for (let i = 0; i < (await records.count()); i++) await records.nth(i).click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll("[data-message-record] pre")].some((n) =>
        n.textContent.includes("extra_remote_tool"),
      ),
    );
    await page.screenshot({
      path: path.join(artifacts, "provider-output.png"),
      fullPage: true,
    });
    page.off("request", watchOutput);
    // Matrix counts must keep the pair and result perspective across side swaps.
    // The overview aggregates every round, so the A-B win from another stage counts too.
    const matrixSummary = url + "/#view=run&run=matrix";
    const paths = async () =>
      page
        .locator(".match-card")
        .evaluateAll((nodes) => nodes.map((n) => n.dataset.path).sort());
    const card = (name) =>
      name.includes("/") ? name : `matches/${name}/attempt-1`;
    const otherStage = "tournament/matches/other-stage/attempt-1";
    async function openMatrix(label, expected) {
      await page.goto(matrixSummary);
      await page.getByRole("link", { name: label, exact: true }).click();
      await page.waitForFunction(
        (n) => document.querySelectorAll(".match-card").length === n,
        expected.length,
      );
      assert.deepEqual(await paths(), expected.map(card).sort());
      const fragment = new URLSearchParams(new URL(page.url()).hash.slice(1));
      assert.equal(fragment.get("tab"), "matches");
    }
    const abWins = ["win-left", "win-right", otherStage];
    await openMatrix("A vs B: A beats B: 3 wins", abWins);
    await page.locator("#match-detail h2").waitFor();
    await page.screenshot({
      path: path.join(artifacts, "matrix-filtered.png"),
      fullPage: true,
    });
    const winsUrl = page.url();
    await page.getByLabel("Opponent", { exact: false }).selectOption("A");
    await page.getByRole("heading", { name: "No matches found" }).waitFor();
    await page.getByLabel("Opponent", { exact: false }).selectOption("B");
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 3,
    );
    await page.reload();
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 3,
    );
    assert.deepEqual(await paths(), abWins.map(card).sort());
    await page.goBack();
    await page.getByRole("heading", { name: /^Match matrix - / }).waitFor();
    await openMatrix("A vs B: A draws against B: 1 draw", ["draw"]);
    await openMatrix("A vs B: A loses against B: 1 loss", ["loss"]);
    await openMatrix("A vs B: 1 failure", ["failure"]);
    await openMatrix("A vs B: 5 completed matches", [
      ...abWins,
      "draw",
      "loss",
    ]);
    await openMatrix("B vs A: B beats A: 1 win", ["loss"]);
    await openMatrix("A vs C: A loses against C: 0 losses", []);
    await page.getByRole("heading", { name: "No matches found" }).waitFor();
    await page.getByRole("button", { name: "Reset fight options" }).click();
    // Ranked tournament fights from every stage; self-play is a separate category.
    const ranked = ["win-left", "win-right", "draw", "loss", "failure", "other-opponent", otherStage];
    await page.waitForFunction(
      (n) => document.querySelectorAll(".match-card").length === n,
      ranked.length,
    );
    assert.deepEqual(await paths(), ranked.map(card).sort());
    await page.goto(winsUrl);
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 3,
    );
    await page.locator("#match-search").fill("seed-not-present");
    await page.getByRole("heading", { name: "No matches found" }).waitFor();
    await page.locator("#match-search").fill("301");
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 3,
    );
    await page.goto(url + "/#view=run&run=legacy&tab=code");
    await page.waitForFunction(() =>
      document
        .querySelector("#file-content")
        ?.textContent.includes("stratégie fournie directement"),
    );
    assert(!(await page.locator("#toast").innerText()).includes("undefined"));
    await page
      .getByRole("button", { name: "Conversations", exact: true })
      .click();
    await page.getByText("No recorded conversation", { exact: true }).waitFor();
    await page.goto(url + "/#view=run&run=overview");
    await page.getByRole("heading", { name: /^Model ranking - / }).waitFor();
    assert.equal(await page.locator(".overview-ranking li").count(), 3);
    assert.equal(await page.locator(".overview-matrix tbody tr").count(), 3);
    // Identical outcomes are grouped with a count; compare numbers of fights.
    // Fight groups for a category load asynchronously; wait for the expected totals.
    const expectOverview = (fights, completed) =>
      page.waitForFunction(
        ([fights, completed]) => {
          const d = overviewData(S.detail);
          const total = d.selected.reduce((t, row) => t + (row.match.count || 1), 0);
          return total === fights && (completed == null || d.models[0]?.completed === completed);
        },
        [fights, completed],
      );
    const competitionFilter = async (name, value) => {
      if (['track', 'repetition'].includes(name)) {
        const more = page.locator('#run-filter-more');
        if (!(await more.evaluate(node => node.open))) await more.locator(':scope > summary').click();
      }
      await page
        .getByLabel("Competition " + name, { exact: true })
        .selectOption(value);
    };
    await expectOverview(36);
    assert.equal(
      await page.evaluate(() => overviewData(S.detail).sessions.length),
      9,
    );
    await competitionFilter("round", "2");
    await competitionFilter("track", "feedback");
    assert.equal(
      await page.evaluate(() => overviewData(S.detail).sessions.length),
      3,
    );
    assert(
      (await page.locator(".overview-detail-body").allTextContents()).every(
        (text) => !text.includes("NaN"),
      ),
    );
    await competitionFilter("model", "Qwen3-30B-A3B-Instruct-2507-local");
    assert.equal(await page.locator(".overview-ranking li").count(), 1);
    assert.equal(await page.locator(".overview-matrix tbody tr").count(), 1);
    assert.equal(await page.locator(".overview-legend > span[data-chart-model] i").count(), 1);
    await page
      .getByLabel("Overview matches", { exact: true })
      .selectOption("evaluation");
    // Fights against another version of the same model are listed but do not
    // count toward that model's score.
    await expectOverview(12, 10);
    await competitionFilter("round", "1");
    await competitionFilter("track", "");
    await expectOverview(12, 10); // self-reference counts once
    await competitionFilter("model", "");
    await competitionFilter("round", "");
    await expectOverview(108);
    await page
      .getByLabel("Overview matches", { exact: true })
      .selectOption("competition");
    for (const width of [1440, 1024, 390]) {
      await page.setViewportSize({ width, height: 900 });
      assert(
        await page
          .locator(".overview-matrix-wrap")
          .evaluate((n) => [...n.querySelectorAll('td a')].every(link => {
            const box = link.getBoundingClientRect(), cell = link.closest('td').getBoundingClientRect();
            return box.left >= cell.left - 1 && box.right <= cell.right + 1;
          })),
      );
      assert(
        await page
          .locator(".competition-overview")
          .evaluate((n) => n.getBoundingClientRect().right <= innerWidth),
      );
      await page.screenshot({
        path: path.join(artifacts, `overview-${width}.png`),
        fullPage: true,
      });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    const groupedLink = page
      .locator('.overview-matrix a[href*="entrant_model"]')
      .first();
    const groupQuery = new URLSearchParams(
      (await groupedLink.getAttribute("href")).slice(1),
    );
    const expectedGroupCount = await page.evaluate(
      ({ who, other }) =>
        overviewData(S.detail).matrix.find(
          (r) => r.who === who && r.other === other,
        ).completed,
      {
        who: groupQuery.get("entrant_model"),
        other: groupQuery.get("opponent_model"),
      },
    );
    await groupedLink.click();
    await page.waitForFunction(
      (n) => document.querySelectorAll(".match-card").length === n,
      expectedGroupCount,
    );
    assert(
      new URLSearchParams(new URL(page.url()).hash.slice(1)).get(
        "entrant_model",
      ),
    );
    assert.equal(await page.locator(".match-card").count(), expectedGroupCount);
    await page.reload();
    await page.locator(".match-card").first().waitFor();
    await page.goBack();
    await page.getByRole("heading", { name: /^Model ranking - / }).waitFor();
    await page.goto(url + "/#view=run&run=one");
    await page.getByRole("heading", { name: /^Model ranking - / }).waitFor();
    // Match category and opponent-score selection stay above the charts.
    assert.equal(await page.getByLabel('Overview matches',{exact:true}).count(),1);
    assert.equal(await page.getByLabel('Score against',{exact:true}).count(),1);
    assert.equal(await page.locator('#results-confrontations [data-overview-filter=matrix]').count(), 1);
    assert.equal(await page.locator(".overview-details[open]").count(), 0);
    // Evolution defaults to grouped bars; the line chart is a display option.
    await page
      .getByRole("img", { name: "Model scores grouped by round" })
      .waitFor();
    await page.getByText("Detailed metrics", { exact: true }).click();
    const sortButton = page
      .getByRole("button", { name: "Score ↕", exact: true })
      .first();
    assert(await sortButton.isVisible());
    const directions = await sortButton.evaluate(button => {
      button.click();
      const descending = button.parentElement.getAttribute("aria-sort");
      button.click();
      return [descending, button.parentElement.getAttribute("aria-sort")];
    });
    assert.deepEqual(directions, ["descending", "ascending"]);
    await page.getByText("Detailed metrics", { exact: true }).click();
    await page.getByRole("heading", { name: /^Match matrix - / }).waitFor();
    await page.waitForFunction(() =>
      /1 W\s*0 D\s*0 L/.test(document.querySelector(".overview-matrix")?.innerText || ""),
    );
    await page.screenshot({
      path: path.join(artifacts, "summary.png"),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Conversations", exact: true })
      .click();
    await page.locator(".chat-message.user").first().waitFor();
    await openAllMessages(page);
    assert(
      (await page.locator(".chat-message.user").first().innerText()).includes(
        "<script>not executable</script>",
      ),
    );
    assert.equal(
      await page.evaluate(() => window.__arenaUnexpectedScript),
      undefined,
    );
    assert(
      (
        await page
          .locator(".chat-message.user .message-compact-head")
          .first()
          .innerText()
      ).includes("Arena → Model"),
    );
    assert(
      (
        await page
          .locator(".chat-message.tool .message-compact-head")
          .first()
          .innerText()
      ).includes("Tool → Model"),
    );
    assert.equal(
      await page.locator('[data-message-record="0"] pre').innerText(),
      "",
    );
    let exactRequests = 0;
    page.on("request", (request) => {
      if (request.url().includes("/api/message?")) exactRequests++;
    });
    await page.locator('[data-message-record="0"] > summary').click();
    await page.waitForFunction(() =>
      document
        .querySelector('[data-message-record="0"] pre')
        ?.textContent.includes("PROMPT INITIAL"),
    );
    assert.equal(exactRequests, 1);
    await page.locator('[data-message-record="0"] > summary').click();
    await page
      .getByRole("button", { name: "Code & versions", exact: true })
      .click();
    await page.locator("#source-content pre").first().waitFor();
    assert.equal(await page.locator(".version-button").count(), 2);
    assert(
      (await page.locator("#source-content").innerText()).includes(
        "+var a = 2",
      ),
    );
    await page.locator(".version-button").first().click();
    await page.waitForFunction(() =>
      document
        .querySelector("#source-content")
        ?.textContent.includes("Code at version 1"),
    );
    assert(
      (await page.locator("#source-content pre").first().innerText()).includes(
        "var a = 1",
      ),
    );
    await page.getByRole("button", { name: "Matches", exact: true }).click();
    await page.locator("#replay-board .replay-leek").first().waitFor();
    assert.equal(await page.locator('#replay-board .replay-leek:not(.replay-leek-summon)').count(), 2);
    assert.equal(await page.locator('#replay-board image, #replay-board use').count(), 0, 'Leeks are self-contained vector shapes');
    const initialReplayPosition=await page.locator('#replay-board [data-entity="0"]').getAttribute('transform');
    // Distinct model chart colors replace blue/orange; each side's leeks share its column and color.
    const replaySides = await page.evaluate(() => {
      const legend = [...document.querySelectorAll(".replay-legend p")].map(p => [p.textContent, p.style.borderLeftColor]);
      const columns = [...document.querySelectorAll("#replay-entities .entity-column")].map(column =>
        [...new Set([...column.querySelectorAll(".entity-card strong")].map(node => node.style.color))]);
      return { legend, columns };
    });
    assert.equal(replaySides.legend.length, 2);
    assert(replaySides.legend[0][0].startsWith("Side 1") && replaySides.legend[1][0].startsWith("Side 2"));
    assert.notEqual(replaySides.legend[0][1], replaySides.legend[1][1]);
    assert.deepEqual(replaySides.columns, replaySides.legend.map(([, color]) => [color]));
    assert.equal(await page.locator('[data-summon="true"]').count(), 0);
    assert(
      !(await page.locator("#replay-entities").innerText()).includes(
        "Fixture bulb",
      ),
    );
    await page.locator("#replay-range").evaluate((n) => {
      n.value = 6;
      n.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await page.locator('[data-summon="true"] .replay-leek-summon').count(), 1);
    assert.equal(await page.locator('[data-summon="true"] .replay-hp-track').count(), 1);
    assert.equal(await page.locator('[data-summon="true"] .replay-hp-value').count(), 1);
    assert.notEqual(await page.locator('#replay-board [data-entity="0"]').getAttribute('transform'), initialReplayPosition, 'The leek follows its recorded cell');
    assert.equal(await page.locator('#replay-board [data-entity="1"] .replay-hp-value').getAttribute('width'), '0', 'Damage updates the health bar independently of the glyph');
    assert(
      (await page.locator("#replay-entities").innerText()).includes(
        "Summon · Fixture bulb",
      ),
    );
    await page.locator("#replay-range").evaluate((n) => {
      n.value = 0;
      n.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert.equal(await page.locator('[data-summon="true"]').count(), 0);
    await page.getByLabel("Metrics", { exact: false }).selectOption("compute");
    await page
      .locator(".combat-statistics th")
      .filter({ hasText: "Operations" })
      .first()
      .waitFor();
    await page.getByLabel("Metrics", { exact: false }).selectOption("overview");
    await page.locator("#replay-range").evaluate((n) => {
      n.value = n.max;
      n.dispatchEvent(new Event("input", { bubbles: true }));
    });
    assert((await page.locator("#replay-label").innerText()).includes("dies"));
    assert.equal(await page.locator("#replay-board .dead").count(), 1);
    assert.equal(await page.locator('#replay-board .dead .replay-leek').count(), 1);
    const replayViewport=page.viewportSize();
    for(const width of [1440,390,320]){
      await page.setViewportSize({width,height:1000});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Replay overflow at '+width);
      await page.locator('#replay-board').screenshot({path:path.join(artifacts,`replay-leeks-${width}.png`)});
      const bounds=await page.locator('#replay-board').evaluate(board=>{
        const view=board.viewBox.baseVal;
        return [...board.querySelectorAll('.replay-unit')].every(node=>{
          const box=node.getBBox(),point=board.createSVGPoint();point.x=box.x;point.y=box.y;
          const top=point.matrixTransform(node.transform.baseVal.consolidate().matrix);
          return top.y>=view.y&&top.x>=view.x&&top.x+box.width<=view.x+view.width;
        });
      });
      assert(bounds,'Leek leaves and health bars fit within the board');
    }
    await page.setViewportSize(replayViewport);
    await page.screenshot({
      path: path.join(artifacts, "replay.png"),
      fullPage: true,
    });
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.locator("#file-search").fill("main.leek");
    await page.locator(".file-button").first().click();
    await page.waitForFunction(() =>
      document
        .querySelector("#file-content")
        ?.textContent.includes("var a = 2"),
    );
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download" }).click();
    await (await download).saveAs(path.join(artifacts, "download-main.leek"));
    assert.equal(
      fs.readFileSync(path.join(artifacts, "download-main.leek"), "utf8"),
      "var a = 2\n",
    );
    await page.locator("#file-search").fill("report.md");
    await page.locator(".file-button").first().click();
    await page.getByRole("button", { name: "Rendered", exact: true }).click();
    await page.locator("#file-content h1").waitFor();
    assert.equal(await page.locator("#file-content img").count(), 0);
    assert.equal(await page.locator("#file-content table").count(), 1);
    await page.getByRole("button", { name: "Raw", exact: true }).click();
    assert(
      (await page.locator("#file-content pre").innerText()).includes(
        "# Rapport navigateur",
      ),
    );
    await page.locator("#file-search").fill("example.json");
    await page.locator(".file-button").first().click();
    await page.getByRole("button", { name: "Rendered", exact: true }).click();
    await page.locator("#file-content .json-children").first().waitFor();
    assert.equal(await page.locator("#file-content script").count(), 0);
    assert.equal(
      await page.evaluate(() => window.__arenaUnexpectedScript),
      undefined,
    );
    await page.getByRole("button", { name: "Journal", exact: true }).click();
    await page.getByRole("button", { name: "View artifact" }).first().click();
    await page
      .getByRole("dialog")
      .getByText('"test": "event"', { exact: false })
      .waitFor();
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await page.goto(url + "/#view=run&run=threads&tab=conversation");
    await page.locator("#session-choice").waitFor();
    // The model is chosen with the competition-wide filter shared by every tab.
    const competitionModel = page.getByLabel("Competition model", { exact: true });
    await competitionModel.selectOption("mock-repair");
    await page.waitForFunction(
      () => document.querySelectorAll("#session-choice option").length === 2,
    );
    await page.locator("#session-choice").selectOption("mock-repair-r1");
    await page
      .getByText("Second repair conversation", { exact: true })
      .first()
      .waitFor();
    await conversationAction(page, "Conversation journal");
    await page.getByRole("heading", { name: "Event log" }).waitFor();
    assert.equal(
      await page.locator("#event-session").inputValue(),
      "mock-repair-r1",
    );
    assert.equal(
      await page.getByRole("button", { name: "View artifact" }).count(),
      1,
    );
    await page.locator("#event-session").selectOption("");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-action="event"]').length === 2,
    );
    await competitionModel.selectOption("mock-single");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-action="event"]').length === 1,
    );
    assert.equal(await page.locator("#event-session option").count(), 2);
    await page.reload();
    await competitionModel.waitFor();
    assert.equal(await competitionModel.inputValue(), "mock-single");
    await page
      .getByRole("button", { name: "Open conversation", exact: true })
      .click();
    await page
      .getByText("Single model conversation", { exact: true })
      .first()
      .waitFor();
    assert.equal(await competitionModel.inputValue(), "mock-single");
    assert.equal(await page.locator("#session-choice option").count(), 1);
    // A retryable failure is continued from the action menu, without a paid-call dialog.
    const actionMenu = page.locator("#session-toolbar details.action-menu");
    await actionMenu.locator(":scope > summary").click();
    for (const name of ["Continue now", "Restart preparation"])
      await actionMenu.getByRole("button", { name, exact: true }).waitFor();
    await actionMenu.locator(":scope > summary").click();
    await conversationAction(page, "Conversation journal");
    await page.locator("#event-session").waitFor();
    await competitionModel.selectOption("");
    await page.waitForFunction(
      () => document.querySelectorAll('[data-action="event"]').length === 3,
    );
    const liveToken = (
      await (await page.request.get(url + "/api/bootstrap")).json()
    ).token;
    const liveStep = async (action) => {
      const response = await page.request.post(url + "/api/fixture-live", {
        headers: { "X-Arena-Token": liveToken },
        data: { action },
      });
      assert(response.ok(), await response.text());
    };
    await liveStep("start");
    await page.goto(url + "/?live-fixture=1#view=run&run=live&tab=matches");
    await page.locator("#follow-live").waitFor();
    assert(await page.locator("#follow-live").isChecked());
    await liveStep("training");
    await page.waitForFunction(() =>
      document
        .querySelector("#training-count")
        ?.textContent.includes("2 preparation tests"),
    );
    assert.equal(await page.locator(".match-card").count(), 0);
    await page
      .getByLabel("Match category", { exact: true })
      .selectOption("training");
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 2,
    );
    assert(
      (await page.locator(".match-card").first().innerText()).includes(
        "Preparation · unscored",
      ),
    );
    await page.getByRole("button", { name: "Summary", exact: true }).click();
    await page
      .getByText("2 preparation tests recorded; excluded from standings.", {
        exact: false,
      })
      .waitFor();
    assert.equal(
      await page
        .getByRole("heading", { name: /^Match matrix - / })
        .count(),
      0,
    );
    await page.getByRole("button", { name: "Matches", exact: true }).click();
    await page.getByLabel("Match category", { exact: true }).waitFor();
    await liveStep("competition");
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 1,
    );
    await page.locator("#follow-live").uncheck();
    await liveStep("competition");
    await page.waitForTimeout(3500);
    assert.equal(await page.locator(".match-card").count(), 1);
    await page.locator("#follow-live").check();
    await page.waitForFunction(
      () => document.querySelectorAll(".match-card").length === 2,
    );
    assert(
      !/-g1-(control|feedback)|\bG[01]\b/.test(
        await page.locator(".match-card").first().innerText(),
      ),
    );
    await page.getByRole("button", { name: "Journal", exact: true }).click();
    await page
      .getByRole("heading", { name: "Event log", exact: true })
      .waitFor();
    const previousEvents = await page
      .getByRole("button", { name: "View artifact", exact: true })
      .count();
    await liveStep("event");
    await page.waitForFunction(
      (n) => document.querySelectorAll('[data-action="event"]').length > n,
      previousEvents,
    );
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await page.locator("#file-list").waitFor();
    await liveStep("file");
    await page
      .locator('[data-action="file"][data-path="live-note.txt"]')
      .waitFor();
    await page
      .getByRole("button", { name: "Code & versions", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "No files written yet", exact: true })
      .waitFor();
    await liveStep("source");
    await page.locator(".version-button").first().waitFor();
    await page.waitForFunction(() => document.querySelector("#source-content")?.textContent.includes("var live = 1"));
    assert(
      (await page.locator("#source-content").innerText()).includes(
        "var live = 1",
      ),
    );
    await page
      .getByRole("button", { name: "Conversations", exact: true })
      .click();
    await page.locator("#message-0").waitFor();
    await page.evaluate(() => {
      window.originalMessage = document.querySelector("#message-0");
      // The conversation scrolls inside its own pane, not the window.
      const pane = document.querySelector("#conversation-scroll");
      pane.scrollTop = pane.scrollHeight;
    });
    await liveStep("conversation");
    await page.waitForFunction(
      () => document.querySelectorAll(".chat-message").length === 33,
    );
    await page.waitForFunction(
      () =>
        ((pane) => pane.scrollHeight - pane.scrollTop - pane.clientHeight)(
          document.querySelector("#conversation-scroll"),
        ) < 100,
    );
    assert(
      await page.evaluate(
        () => window.originalMessage === document.querySelector("#message-0"),
      ),
      "Live refresh replaced the existing message node",
    );
    assert(
      await page
        .locator("#message-32")
        .evaluate((el) => el.classList.contains("message-arrival")),
    );
    await page.evaluate(() => {
      document.querySelector("#conversation-scroll").scrollTop = 0;
    });
    await liveStep("conversation");
    await page.getByText("30 new messages", { exact: false }).waitFor();
    assert.equal(await page.locator(".chat-message").count(), 33);
    assert.equal(
      await page.evaluate(() => document.querySelector("#conversation-scroll").scrollTop),
      0,
    );
    await page
      .getByRole("button", { name: "Follow latest", exact: true })
      .click();
    await page.waitForFunction(
      () => document.querySelectorAll(".chat-message").length === 63,
    );
    await page.waitForFunction(
      () =>
        ((pane) => pane.scrollHeight - pane.scrollTop - pane.clientHeight)(
          document.querySelector("#conversation-scroll"),
        ) < 100,
    );
    assert(
      await page.evaluate(
        () => window.originalMessage === document.querySelector("#message-0"),
      ),
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.locator("#conversation-scroll").hover();
    await page.mouse.wheel(0, -40);
    await liveStep("conversation");
    await page.getByText("30 new messages", { exact: false }).waitFor();
    assert.equal(await page.locator(".chat-message").count(), 63);
    await page.mouse.wheel(0, 100000);
    await page.waitForFunction(
      () => document.querySelectorAll(".chat-message").length === 93,
    );
    await page.waitForFunction(
      () =>
        ((pane) => pane.scrollHeight - pane.scrollTop - pane.clientHeight)(
          document.querySelector("#conversation-scroll"),
        ) < 4,
    );
    assert.equal(
      await page
        .locator("#message-92")
        .evaluate((el) => getComputedStyle(el).animationName),
      "none",
    );
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await liveStep("finish");
    await page
      .getByRole("link", { name: "Compare results", exact: false })
      .click();
    await page.locator("[name=compare-run][value=one]").check();
    await page.locator("[name=compare-run][value=two]").check();
    await page.getByRole("button", { name: "Compare selected runs" }).click();
    await page.getByRole("heading", { name: "Comparison group 1" }).waitFor();
    assert.match(await page.locator('.compare-scores').innerText(), /40%/);
    assert.match(await page.locator('.compare-scores').innerText(), /80%/);
    assert.match(await page.locator('.compare-scores').innerText(), /\+40 pp/);
    const pooled=page.locator('details').filter({has:page.locator('summary', {hasText:'Pooled scores & resource totals'})});
    await pooled.locator(':scope > summary').click();
    assert.match(await pooled.innerText(), /60%/);
    await pooled.locator(':scope > summary').click();
    await page.screenshot({
      path: path.join(artifacts, "comparison.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url + "/#view=dashboard");
    await page
      .getByRole("heading", { name: "Overview", exact: true })
      .waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
      "Mobile page overflows horizontally",
    );
    await page.screenshot({
      path: path.join(artifacts, "mobile.png"),
      fullPage: true,
    });
    assert.deepEqual(errors, []);
    console.log(
      "Browser checks passed: matrix links and filters, English UI, profiles, configuration, prompts, versions/diff, replay, download, journal, aggregation, mobile.",
    );
  } finally {
    if (browser) await browser.close();
    server.kill("SIGINT");
    await Promise.race([
      once(server, "exit"),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    if (server.exitCode === null) server.kill("SIGKILL");
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
