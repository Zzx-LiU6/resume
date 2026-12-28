import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import runtime from '../cvflow-r0/runtime.cjs';
import samples from './samples.mjs';

const { localOrigin, output } = runtime;
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const selected = new Set((process.env.CV_R3B_CASES || '').split(',').filter(Boolean));
const captureOnly = process.env.CV_R3B_CAPTURE === '1';
const browser = await runtime.launch();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const selectPaper = (page) => page.locator('#resume-preview');
const results = {};

async function snapshot(page) {
  return selectPaper(page).evaluate((paper) => {
    const styles = getComputedStyle(paper);
    const side = paper.querySelector('aside');
    const bounded = (container) => {
      const area = container.getBoundingClientRect();
      let excess = 0;
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          excess = Math.max(excess, rect.right - area.right, area.left - rect.left);
        }
      }
      return Math.round(excess * 100) / 100;
    };
    return {
      mode: styles.display,
      cssFont: styles.fontSize,
      paperWidth: paper.getBoundingClientRect().width,
      wrapperWidth: paper.parentElement.getBoundingClientRect().width,
      paperInk: styles.color,
      paperBackground: styles.backgroundColor,
      sideBackground: side && getComputedStyle(side).backgroundColor,
      paperOverflow: bounded(paper),
      sideOverflow: side && bounded(side),
      sectionBreak: getComputedStyle(paper.querySelector('.resume-section')).breakInside,
    };
  });
}

async function print(page, lang, name, background) {
  const count = await page.evaluate(() => window.r3bPrintCalls);
  await button(page, lang === 'en' ? 'Export' : '导出').click();
  await page.getByRole('button', { name: /^(Browser printing|兼容打印|Export as PDF|导出为 PDF)/ }).click();
  assert.equal(await page.evaluate(() => window.r3bPrintCalls), count + 1);
  await page.pdf({ path: join(output, name + '.pdf'), preferCSSPageSize: true, printBackground: background });
}

async function scenario(name, sample) {
  const { expected } = sample;
  const context = await browser.newContext({
    viewport: expected.mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: Boolean(expected.mobile),
    hasTouch: Boolean(expected.mobile),
    serviceWorkers: 'block',
    acceptDownloads: true,
  });
  const errors = [];
  try {
    await context.route('**/*', (route) =>
      route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await context.addInitScript(([key, data]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
      window.r3bPrintCalls = 0;
      window.print = () => { window.r3bPrintCalls++; };
    }, [draft.key, sample.draft]);
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-draft-status="saved"]').waitFor();
    let { lang } = sample.draft.state;
    if (expected.settings) {
      // Remove an entry in the editor and reorder existing section metadata.
      await button(page, '实习经历').click();
      const panel = button(page, '实习经历').locator('..');
      await panel.getByRole('button', { name: '添加条目' }).click();
      await panel.getByLabel('公司', { exact: true }).fill('DeletedInternMarker');
      await panel.getByRole('button', { name: '删除该条目' }).click();
      const rows = page.locator('li[draggable=true]');
      await rows.filter({ hasText: '教育背景' }).dragTo(rows.filter({ hasText: '自我介绍' }));
      await button(page, 'EN').click();
      lang = 'en';
      await button(page, 'Save Draft').click();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.locator('[data-draft-status="saved"]').waitFor();
      assert.equal(await selectPaper(page).locator('h2').first().textContent(), 'Education');
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#resume-preview img')].map((image) => image.decode()));
    });
    const screen = await snapshot(page);
    if (expected.checkWrap) {
      await selectPaper(page).screenshot({ path: join(output, name + '-preview.png') });
      if (!captureOnly) {
        assert.ok(screen.paperOverflow <= 1, JSON.stringify(screen));
        assert.ok(screen.sideOverflow === null || screen.sideOverflow <= 1, JSON.stringify(screen));
      }
    }
    await print(page, lang, name, expected.background ?? true);
    await page.emulateMedia({ media: 'print' });
    const printStyles = await snapshot(page);
    await page.emulateMedia({ media: null });
    if (expected.repeat) {
      // The automation stub returns like a closed print dialog and allows editing immediately.
      const nameInput = page.getByLabel('Full Name', { exact: true });
      await nameInput.fill('EditedAfterPrint');
      await print(page, lang, name + '-repeat', false);
      assert.equal(await nameInput.inputValue(), 'EditedAfterPrint');
      results[name + '-repeat'] = {
        group: sample.group,
        expected: { pages: 1, markers: ['EditedAfterPrint', 'Synthetic Evaluation'], absent: ['Synthetic Name'] },
      };
    }
    if (!captureOnly && ['ordinary-zh-split', 'ordinary-en-stacked'].includes(name)) {
      const completion = page.waitForEvent('download');
      await button(page, lang === 'en' ? 'Export' : '导出').click();
      await page.getByRole('button', { name: /^(PPTX presentation|PPTX 演示文稿)/ }).click();
      await (await completion).saveAs(join(output, name + '.pptx'));
      assert.ok((await readFile(join(output, name + '.pptx'))).subarray(0, 2).equals(Buffer.from('PK')));
    }
    assert.deepEqual(errors, []);
    if (!captureOnly) assert.equal(screen.cssFont, printStyles.cssFont);
    results[name] = { group: sample.group, expected, screen, printStyles };
  } finally {
    await context.close();
  }
}

try {
  for (const name of selected) assert.ok(name in samples, `Unknown case ${name}`);
  for (const [name, sample] of Object.entries(samples)) {
    if (selected.size && !selected.has(name)) continue;
    try {
      await scenario(name, sample);
      console.log(name, 'captured');
    } catch (error) {
      results[name] = { error: String(error) };
      console.error(name, error);
      process.exitCode = 1;
    }
  }
  await writeFile(join(output, 'browser-results.json'), JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
