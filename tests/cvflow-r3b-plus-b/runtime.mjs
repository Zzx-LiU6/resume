import assert from 'node:assert/strict';
import { join } from 'node:path';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import runtime from '../cvflow-r0/runtime.cjs';

export const { launch, mockURL, output } = runtime;
export const origin = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3110');
export const button = (page, name) => page.getByRole('button', { name, exact: true });
export const paper = (page) => page.locator('#resume-preview');
export const storage = (page) => page.evaluate((key) => localStorage.getItem(key), draft.key);
export const status = (page, kind) => page.locator(`[data-draft-status="${kind}"]`).waitFor();
export const screenshot = (locator, filename) => locator.screenshot({
  path: join(output, filename), style: 'header.no-print { visibility: hidden }',
});

export async function usingPage(browser, saved, action, viewport = { width: 1440, height: 1100 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', acceptDownloads: true });
  try {
    await context.route('**/*', (route) =>
      route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await context.addInitScript(([key, data]) => {
      if (!sessionStorage.getItem('r3bb-initialized')) {
        if (data && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(data));
        sessionStorage.setItem('r3bb-initialized', '1');
      }
      window.r3bbPrintCalls = 0;
      window.print = () => { window.r3bbPrintCalls++; };
    }, [draft.key, saved]);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await open(page);
    if (saved) await status(page, 'saved');
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#resume-preview img')].map((image) => image.decode()));
    });
    const result = await action(page, context);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await context.close();
  }
}

export async function open(page) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.locator('[data-draft-status]:not([data-draft-status="loading"])').waitFor();
}

export async function overflow(locator) {
  return locator.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let excess = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) excess = Math.max(excess, rect.right - bounds.right, bounds.left - rect.left);
    }
    return excess;
  });
}
