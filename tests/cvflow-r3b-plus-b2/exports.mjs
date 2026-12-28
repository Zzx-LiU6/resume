import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { button, launch, output, overflow, paper, screenshot, storage, usingPage } from '../cvflow-r3b-plus-b/runtime.mjs';
import { photo, sample, themes } from '../cvflow-r3b-plus-b/samples.mjs';

const browser = await launch();
const detected = {};
const pptx = [];
const selected = new Set((process.env.CV_R3BB2_PDF_CASES || '').split(',').filter(Boolean));
const cases = {};

function ordinary(lang, layout, themeId, scale = 1) {
  const data = fixtures.fixture(lang);
  data.intro = 'LightMarker HeavyMarker **Excel** ' + (lang === 'zh' ? '有可提取的中文文字' : 'with selectable text.');
  data.introBold = [{ start: 12, end: 23 }];
  if (lang === 'zh') {
    const start = data.intro.indexOf('中文文字');
    data.introBold.push({ start, end: start + '中文文字'.length });
  }
  data.project[0].intro = 'RightMarker with project text.';
  data.project[0].introBold = [{ start: 0, end: 11 }];
  data.awards = [
    { id: 'plain', name: 'PlainAward', issuer: '', date: '' },
    { id: 'marked', name: 'BoldAward plus name', nameBold: [{ start: 0, end: 9 }], issuer: 'Synthetic Institute', date: '2024-06' },
    { id: 'issuer', name: '', issuer: 'IssuerOnly', date: '' },
  ];
  data.personal.photo = photo;
  const saved = sample({ lang, layout, themeId, left: ['intro', 'awards', 'skills'], data });
  saved.state.fontScale = scale;
  return { saved, expected: {
    split: layout === 'split', photos: 1,
    markers: ['LightMarker', 'HeavyMarker', '**Excel**', 'RightMarker', 'PlainAward', 'BoldAward', 'IssuerOnly', data.evaluation],
    bold: ['HeavyMarker', 'RightMarker', 'BoldAward', ...(lang === 'zh' ? ['中文文字'] : [])],
    regular: ['LightMarker', 'PlainAward'],
  } };
}

for (const theme of themes) cases[`theme-${theme}`] = ordinary('en', 'split', theme, theme === 'dark' ? 1.3 : theme === 'classic' ? .8 : 1);
cases['ordinary-zh'] = ordinary('zh', 'split', 'sky');
cases['ordinary-en-stacked'] = ordinary('en', 'stacked', 'classic');

const long = ordinary('en', 'split', 'blue', 1.3);
const longData = long.saved.state.data;
const span = (stem, count) => Array.from({ length: count }, (_, i) =>
  `${stem}${String(i + 1).padStart(3, '0')} 独立合成内容 continued text.`).join('\n');
longData.intro = span('LeftB', 70);
longData.introBold = [{ start: 0, end: longData.intro.length }];
longData.project[0].intro = span('RightB', 110);
longData.project[0].introBold = [{ start: 0, end: longData.project[0].intro.length }];
const lineMarkers = (stem, count) => Array.from({ length: count }, (_, i) => `${stem}${String(i + 1).padStart(3, '0')}`);
cases['long-both'] = { saved: long.saved, expected: {
  ...long.expected, multi: true,
  markers: ['BoldAward', ...lineMarkers('LeftB', 70), ...lineMarkers('RightB', 110)],
  bold: ['BoldAward', ...lineMarkers('LeftB', 70), ...lineMarkers('RightB', 110)],
  regular: ['PlainAward'],
  crossPage: [['LeftB001', 'LeftB070'], ['RightB001', 'RightB110']],
  lanes: { LeftB001: 'left', LeftB070: 'left', RightB001: 'right', RightB110: 'right' },
} };

try {
  for (const [name, { saved, expected }] of Object.entries(cases)) {
    if (selected.size && !selected.has(name)) continue;
    try {
      await usingPage(browser, saved, async (page) => {
        const { lang, layout, data } = saved.state;
        const before = await storage(page);
        const lhs = paper(page).locator('.resume-sidebar');
        assert.ok(await overflow(paper(page)) <= 1);
        assert.ok(!await lhs.count() || await overflow(lhs) <= 1);
        assert.ok(await paper(page).locator('strong').count() >= 3);
        assert.deepEqual(await paper(page).locator('strong').first().evaluate((el) => {
          const s = getComputedStyle(el);
          const parent = getComputedStyle(el.parentElement);
          return [s.fontWeight, s.fontSize === parent.fontSize, s.color === parent.color];
        }), ['700', true, true]);
        await screenshot(paper(page), `${name}-preview.png`);
        await button(page, lang === 'zh' ? '导出' : 'Export').click();
        await page.getByRole('button', { name: /^(兼容打印|Browser printing|导出为 PDF|Export as PDF)/ }).click();
        assert.equal(await page.evaluate(() => window.r3bbPrintCalls), 1);
        await page.pdf({ path: join(output, name + '.pdf'), preferCSSPageSize: true, printBackground: true });
        assert.equal(await storage(page), before);
        await page.emulateMedia({ media: 'print' });
        const sideOverflow = await lhs.count() ? await overflow(lhs) : null;
        await page.emulateMedia({ media: null });
        if (['ordinary-zh', 'ordinary-en-stacked'].includes(name)) {
          await button(page, lang === 'zh' ? '导出' : 'Export').click();
          const notice = page.getByText(lang === 'zh' ? /暂不支持自定义栏位及局部加粗/ : /Custom column placement and partial bold are not yet supported/);
          assert.equal(await notice.isVisible(), true);
          await notice.locator('../..').screenshot({ path: join(output, `${name}-pptx-notice.png`) });
          const pending = page.waitForEvent('download');
          await page.getByRole('button', { name: /^(导出为 PPT|Export as PPT)/ }).click();
          const file = await pending;
          const filename = `CVFlow-${data.personal.fullName}.pptx`;
          assert.equal(file.suggestedFilename(), filename);
          await file.saveAs(join(output, filename));
          assert.equal(await storage(page), before);
          pptx.push({ filename, markers: expected.markers });
        }
        detected[name] = { expected, draftUnchanged: true, printStyles: { layout, sideOverflow } };
      });
      console.log(name, 'captured');
    } catch (error) {
      detected[name] = { error: String(error) };
      console.error(name, error);
      process.exitCode = 1;
    }
  }
} finally {
  await writeFile(join(output, 'browser-results.json'), JSON.stringify(detected, null, 2));
  await writeFile(join(output, 'pptx-expected.json'), JSON.stringify(pptx, null, 2));
  await browser.close();
}
