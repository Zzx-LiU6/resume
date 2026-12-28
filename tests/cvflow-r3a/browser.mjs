import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { after } from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import runtime from '../cvflow-r0/runtime.cjs';

const { fixture, tr } = fixtures;
const { key, stored } = draft;
const { localOrigin, mockURL, output } = runtime;
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const browser = await runtime.launch();
after(() => browser.close());

const button = (page, name) => page.getByRole('button', { name, exact: true });
const paper = (page) => page.locator('#resume-preview');
const section = (page, type) => paper(page).locator(`[data-resume-section="${type}"]`);
const heading = (page, type) => section(page, type).locator('h2');
const titleInput = (panel) => panel.getByRole('textbox', { name: /中文自定义标题|Custom English title/ });
const showTitle = (panel) => panel.getByRole('switch', { name: /显示模块标题|Show section title/ });
const showBirth = (page) => page.getByRole('switch', { name: /显示出生年月|Show birth month/ });
const status = (page, kind) => page.locator(`[data-draft-status="${kind}"]`).waitFor();
const readDraft = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);

async function usingPage(initial, action, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, serviceWorkers: 'block', ...options });
  try {
    await context.route('**/*', (route) =>
      route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    if (initial) {
      await page.addInitScript(([k, value]) => {
        if (!sessionStorage.getItem('r3a-seeded')) {
          localStorage.setItem(k, JSON.stringify(value));
          sessionStorage.setItem('r3a-seeded', '1');
        }
      }, [key, initial]);
    }
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await ready(page);
    await action(page, context);
  } finally {
    await context.close();
  }
}

async function ready(page) {
  await page.locator('[data-draft-status]:not([data-draft-status="loading"])').waitFor();
}

async function openSettings(page, name, keyboard = false) {
  const accordion = button(page, name);
  if (await accordion.getAttribute('aria-expanded') === 'false') await accordion.click();
  const panel = accordion.locator('..').locator('details');
  const summary = panel.locator('summary');
  if (await panel.getAttribute('open') === null) {
    if (keyboard) await summary.press('Enter');
    else await summary.click();
  }
  return panel;
}

async function toggleModule(page, label, show = false) {
  const row = page.locator('li[draggable=true]').filter({ hasText: label });
  await row.getByRole('button', { name: show ? /^(显示该模块|Show this section)$/ : /^(隐藏该模块|Hide this section)$/ }).click();
}

async function importBackup(page, state, valid = true) {
  if (valid) page.once('dialog', (dialog) => dialog.accept());
  const notice = page.getByRole('status').filter({
    hasText: valid ? /备份已导入|Backup imported/ : /无法读取有效的 CVFlow JSON|Could not read a valid CVFlow JSON/,
  });
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'synthetic.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, exportedAt: '2026-01-03T00:00:00.000Z', state })),
  });
  await notice.waitFor();
}

const emptyRange = { start: '', end: '', untilNow: false };
const initial = (data = fixture(), settings = {}) => stored(data, settings);

test('empty templates remain editable, appear after a partial entry and respect module visibility', () => usingPage(
  null, async (page) => {
    assert.equal(await paper(page).locator('section, h1, h2, header, aside, .resume-entry').count(), 0);
    await button(page, '教育背景').click();
    const gpa = page.getByLabel('绩点', { exact: true });
    await gpa.fill('3.50');
    await section(page, 'education').waitFor();
    assert.match(await section(page, 'education').innerText(), /教育背景\s+绩点: 3.50/);
    await toggleModule(page, '教育背景');
    await section(page, 'education').waitFor({ state: 'detached' });
    await gpa.fill('4.00');
    await toggleModule(page, '教育背景', true);
    assert.match(await section(page, 'education').innerText(), /4.00/);
    await gpa.fill('   ');
    await section(page, 'education').waitFor({ state: 'detached' });
    await status(page, 'saved');
    assert.equal((await readDraft(page)).state.data.education[0].gpa, '   ');
  },
));

test('title languages, defaults, keyboard focus, literal characters, visibility and the length limit', () => usingPage(
  initial(), async (page) => {
    assert.equal(await heading(page, 'intro').textContent(), '自我介绍');
    const education = await openSettings(page, '教育背景');
    await titleInput(education).fill('其他模块标题');
    const intro = await openSettings(page, '自我介绍', true);
    const input = titleInput(intro);
    await intro.locator('summary').press('Tab');
    assert.equal(await input.evaluate((element) => element === document.activeElement), true);
    assert.equal(await input.getAttribute('placeholder'), '自我介绍');
    await input.fill('  ');
    assert.equal(await heading(page, 'intro').textContent(), '自我介绍');
    await input.fill('<em>中文摘要</em> & 🎯');
    assert.equal(await heading(page, 'intro').textContent(), '<em>中文摘要</em> & 🎯');
    assert.equal(await heading(page, 'intro').locator('em').count(), 0);
    const sectionBody = section(page, 'intro').locator('p');
    const titleGap = await sectionBody.evaluate((el) => el.offsetTop - el.closest('section').offsetTop);
    assert.ok(titleGap > 0);
    await showTitle(intro).press('Space');
    assert.equal(await showTitle(intro).isChecked(), false);
    assert.equal(await heading(page, 'intro').count(), 0);
    assert.equal(await sectionBody.evaluate((el) => el.offsetTop - el.closest('section').offsetTop), 0);
    await button(page, 'EN').click();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.title(), 'CVFlow');
    const english = await openSettings(page, 'Self Introduction');
    const englishTitle = titleInput(english);
    assert.equal(await englishTitle.inputValue(), '');
    assert.equal(await showTitle(english).isChecked(), false);
    await englishTitle.fill('English Profile');
    await english.getByRole('button', { name: 'Restore default title', exact: true }).click();
    assert.equal(await englishTitle.inputValue(), '');
    assert.equal(await showTitle(english).isChecked(), false);
    await showTitle(english).check();
    assert.equal(await heading(page, 'intro').textContent(), 'Self Introduction');
    await englishTitle.fill('W'.repeat(100));
    assert.equal((await englishTitle.inputValue()).length, 48);
    const bounds = await heading(page, 'intro').evaluate((el) => ({ content: el.scrollWidth, width: el.clientWidth }));
    assert.ok(bounds.content <= bounds.width);
    await button(page, '中').click();
    assert.equal(await input.inputValue(), '<em>中文摘要</em> & 🎯');
    assert.equal(await heading(page, 'intro').textContent(), '<em>中文摘要</em> & 🎯');
    assert.equal(await heading(page, 'education').textContent(), '其他模块标题');
    await toggleModule(page, '自我介绍');
    assert.equal(await section(page, 'intro').count(), 0);
    await toggleModule(page, '自我介绍', true);
    assert.match(await sectionBody.textContent(), /合成 Intro/);
    await status(page, 'saved');
    const entry = (await readDraft(page)).state.sections.find((item) => item.type === 'intro');
    assert.deepEqual(entry, { type: 'intro', visible: true, title: { zh: '<em>中文摘要</em> & 🎯', en: 'W'.repeat(48), visible: true } });
  },
));

test('all fixed content sections offer title settings while personal information has its own birth switch', () => usingPage(
  initial(), async (page) => {
    const names = ['自我介绍', '教育背景', '工作经历', '实习经历', '校园经历', '项目经历', '荣誉奖项', '专业技能', '自我评价'];
    for (const name of names) {
      const panel = await openSettings(page, name);
      assert.equal(await titleInput(panel).getAttribute('placeholder'), name);
      assert.equal(await showTitle(panel).isChecked(), true);
    }
    assert.equal(await page.locator('summary').count(), names.length);
    assert.equal(await showBirth(page).isChecked(), false);
    const birth = page.getByLabel('出生年月', { exact: true });
    assert.equal(await birth.inputValue(), '1999-02');
    assert.doesNotMatch(await paper(page).innerText(), /1999|出生年月/);
    await showBirth(page).check();
    assert.match(await paper(page).innerText(), /出生年月: 1999年2月/);
    await birth.fill('');
    assert.doesNotMatch(await paper(page).innerText(), /1999|出生年月/);
    await birth.fill('1999-02');
    await button(page, 'EN').click();
    assert.match(await paper(page).innerText(), /Birth month: Feb 1999/);
    assert.equal(await page.getByLabel('Start month').first().isVisible(), true);
    assert.equal(await page.getByRole('button', { name: 'Upload photo' }).isVisible(), true);
    await showBirth(page).uncheck();
    assert.doesNotMatch(await paper(page).innerText(), /1999|Birth month/);
    const invalidMonth = initial().state;
    invalidMonth.data.personal.birthDate = '0000-02';
    await importBackup(page, { ...invalidMonth, showBirthDate: true });
    assert.equal(await showBirth(page).isChecked(), true);
    assert.doesNotMatch(await paper(page).innerText(), /0000|出生年月/);
    assert.equal((await readDraft(page)).state.data.personal.birthDate, '0000-02');
  },
));

test('legacy drafts restore, strict backups round-trip and blank résumé preserves or resets preferences', () => usingPage(
  initial(fixture(), { themeId: 'blue', fontScale: 1.15, showPhoto: false }), async (page) => {
    const original = await readDraft(page);
    assert.equal(await heading(page, 'intro').textContent(), '自我介绍');
    assert.equal(await showBirth(page).isChecked(), false);
    assert.equal(original.schemaVersion, 1);
    const panel = await openSettings(page, '自我介绍');
    await titleInput(panel).fill('自定义摘要');
    await showTitle(panel).uncheck();
    await showBirth(page).check();
    await toggleModule(page, '校园经历');
    await button(page, 'EN').click();
    await titleInput(await openSettings(page, 'Self Introduction')).fill('Independent English title');
    await status(page, 'saved');
    const saved = await readDraft(page);
    await page.reload();
    await status(page, 'saved');
    assert.equal(await heading(page, 'intro').count(), 0);
    assert.equal(await showBirth(page).isChecked(), true);
    const reopened = await openSettings(page, 'Self Introduction');
    assert.equal(await titleInput(reopened).inputValue(), 'Independent English title');
    await titleInput(reopened).fill('Manual save marker');
    await button(page, 'Save Draft').click();
    await status(page, 'saved');
    const manual = await readDraft(page);
    assert.equal(manual.state.sections.find(({ type }) => type === 'intro').title.en, 'Manual save marker');
    const pending = page.waitForEvent('download');
    await button(page, 'Export JSON').click();
    const download = await pending;
    const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(backup.schemaVersion, 1);
    assert.deepEqual(backup.state, manual.state);
    assert.equal(saved.state.showBirthDate, true);
    await importBackup(page, original.state);
    assert.equal(await showBirth(page).isChecked(), false);
    assert.equal(await heading(page, 'intro').textContent(), '自我介绍');
    await importBackup(page, backup.state);
    assert.deepEqual((await readDraft(page)).state, backup.state);
    for (const invalid of [
      { ...backup.state, showBirthDate: 'true' },
      { ...backup.state, sections: backup.state.sections.map((s, i) => i === 0 ? { ...s, title: { zh: 'x'.repeat(49), en: '', visible: true } } : s) },
      { ...backup.state, sections: backup.state.sections.map((s, i) => i === 0 ? { ...s, title: { zh: {}, en: '', visible: true } } : s) },
      { ...backup.state, sections: backup.state.sections.map((s, i) => i === 0 ? { ...s, title: { zh: '', en: '', visible: null } } : s) },
    ]) {
      await importBackup(page, invalid, false);
      assert.deepEqual((await readDraft(page)).state, backup.state);
    }
    await button(page, 'New Blank Résumé').click();
    await button(page, 'Create Blank').click();
    const blank = (await readDraft(page)).state;
    assert.deepEqual({ ...blank, data: manual.state.data }, manual.state);
    assert.equal(blank.data.personal.birthDate, '');
    assert.equal(blank.data.intro, '');
    assert.equal(await paper(page).locator('section').count(), 0);
    await button(page, 'New Blank Résumé').click();
    await page.getByLabel('Keep current layout settings').uncheck();
    await button(page, 'Create Blank').click();
    assert.equal(await showBirth(page).isChecked(), false);
    assert.equal(await showTitle(await openSettings(page, '自我介绍')).isChecked(), true);
    assert.equal(await titleInput(await openSettings(page, '自我介绍')).inputValue(), '');
  },
));

test('a concurrent title edit is protected and a corrupt stored preference survives reload untouched', () => usingPage(
  initial(), async (page, context) => {
    const second = await context.newPage();
    await second.goto(origin, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await ready(second);
    const firstPanel = await openSettings(page, '自我介绍');
    const secondPanel = await openSettings(second, '自我介绍');
    await titleInput(firstPanel).fill('First tab pending title');
    await titleInput(secondPanel).fill('Other tab commit');
    await button(second, '保存草稿').click();
    await status(page, 'conflict');
    assert.equal(await titleInput(firstPanel).inputValue(), 'First tab pending title');
    assert.equal((await readDraft(page)).state.sections[0].title.zh, 'Other tab commit');
    const invalid = initial(fixture(), { showBirthDate: [] });
    await page.evaluate(([k, value]) => localStorage.setItem(k, JSON.stringify(value)), [key, invalid]);
    await page.reload();
    await status(page, 'invalid');
    assert.deepEqual(await readDraft(page), invalid);
  },
));

test('targeted AI keeps stable IDs, ignores title and birth preferences, and respects whole-module visibility', () => usingPage(
  initial(), async (page) => {
    const requests = [];
    await page.route(mockURL, (route) => {
      const req = route.request().postDataJSON();
      requests.push(req);
      return route.fulfill({ json: { version: 2, requestId: req.requestId, changes: [] } });
    });
    const panel = await openSettings(page, '工作经历');
    await titleInput(panel).fill('PRIVATE_TITLE_MARKER');
    await showTitle(panel).uncheck();
    await showBirth(page).check();
    await toggleModule(page, '项目经历');
    await button(page, 'JD 定向润色设置').click();
    await page.locator('#jd-input').fill('Synthetic JD R3A');
    const single = page.waitForResponse(mockURL);
    await button(page, 'AI 润色：工作经历').click();
    await single;
    const global = page.waitForResponse(mockURL);
    await button(page, 'AI一键润色').click();
    await global;
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].targets, [{ section: 'work', id: 'w1', field: 'bullets', value: fixture().work[0].bullets }]);
    assert.ok(requests[1].targets.some(({ section }) => section === 'work'));
    assert.ok(!requests[1].targets.some(({ section }) => section === 'project'));
    for (const request of requests) {
      assert.equal(request.version, 2);
      assert.equal(request.lang, 'zh');
      assert.equal(request.mode, 'targeted');
      assert.equal(request.jd, 'Synthetic JD R3A');
      assert.doesNotMatch(JSON.stringify(request), /PRIVATE_TITLE_MARKER|1999-02|showBirthDate|personal|showPhoto/);
    }
  },
));

function exportSample(lang) {
  const data = tr[lang].fixture();
  // Fill representative partial rows without increasing the ordinary résumé length.
  data.personal.phone = '';
  data.personal.email = '';
  data.intro += '\n\nIntroParagraphTwo';
  data.education[0] = { ...data.education[0], school: '', end: '', courses: 'CoursePartialMarker' };
  data.education.push({ id: 'date-only', school: '', major: '', degree: '', gpa: '', courses: '', ...emptyRange, end: '2021-08' });
  data.internship = [{ id: 'empty-intern', org: ' ', role: '', bullets: ['  '], ...emptyRange }];
  data.work[0] = { ...data.work[0], org: '', bullets: ['WorkBulletOne\nWorkBulletContinuation', ' ', 'WorkBulletTwo'] };
  data.project[0] = { ...data.project[0], name: '', start: '', end: '', intro: 'ProjectLineOne\nProjectLineTwo', skills: 'OutcomesMarker' };
  data.campus[0].org = 'HiddenCampusMarker';
  data.skills = [{ id: 's1', name: '', desc: 'SkillDetailOne\nSkillDetailTwo' }, { id: 's2', name: 'NameOnlySkill', desc: '' }];
  data.awards = [{ id: 'a1', name: '', issuer: 'IssuerOnlyMarker', date: '2024-06' }];
  data.evaluation = 'EvaluationOne\n\nEvaluationTwo';
  const state = initial(data, { lang, layout: lang === 'zh' ? 'split' : 'stacked' });
  state.state.sections.find(({ type }) => type === 'campus').visible = false;
  state.state.sections.find(({ type }) => type === 'work').title = { zh: 'HiddenTitleMarker', en: 'HiddenTitleMarker', visible: false };
  state.state.sections.find(({ type }) => type === 'intro').title = { zh: '合成摘要 & <R3A>', en: 'Synthetic Profile & <R3A>', visible: true };
  return state;
}

async function exportFiles(page, lang, name, expected, excluded) {
  const zh = lang === 'zh';
  const text = await paper(page).innerText();
  const titles = await paper(page).locator('h2').allTextContents();
  for (const marker of expected) assert.ok(text.includes(marker), `Preview omitted ${marker}`);
  for (const marker of excluded) assert.ok(!text.includes(marker), `Preview leaked ${marker}`);
  assert.equal(await paper(page).locator('section').count(), 7);
  assert.equal(await section(page, 'work').locator('.resume-section-title').count(), 0);
  assert.equal(await section(page, 'work').locator('li').count(), 2);
  assert.equal(await section(page, 'intro').locator('p').evaluate((el) => getComputedStyle(el).whiteSpace), 'pre-wrap');

  await page.evaluate(() => { window.print = () => { window.r3aPrintCalls = (window.r3aPrintCalls ?? 0) + 1; }; });
  await button(page, zh ? '导出' : 'Export').click();
  await page.getByRole('button', { name: zh ? /^(兼容打印|导出为 PDF)/ : /^(Browser printing|Export as PDF)/ }).click();
  assert.ok(await page.evaluate(() => window.r3aPrintCalls > 0));
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await paper(page).screenshot({ path: join(output, name + '-preview.png') });
  await page.pdf({ path: join(output, name + '.pdf'), preferCSSPageSize: true, printBackground: true });
  await button(page, zh ? '导出' : 'Export').click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: zh ? /^PPTX 演示文稿/ : /^PPTX presentation/ }).click();
  const download = await pending;
  assert.equal(download.suggestedFilename(), zh ? 'CVFlow-合成姓名.pptx' : 'CVFlow-Synthetic Name.pptx');
  await download.saveAs(join(output, name + '.pptx'));
  await writeFile(join(output, name + '-expected.json'), JSON.stringify({ expected: [...new Set([...expected, ...titles])], excluded, text }, null, 2));
}

for (const lang of ['zh', 'en']) {
  test(`actual PDF and PPTX downloads share ${lang} content, dates and visibility`, { timeout: 45000 }, () => usingPage(
    exportSample(lang), async (page) => {
      const zh = lang === 'zh';
      const birth = zh ? '出生年月: 1999年2月' : 'Birth month: Feb 1999';
      const expected = [
        zh ? '合成摘要 & <R3A>' : 'Synthetic Profile & <R3A>', zh ? '教育背景' : 'Education',
        zh ? '合成城市' : 'Test City',
        zh ? '2023年2月 – 至今' : 'Feb 2023 – Present',
        'CoursePartialMarker', 'IntroParagraphTwo', 'WorkBulletOne', 'WorkBulletContinuation', 'WorkBulletTwo',
        'ProjectLineOne', 'ProjectLineTwo', 'OutcomesMarker', 'SkillDetailOne', 'SkillDetailTwo', 'NameOnlySkill',
        'IssuerOnlyMarker', zh ? '2024年6月' : 'Jun 2024', zh ? '2021年8月' : 'Aug 2021', 'EvaluationOne', 'EvaluationTwo',
      ];
      const excluded = ['HiddenTitleMarker', 'HiddenCampusMarker', zh ? '实习经历' : 'Internship Experience',
        zh ? '工作经历' : 'Work Experience', zh ? 'Self Introduction' : '自我介绍',
        zh ? 'Aug 2021' : '2021年8月', zh ? 'Present' : '至今'];
      await showBirth(page).check();
      await exportFiles(page, lang, lang + '-birth-on', [...expected, birth], excluded);
      if (!zh) {
        await showBirth(page).uncheck();
        await exportFiles(page, lang, lang + '-birth-off', expected, [...excluded, birth, '1999']);
      }
    },
  ));
}

test('390px touch editor can change a title and open the localized export menu', () => usingPage(
  initial(fixture('en'), { lang: 'en' }), async (page) => {
    const panel = await openSettings(page, 'Self Introduction');
    await titleInput(panel).fill('Mobile résumé profile');
    assert.equal(await heading(page, 'intro').innerText(), 'Mobile résumé profile');
    await showTitle(panel).tap();
    assert.equal(await heading(page, 'intro').count(), 0);
    await button(page, 'Export').tap();
    assert.ok(await page.getByRole('button', { name: /^(Browser printing|Export as PDF)/ }).isVisible());
    await page.screenshot({ path: join(output, 'mobile-390.png') });
  }, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
));
