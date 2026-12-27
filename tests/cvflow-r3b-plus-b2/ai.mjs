import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import { button, launch, mockURL, output, paper, status, storage, usingPage } from '../cvflow-r3b-plus-b/runtime.mjs';
import { sample } from '../cvflow-r3b-plus-b/samples.mjs';

const data = fixtures.tr.en.fixture();
data.introBold = [{ start: 0, end: 9 }];
data.work[0].bulletsBold = [{ index: 0, ranges: [{ start: 0, end: 5 }] },
  { index: 1, ranges: [{ start: 0, end: 6 }] }];
data.awards[0].nameBold = [{ start: 0, end: 9 }];
data.evaluation = '';
const saved = sample({ data, left: ['intro', 'project', 'awards'] });
saved.state.sections.find(({ type }) => type === 'campus').visible = false;
const browser = await launch();
const evidence = { requests: [] };
const section = (page, type) => paper(page).locator(`[data-resume-section="${type}"]`);
const bold = (page, type) => section(page, type).locator('strong').allTextContents();

async function mark(input, end) {
  await input.focus();
  await input.evaluate((element, end) => element.setSelectionRange(0, end), end);
  await input.press('Shift');
  await input.press('Control+b');
}

try {
  await usingPage(browser, saved, async (page) => {
    const initial = await storage(page);
    const received = Promise.withResolvers();
    const release = Promise.withResolvers();
    await page.route(mockURL, async (route) => {
      const request = route.request().postDataJSON();
      evidence.requests.push(request);
      received.resolve();
      await release.promise;
      return route.fulfill({ json: { version: 2, requestId: request.requestId, changes: [
        { section: 'intro', field: 'text', value: 'Reviewed introduction' },
        { section: 'project', id: 'p1', field: 'intro', value: 'Reviewed project' },
        { section: 'work', id: 'w1', field: 'bullets', value: ['Reviewed task', 'Second task'] },
      ] } });
    }, { times: 1 });
    await button(page, 'Polish with AI').click();
    await received.promise;
    assert.equal(await storage(page), initial);
    assert.deepEqual(await bold(page, 'intro'), ['Synthetic']);
    const request = evidence.requests[0];
    assert.deepEqual(Object.keys(request).sort(), ['jd', 'lang', 'mode', 'requestId', 'targets', 'version']);
    assert.doesNotMatch(JSON.stringify(request), /"layout"|"column"|bold|award|campus|evaluation/i);
    assert.equal(request.targets.find(({ section }) => section === 'intro').value, data.intro);
    await button(page, 'Project Experience').click();
    await mark(page.getByRole('textbox', { name: 'Project Intro' }), 7);
    release.resolve();
    const preview = page.getByRole('region', { name: 'AI suggestion preview' });
    await preview.waitFor();
    assert.deepEqual(await bold(page, 'intro'), ['Synthetic']);
    assert.equal(await preview.getByText('Bold formatting changed — will be skipped').count(), 1);
    assert.equal(await preview.getByText(/will clear bold formatting/).count(), 1);
    await button(preview, 'Apply suggestions (2)').click();
    assert.deepEqual(await bold(page, 'intro'), []);
    assert.deepEqual(await bold(page, 'work'), ['Second']);
    assert.deepEqual(await bold(page, 'project'), ['Project']);
    assert.deepEqual(await bold(page, 'awards'), ['Synthetic']);
    await button(page, 'Work Experience').click();
    await mark(button(page, 'Work Experience').locator('..').getByRole('textbox', { name: 'Bullet 1', exact: true }), 8);
    await button(page, 'Undo polishing').click();
    assert.match(await section(page, 'intro').innerText(), /Synthetic Intro/);
    assert.deepEqual(await bold(page, 'intro'), ['Synthetic']);
    assert.match(await section(page, 'work').innerText(), /Reviewed task/);
    assert.deepEqual(await bold(page, 'work'), ['Reviewed', 'Second']);
    await status(page, 'saved');
    evidence.apply = { formatConflictSkipped: true, changedFormattingCleared: true, untouchedBulletRetained: true };
    evidence.undo = { originalIntroRestored: true, laterWorkBoldPreserved: true };
    const afterUndo = await storage(page);
    await page.route(mockURL, (route) => {
      const request = route.request().postDataJSON();
      evidence.requests.push(request);
      return route.fulfill({ json: { version: 2, requestId: request.requestId, changes: [
        { section: 'skills', id: 's1', field: 'desc', value: 'Reviewed skill' },
      ] } });
    }, { times: 1 });
    await button(page, 'Professional Skills').click();
    await button(page, 'Polish Professional Skills with AI').click();
    await preview.waitFor();
    assert.deepEqual(evidence.requests[1].targets.map(({ section }) => section), ['skills']);
    assert.equal(await preview.getByText(/will clear bold formatting/).count(), 0);
    await button(preview, 'Dismiss suggestions').click();
    assert.equal(await storage(page), afterUndo);
    await page.route(mockURL, (route) => route.fulfill({ status: 500, json: {} }), { times: 1 });
    await button(page, 'Polish with AI').click();
    await page.getByText('The polishing backend is temporarily unavailable.', { exact: true }).waitFor();
    assert.equal(await storage(page), afterUndo);
    await page.route(mockURL, (route) => {
      const request = route.request().postDataJSON();
      return route.fulfill({ json: { version: 2, requestId: request.requestId, changes: request.targets } });
    }, { times: 1 });
    await button(page, 'Polish with AI').click();
    await page.getByText('No changes to apply.', { exact: true }).waitFor();
    assert.equal(await storage(page), afterUndo);

    const paused = Promise.withResolvers();
    const cancelled = Promise.withResolvers();
    await page.route(mockURL, async (route) => {
      paused.resolve();
      await cancelled.promise;
      await route.abort().catch(() => undefined);
    }, { times: 1 });
    await button(page, 'Polish with AI').click();
    await paused.promise;
    await button(page, 'Cancel polishing').click();
    cancelled.resolve();
    await page.getByText(/Cancelled.*unchanged/).waitFor();
    assert.equal(await storage(page), afterUndo);
    evidence.identicalDismissCancelAndErrorPreserveBytes = true;
  });
  console.log('AI waiting, preview, scoped requests, conflicts, clear/retain and undo PASS');
} finally {
  await writeFile(join(output, 'ai-mock-results.json'), JSON.stringify(evidence, null, 2));
  await browser.close();
}
