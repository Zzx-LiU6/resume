import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import runtime from '../cvflow-r0/runtime.cjs'
import fixtures from '../cvflow-r0/fixtures/resumes.cjs'
import { samples } from '../cvflow-r3b-plus-d/fixtures.mjs'

const before = runtime.localOrigin(process.env.CV_R4A_BASELINE || 'http://127.0.0.1:3160')
const after = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3161')
const mockPath = '/api/rewrite'
const preferenceKey = 'cvflow.workbench.editor-ratio.v1'
const output = runtime.output
const browser = await runtime.launch()
const results = {}
const cases = new Set((process.env.CV_R4A_CASES || '').split(',').filter(Boolean))
const evidence = (file) => join(output, file)
await mkdir(join(output, 'screenshots'), { recursive: true })
await mkdir(join(output, 'exports'), { recursive: true })

const btn = (page, name) => page.getByRole('button', { name, exact: true })
const tab = (page, name) => page.getByRole('tab', { name, exact: true })
const nameField = (page) => page.getByLabel(/^(姓名|Full Name)$/)
const screen = (page, name) => page.screenshot({ path: evidence('screenshots/' + name + '.png'), animations: 'disabled' })
const status = (page, kind) => page.locator(`[data-draft-status="${kind}"]`).waitFor({ state: 'attached' })
const keyValue = (page, key = draft.key) => page.evaluate((item) => localStorage.getItem(item), key)
const accept = (page, confirmed = true) => page.once('dialog', (dialog) => confirmed ? dialog.accept() : dialog.dismiss())
const selectPreview = (page) => tab(page, /^(Preview résumé|预览简历)$/).click()
const selectEditor = (page) => tab(page, /^(Edit résumé|编辑简历)$/).click()
const more = (page) => btn(page, /^(更多草稿操作|More draft actions)$/)
const menuItem = (page, name) => page.getByRole('menuitem', { name, exact: true })
const openDraftAction = async (page, name) => { await more(page).click(); return menuItem(page, name) }

async function run(id, test) {
  if (cases.size && !cases.has(id)) return
  try {
    results[id] = { status: 'PASS', ...await test() }
    console.log(id, 'PASS')
  } catch (error) {
    results[id] = { status: 'FAIL', error: error.stack }
    console.error(id, error)
    process.exitCode = 1
  } finally {
    await writeFile(evidence('browser-results.json'), JSON.stringify(results, null, 2))
  }
}

async function scene({ origin = after, width = 390, height = 820, touch = true, saved, init, mock }, action) {
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: touch, hasTouch: touch, colorScheme: 'light',
    acceptDownloads: true, serviceWorkers: 'block',
  })
  const errors = []
  const requests = []
  try {
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) {
        requests.push({ blocked: url.origin, method: route.request().method() })
        return route.abort()
      }
      if (url.pathname === mockPath) {
        const payload = route.request().postDataJSON()
        requests.push({ mock: true, mode: payload?.mode, sections: payload?.targets?.map(({ section }) => section) })
        return mock ? mock(route, payload) : route.abort()
      }
      return route.request().method() === 'GET' ? route.continue() : route.abort()
    })
    await context.addInitScript(({ key, saved }) => {
      if (saved && !sessionStorage.getItem('r4a-seeded')) {
        if (!localStorage.getItem(key)) localStorage.setItem(key, typeof saved === 'string' ? saved : JSON.stringify(saved))
        sessionStorage.setItem('r4a-seeded', 'true')
      }
    }, { key: draft.key, saved })
    if (init) await context.addInitScript(init)
    const page = await context.newPage()
    page.setDefaultTimeout(7500)
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(origin)
    await page.locator('.resume-workspace:not([inert])').waitFor()
    await page.evaluate(() => document.fonts.ready)
    const report = await action(page, context, requests)
    assert.deepEqual(errors, [])
    assert.deepEqual(requests.filter(({ blocked }) => blocked), [])
    return report
  } finally {
    await context.close()
  }
}

function geometry(page) {
  return page.evaluate(() => {
    const box = (selector) => {
      const node = document.querySelector(selector)
      if (!node) return null
      const { x, y, width, height, right, bottom } = node.getBoundingClientRect()
      return { x, y: y + window.scrollY, width, height, right, bottom: bottom + window.scrollY,
        clientWidth: node.clientWidth, scrollWidth: node.scrollWidth, cssWidth: parseFloat(getComputedStyle(node).width) }
    }
    const headings = [...document.querySelectorAll('header h1, main h2, main [role=tab], main .workbench-zoom')]
      .filter((node) => {
        const rect = node.getBoundingClientRect()
        return rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight
      }).map((node) => node.textContent.trim())
    const root = document.documentElement
    const paper = box('#resume-preview')
    const viewport = box('.workbench-preview-viewport') ?? box('.print-region')
    return {
      clientWidth: root.clientWidth, scrollWidth: root.scrollWidth,
      workspace: box('.resume-workspace'), toolbar: box('.resume-workspace > header'), jd: box('.jd-input-container'),
      draft: box('.workbench-draft, section:has(> [data-draft-status])'),
      firstField: box('main input:not([type=file]):not([type=checkbox])'), editor: box('.workbench-editor'),
      viewport, paper, stage: box('.workbench-preview-stage'),
      fitPercent: paper?.width ? paper.width / paper.cssWidth * 100 : null,
      visiblePaperWidth: Math.min(viewport?.width || 0, paper?.width || 0), firstScreen: headings,
    }
  })
}

async function waitFit(page) {
  await page.waitForFunction(() => {
    const frame = document.querySelector('.workbench-preview-viewport').getBoundingClientRect()
    const paper = document.querySelector('#resume-preview').getBoundingClientRect()
    return frame.width > 0 && Math.abs(paper.width - Math.min(frame.width, 793.7)) < 0.6
  })
}

async function assertTextFits(control) {
  assert.ok(await control.evaluate((element) => {
    const bounds = element.getBoundingClientRect()
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) {
        if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1) return false
      }
    }
    return bounds.left >= 0 && bounds.right <= innerWidth + 1
  }))
}

for (const width of [320, 360, 390, 430]) {
  const lang = [320, 390].includes(width) ? 'en' : 'zh'
  const saved = samples[`${lang}-stacked`].saved
  await run('viewport-' + width, async () => {
    const baseline = await scene({ origin: before, width, saved }, async (page) => {
      await status(page, 'saved')
      await screen(page, width + '-before')
      const measurement = await geometry(page)
      await page.locator('.print-region').scrollIntoViewIfNeeded()
      await screen(page, width + '-before-preview')
      return measurement
    })
    return scene({ width, saved }, async (page) => {
      assert.equal(await tab(page, /Edit résumé|编辑简历/).getAttribute('aria-selected'), 'true')
      await status(page, 'saved')
      await nameField(page).waitFor()
      await screen(page, width + '-after-edit')
      const edit = await geometry(page)
      assert.equal(edit.clientWidth, edit.scrollWidth)
      assert.ok(edit.toolbar.height < baseline.toolbar.height * 0.65)
      assert.ok(edit.firstField.bottom < 820)
      for (const selector of ['.workbench-appearance-trigger', '.workbench-ai-primary', '.workbench-export-primary', '.draft-action']) {
        for (const control of await page.locator(selector).all()) await assertTextFits(control)
      }
      await btn(page, /^(Export|导出)$/).focus()
      await page.keyboard.press('Enter')
      await assertTextFits(page.locator('#export-options'))
      for (const title of [/PDF document|PDF 文档/, /PPTX presentation|PPTX 演示文稿/, /Browser printing|兼容打印/]) {
        await assertTextFits(btn(page, title))
      }
      await page.keyboard.press('Escape')
      assert.equal(await page.locator('#export-options').count(), 0)
      await selectPreview(page)
      await waitFit(page)
      const preview = await geometry(page)
      await screen(page, width + '-after-preview')
      assert.equal(preview.clientWidth, preview.scrollWidth)
      assert.equal(preview.viewport.clientWidth, preview.viewport.scrollWidth)
      assert.ok(Math.abs(preview.paper.cssWidth - baseline.paper.cssWidth) < 0.1)
      assert.equal(await nameField(page).isVisible(), false)
      assert.equal(await page.locator('.workbench-editor input').first().count(), 1)
      return { lang, baseline, edit, preview }
    })
  })
}

await run('appearance-and-tabs', () => {
  const saved = structuredClone(samples['en-stacked'].saved)
  saved.state.data.personal.photo = samples.rules.saved.state.data.personal.photo
  saved.state.showPhoto = true
  return scene({ width: 320, saved }, async (page) => {
    const trigger = btn(page, 'Appearance')
    const openingHeight = await page.locator('.resume-workspace').evaluate((workspace) => workspace.scrollHeight)
    await page.evaluate(() => { window.r4aPhoto = document.querySelector('#resume-preview img') })
    const order = await page.locator('li[data-section-id]').allTextContents()
    assert.equal(order.length, 9)
    await nameField(page).fill('Mobile state marker')
    const intro = btn(page, 'Self Introduction')
    await intro.click()
    const input = page.getByLabel('Introduction text', { exact: true })
    await input.fill('Mobile BOLD content')
    await input.focus()
    await input.evaluate((field) => field.setSelectionRange(7, 11))
    await input.press('Shift')
    await page.getByRole('button', { name: 'Bold selected text: Introduction text', exact: true }).tap()
    await selectPreview(page)
    await waitFit(page)
    assert.equal(await page.locator('#resume-preview strong').filter({ hasText: 'BOLD' }).count(), 1)
    assert.equal(await page.evaluate(async () => {
      const photo = document.querySelector('#resume-preview img')
      await photo.decode()
      return photo === window.r4aPhoto
    }), true)
    await selectEditor(page)
    assert.equal(await intro.getAttribute('aria-expanded'), 'true')
    assert.equal(await input.inputValue(), 'Mobile BOLD content')
    assert.deepEqual(await page.locator('li[data-section-id]').allTextContents(), order)
    await page.evaluate(() => window.scrollTo(0, 0))

    const height = await page.locator('.resume-workspace').evaluate((workspace) => workspace.scrollHeight)
    assert.ok(height >= openingHeight)
    await trigger.tap()
    const dialog = page.getByRole('dialog')
    await page.getByRole('dialog', { name: 'Appearance settings' }).waitFor()
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Close appearance settings')
    assert.equal(await page.locator('.resume-workspace').evaluate((workspace) => workspace.scrollHeight), height)
    for (let index = 0; index < 19; index++) {
      await page.keyboard.press('Tab')
      assert.ok(await dialog.evaluate((node) => node.contains(document.activeElement)))
    }
    await btn(dialog, 'Two columns').tap()
    const slider = dialog.getByRole('slider')
    assert.deepEqual(await slider.evaluate(({ min, max, step }) => [min, max, step]), ['0.8', '1.3', '0.05'])
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await slider.inputValue(), '1.05')
    assert.equal(await dialog.getByRole('group', { name: 'Color theme' }).getByRole('button').count(), 8)
    await btn(dialog, 'Theme Sky Blue').tap()
    assert.equal(await page.locator('#resume-preview').getAttribute('data-resume-layout'), 'split')
    assert.equal(await page.locator('#resume-preview').getAttribute('data-resume-theme'), 'sky')
    assert.equal(await page.locator('#resume-preview').evaluate((node) => node.style.fontSize), '16.8px')
    await screen(page, 'appearance-en-320')
    await btn(dialog, '中文').tap()
    assert.equal(await dialog.getAttribute('aria-labelledby') !== null, true)
    assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN')
    await screen(page, 'appearance-zh-320')
    await btn(dialog, '完成').tap()
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '外观')
    await btn(page, '外观').tap()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await btn(page, '外观').tap()
    assert.equal(await dialog.evaluate((node) => getComputedStyle(node).transitionDuration), '0s')
    const beforeWheel = await page.evaluate(() => window.scrollY)
    await page.mouse.move(8, 8)
    await page.mouse.wheel(0, 420)
    await page.evaluate(() => new Promise(requestAnimationFrame))
    assert.equal(await page.evaluate(() => window.scrollY), beforeWheel)
    await page.touchscreen.tap(8, 8)
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '外观')
    assert.equal(await nameField(page).inputValue(), 'Mobile state marker')
    const editorTab = tab(page, '编辑简历')
    await editorTab.focus()
    await page.keyboard.press('End')
    assert.equal(await tab(page, '预览简历').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('Home')
    assert.equal(await editorTab.getAttribute('aria-selected'), 'true')
    await status(page, 'saved')
    await page.reload()
    await status(page, 'saved')
    assert.equal(await editorTab.getAttribute('aria-selected'), 'true')
    const stored = JSON.parse(await keyValue(page)).state
    assert.deepEqual([stored.layout, stored.themeId, stored.fontScale, stored.lang], ['split', 'sky', 1.05, 'zh'])
  })
})

await run('tablet-and-landscape', async () => {
  const measurements = []
  for (const [width, height] of [[768, 1024], [844, 390], [667, 280]]) {
    measurements.push(await scene({ width, height, saved: samples['zh-stacked'].saved }, async (page, context) => {
      assert.equal(await page.getByRole('separator').count(), 0)
      assert.equal(await page.locator('html').evaluate((root) => root.clientWidth === root.scrollWidth), true)
      const trigger = btn(page, '外观')
      await trigger.tap()
      const sheet = page.getByRole('dialog')
      await sheet.waitFor()
      assert.equal(await sheet.evaluate((node) => node.getBoundingClientRect().height <= visualViewport.height + 1), true)
      if (height === 280) {
        const body = sheet.locator('.appearance-sheet-body')
        assert.equal(await body.evaluate((node) => node.scrollHeight > node.clientHeight), true)
        await body.evaluate((node) => { node.scrollTop = node.scrollHeight })
        assert.ok(await body.evaluate((node) => node.scrollTop) > 0)
        await screen(page, 'appearance-landscape-scroll')
      }
      await btn(sheet, '关闭外观设置').tap()
      await sheet.waitFor({ state: 'hidden' })
      await selectPreview(page)
      await waitFit(page)
      return { width, height, preview: await geometry(page), emulatedTouch: Boolean(context) }
    }))
  }
  return { measurements }
})

for (const width of [320, 390]) {
  await run('zoom-anchor-' + width, () => scene({ width, saved: samples['bold-cross-page'].saved }, async (page) => {
    await selectPreview(page)
    await waitFit(page)
    const toolbar = page.getByRole('group', { name: /^(预览缩放|Preview zoom)$/ })
    const zoomIn = btn(toolbar, /^(放大预览|Zoom in)$/)
    const zoomOut = btn(toolbar, /^(缩小预览|Zoom out)$/)
    const reset = btn(toolbar, /^(适应宽度|Fit width)$/)
    const paperWidth = () => page.locator('#resume-preview').evaluate((node) => node.getBoundingClientRect().width)
    const fitWidth = await paperWidth()
    await toolbar.scrollIntoViewIfNeeded()
    const anchor = async () => (await toolbar.boundingBox()).y

    async function repeatAtSamePoint(button, steps) {
      const { x, y, width, height } = await button.boundingBox()
      const initialTop = await anchor()
      const deviations = []
      for (const step of steps) {
        await page.touchscreen.tap(x + width / 2, y + height / 2)
        assert.ok(Math.abs(await paperWidth() - fitWidth * step) < 1)
        const drift = Math.abs(await anchor() - initialTop)
        deviations.push(drift)
        assert.ok(drift <= 1, `Toolbar drifted ${drift}px at scale ${step}`)
      }
      return deviations
    }

    const zoomInDrift = await repeatAtSamePoint(zoomIn, [1.25, 1.5, 2, 2.5, 3])
    await screen(page, width + '-anchor-zoomed')
    const zoomOutDrift = await repeatAtSamePoint(zoomOut, [2.5, 2, 1.5, 1.25])
    const resetDrift = await repeatAtSamePoint(reset, [1])
    await screen(page, width + '-anchor-fit')

    await page.evaluate(() => window.scrollTo({ top: 500, behavior: 'instant' }))
    const scrolled = await page.evaluate(() => window.scrollY)
    assert.equal(scrolled, 500)
    await page.setViewportSize({ width, height: 760 })
    await page.evaluate(() => new Promise(requestAnimationFrame))
    assert.equal(await page.evaluate(() => window.scrollY), scrolled)
    return { zoomInDrift, zoomOutDrift, resetDrift }
  }))
}

await run('long-preview-scroll-and-zoom', () => scene({ width: 390, saved: samples['bold-cross-page'].saved }, async (page) => {
  await selectPreview(page)
  await waitFit(page)
  const fit = await geometry(page)
  assert.ok(fit.paper.height > 1100)
  assert.ok(Math.abs(fit.stage.height - fit.paper.height) < 1)
  assert.equal(fit.viewport.clientWidth, fit.viewport.scrollWidth)
  const zoomIn = btn(page, /^(放大预览|Zoom in)$/)
  const zoomOut = btn(page, /^(缩小预览|Zoom out)$/)
  await zoomIn.tap()
  await zoomIn.tap()
  const enlarged = await geometry(page)
  assert.equal(enlarged.clientWidth, enlarged.scrollWidth)
  assert.ok(enlarged.viewport.scrollWidth > enlarged.viewport.clientWidth)
  assert.ok(Math.abs(enlarged.stage.height - enlarged.paper.height) < 1)
  assert.ok(enlarged.paper.cssWidth === fit.paper.cssWidth)
  const viewport = page.locator('.workbench-preview-viewport')
  const session = await page.context().newCDPSession(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  const bounds = await viewport.boundingBox()
  const x = Math.round(bounds.x + bounds.width * 0.7)
  const y = Math.round(bounds.y + 100)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  for (const distance of [25, 50, 80, 110, 140]) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - distance, y }] })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForFunction(() => document.querySelector('.workbench-preview-viewport').scrollLeft > 0)
  await screen(page, '390-zoomed')
  await zoomOut.tap()
  assert.ok((await geometry(page)).paper.width < enlarged.paper.width)
  await btn(page, /^(适应宽度|Fit width)$/).tap()
  await waitFit(page)
  assert.equal(await viewport.evaluate((node) => node.scrollLeft), 0)
  await page.evaluate(() => window.scrollTo(0, 900))
  const rememberedScroll = await page.evaluate(() => window.scrollY)
  await selectEditor(page)
  await selectPreview(page)
  assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - rememberedScroll) < 2)
  await selectEditor(page)
  const moduleHeading = btn(page, /^(项目经历|Projects|Project Experience)$/)
  await moduleHeading.click()
  const project = page.getByLabel(/^(项目简介|Project Intro)$/)
  const extra = Array.from({ length: 90 }, (_, index) => 'Content growth ' + index).join('\n')
  await project.fill((await project.inputValue()) + '\n' + extra)
  const editorScroll = await page.evaluate(() => window.scrollY)
  assert.ok(editorScroll > 500)
  await selectPreview(page)
  await page.waitForFunction((height) => {
    const paper = document.querySelector('#resume-preview').getBoundingClientRect()
    const stage = document.querySelector('.workbench-preview-stage').getBoundingClientRect()
    return paper.height > height && Math.abs(stage.height - paper.height) < 1
  }, fit.paper.height)
  const updated = await geometry(page)
  assert.ok(Math.abs(updated.stage.height - updated.paper.height) < 1)
  const cdp = await page.context().newCDPSession(page)
  await selectEditor(page)
  assert.ok(Math.abs(await page.evaluate(() => window.scrollY) - editorScroll) < 2)
  const field = nameField(page)
  await field.tap()
  assert.equal(await field.evaluate((node) => document.activeElement === node), true)
  await page.keyboard.insertText('R4A focus simulation')
  await cdp.send('Emulation.setVisibleSize', { width: 390, height: 420 })
  await page.setViewportSize({ width: 390, height: 420 })
  await field.scrollIntoViewIfNeeded()
  assert.ok(await field.evaluate((node) => node.getBoundingClientRect().bottom <= innerHeight))
  assert.equal((await geometry(page)).scrollWidth, 390)
  await screen(page, '390-focused-reduced-viewport')
  return { fit, enlarged, updated }
}))

await run('desktop-separator', () => scene({ width: 1440, height: 900, touch: false, saved: samples['rules'].saved }, async (page) => {
  const divider = page.getByRole('separator', { name: 'Resize editor pane' })
  const width = async () => (await page.locator('.workbench-editor-shell').boundingBox()).width
  const drag = async (delta, end = true) => {
    const { x, y, width: targetWidth, height: targetHeight } = await divider.boundingBox()
    await page.mouse.move(x + targetWidth / 2, y + Math.min(targetHeight / 2, 200))
    await page.mouse.down()
    await page.mouse.move(x + targetWidth / 2 + delta, y + Math.min(targetHeight / 2, 200), { steps: 8 })
    if (end) await page.mouse.up()
  }
  await waitFit(page)
  assert.ok(Math.abs(await width() - 440) < 1)
  await screen(page, 'desktop-default')
  await drag(230)
  assert.ok(Math.abs(await width() - 670) < 2)
  await waitFit(page)
  await screen(page, 'desktop-wide-editor')
  const persisted = await keyValue(page, preferenceKey)
  assert.ok(+persisted > 0.4)
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.workbench-editor-shell').offsetWidth > 660)
  await divider.focus()
  await page.keyboard.press('End')
  assert.ok(await divider.getAttribute('aria-valuenow') === await divider.getAttribute('aria-valuemax'))
  await page.keyboard.press('Home')
  assert.ok(await divider.getAttribute('aria-valuenow') === await divider.getAttribute('aria-valuemin'))
  assert.equal(await page.locator('.workbench-editor-shell').evaluate((node) => node.scrollWidth <= node.clientWidth), true)
  await waitFit(page)
  await screen(page, 'desktop-wide-preview')
  await page.keyboard.press('ArrowRight')
  const beforeCancel = await width()
  const beforeCancelRatio = await keyValue(page, preferenceKey)
  await drag(130, false)
  assert.ok(await width() > beforeCancel + 90)
  assert.equal(await page.locator('html').evaluate((node) => getComputedStyle(node).userSelect), 'none')
  await divider.dispatchEvent('pointercancel', { pointerId: 1 })
  await page.mouse.up()
  assert.ok(Math.abs(await width() - beforeCancel) < 1)
  assert.equal(await keyValue(page, preferenceKey), beforeCancelRatio)
  await drag(90, false)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  assert.ok(Math.abs(await width() - beforeCancel) < 1)
  await divider.dblclick()
  assert.ok(Math.abs(await width() - 440) < 1)
  assert.equal(await keyValue(page, preferenceKey), null)
  await divider.focus()
  await page.keyboard.press('End')
  const preference = await keyValue(page, preferenceKey)
  await page.setViewportSize({ width: 1024, height: 768 })
  await waitFit(page)
  const narrowDesktop = await geometry(page)
  assert.ok(narrowDesktop.viewport.width >= 360)
  assert.ok(await width() >= 336)
  assert.equal(narrowDesktop.clientWidth, narrowDesktop.scrollWidth)
  await nameField(page).fill('Resize continuity')
  await page.setViewportSize({ width: 430, height: 800 })
  await tab(page, 'Edit résumé').waitFor()
  await selectPreview(page)
  await waitFit(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  assert.equal(await nameField(page).inputValue(), 'Resize continuity')
  assert.equal(await keyValue(page, preferenceKey), preference)
  const backupStarted = page.waitForEvent('download')
  await btn(page, 'Export JSON backup').click()
  const backup = JSON.parse(await readFile(await (await backupStarted).path(), 'utf8'))
  assert.doesNotMatch(JSON.stringify(backup), /workbench|editor-ratio/)
  assert.equal(await page.locator('.workbench-editor-shell').evaluate((node) => node.scrollWidth <= node.clientWidth), true)
  await btn(page, 'New Blank Résumé').click()
  await btn(page.getByRole('dialog'), 'Create Blank').click()
  assert.equal(await keyValue(page, preferenceKey), preference)
  accept(page)
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'draft.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, exportedAt: new Date().toISOString(), state: samples['rules'].saved.state })),
  })
  await page.getByRole('status').filter({ hasText: /Backup imported/ }).waitFor()
  assert.equal(await keyValue(page, preferenceKey), preference)
  accept(page)
  await (await openDraftAction(page, 'Clear local draft')).click()
  await status(page, 'cleared')
  assert.equal(await keyValue(page, preferenceKey), preference)
  return { persisted, narrowDesktop }
}))

await run('preference-storage-denied', () => scene({
  width: 1280, height: 800, touch: false,
  init: () => {
    const key = 'cvflow.workbench.editor-ratio.v1'
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const delegate = Storage.prototype[method]
      Storage.prototype[method] = function (item, ...args) {
        if (item === key) throw new DOMException('Simulated storage denial', 'SecurityError')
        return delegate.call(this, item, ...args)
      }
    }
  },
}, async (page) => {
  const divider = page.getByRole('separator')
  await divider.focus()
  const initial = await divider.getAttribute('aria-valuenow')
  await page.keyboard.press('ArrowRight')
  assert.ok(Number(await divider.getAttribute('aria-valuenow')) > Number(initial))
  await divider.dblclick()
  assert.equal(await divider.getAttribute('aria-valuenow'), initial)
}))

await run('draft-and-privacy', () => scene({ width: 390, saved: samples['en-stacked'].saved }, async (page, context) => {
  const privacy = page.locator('#ai-privacy-note')
  assert.equal(await privacy.getAttribute('open'), null)
  await privacy.locator('summary').tap()
  assert.match(await privacy.innerText(), /files are exported locally.*SiliconFlow.*personal information/s)
  await privacy.locator('summary').tap()
  await btn(page, /Target job \(JD\).*Not set/).tap()
  await page.getByLabel('Job description (optional)').fill('Private synthetic JD')
  assert.equal(await privacy.getAttribute('open'), '')
  await btn(page, /Target job \(JD\).*Set/).tap()
  const privacyBackup = page.waitForEvent('download')
  await btn(page, 'Export JSON backup').click()
  assert.doesNotMatch(await readFile(await (await privacyBackup).path(), 'utf8'), /Private synthetic JD/)
  await screen(page, 'draft-saved')
  await nameField(page).fill('Autosaved mobile name')
  await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).state.data.personal.fullName === 'Autosaved mobile name', draft.key)
  await page.reload()
  await status(page, 'saved')
  assert.equal(await nameField(page).inputValue(), 'Autosaved mobile name')
  await more(page).focus()
  await page.keyboard.press('Enter')
  await menuItem(page, 'Save now').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await more(page).getAttribute('aria-expanded'), 'false')

  await nameField(page).fill('Manual mobile save')
  await (await openDraftAction(page, 'Save now')).click()
  assert.equal(JSON.parse(await keyValue(page)).state.data.personal.fullName, 'Manual mobile save')
  const download = page.waitForEvent('download')
  await btn(page, 'Export JSON backup').click()
  const backup = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  assert.deepEqual(Object.keys(backup).sort(), ['exportedAt', 'schemaVersion', 'state'])
  assert.deepEqual(backup.state, JSON.parse(await keyValue(page)).state)
  assert.doesNotMatch(JSON.stringify(backup), /workbench|Private synthetic JD|Made by/)

  const other = await context.newPage()
  await other.goto(after)
  await status(other, 'saved')
  await nameField(other).fill('Other tab draft')
  await other.waitForFunction((key) => JSON.parse(localStorage.getItem(key)).state.data.personal.fullName === 'Other tab draft', draft.key)
  await status(page, 'conflict')
  await screen(page, 'draft-conflict')
  assert.match(await page.locator('[data-draft-status=conflict]').innerText(), /Autosave is paused/)
  await nameField(page).fill('Unsaved local conflict edit')
  accept(page)
  await (await openDraftAction(page, 'Load local draft')).click()
  assert.equal(await nameField(page).inputValue(), 'Other tab draft')
  await other.close()

  const clear = await openDraftAction(page, 'Clear local draft')
  assert.ok(await clear.evaluate((node) => getComputedStyle(node).color !== getComputedStyle(node.parentElement).color))
  accept(page, false)
  await clear.click()
  assert.notEqual(await keyValue(page), null)
  accept(page)
  await (await openDraftAction(page, 'Clear local draft')).click()
  await status(page, 'cleared')
  assert.equal(await keyValue(page), null)
  assert.equal(await nameField(page).inputValue(), 'Other tab draft')

  await btn(page, 'New Blank Résumé').click()
  const dialog = page.getByRole('dialog')
  assert.equal(await dialog.getByRole('checkbox').isChecked(), true)
  await btn(dialog, 'Create Blank').click()
  assert.equal(await nameField(page).inputValue(), '')
  assert.equal(JSON.parse(await keyValue(page)).state.lang, 'en')
  await selectPreview(page)
  await page.getByText('Your résumé will appear here', { exact: true }).waitFor()
  await screen(page, 'preview-empty')
  accept(page)
  await page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)),
  })
  await page.getByRole('status').filter({ hasText: /Backup imported/ }).waitFor()
  assert.equal(await page.getByText('Your résumé will appear here', { exact: true }).count(), 0)
  assert.equal(await page.locator('#resume-preview h1').innerText(), 'Manual mobile save')
  assert.equal(await page.locator('.workbench-brand-credit').innerText(), 'Made by LiU')
  assert.equal(await page.locator('.workbench-credit').count(), 0)
}))

await run('draft-corruption-and-quota', async () => {
  await scene({ saved: '{synthetic invalid JSON' }, async (page) => {
    await status(page, 'invalid')
    await nameField(page).fill('Recovered draft')
    await screen(page, 'draft-invalid')
    assert.equal(await keyValue(page), '{synthetic invalid JSON')
    accept(page)
    await btn(page, '用当前编辑覆盖').click()
    await status(page, 'saved')
    assert.equal(JSON.parse(await keyValue(page)).state.data.personal.fullName, 'Recovered draft')
  })
  await scene({
    saved: samples['en-stacked'].saved,
    init: () => {
      const set = Storage.prototype.setItem
      window.r4aDenyDraft = false
      Storage.prototype.setItem = function (key, value) {
        if (window.r4aDenyDraft && key === 'cvflow.resume.draft.v1') throw new DOMException('Simulated quota', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    },
  }, async (page) => {
    await page.evaluate(() => { window.r4aDenyDraft = true })
    await nameField(page).fill('Quota recovery marker')
    await status(page, 'save-error')
    await screen(page, 'draft-save-error')
    assert.match(await page.locator('[data-draft-status=save-error]').innerText(), /Save failed/)
    await page.evaluate(() => { window.r4aDenyDraft = false })
    await btn(page, 'Retry saving').click()
    await status(page, 'saved')
    assert.equal(JSON.parse(await keyValue(page)).state.data.personal.fullName, 'Quota recovery marker')
  })
})

await run('mock-ai-lifecycle', async () => {
  let gate = Promise.withResolvers()
  let arrived = Promise.withResolvers()
  const requests = []
  return scene({
    saved: samples['zh-stacked'].saved,
    mock: async (route, payload) => {
      requests.push(payload)
      arrived.resolve(payload)
      await gate.promise
      const changes = payload.targets.map((target) => ({
        ...target, value: Array.isArray(target.value) ? target.value : target.value + ' Synthetic correction',
      }))
      await route.fulfill({ json: { version: 2, requestId: payload.requestId, changes } }).catch(() => {})
    },
  }, async (page) => {
    const section = page.getByRole('region', { name: 'AI 建议预览' })
    await btn(page, /目标岗位 JD.*未设置/).tap()
    await page.getByLabel('岗位描述（可选）').fill('合成研发岗位 JD')
    await btn(page, /目标岗位 JD.*已设置/).tap()
    await btn(page, 'AI 润色').tap()
    const global = await arrived.promise
    assert.equal(global.jd, '合成研发岗位 JD')
    assert.equal(global.mode, 'targeted')
    assert.ok(global.targets.length > 1)
    assert.doesNotMatch(JSON.stringify(global), /photo|fontScale|themeId|fullName/)
    await selectPreview(page)
    await btn(page, '外观').tap()
    await btn(page.getByRole('dialog'), '完成').tap()
    await btn(page, '取消润色').waitFor()
    gate.resolve()
    await section.waitFor()
    const prior = await page.locator('#resume-preview').textContent()
    await btn(section, /应用建议（\d+）/).tap()
    await page.locator('#resume-preview').getByText(/Synthetic correction/).first().waitFor()
    await btn(page, '撤销润色').tap()
    assert.equal(await page.locator('#resume-preview').textContent(), prior)

    gate = Promise.withResolvers()
    arrived = Promise.withResolvers()
    await selectEditor(page)
    await btn(page, '自我介绍').tap()
    await btn(page, 'AI 润色：自我介绍').tap()
    const sectionRequest = await arrived.promise
    assert.ok(sectionRequest.targets.every(({ section }) => section === 'intro'))
    assert.equal(sectionRequest.jd, '合成研发岗位 JD')
    await selectPreview(page)
    await btn(page, '取消润色').tap()
    gate.resolve()
    await btn(page, 'AI 润色').waitFor()
    assert.equal(await section.count(), 0)
    assert.equal(await page.locator('#resume-preview').textContent(), prior)
    assert.equal(requests.length, 2)
    return { mockCalls: requests.length }
  })
})

const exportLabel = {
  zh: { more: '导出', pdf: '导出 PDF', pptx: 'PPTX 演示文稿', print: '兼容打印' },
  en: { more: 'Export', pdf: 'Export PDF', pptx: 'PPTX presentation', print: 'Browser printing' },
}

async function downloadFile(page, lang, format, path) {
  const labels = exportLabel[lang]
  const waiting = page.waitForEvent('download', { timeout: 45000 })
  if (format === 'pptx') await btn(page, labels.more).click()
  await btn(page, labels[format]).click()
  const file = await waiting
  assert.ok(file.suggestedFilename().startsWith('CVFlow-'))
  assert.ok(file.suggestedFilename().endsWith('.' + format))
  await file.saveAs(path)
  await page.locator('.pdf-measurement').waitFor({ state: 'detached' })
  return file.suggestedFilename()
}

const enExport = structuredClone(samples['en-stacked'].saved)
enExport.state.themeId = 'mint'
enExport.state.data.intro = 'Native résumé body with bold records. English export marker.'
enExport.state.data.introBold = [{ start: 0, end: 6 }]
const zhExport = structuredClone(samples['zh-stacked'].saved)
zhExport.state.themeId = 'blue'
zhExport.state.layout = 'split'
zhExport.state.fontScale = 1.15
zhExport.state.sections.find(({ type }) => type === 'education').column = 'left'
zhExport.state.sections.find(({ type }) => type === 'intro').column = 'right'
zhExport.state.data.intro = Array.from({ length: 92 }, (_, index) => `中文正文测试第 ${index + 1} 行 ExportRow${index + 1}`).join('\n')
zhExport.state.data.introBold = [{ start: 0, end: 6 }]

for (const [lang, saved] of [['en', enExport], ['zh', zhExport]]) {
  await run('file-isolation-' + lang, async () => {
    const modeNames = {}
    for (const mode of ['baseline', 'fit', 'zoom']) {
      const origin = mode === 'baseline' ? before : after
      modeNames[mode] = await scene({ origin, width: 390, saved }, async (page) => {
        if (mode === 'fit') { await selectPreview(page); await waitFit(page) }
        if (mode === 'zoom') {
          await selectPreview(page)
          await waitFit(page)
          const zoom = btn(page, /^(Zoom in|放大预览)$/)
          await zoom.tap()
          await zoom.tap()
        }
        const fileBase = evidence(`exports/${lang}-${mode}`)
        const names = {}
        for (const format of ['pdf', 'pptx']) names[format] = await downloadFile(page, lang, format, fileBase + '.' + format)
        await page.evaluate(() => { window.printCalls = 0; window.print = () => { window.printCalls++ } })
        await btn(page, exportLabel[lang].more).click()
        await btn(page, exportLabel[lang].print).click()
        assert.equal(await page.evaluate(() => window.printCalls), 1)
        if (mode === 'fit') await selectEditor(page)
        await page.pdf({ path: fileBase + '-print.pdf', preferCSSPageSize: true, printBackground: true })
        return names
      })
    }
    assert.deepEqual(modeNames.fit, modeNames.baseline)
    assert.deepEqual(modeNames.zoom, modeNames.baseline)
    return modeNames
  })
}

await run('empty-and-hidden-file-isolation', async () => {
  const data = fixtures.fixture('en')
  for (const field of Object.keys(data.personal)) data.personal[field] = ''
  const saved = draft.stored(data, { lang: 'en', themeId: 'dark', sections: draft.state(data).sections.map((section) => ({ ...section, visible: false })) })
  for (const [mode, origin] of [['baseline', before], ['fit', after]]) {
    await scene({ origin, width: 320, saved }, async (page) => {
      if (mode === 'fit') {
        await selectPreview(page)
        await page.getByText('Your résumé will appear here', { exact: true }).waitFor()
        await screen(page, 'preview-hidden-content')
      }
      assert.equal((await page.locator('#resume-preview').textContent()).trim(), '')
      const base = evidence('exports/hidden-' + mode)
      await downloadFile(page, 'en', 'pdf', base + '.pdf')
      const downloads = []
      page.on('download', (file) => downloads.push(file.suggestedFilename()))
      await page.evaluate(() => {
        window.r4aMeasurementText = []
        new MutationObserver(() => {
          for (const host of document.querySelectorAll('.pdf-measurement')) window.r4aMeasurementText.push(host.textContent)
        }).observe(document.body, { childList: true, subtree: true })
      })
      await btn(page, 'Export').tap()
      await btn(page, 'PPTX presentation').tap()
      await page.getByRole('alert').filter({ hasText: 'This résumé could not be safely laid out as PPTX.' }).waitFor()
      assert.deepEqual(downloads, [])
      assert.deepEqual(await page.evaluate(() => window.r4aMeasurementText.map((text) => text.trim()).filter(Boolean)), [])
      await page.pdf({ path: base + '-print.pdf', preferCSSPageSize: true, printBackground: true })
    })
  }
  return { blankPptx: 'Both versions display the existing PPTX_LAYOUT error and produce no file' }
})

await run('export-progress-cancel-and-retry', () => scene({ saved: samples['en-stacked'].saved }, async (page, context) => {
  const gate = Promise.withResolvers()
  await context.route('**/pptx-writer.js', async (route) => {
    await gate.promise
    await route.continue().catch(() => {})
  }, { times: 1 })
  const initial = (await geometry(page)).toolbar.height
  await btn(page, 'Export').tap()
  await btn(page, 'PPTX presentation').tap()
  await page.getByRole('status').filter({ hasText: /Generating PPTX/ }).waitFor()
  assert.equal(await btn(page, 'Export PDF').isDisabled(), true)
  assert.equal((await geometry(page)).toolbar.height, initial)
  await selectPreview(page)
  await btn(page, 'Appearance').tap()
  await btn(page.getByRole('dialog'), 'Done').tap()
  await btn(page, 'Zoom in').tap()
  await page.setViewportSize({ width: 1440, height: 900 })
  const separator = page.getByRole('separator')
  await separator.focus()
  await page.keyboard.press('ArrowRight')
  assert.equal(await btn(page, 'Cancel PPTX export').isVisible(), true)
  await page.setViewportSize({ width: 390, height: 820 })
  await screen(page, '390-export-busy')
  await btn(page, 'Cancel PPTX export').tap()
  gate.resolve()
  await page.getByRole('status').filter({ hasText: /PPTX export cancelled/ }).waitFor({ state: 'attached' })
  await context.route('**/pptx-writer.js', (route) => route.abort(), { times: 1 })
  await btn(page, 'Export').tap()
  await btn(page, 'PPTX presentation').tap()
  await page.getByRole('alert').filter({ hasText: /PPTX generator could not/ }).waitFor()
  assert.equal((await geometry(page)).toolbar.height, initial)
  await screen(page, '390-export-error')
  await btn(page, 'Dismiss').tap()
  await selectEditor(page)
  await nameField(page).fill('Continuing to edit')
  await downloadFile(page, 'en', 'pptx', evidence('exports/retry.pptx'))
}))

await browser.close()
