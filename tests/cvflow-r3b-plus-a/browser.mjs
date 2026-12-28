import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import runtime from '../cvflow-r0/runtime.cjs';
import printSamples from '../cvflow-r3b/samples.mjs';

const origin = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const { output } = runtime;
const baseline = process.env.CV_R3BA_BASELINE === '1';
const selected = new Set((process.env.CV_R3BA_CASES || '').split(',').filter(Boolean));
const browser = await runtime.launch();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const paper = (page) => page.locator('#resume-preview');
const skillSection = (page) => paper(page).locator('[data-resume-section="skills"]');
const screenshot = (locator, filename) => locator.screenshot({
  path: join(output, filename),
  // Keep the sticky toolbar from overlapping a paper scrolled into the screenshot viewport.
  style: 'header.no-print { visibility: hidden }',
});
const expectedEmail = 'synthetic@example.test';
const themes = ['classic', 'blue', 'gray', 'dark', 'mint', 'coffee', 'sky', 'minimal'];
const results = {};
const pdfCases = {};

async function scenario(name, run) {
  if (selected.size && !selected.has(name)) return;
  try {
    results[name] = await run();
    console.log(name, 'captured');
  } catch (error) {
    results[name] = { error: String(error) };
    console.error(name, error);
    process.exitCode = 1;
  }
}

async function usingPage(state, run, viewport = { width: 1440, height: 1000 }) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block', acceptDownloads: true });
  try {
    await context.route('**/*', (route) =>
      route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
    await context.addInitScript(([key, saved]) => {
      if (saved && !localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved));
      window.cvflowPrintCalls = 0;
      window.print = () => { window.cvflowPrintCalls++; };
    }, [draft.key, state]);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto(origin);
    await page.locator('[data-draft-status]').first().waitFor();
    if (state) await page.locator('[data-draft-status="saved"]').waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.querySelectorAll('#resume-preview img')].map((image) => image.decode()));
    });
    const result = await run(page);
    assert.deepEqual(pageErrors, []);
    return result;
  } finally {
    await context.close();
  }
}

function decorativeSample(lang = 'zh') {
  const data = fixtures.tr[lang].fixture();
  data.personal.photo = photo;
  data.skills = [
    { id: 'm1', name: 'SQL', desc: '分析与报表' },
    { id: 'm2', name: 'LayoutAndAccessibilityEngineering'.repeat(2),
      desc: '中文与 English 混排，检查长技能名称和描述。 Accessible layout and testing. '.repeat(3) + 'WrapTail' },
    { id: 'm3', name: 'Git', desc: '版本管理' },
  ];
  return data;
}

async function measure(page) {
  return paper(page).evaluate((root) => {
    const selectors = {
      name: 'h1', intention: '.resume-intention, .lucide-target + span',
      contact: '.lucide-mail + span',
      birthMonth: '.lucide-calendar-days + span',
      title: 'h2', entryName: '[data-resume-section="education"] .resume-entry-head div > span:first-child',
      secondary: '[data-resume-section="education"] .resume-entry-head div > span:nth-child(2)',
      date: '[data-resume-section="education"] .tabular-nums',
      body: '[data-resume-section="intro"] p', bullet: '[data-resume-section="work"] li',
      detail: '[data-resume-section="education"] p', projectBody: '[data-resume-section="project"] p',
      projectDetail: '[data-resume-section="project"] p:nth-of-type(2)',
      awardName: '[data-resume-section="awards"] .resume-entry-head div > span:first-child',
      issuer: '[data-resume-section="awards"] .resume-entry-head div > span:nth-child(2)',
      skillName: '.resume-entry-skill .resume-entry-head span', skillDescription: '.resume-entry-skill p',
    };
    const rect = (el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return { x, y, width, height };
    };
    const luminance = (color) => {
      const rgb = color.match(/\d+/g).slice(0, 3).map((part) => +part / 255);
      return rgb.map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
        .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    };
    const typography = Object.fromEntries(Object.entries(selectors).flatMap(([role, selector]) => {
      const el = root.querySelector(selector);
      if (!el) return [];
      const css = getComputedStyle(el);
      let surface = el;
      while (getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)' && surface !== root) {
        surface = surface.parentElement;
      }
      const background = getComputedStyle(surface).backgroundColor;
      const levels = [luminance(css.color), luminance(background)].sort((a, b) => b - a);
      return [[role, { size: css.fontSize, weight: css.fontWeight, lineHeight: css.lineHeight,
        color: css.color, background, contrast: +((levels[0] + .05) / (levels[1] + .05)).toFixed(4) }]];
    }));
    const skillList = root.querySelector('[data-resume-section="skills"] .resume-entry-list');
    const side = root.querySelector('.resume-sidebar');
    const bounded = (container) => {
      const bounds = rect(container);
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let excess = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        range.selectNodeContents(node);
        for (const { left, right } of range.getClientRects()) {
          excess = Math.max(excess, bounds.x - left, right - bounds.x - bounds.width);
        }
      }
      return excess;
    };
    const metrics = (selector) => {
      const css = getComputedStyle(root.querySelector(selector));
      return { gap: css.gap, marginTop: css.marginTop, marginBottom: css.marginBottom, padding: css.padding };
    };
    return {
      typography,
      branding: { title: document.title, lang: document.documentElement.lang,
        toolbar: document.querySelector('header.no-print h1')?.textContent,
        attribution: document.body.innerText.includes('Made by LiU') },
      page: { ...rect(root), scrollWidth: root.scrollWidth, padding: getComputedStyle(root).padding,
        sidebar: side && { ...rect(side), padding: getComputedStyle(side).padding },
        content: root.querySelector('.resume-content') && metrics('.resume-content'),
        paperOverflow: bounded(root), sideOverflow: side && bounded(side) },
      decoration: { line: getComputedStyle(root.querySelector('h2')).borderBottomColor,
        accent: getComputedStyle(root.querySelector('.resume-bullets li > span')).color },
      spacing: { modules: metrics('.resume-sections'), title: metrics('h2'),
        experiences: metrics('[data-resume-section="work"] .resume-entry-list'),
        awards: metrics('[data-resume-section="awards"] .resume-entry-list'),
        bullets: metrics('.resume-bullets'), skills: metrics('[data-resume-section="skills"] .resume-entry-list') },
      skills: { width: rect(skillList).width, display: getComputedStyle(skillList).display,
        tracks: getComputedStyle(skillList).gridTemplateColumns, overflow: bounded(skillList),
        cardOverflow: Math.max(...Array.from(skillList.children, bounded)),
        entries: Array.from(skillList.children, rect) },
    };
  });
}

function checkTracks({ skills }, columns) {
  const { entries: [first, second, third], tracks, display, overflow } = skills;
  assert.equal(display, 'grid');
  assert.equal(tracks.split(' ').length, columns);
  assert.ok(Math.abs(first.width - second.width) < .1 && Math.abs(first.width - third.width) < .1);
  assert.ok(overflow <= 1 && skills.cardOverflow <= 1, JSON.stringify(skills));
  if (columns === 2) {
    assert.equal(first.y, second.y);
    assert.equal(first.x, third.x);
    assert.ok(third.y > second.y + second.height);
  } else {
    assert.equal(first.x, second.x);
    assert.ok(second.y > first.y && third.y > second.y);
  }
}

async function download(page, kind, buttonName = 'Export') {
  await button(page, buttonName).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: kind }).click();
  const file = await pending;
  await file.saveAs(join(output, file.suggestedFilename()));
  return file.suggestedFilename();
}

async function print(page, name, expected, lang = 'en') {
  const stored = () => page.evaluate((key) => localStorage.getItem(key), draft.key);
  const initial = await stored();
  await button(page, lang === 'en' ? 'Export' : '导出').click();
  await page.getByRole('button', { name: /^(Browser printing|兼容打印|Export as PDF|导出为 PDF)/ }).click();
  assert.equal(await page.evaluate(() => window.cvflowPrintCalls), 1);
  await page.pdf({ path: join(output, name + '.pdf'), preferCSSPageSize: true, printBackground: true });
  assert.equal(await stored(), initial);
  await page.emulateMedia({ media: 'print' });
  const metrics = await measure(page);
  const printStyles = { sideOverflow: metrics.page.sideOverflow, skills: metrics.skills };
  await page.emulateMedia({ media: null });
  pdfCases[name] = { expected, printStyles };
  return { draftUnchanged: true, printStyles };
}

function descriptivePressure() {
  const data = fixtures.tr.en.fixture();
  data.personal.photo = photo;
  data.skills = Array.from({ length: 40 }, (_, i) => {
    const id = String(i + 1).padStart(3, '0');
    return { id, name: `CompactSkill${id}`, desc: `Complete short skill description ShortTail${id}` };
  });
  const lines = Array.from({ length: 110 }, (_, i) =>
    `SkillLine${String(i + 1).padStart(3, '0')} 独立合成测试内容 with selectable text and explicit line breaks.`);
  data.skills.push(
    { id: 'long', name: 'LongSkillStart', desc: lines.join('\n') + '\nLongSkillTail' },
    { id: 'after', name: 'CompactAfterStart', desc: 'CompactAfterTail' },
    { id: 'continuous', name: 'ContinuousSkillName'.repeat(6), desc: 'ContinuousText'.repeat(70) + 'ContinuousSkillTail' },
  );
  return data;
}

const photo = 'data:image/png;base64,' + (await readFile(new URL('../cvflow-r0/fixtures/synthetic-photo.png', import.meta.url))).toString('base64');
try {
  for (const themeId of themes) {
    for (const layout of ['stacked', 'split']) {
      const name = `${themeId}-${layout}`;
      await scenario(name, () => usingPage(draft.stored(decorativeSample(), { themeId, layout, showBirthDate: true }),
        async (page) => {
          const metrics = await measure(page);
          await screenshot(paper(page), name + '.png');
          if (!baseline) {
            assert.equal(metrics.branding.toolbar, 'CVFlow');
            assert.equal(metrics.branding.title, 'CVFlow');
            checkTracks(metrics, 2);
            for (const [role, { contrast }] of Object.entries(metrics.typography)) {
              assert.ok(contrast >= 4.5, `${role} ${contrast}:1`);
            }
            assert.ok(metrics.page.paperOverflow <= 1 && (metrics.page.sideOverflow ?? 0) <= 1);
          }
          return metrics;
        }));
    }
  }

  for (const lang of ['zh', 'en']) {
    for (const layout of ['stacked', 'split']) {
      const name = `ordinary-${lang}-${layout}`;
      await scenario(name, () => usingPage(printSamples[name].draft, async (page) => {
        await screenshot(paper(page), name + '.png');
        return { lang, layout };
      }));
    }
  }

  for (const width of [172, 399, 400, 420]) {
    await scenario(`container-${width}`, () => usingPage(draft.stored(decorativeSample()), async (page) => {
      // Resize the same rendered module independently of paper and viewport.
      await skillSection(page).evaluate((section, width) => { section.style.width = width + 'px'; }, width);
      const metrics = await measure(page);
      if (width === 172) await screenshot(skillSection(page), 'narrow-skills.png');
      if (!baseline) checkTracks(metrics, width < 400 ? 1 : 2);
      return metrics.skills;
    }));
  }

  for (const fontScale of [.8, 1, 1.3]) {
    await scenario(`scale-${fontScale}`, () => usingPage(draft.stored(decorativeSample('en'), {
      lang: 'en', layout: 'split', fontScale, showBirthDate: true,
    }), async (page) => {
      const metrics = await measure(page);
      if (!baseline) {
        for (const [role, px] of Object.entries({ name: 26, intention: 14, title: 15, entryName: 13,
          secondary: 12, body: 12, date: 11, contact: 11, skillName: 13, skillDescription: 11 })) {
          assert.ok(Math.abs(parseFloat(metrics.typography[role].size) - px * fontScale) < .02, role);
        }
        checkTracks(metrics, 2);
        assert.ok(metrics.page.paperOverflow <= 1 && metrics.page.sideOverflow <= 1);
        assert.equal(await skillSection(page).getByText(/WrapTail$/).count(), 1);
        assert.equal(await skillSection(page).getByText('LayoutAndAccessibilityEngineering'.repeat(2)).count(), 1);
        assert.equal(await paper(page).locator('img').count(), 1);
        assert.equal(await paper(page).getByText('Birth month: Feb 1999').count(), 1);
      }
      if (fontScale === 1.3) {
        await skillSection(page).scrollIntoViewIfNeeded();
        await page.screenshot({ path: join(output, 'mobile-130.png') });
      }
      return metrics;
    }, fontScale === 1.3 ? { width: 390, height: 844 } : undefined));
  }
  if (!baseline) {
    await scenario('brand-fresh', () => usingPage(undefined, async (page) => {
      const initialHtml = await (await page.request.get(origin)).text();
      assert.match(initialHtml, /<title>CVFlow<\/title>/);
      assert.match(initialHtml, /<meta name="description" content="CVFlow[^"]+"/);
      assert.doesNotMatch(initialHtml, /<meta name="generator"/);
      const verify = async (lang) => {
        await page.waitForFunction((lang) => document.documentElement.lang === lang, lang);
        assert.equal(await page.title(), 'CVFlow');
        assert.equal(await page.locator('header.no-print h1').textContent(), 'CVFlow');
        await page.locator('header.no-print').screenshot({ path: join(output, `brand-${lang}.png`) });
      };
      await verify('zh-CN');
      await button(page, 'EN').click();
      await verify('en');
      await button(page, 'Save Draft').click();
      await page.reload();
      await page.locator('[data-draft-status="saved"]').waitFor();
      await verify('en');
      await button(page, '中').click();
      await verify('zh-CN');
      return { initialHtml: true, languages: ['zh-CN', 'en'], restored: true };
    }));

    for (const [lang, originalName, exportName] of [
      ['zh', '  张三  ', 'CVFlow-张三.pptx'],
      ['en', ' Jane Smith ', 'CVFlow-Jane Smith.pptx'],
    ]) {
      const data = decorativeSample(lang);
      data.personal = { ...data.personal, email: 'mailto:' + expectedEmail, fullName: originalName };
      const zh = lang === 'zh';
      const layout = zh ? 'split' : 'stacked';
      await scenario(`export-${lang}`, () => usingPage(draft.stored(data, { lang, layout }), async (page) => {
        const input = page.getByLabel(zh ? '邮箱' : 'Email', { exact: true });
        const name = page.getByLabel(zh ? '姓名' : 'Full Name', { exact: true });
        const contact = paper(page).locator('.lucide-mail + span');
        assert.equal(await input.inputValue(), data.personal.email);
        assert.equal(await contact.textContent(), expectedEmail);
        assert.equal(await paper(page).locator('a[href^="mailto:"]').count(), 0);
        const pdf = await print(page, `email-${lang}`, { markers: [expectedEmail, 'WrapTail', originalName.trim()],
          absent: ['mailto:', 'CVFlow'], split: zh, photos: 1 }, lang);
        const pptx = await download(page, /^(PPTX presentation|PPTX 演示文稿)/, zh ? '导出' : 'Export');
        assert.equal(pptx, exportName);
        const pending = page.waitForEvent('download');
        await button(page, zh ? '导出 JSON' : 'Export JSON').click();
        const json = await pending;
        const jsonName = json.suggestedFilename();
        assert.match(jsonName, /^CVFlow-resume-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/);
        await json.saveAs(join(output, jsonName));
        const backup = JSON.parse(await readFile(join(output, jsonName), 'utf8'));
        const stored = JSON.parse(await page.evaluate((key) => localStorage.getItem(key), draft.key));
        assert.equal(backup.state.data.personal.email, data.personal.email);
        assert.equal(stored.state.data.personal.email, data.personal.email);
        assert.equal(backup.state.data.personal.fullName, originalName);
        assert.equal(stored.state.data.personal.fullName, originalName);
        if (!zh) {
          const inputs = [
            [expectedEmail, expectedEmail],
            ['MAILTO:synthetic+tag@example.test', 'synthetic+tag@example.test'],
            ['mailto:a@example.test,b@example.test', 'mailto:a@example.test,b@example.test'],
            ['mailto:a@example.test?subject=Keep', 'mailto:a@example.test?subject=Keep'],
            ['mailto:a%40example.test', 'mailto:a%40example.test'],
            ['mailto:missing-domain', 'mailto:missing-domain'],
          ];
          for (const [raw, shown] of inputs) {
            await input.fill(raw);
            assert.equal(await contact.textContent(), shown);
          }
          await name.fill('  ');
          assert.equal(await download(page, /^PPTX presentation/), 'CVFlow-Resume.pptx');
          await name.fill('  Fresh / 名称?  ');
          assert.equal(await download(page, /^PPTX presentation/), 'CVFlow-Fresh  名称.pptx');

          await button(page, 'Save Draft').click();
          await page.reload();
          await page.locator('[data-draft-status="saved"]').waitFor();
          assert.equal(await input.inputValue(), 'mailto:missing-domain');

          page.once('dialog', (dialog) => dialog.accept());
          await page.locator('input[accept=".json,application/json"]').setInputFiles(join(output, jsonName));
          await page.getByText('Backup imported and saved locally.').waitFor();
          assert.equal(await input.inputValue(), data.personal.email);
          assert.equal(await contact.textContent(), expectedEmail);
          const imported = JSON.parse(await page.evaluate((key) => localStorage.getItem(key), draft.key));
          assert.deepEqual(imported.state, backup.state);
        }
        return { pdf, pptx, json: jsonName, storedEmail: data.personal.email, shownEmail: expectedEmail };
      }));
    }

    for (const layout of ['split', 'stacked']) {
      const data = descriptivePressure();
      await scenario(`skills-pressure-${layout}`, () => usingPage(draft.stored(data, { lang: 'en', layout, fontScale: 1.3 }),
        (page) => print(page, `skills-pressure-${layout}`, {
          markers: [
            ...data.skills.slice(0, 40).flatMap(({ name, desc }) => [name, desc]),
            'LongSkillStart', ...Array.from({ length: 110 }, (_, i) =>
              `SkillLine${String(i + 1).padStart(3, '0')}`), 'LongSkillTail',
            'CompactAfterStart', 'CompactAfterTail', 'ContinuousSkillTail', 'Synthetic Evaluation',
          ],
          keepWith: [
            ...data.skills.slice(0, 40).map(({ name, desc }) => [name, desc]),
            ['LongSkillStart', 'SkillLine001'], ['CompactAfterStart', 'CompactAfterTail'],
          ],
          crossPage: [['LongSkillStart', 'LongSkillTail']], multi: true, split: layout === 'split',
        })));
    }
  }

} finally {
  await writeFile(join(output, 'visual-results.json'), JSON.stringify(results, null, 2));
  await writeFile(join(output, 'browser-results.json'), JSON.stringify(pdfCases, null, 2));
  await browser.close();
}
