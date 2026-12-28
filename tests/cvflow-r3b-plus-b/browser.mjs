import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { after } from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { button, launch, mockURL, open, output, overflow, paper, screenshot, status, storage, usingPage } from './runtime.mjs';
import { defaultLeft, pdfSamples, photo, sample, themes, types } from './samples.mjs';

const baseline = process.env.CV_R3BB_BASELINE === '1';
const browser = await launch();
const results = {};
const pptx = [];
const fixedRows = (page) => page.locator('li[draggable=true]');
const manager = (page) => fixedRows(page).first().locator('../..');
const row = (page, type) => page.locator(`[data-section-id="${type}"]`);
const control = (page, type) => row(page, type).getByRole('combobox');
const section = (page, type) => paper(page).locator(`[data-resume-section="${type}"]`);
const sidebar = (page) => paper(page).locator('.resume-sidebar');
const lanes = { left: '.resume-sidebar', right: '.resume-content' };
const stored = async (page) => JSON.parse(await storage(page));
const order = (list) => list.evaluateAll((elements) => elements.map((el) => el.dataset.resumeSection));
const visibleOrder = (page) => order(paper(page).locator('[data-resume-section]'));
const laneOrder = (page, lane) => order(paper(page).locator(lanes[lane] + ' [data-resume-section]'));
const managerOrder = (page) => fixedRows(page).evaluateAll((elements) => elements.map((el) => el.dataset.sectionId));
const layout = (page) => paper(page).getAttribute('data-resume-layout');
const savedColumns = (state) => Object.fromEntries(state.sections.map(({ type, column }) => [type, column]));

after(async () => {
  await writeFile(join(output, 'ui-results.json'), JSON.stringify(results, null, 2));
  await writeFile(join(output, 'pptx-expected.json'), JSON.stringify(pptx, null, 2));
  await browser.close();
});

function scenario(name, saved, action, viewport) {
  test(name, { timeout: 90000 }, async () => {
    try {
      results[name] = await usingPage(browser, saved, action, viewport) ?? 'PASS';
    } catch (error) {
      results[name] = { failure: String(error) };
      throw error;
    }
  });
}

async function setImport(page, envelope, valid = true) {
  if (valid) page.once('dialog', (dialog) => dialog.accept());
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await page.getByRole('status').filter({
    hasText: valid ? /Backup imported/ : /Could not read a valid CVFlow JSON/,
  }).waitFor();
}

const legacy = sample({ left: null });
const stacked = sample({ layout: 'stacked', left: null });
scenario('ordinary stacked matches its historical layout', stacked, async (page) => {
  await screenshot(paper(page), 'ordinary-stacked.png');
  if (!baseline) assert.deepEqual(await visibleOrder(page), types);
});
if (baseline) {
  scenario('baseline manager', legacy, async (page) => screenshot(manager(page), 'manager-before.png').then(() => 'captured'));
}

if (!baseline) {
  scenario('first access default and historical no-write fallback', undefined, async (page, context) => {
    assert.equal(await layout(page), 'stacked');
    assert.equal(await storage(page), null);
    assert.equal(await fixedRows(page).getByRole('combobox').count(), 9);
    await screenshot(manager(page), 'manager-stacked-zh.png');
    for (const type of types) {
      assert.equal(await control(page, type).isDisabled(), true);
      assert.equal(await control(page, type).inputValue(), defaultLeft.includes(type) ? 'left' : 'right');
    }
    await button(page, '分栏').click();
    assert.equal(await layout(page), 'split');
    assert.equal(await control(page, 'skills').isEnabled(), true);
    await context.addInitScript(([key, serialized]) => {
      if (!sessionStorage.getItem('r3bb-legacy')) {
        localStorage.setItem(key, serialized);
        sessionStorage.setItem('r3bb-legacy', '1');
      }
    }, ['cvflow.resume.draft.v1', JSON.stringify(legacy)]);
    const old = await context.newPage();
    await open(old);
    await status(old, 'saved');
    assert.equal(await layout(old), 'split');
    assert.deepEqual(await laneOrder(old, 'left'), []);
    assert.deepEqual(await laneOrder(old, 'right'), types);
    assert.equal(await control(old, 'skills').inputValue(), 'right');
    await old.waitForTimeout(1250);
    assert.equal(await storage(old), JSON.stringify(legacy));
    return { fresh: 'stacked', defaultLeft, legacy: 'split; all modules right; saved bytes unchanged' };
  });

  scenario('all nine move both ways; order, settings and keyboard remain independent', legacy, async (page) => {
    assert.equal(await button(page, 'Two columns').count(), 1);
    assert.equal(await button(page, 'Single column').count(), 1);
    assert.equal(await page.getByRole('group', { name: 'Resume layout' }).count(), 1);
    assert.equal(await sidebar(page).locator('h1').textContent(), 'Synthetic Name');
    assert.equal(await paper(page).getByRole('combobox').count(), 0);
    await screenshot(manager(page), 'manager-split-en.png');
    for (const type of types) {
      await control(page, type).selectOption('left');
      assert.deepEqual(await laneOrder(page, 'left'), [type]);
      await control(page, type).selectOption('right');
      assert.deepEqual(await laneOrder(page, 'right'), types);
    }
    const skills = page.getByRole('combobox', { name: 'Professional Skills column' });
    await skills.focus();
    await skills.press('Home');
    assert.equal(await skills.inputValue(), 'left');
    await control(page, 'awards').selectOption('left');
    assert.deepEqual(await managerOrder(page), types);
    await button(page, 'Single column').click();
    assert.equal(await skills.isDisabled(), true);
    assert.equal(await skills.inputValue(), 'left');
    await screenshot(manager(page), 'manager-stacked-en.png');
    await row(page, 'intro').dragTo(row(page, 'awards'));
    if ((await managerOrder(page))[0] === 'intro') await row(page, 'intro').dragTo(row(page, 'awards'));
    const reordered = await managerOrder(page);
    assert.notDeepEqual(reordered, types);
    await row(page, 'evaluation').getByRole('button', { name: 'Hide this section' }).click();
    await button(page, 'Education').click();
    const educationSettings = page.getByLabel('Title settings for Education');
    await educationSettings.click();
    const educationPanel = educationSettings.locator('..');
    await educationPanel.getByRole('textbox', { name: 'Custom English title' }).fill('Synthetic custom education');
    assert.equal(await section(page, 'education').locator('h2').textContent(), 'Synthetic custom education');
    await educationPanel.getByRole('switch', { name: 'Show section title' }).uncheck();
    assert.equal(await section(page, 'education').locator('h2').count(), 0);
    assert.equal(await section(page, 'evaluation').count(), 0);
    assert.deepEqual(await visibleOrder(page), reordered.filter((type) => type !== 'evaluation'));
    await button(page, 'Two columns').click();
    assert.deepEqual(await laneOrder(page, 'left'), reordered.filter((type) => defaultLeft.includes(type)));
    await control(page, 'evaluation').selectOption('left');
    assert.equal(await section(page, 'evaluation').count(), 0);
    await button(page, 'Save Draft').click();
    const snapshot = await stored(page);
    assert.equal(savedColumns(snapshot.state).evaluation, 'left');
    assert.equal(snapshot.state.sections.find(({ type }) => type === 'education').title.visible, false);
    return { originalOrder: types, reordered, columns: savedColumns(snapshot.state), keyboard: 'Home selects Left' };
  });

  scenario('auto and manual save, import and blank settings, invalid input and clear', sample(), async (page) => {
    await control(page, 'education').selectOption('left');
    await status(page, 'saved');
    assert.equal(savedColumns((await stored(page)).state).education, 'left');
    await page.reload();
    await status(page, 'saved');
    assert.equal(await control(page, 'education').inputValue(), 'left');
    await control(page, 'work').selectOption('left');
    await button(page, 'Save Draft').click();
    assert.equal(savedColumns((await stored(page)).state).work, 'left');
    await control(page, 'work').selectOption('right');
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Load Draft').evaluate((element) => element.click());
    assert.equal(await control(page, 'work').inputValue(), 'left');

    await button(page, 'Single column').click();
    const downloadPromise = page.waitForEvent('download');
    await button(page, 'Export JSON').click();
    const download = await downloadPromise;
    const filename = download.suggestedFilename();
    await download.saveAs(join(output, filename));
    const backup = JSON.parse(await readFile(join(output, filename), 'utf8'));
    assert.equal(backup.schemaVersion, 1);
    assert.equal(backup.state.layout, 'stacked');
    assert.equal(savedColumns(backup.state).work, 'left');

    const legacyEnvelope = { schemaVersion: 1, exportedAt: backup.exportedAt, state: legacy.state };
    await setImport(page, legacyEnvelope);
    assert.equal(await layout(page), 'split');
    assert.equal(await control(page, 'skills').inputValue(), 'right');
    assert.deepEqual((await stored(page)).state, legacy.state);
    await writeFile(join(output, 'synthetic-legacy-backup.json'), JSON.stringify(legacyEnvelope, null, 2));
    await setImport(page, backup);
    assert.deepEqual((await stored(page)).state, backup.state);
    assert.equal(await control(page, 'work').isDisabled(), true);
    const stable = await storage(page);
    for (const bad of ['middle', 1, {}, null]) {
      const invalid = structuredClone(backup);
      invalid.state.sections[0].column = bad;
      await setImport(page, invalid, false);
      assert.equal(await storage(page), stable);
    }
    await button(page, 'Two columns').click();
    const activeLayout = 'split';
    await button(page, 'New Blank Résumé').click();
    await button(page, 'Create Blank').click();
    const blank = (await stored(page)).state;
    assert.equal(blank.layout, activeLayout);
    assert.deepEqual(blank.sections, backup.state.sections);
    assert.equal(await paper(page).locator('section').count(), 0);
    await control(page, 'skills').selectOption('right');
    assert.equal(await control(page, 'skills').inputValue(), 'right');
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Clear Draft').evaluate((element) => element.click());
    await status(page, 'cleared');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    await page.waitForTimeout(1250);
    assert.equal(await storage(page), null);
    assert.equal(await layout(page), activeLayout);
    await button(page, 'New Blank Résumé').click();
    await page.getByLabel('Keep current layout settings').uncheck();
    await button(page, 'Create Blank').click();
    const reset = (await stored(page)).state;
    assert.equal(reset.layout, 'stacked');
    assert.deepEqual(reset.sections, sample().state.sections);
    return { filename, imported: ['legacy split', 'current stacked'], rejected: ['unknown string', 'number', 'object', 'null'],
      preserved: savedColumns(blank), reset: savedColumns(reset) };
  });

  scenario('cross-tab placement conflict retains both edits until loading the latest copy', sample(), async (page, context) => {
    const other = await context.newPage();
    await open(other);
    await status(other, 'saved');
    await control(page, 'intro').selectOption('left');
    await control(other, 'work').selectOption('left');
    await button(other, 'Save Draft').evaluate((element) => element.click());
    await status(page, 'conflict');
    assert.equal(await control(page, 'intro').inputValue(), 'left');
    assert.equal(savedColumns((await stored(other)).state).intro, 'right');
    assert.equal(savedColumns((await stored(other)).state).work, 'left');
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Load Draft').evaluate((element) => element.click());
    assert.equal(await control(page, 'intro').inputValue(), 'right');
    assert.equal(await control(page, 'work').inputValue(), 'left');
  });

  const mockData = fixtures.fixture('en');
  mockData.evaluation = '';
  const mockSample = sample({ data: mockData, left: ['intro', 'skills'] });
  mockSample.state.sections.find(({ type }) => type === 'campus').visible = false;
  scenario('local AI Mock excludes column and hidden/empty sections and preserves placement after apply and undo', mockSample, async (page) => {
    const requests = [];
    await page.route(mockURL, (route) => {
      const request = route.request().postDataJSON();
      requests.push(request);
      return route.fulfill({ json: { version: 2, requestId: request.requestId,
        changes: request.targets.filter(({ section }) => section === 'intro').map(({ section, field }) => ({
          section, field, value: 'Reviewed synthetic introduction',
        })) } });
    });
    await control(page, 'project').selectOption('left');
    assert.equal(requests.length, 0);
    await button(page, 'Polish with AI').click();
    const region = page.getByRole('region', { name: 'AI suggestion preview' });
    await region.waitFor();
    assert.deepEqual(Object.keys(requests[0]).sort(), ['jd', 'lang', 'mode', 'requestId', 'targets', 'version']);
    assert.doesNotMatch(JSON.stringify(requests[0]), /"column"|"layout"|example\.test/);
    const targets = new Set(requests[0].targets.map(({ section }) => section));
    assert.deepEqual([...targets].sort(), ['internship', 'intro', 'project', 'skills', 'work']);
    await button(region, 'Apply suggestions (1)').click();
    assert.match(await section(page, 'intro').textContent(), /Reviewed synthetic introduction/);
    await button(page, 'Undo polishing').click();
    assert.match(await section(page, 'intro').textContent(), /Synthetic Intro/);
    assert.deepEqual(await laneOrder(page, 'left'), ['intro', 'project', 'skills']);
    await button(page, 'Self Introduction').click();
    await button(page, 'Polish Self Introduction with AI').click();
    await region.waitFor();
    assert.deepEqual(requests[1].targets.map(({ section }) => section), ['intro']);
    await writeFile(join(output, 'ai-mock-requests.json'), JSON.stringify(requests, null, 2));
    return { targets: [...targets], scopedTarget: 'intro', columnsUnchangedAfterApplyAndUndo: true };
  });

  scenario('mobile placement at 390px fits the manager and keeps the selected value', sample({ lang: 'zh' }), async (page) => {
    assert.equal(await page.getByRole('combobox', { name: '专业技能栏位' }).inputValue(), 'left');
    const before = await manager(page).evaluate((element) => element.scrollWidth - element.clientWidth);
    assert.ok(before <= 1);
    await button(page, '单栏').click();
    assert.equal(await control(page, 'skills').isDisabled(), true);
    assert.equal(await control(page, 'skills').inputValue(), 'left');
    assert.ok(await overflow(manager(page)) <= 1);
    await screenshot(manager(page), 'manager-mobile-stacked.png');
    return { width: 390, addedOverflow: before };
  }, { width: 390, height: 900 });

  for (const lang of ['zh', 'en']) {
    const saved = sample({ lang, left: ['intro', 'work', 'skills'] });
    const moduleTitle = lang === 'zh' ? '已置左的简介' : 'Intro placed left';
    saved.state.sections.find(({ type }) => type === 'intro').title = { zh: moduleTitle, en: moduleTitle, visible: true };
    saved.state.sections.find(({ type }) => type === 'campus').visible = false;
    scenario(`actual ${lang} PPTX uses configured columns and shows the compatibility notice`, saved, async (page) => {
      const zh = lang === 'zh';
      await button(page, zh ? '导出' : 'Export').click();
      const notice = page.getByText(zh ? /不同办公软件及字体环境/ : /Layout may vary slightly across office apps/);
      assert.equal(await notice.isVisible(), true);
      await notice.locator('../..').screenshot({ path: join(output, `pptx-notice-${lang}.png`) });
      const pending = page.waitForEvent('download');
      await page.getByRole('button', { name: /^(PPTX 演示文稿|PPTX presentation)/ }).click();
      const download = await pending;
      const data = saved.state.data;
      const filename = `CVFlow-${data.personal.fullName}.pptx`;
      assert.equal(download.suggestedFilename(), filename);
      await download.saveAs(join(output, filename));
      pptx.push({ filename, leftTitles: zh ? [moduleTitle, '工作经历', '专业技能'] : [moduleTitle, 'Work Experience', 'Professional Skills'], markers: [moduleTitle, data.intro, data.education[0].school, data.work[0].org,
        data.internship[0].org, data.project[0].name, data.skills[0].name, data.awards[0].name, data.evaluation],
      absent: [data.campus[0].org], titles: zh ? [moduleTitle, '教育背景', '工作经历', '实习经历', '项目经历', '专业技能', '荣誉奖项', '自我评价']
        : [moduleTitle, 'Education', 'Work Experience', 'Internship Experience', 'Project Experience', 'Professional Skills', 'Honors & Awards', 'Self Evaluation'] });
      return filename;
    });
  }

  for (const themeId of themes) {
    const data = fixtures.fixture('mix');
    data.personal.email = 'mailto:synthetic@example.test';
    data.personal.photo = photo;
    data.skills.push({ id: 's2', name: 'SQL', desc: '分析与报表' }, { id: 's3', name: 'Git', desc: 'Version history' });
    const saved = sample({ data, themeId, left: ['education', 'work', 'skills', 'awards'] });
    saved.state.fontScale = themeId === 'classic' ? 0.8 : themeId === 'dark' ? 1.3 : 1;
    scenario(`${themeId} sidebar contrast and skill tracks`, saved, async (page) => {
      const style = await sidebar(page).evaluate((root) => {
        function luminance(css) {
          const rgb = css.match(/\d+/g).slice(0, 3).map((part) => +part / 255);
          return rgb.map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
            .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
        }
        const selectors = { name: 'h1', intention: '.resume-intention', contact: '.resume-contact',
          title: 'h2', entry: '.resume-entry-name', secondary: '.resume-entry-secondary',
          date: '.resume-entry-date', body: '.resume-bullets .resume-body',
          detail: '.resume-detail', skillName: '.resume-entry-skill .resume-entry-name',
          skillDetail: '.resume-entry-skill .resume-detail' };
        return Object.fromEntries(Object.entries(selectors).map(([role, selector]) => {
          const el = root.querySelector(selector);
          const css = getComputedStyle(el);
          const bg = getComputedStyle(el.closest('.resume-entry-skill') ?? root).backgroundColor;
          const levels = [luminance(css.color), luminance(bg)].sort((a, b) => b - a);
          return [role, { color: css.color, background: bg, ratio: (levels[0] + .05) / (levels[1] + .05),
            size: css.fontSize }];
        }));
      });
      for (const [role, metrics] of Object.entries(style)) assert.ok(metrics.ratio >= 4.5, `${role} ${metrics.ratio}`);
      assert.ok(await overflow(sidebar(page)) <= 1);
      const skills = section(page, 'skills').locator('.resume-skills-list');
      const tracks = () => skills.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat));
      assert.equal((await tracks()).length, 1);
      assert.equal(await sidebar(page).locator('img').count(), 1);
      assert.equal(await sidebar(page).getByText('Birth month: Feb 1999').count(), 1);
      assert.equal(await sidebar(page).getByText('synthetic@example.test', { exact: true }).count(), 1);
      assert.equal(await page.title(), 'CVFlow');
      await screenshot(paper(page), `theme-${themeId}.png`);
      await control(page, 'skills').selectOption('right');
      const [first, second] = await tracks();
      assert.ok(first > 0 && Math.abs(first - second) < .1);
      return { roles: style, screenOverflow: await overflow(sidebar(page)), rightTracks: [first, second] };
    });
  }

  scenario('all modules in narrow left and all modules right with fixed personal header', pdfSamples['all-left'].saved, async (page) => {
    assert.deepEqual(await laneOrder(page, 'left'), types);
    assert.deepEqual(await laneOrder(page, 'right'), []);
    assert.ok(await overflow(sidebar(page)) <= 1);
    for (const marker of ['姓名尾部', '院校尾部', 'RoleTail', 'ProjectTail', 'SkillTail', 'BodyTail']) {
      assert.equal(await sidebar(page).getByText(new RegExp(marker)).count(), 1);
    }
    assert.equal(await sidebar(page).locator('.resume-entry-date').first().evaluate((el) => getComputedStyle(el).display), 'block');
    await screenshot(paper(page), 'all-left.png');
    for (const type of types) await control(page, type).selectOption('right');
    assert.deepEqual(await laneOrder(page, 'right'), types);
    assert.deepEqual(await laneOrder(page, 'left'), []);
    assert.equal(await sidebar(page).locator('h1').count(), 1);
    await screenshot(paper(page), 'all-right.png');
  });
}
