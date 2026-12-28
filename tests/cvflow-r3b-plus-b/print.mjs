import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { button, launch, output, overflow, paper, screenshot, storage, usingPage } from './runtime.mjs';
import { pdfSamples } from './samples.mjs';

const selected = new Set((process.env.CV_R3BB_PDF_CASES || '').split(',').filter(Boolean));
const results = {};
const browser = await launch();
try {
  for (const name of selected) assert.ok(name in pdfSamples, name);
  for (const [name, { saved, expected }] of Object.entries(pdfSamples)) {
    if (selected.size && !selected.has(name)) continue;
    try {
      await usingPage(browser, saved, async (page) => {
        const { lang, layout } = saved.state;
        const before = await storage(page);
        if (['ordinary-zh', 'all-left', 'legacy-all-right', 'filtered-no-personal', 'historical-no-personal'].includes(name)) {
          await screenshot(paper(page), `${name}-preview.png`);
        }
        await button(page, lang === 'zh' ? '导出' : 'Export').click();
        await page.getByRole('button', { name: /^(兼容打印|Browser printing|导出为 PDF|Export as PDF)/ }).click();
        assert.equal(await page.evaluate(() => window.r3bbPrintCalls), 1);
        await page.pdf({ path: join(output, name + '.pdf'), preferCSSPageSize: true, printBackground: true });
        assert.equal(await storage(page), before);
        await page.emulateMedia({ media: 'print' });
        const left = paper(page).locator('.resume-sidebar');
        const right = paper(page).locator('.resume-content');
        const sideOverflow = await left.count() ? await overflow(left) : null;
        const rightOverflow = await right.count() ? await overflow(right) : null;
        assert.ok((sideOverflow ?? 0) <= 1 && (rightOverflow ?? 0) <= 1);
        results[name] = { expected, draftUnchanged: true, printStyles: { layout, sideOverflow, rightOverflow } };
      });
      console.log(name, 'captured');
    } catch (error) {
      results[name] = { error: String(error) };
      console.error(name, error);
      process.exitCode = 1;
    }
  }
} finally {
  await writeFile(join(output, 'browser-results.json'), JSON.stringify(results, null, 2));
  await browser.close();
}
