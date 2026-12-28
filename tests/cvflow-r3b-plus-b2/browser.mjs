import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test, { after } from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { button, launch, output, paper, screenshot, status, storage, usingPage } from '../cvflow-r3b-plus-b/runtime.mjs';
import { sample } from '../cvflow-r3b-plus-b/samples.mjs';

const browser = await launch();
const results = {};
const baseline = process.env.CV_R3BB2_BASELINE === '1';
const section = (page, type) => paper(page).locator(`[data-resume-section="${type}"]`);
const intro = (page) => page.getByRole('textbox', { name: 'Introduction text' });
const editor = (input) => input.locator('../..');
const toggle = (input) => editor(input).getByRole('button', { name: /Bold selected text|加粗所选文字/ });
const format = (page, type) => section(page, type).locator('strong').allTextContents();
const raw = async (page) => JSON.parse(await storage(page));
const line = (start, end) => ({ start, end });
const scope = (page, name) => button(page, name).locator('..');

after(async () => {
  await writeFile(join(output, 'ui-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
});

function scenario(name, initial, action, viewport) {
  test(name, { timeout: 90000 }, async () => {
    try {
      results[name] = await usingPage(browser, initial, action, viewport) ?? 'PASS';
    } catch (error) {
      results[name] = { failure: String(error) };
      console.error(name, error);
      throw error;
    }
  });
}

async function select(input, start, end) {
  await input.focus();
  await input.evaluate((node, at) => node.setSelectionRange(...at), [start, end]);
  await input.press('Shift');
}

async function clickBold(input, start, end) {
  await select(input, start, end);
  await toggle(input).click();
  assert.equal(await input.evaluate((node) => document.activeElement === node), true);
}

function fixture() {
  const data = fixtures.tr.en.fixture();
  data.intro = 'ALPHA beta GROWTH\n**Excel** and a*b <b>literal</b> 👩🏽‍💻 e\u0301';
  return sample({ data, left: ['intro', 'awards'] });
}

function awardsFixture(lang = 'en', themeId = 'sky') {
  const data = fixtures.tr[lang].fixture();
  data.awards = lang === 'zh' ? [
    { id: 'a1', name: '优秀项目奖', issuer: '', date: '' },
    { id: 'a2', name: '实践创新荣誉', issuer: '', date: '' },
    { id: 'a3', name: '学业优秀奖', issuer: '', date: '' },
    { id: 'a4', name: '优秀协作奖', issuer: '合成科研机构', date: '2024-06' },
    { id: 'a5', name: '社区贡献奖', issuer: '合成志愿组织', date: '2024-05' },
    { id: 'a6', name: '年度杰出研究创新及跨学科团队协作贡献奖', issuer: '合成评审委员会', date: '2024-02' },
    { id: 'a7', name: '', issuer: '仅颁发机构', date: '2024-01' },
  ] : [
    { id: 'a1', name: 'Leadership Recognition', issuer: '', date: '' },
    { id: 'a2', name: 'Student Merit', issuer: '', date: '' },
    { id: 'a3', name: 'Research Showcase', issuer: '', date: '' },
    { id: 'a4', name: 'Distinguished Project Award', issuer: 'Synthetic Institute', date: '2024-06' },
    { id: 'a5', name: 'Community Contribution', issuer: 'Synthetic Society', date: '2024-05' },
    { id: 'a6', name: 'Service and Collaboration Recognition for a Long Mixed Name 合成荣誉', issuer: 'Synthetic Committee', date: '2024-02' },
    { id: 'a7', name: '', issuer: 'Issuer Only', date: '2024-01' },
  ];
  if (!baseline) data.awards[0].nameBold = [line(0, lang === 'zh' ? 4 : 10)];
  return sample({ lang, data, left: ['awards'], themeId });
}

scenario('awards and toolbar visual reference', awardsFixture(), async (page) => {
  const group = page.getByRole('group', { name: 'Resume layout' });
  assert.deepEqual(await group.getByRole('button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
    baseline ? ['Two columns', 'Single column'] : ['Single column', 'Two columns']);
  await group.screenshot({ path: join(output, 'toolbar.png') });
  const honors = section(page, 'awards');
  await screenshot(honors, 'awards-left.png');
  await button(page, 'Single column').click();
  await screenshot(honors, 'awards-stacked.png');
  if (baseline) return;
  await button(page, 'Two columns').click();
  assert.equal(await button(page, 'Two columns').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-section-id=awards] select').selectOption('right');
  await screenshot(honors, 'awards-right.png');
  assert.equal(await honors.locator('li').count(), 0);
  assert.equal(await honors.locator('.resume-entry').count(), 7);
  assert.equal(await honors.locator('.resume-award-name').first().evaluate((el) => getComputedStyle(el).fontWeight), '400');
  assert.deepEqual(await format(page, 'awards'), ['Leadership']);
  assert.doesNotMatch(await honors.locator('.resume-entry').last().innerText(), /·/);
});

scenario('dark Chinese awards visual reference', awardsFixture('zh', 'dark'), async (page) => {
  const honors = section(page, 'awards');
  await screenshot(honors, 'awards-zh-dark-left.png');
  await button(page, '单栏').click();
  await screenshot(honors, 'awards-zh-dark-stacked.png');
  if (!baseline) {
    assert.deepEqual(await format(page, 'awards'), ['优秀项目']);
    assert.match(await honors.innerText(), /年度杰出研究创新及跨学科团队协作贡献奖/);
    assert.match(await honors.innerText(), /2024年2月/);
  }
});

if (!baseline) {
  scenario('mouse and keyboard toggles preserve focus, select all/mixed and keep markup literal', fixture(), async (page) => {
    await button(page, 'Self Introduction').click();
    const input = intro(page);
    const system = toggle(input);
    assert.equal(await system.isDisabled(), true);
    await screenshot(editor(input), 'editor-before.png');
    // Keep the text under the pointer clear of the sticky toolbar.
    await input.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    // Drag across ALPHA on the first line of the native textarea.
    const box = await input.boundingBox();
    const width = await input.evaluate((el) => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = getComputedStyle(el).font;
      return ctx.measureText('ALPHA').width;
    });
    await page.mouse.move(box.x + 13, box.y + 17);
    await page.mouse.down();
    await page.mouse.move(box.x + 13 + width, box.y + 17, { steps: 8 });
    await page.mouse.up();
    assert.deepEqual(await input.evaluate((el) => [el.selectionStart, el.selectionEnd]), [0, 5]);
    await system.click();
    assert.deepEqual(await format(page, 'intro'), ['ALPHA']);
    assert.equal(await system.getAttribute('aria-pressed'), 'true');
    assert.equal(await input.evaluate((node) => document.activeElement === node), true);
    await screenshot(editor(input), 'editor-after.png');
    await screenshot(section(page, 'intro'), 'preview-after.png');
    await input.press('Control+b');
    assert.deepEqual(await format(page, 'intro'), []);
    await select(input, 0, 5);
    await input.press('Meta+b');
    await select(input, 0, 10);
    await input.press('Control+b');
    assert.deepEqual(await format(page, 'intro'), ['ALPHA beta']);
    await input.press('Shift+Tab');
    assert.equal(await system.evaluate((node) => document.activeElement === node), true);
    await system.press('Space');
    assert.deepEqual(await format(page, 'intro'), []);
    await input.press('End');
    assert.equal(await system.isDisabled(), true);
    await input.press('Control+b');
    assert.equal(await system.isDisabled(), true);
    await select(input, 16, 29);
    await system.click();
    assert.equal(await section(page, 'intro').locator('b').count(), 0);
    assert.match(await section(page, 'intro').innerText(), /\*\*Excel\*\* and a\*b <b>literal<\/b>/);
    await button(page, 'Self Evaluation').click();
    await page.getByRole('textbox', { name: 'Self evaluation text' }).focus();
    assert.equal(await system.isDisabled(), true);
    return { mouse: 'native drag', shortcuts: ['Control+b', 'Meta+b'], keyboardButton: 'Shift+Tab, Space' };
  });

  scenario('all nine field categories, unsupported fields, and deleting a description clears its format', fixture(), async (page) => {
    for (const [heading, label, type, text] of [
      ['Education', 'Courses', 'education', 'Cou'],
      ['Work Experience', 'Bullet 1', 'work', 'Fir'],
      ['Internship Experience', 'Bullet 1', 'internship', 'Fir'],
      ['Campus Experience', 'Bullet 1', 'campus', 'Fir'],
      ['Project Experience', 'Project Intro', 'project', 'Pro'],
      ['Professional Skills', 'Description', 'skills', 'Ski'],
      ['Honors & Awards', 'Award Name', 'awards', 'Syn'],
      ['Self Evaluation', 'Self evaluation text', 'evaluation', 'Syn'],
    ]) {
      await button(page, heading).click();
      const panel = scope(page, heading);
      const input = panel.getByRole('textbox', { name: label, exact: true });
      await clickBold(input, 0, 3);
      assert.deepEqual(await format(page, type), [text]);
      assert.equal(await panel.getByRole('button', { name: /Bold selected text/ }).count(), ['work','internship','campus'].includes(type) ? 2 : 1);
    }
    await button(page, 'Self Introduction').click();
    await clickBold(intro(page), 0, 5);
    const first = scope(page, 'Work Experience').getByRole('textbox', { name: 'Bullet 1', exact: true });
    const second = scope(page, 'Work Experience').getByRole('textbox', { name: 'Bullet 2', exact: true });
    await clickBold(second, 0, 6);
    await select(first, 0, 3);
    await scope(page, 'Work Experience').getByRole('button', { name: 'Delete this bullet' }).first().click();
    assert.equal(await toggle(first).isDisabled(), true);
    assert.deepEqual(await format(page, 'work'), ['Second']);
    await button(page, 'Save Draft').click();
    assert.deepEqual((await raw(page)).state.data.work[0].bulletsBold, [{ index: 0, ranges: [line(0, 6)] }]);
    await first.fill('');
    await button(page, 'Save Draft').click();
    assert.equal((await raw(page)).state.data.work[0].bulletsBold, undefined);
  });

  scenario('native text editing, Chromium composition and clipboard stay plain and preserve unaffected ranges', fixture(), async (page, context) => {
    await button(page, 'Self Introduction').click();
    const input = intro(page);
    await clickBold(input, 0, 5);
    await select(input, 2, 2);
    await input.press('x');
    assert.deepEqual(await format(page, 'intro'), ['ALxPHA']);
    assert.deepEqual(await input.evaluate((node) => [node.selectionStart, node.selectionEnd]), [3, 3]);
    await input.press('Backspace');
    assert.deepEqual(await format(page, 'intro'), ['ALPHA']);
    await select(input, 0, 0);
    await input.press('n');
    assert.deepEqual(await format(page, 'intro'), ['ALPHA']);
    await select(input, 3, 3);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'z', selectionStart: 1, selectionEnd: 1 });
    assert.equal(await editor(input).locator('.bold-editor-mirror').count(), 0);
    await cdp.send('Input.imeSetComposition', { text: '中文', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.insertText', { text: '中文' });
    assert.match(await input.inputValue(), /^nAL中文PHA beta/);
    assert.deepEqual(await format(page, 'intro'), ['AL中文PHA']);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(async () => navigator.clipboard.write([new ClipboardItem({
      'text/plain': new Blob(['**Paste**\n<b>literal</b>'], { type: 'text/plain' }),
      'text/html': new Blob(['<i>RICH</i>'], { type: 'text/html' }),
    })]));
    await select(input, 0, 0);
    await input.press('Control+v');
    assert.match(await input.inputValue(), /^\*\*Paste\*\*\n<b>literal<\/b>nAL中文PHA/);
    assert.doesNotMatch(await input.inputValue(), /RICH/);
    await select(input, 0, 9);
    await input.press('Control+c');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '**Paste**');
    await input.press('Control+x');
    assert.ok((await input.inputValue()).startsWith('\n<b>literal</b>'));
    assert.deepEqual(await format(page, 'intro'), ['AL中文PHA']);
    await input.fill('Replacement without format');
    assert.deepEqual(await format(page, 'intro'), []);
    return { composition: 'Chromium CDP composition', clipboard: 'native paste, copy, cut' };
  });

  scenario('draft, JSON round-trip, invalid recovery, conflict and reset preserve the right data', fixture(), async (page, context) => {
    await button(page, 'Self Introduction').click();
    const input = intro(page);
    const historical = await storage(page);
    assert.doesNotMatch(historical, /introBold/);
    assert.deepEqual(await format(page, 'intro'), []);
    await clickBold(input, 0, 5);
    await status(page, 'saved');
    assert.deepEqual((await raw(page)).state.data.introBold, [line(0, 5)]);
    await page.reload();
    await status(page, 'saved');
    assert.deepEqual(await format(page, 'intro'), ['ALPHA']);
    const pending = page.waitForEvent('download');
    await button(page, 'Export JSON').click();
    const download = await pending;
    await download.saveAs(join(output, 'formatted-backup.json'));
    const backup = JSON.parse(await readFile(await download.path(), 'utf8'));
    const file = page.locator('input[accept=".json,application/json"]');
    async function importValue(envelope, valid) {
      if (valid) page.once('dialog', (dialog) => dialog.accept());
      await file.setInputFiles({ name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(envelope)) });
      await page.getByRole('status').filter({ hasText: valid ? /Backup imported/ : /Could not read a valid CVFlow JSON/ }).waitFor();
    }
    const invalid = structuredClone(backup);
    invalid.state.data.introBold[0].end = 9999;
    await importValue(invalid, false);
    assert.deepEqual((await raw(page)).state, backup.state);
    const old = { schemaVersion: 1, exportedAt: backup.exportedAt, state: JSON.parse(historical).state };
    await importValue(old, true);
    assert.deepEqual(await format(page, 'intro'), []);
    await importValue(backup, true);
    assert.deepEqual(await format(page, 'intro'), ['ALPHA']);
    const accordion = button(page, 'Self Introduction');
    if (await accordion.getAttribute('aria-expanded') === 'false') await accordion.click();
    await button(page, 'Save Draft').click();
    const other = await context.newPage();
    await other.goto(page.url());
    await status(other, 'saved');
    await page.bringToFront();
    await input.click();
    await clickBold(input, 6, 10);
    assert.deepEqual(await format(page, 'intro'), ['ALPHA', 'beta']);
    await other.evaluate((state) => {
      const newer = structuredClone(state);
      newer.data.introBold = [{ start: 0, end: 5 }, { start: 11, end: 17 }];
      localStorage.setItem('cvflow.resume.draft.v1', JSON.stringify({
        schemaVersion: 1, savedAt: new Date().toISOString(), state: newer,
      }));
    }, backup.state);
    await status(page, 'conflict');
    assert.deepEqual(await format(page, 'intro'), ['ALPHA', 'beta']);
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Load Draft').evaluate((el) => el.click());
    assert.deepEqual(await format(page, 'intro'), ['ALPHA', 'GROWTH']);
    await button(page, 'New Blank Résumé').click();
    await button(page, 'Create Blank').click();
    const blank = (await raw(page)).state;
    assert.equal(blank.data.intro, '');
    assert.equal(blank.data.introBold, undefined);
    assert.deepEqual(blank.sections, backup.state.sections);
    assert.equal(blank.layout, backup.state.layout);
    page.once('dialog', (dialog) => dialog.accept());
    await button(page, 'Clear Draft').click();
    await status(page, 'cleared');
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.equal(await storage(page), null);
  });

  scenario('390px touch emulation and localized bold control', sample({ lang: 'zh' }), async (page, context) => {
    await button(page, '自我介绍').click();
    const input = page.getByRole('textbox', { name: '自我介绍正文' });
    await select(input, 0, 2);
    const control = toggle(input);
    assert.match(await control.getAttribute('aria-label'), /加粗所选文字/);
    await control.scrollIntoViewIfNeeded();
    const box = await control.boundingBox();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 9, y: box.y + 9 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    assert.deepEqual(await format(page, 'intro'), ['合成']);
    await screenshot(editor(input), 'touch-zh.png');
    return { selected: 'programmatically seeded native selection', button: 'Chromium touch events' };
  }, { width: 390, height: 900 });
}
