import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { resumeExportFilename } from '../../lib/resume-export-filename.ts'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import { button, launch, mockURL, open, origin, output, paper, storage } from '../cvflow-r3b-plus-b/runtime.mjs'
import { samples } from '../cvflow-r3b-plus-d/fixtures.mjs'

const selected = new Set((process.env.CV_PPTX_CASES ?? '').split(',').filter(Boolean))
const mode = process.env.CV_PPTX_MODE || 'files'
const browser = await launch()
const results = {}
const mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
const fieldSelector = [
  'h1', '.resume-intention > span', '.resume-contact > span', 'h2', '.resume-entry-head > div',
  '.resume-entry-date', '.resume-section p', '.resume-bullets li > span',
].join(', ')
for (const dir of ['pptx', 'plan', 'preview', 'desktop', 'mobile']) await mkdir(join(output, dir), { recursive: true })

async function run(name, action) {
  if (selected.size && !selected.has(name)) return
  try {
    results[name] = { status: 'PASS', ...await action() }
    console.log(name, 'PASS')
  } catch (error) {
    results[name] = { status: 'FAIL', error: String(error.stack ?? error) }
    console.error(name, error)
    process.exitCode = 1
  } finally {
    await writeFile(join(output, 'browser-results.json'), JSON.stringify(results, null, 2))
  }
}

async function scene(saved, action, options = {}) {
  const width = options.width ?? 1440
  const context = await browser.newContext({
    viewport: { width, height: options.mobile ? 820 : 1050 },
    isMobile: Boolean(options.mobile), hasTouch: Boolean(options.mobile), acceptDownloads: true, serviceWorkers: 'block',
  })
  const requests = []
  const downloads = []
  const errors = []
  const mockRequests = []
  if (!options.cache) {
    await context.route('**/*', async route => {
      if (options.mock && route.request().url() === mockURL) {
        const request = route.request().postDataJSON()
        mockRequests.push(request)
        return route.fulfill({ json: { version: 2, requestId: request.requestId, changes: options.mock } })
      }
      return route.request().url().startsWith(origin + '/') ? route.continue() : route.abort()
    })
  }
  context.on('request', req => requests.push({ path: req.url(), method: req.method(), body: req.postData() !== null }))
  await context.addInitScript(({ key, saved, remote, skipTerminate }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved))
    const metrics = {
      starts: 0, writes: 0, pdfWrites: 0, terminations: 0, late: 0,
      workerMs: 0, print: 0, long: [], ticks: [],
    }
    window.r3c = metrics
    window.print = () => { metrics.print++ }
    document.addEventListener('click', event => {
      if (event.target.closest('button[aria-label*="PPTX"]')?.getAttribute('aria-label')?.match(/^(Cancel|取消)/)) {
        metrics.cancelAt = performance.now()
      }
    }, true)
    if (remote) {
      const nativeFetch = window.fetch
      window.fetch = (...args) => {
        if (new URL(args[0], location.href).origin !== location.origin) return Promise.reject(Error('External request blocked'))
        return nativeFetch(...args)
      }
    }
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) metrics.long.push([entry.startTime, entry.duration])
      }).observe({ type: 'longtask', buffered: true })
    }
    let previous = performance.now()
    setInterval(() => {
      const time = performance.now()
      metrics.ticks.push([time, time - previous])
      previous = time
    }, 35)
    const Native = Worker
    window.Worker = class extends Native {
      constructor(url, options) {
        super(url, options)
        this.pptx = options?.name === 'cvflow-pptx'
        if (!this.pptx) return
        metrics.starts++
        this.addEventListener('message', ({ data }) => {
          if (data.kind === 'file') metrics.workerMs = performance.now() - this.sentAt
          if (data.late) metrics.late++
        })
      }
      postMessage(data, transfer) {
        if (!this.pptx) {
          if (data.type === 'write') metrics.pdfWrites++
          return super.postMessage(data, transfer)
        }
        this.sentAt = performance.now()
        metrics.writes++
        metrics.plan = data
        if (metrics.pauseWrite) {
          metrics.resume = () => {
            metrics.pauseWrite = false
            super.postMessage(data, transfer)
          }
          return
        }
        super.postMessage(data, transfer)
      }
      terminate() {
        if (this.pptx) {
          metrics.terminations++
          metrics.terminatedAt = performance.now()
        }
        if (!this.pptx || !skipTerminate || metrics.terminations !== 1) super.terminate()
      }
    }
  }, { key: draft.key, saved, remote: options.cache, skipTerminate: options.late })
  const page = await context.newPage()
  page.setDefaultTimeout(9500)
  if (options.cache) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: ['https://*'] })
  }
  page.on('download', file => downloads.push(file.suggestedFilename()))
  page.on('pageerror', error => errors.push(error.message))
  try {
    await open(page)
    await page.locator('[data-draft-status="saved"]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(requests.some(req => /[\/]pdf-fonts[\/]|\/(?:pptx-worker|pptx-writer|pdf-worker)\.js/.test(req.path)), false)
    const result = await action(page, { requests, downloads, mockRequests })
    assert.deepEqual(errors, [])
    assert.deepEqual(requests.filter(req => !(options.mock && req.path === mockURL) && (!req.path.startsWith(origin + '/') || req.method !== 'GET' || req.body)), [])
    return { ...result, requests, downloads }
  } finally {
    await context.close()
  }
}

const menu = (page, lang) => button(page, lang === 'en' ? 'Export' : '导出')
const primary = (page, lang) => button(page, lang === 'en' ? 'Export PDF' : '导出 PDF')
const pptx = (page, lang) => button(page, lang === 'en' ? 'PPTX presentation' : 'PPTX 演示文稿')
const pdf = (page, lang) => button(page, lang === 'en' ? 'PDF document' : 'PDF 文档')
const printing = (page, lang) => button(page, lang === 'en' ? 'Browser printing' : '兼容打印')
const cancel = (page, lang) => button(page, lang === 'en' ? 'Cancel PPTX export' : '取消 PPTX 导出')

async function openPptx(page, lang) {
  await menu(page, lang).click()
  await pptx(page, lang).click()
}

async function clean(page) {
  await page.locator('.pdf-measurement').waitFor({ state: 'detached' })
  assert.equal(await paper(page).count(), 1)
}

async function previewFields(page) {
  return paper(page).evaluate((resume, selector) => [...resume.querySelectorAll(selector)].map((field) => ({
    column: field.closest('.resume-sidebar') ? 'left' : field.closest('.resume-content') ? 'right' : 'single',
    text: field.textContent, bold: [...field.querySelectorAll('strong')].map(element => element.textContent),
    bodyField: field.matches('.resume-section p, .resume-bullets li > span:last-child'),
  })), fieldSelector)
}

async function savePptx(page, name, saved, action, recordPreview = true) {
  const expected = resumeExportFilename(saved.state.data.personal.fullName.trim(), 'pptx')
  const lang = saved.state.lang
  const elements = recordPreview ? await previewFields(page) : []
  const start = await page.evaluate(() => performance.now())
  const pending = page.waitForEvent('download', { timeout: 36000 })
  await openPptx(page, lang)
  if (action) await action()
  const error = page.locator('header.no-print p[role=alert]')
  const failure = error.waitFor({ timeout: 36000 }).then(async () => { throw new Error(await error.innerText()) })
  const file = await Promise.race([pending, failure])
  const end = await page.evaluate(() => performance.now())
  assert.equal(file.suggestedFilename(), expected)
  const target = join(output, 'pptx', name + '.pptx')
  await file.saveAs(target)
  const metrics = await page.evaluate(() => ({
    plan: window.r3c.plan, workerMs: window.r3c.workerMs, long: window.r3c.long, ticks: window.r3c.ticks,
  }))
  assert.ok(metrics.plan)
  await clean(page)
  const entry = {
    filename: expected, bytes: (await stat(target)).size, pages: metrics.plan.pages.length,
    elapsedMs: end - start, writerMs: metrics.workerMs,
    longTasksMs: metrics.long.filter(([time]) => time >= start && time <= end).map(([, duration]) => duration),
    maxTickGapMs: Math.max(0, ...metrics.ticks.filter(([time]) => time >= start && time <= end).map(([, duration]) => duration)),
  }
  await writeFile(join(output, 'plan', name + '.json'), JSON.stringify({ plan: metrics.plan, elements, expected: entry }))
  return entry
}

const fileCases = ['en-stacked', 'zh-stacked', 'ordinary-en', 'ordinary-zh', 'left-long', 'right-long', 'both-long',
  'bold-cross-page', 'historical-all-left', 'historical-80', 'historical-100', 'historical-no-photo', 'historical-stacked',
  'zh-long', 'personal-three-pages', 'personal-both-lanes', 'all-right-no-name', 'explicit-right-no-personal', 'rules',
  'filtered-no-personal', 'boundary-80', 'two-long-skill-cards', 'name-zh', 'name-empty', 'name-invalid', 'unicode-c2',
  'rare-name-c2', 'emoji-single', 'emoji', 'uncovered', 'zero-width-format',
  ...['classic', 'blue', 'gray', 'dark', 'mint', 'coffee', 'sky', 'minimal'].map(theme => 'theme-' + theme)]

try {
  if (mode === 'files') for (const name of fileCases) await run(name, async () => {
    const { saved, expected } = samples[name]
    return scene(saved, async (page, { requests, downloads }) => {
      const before = await storage(page)
      if (['ordinary-zh', 'en-stacked', 'historical-all-left', 'theme-dark', 'rules'].includes(name)) {
        await paper(page).screenshot({ path: join(output, 'preview', name + '.png'), style: 'header.no-print {visibility:hidden}' })
      }
      const result = await savePptx(page, name, saved)
      if (expected.pages) assert.equal(result.pages, expected.pages)
      if (expected.multi) assert.ok(result.pages > 1)
      assert.equal(await storage(page), before)
      assert.equal(downloads.length, 1)
      assert.equal(requests.some(req => /\/pdf-fonts\/|pdf-worker\.js/.test(req.path)), false)
      return { ...result, fixture: createHash('sha256').update(JSON.stringify(saved)).digest('hex') }
    })
  })
  if (mode === 'interaction') await interactionCases()
  if (mode === 'snapshots') await snapshotCases()
  if (mode === 'mobile') await mobileCases()
  if (mode === 'performance') await performanceCases()
  if (mode === 'faults') await faultCases()
} finally {
  await browser.close()
}

async function backup(page, lang = 'en') {
  const current = await page.locator('.workbench-draft').count()
  const pending = page.waitForEvent('download')
  await button(page, lang === 'en' ? (current ? 'Export JSON backup' : 'Export JSON') : (current ? 'JSON 备份' : '导出 JSON')).click()
  return JSON.parse(await readFile(await (await pending).path(), 'utf8')).state
}

async function draftAction(page, action) {
  const more = button(page, 'More draft actions')
  if (await more.count()) {
    await more.click()
    await page.getByRole('menuitem', { name: action === 'clear' ? 'Clear local draft' : 'Load local draft', exact: true }).click()
  } else {
    await button(page, action === 'clear' ? 'Clear Draft' : 'Load Draft').click()
  }
}

async function savePdf(page, basename, source) {
  const pending = page.waitForEvent('download')
  await source.click()
  const file = await pending
  assert.match(file.suggestedFilename(), /^CVFlow-.*\.pdf$/)
  const target = join(output, 'desktop', basename + '.pdf')
  await file.saveAs(target)
  assert.equal((await readFile(target)).subarray(0, 5).toString(), '%PDF-')
  await clean(page)
  return file.suggestedFilename()
}

async function expectedError(page, message) {
  const alert = page.locator('header.no-print p[role=alert]')
  await alert.filter({ hasText: message }).waitFor()
  await clean(page)
}

async function interactionCases() {
  const saved = samples['en-stacked'].saved
  await run('both-formats-and-print', () => scene(saved, async (page, { downloads }) => {
    const draftBefore = await storage(page)
    const backupBefore = await backup(page)
    const main = await savePdf(page, 'pdf-main', primary(page, 'en'))
    await menu(page, 'en').click()
    const menuFile = await savePdf(page, 'pdf-menu', pdf(page, 'en'))
    assert.equal(main, menuFile)
    await page.evaluate(() => { window.r3c.pauseWrite = true })
    const generated = await savePptx(page, 'pptx-from-menu', saved, async () => {
      await page.waitForFunction(() => Boolean(window.r3c.resume))
      assert.ok(await primary(page, 'en').isDisabled())
      await page.getByRole('status').filter({ hasText: 'Generating PPTX' }).waitFor()
      await menu(page, 'en').click()
      assert.ok(await pdf(page, 'en').isDisabled())
      assert.ok(await pptx(page, 'en').isDisabled())
      await pptx(page, 'en').evaluate(el => el.click())
      await pdf(page, 'en').evaluate(el => el.click())
      await page.keyboard.press('Escape')
      assert.equal(await menu(page, 'en').getAttribute('aria-expanded'), 'false')
      await page.evaluate(() => window.r3c.resume())
    })
    await menu(page, 'en').click()
    await printing(page, 'en').click()
    const state = await page.evaluate(() => ({ pdf: window.r3c.pdfWrites, pptx: window.r3c.writes, print: window.r3c.print }))
    assert.deepEqual(state, { pdf: 2, pptx: 1, print: 1 })
    assert.deepEqual(await backup(page), backupBefore)
    assert.equal(await storage(page), draftBefore)
    assert.equal(downloads.filter(name => /\.(?:pdf|pptx)$/.test(name)).length, 3)
    return { generated, main, menuFile, state }
  }))

  for (const late of [false, true]) {
    const name = late ? 'late-reply' : 'cancel-real-writer'
    await run(name, () => scene(samples['bold-cross-page'].saved, async (page, { downloads }) => {
      if (late) {
        await page.route('**/pptx-worker.js', route => route.fulfill({
          contentType: 'text/javascript',
          body: `postMessage({kind:"ready"}); onmessage=()=>setTimeout(()=>postMessage({kind:"file",late:true,blob:new Blob(["late result"],{type:"${mime}"})}),700)`,
        }), { times: 1 })
      } else {
        await page.evaluate(() => { window.r3c.pauseWrite = true })
      }
      const before = await storage(page)
      await openPptx(page, 'en')
      await page.waitForFunction(() => window.r3c.writes === 1)
      const start = await page.evaluate(() => performance.now())
      if (late) {
        await cancel(page, 'en').click()
      } else {
        // Release an actual worker write and cancel the task on the next browser tick.
        await page.evaluate(() => {
          window.r3c.resume()
          setTimeout(() => document.querySelector('[aria-label="Cancel PPTX export"]').click(), 0)
        })
      }
      await page.getByRole('status').filter({ hasText: 'PPTX export cancelled.' }).waitFor()
      const cancellation = await page.evaluate(before => ({
        cancelMs: performance.now() - before,
        workerTerminationMs: window.r3c.terminatedAt - window.r3c.cancelAt,
      }), start)
      assert.ok(cancellation.workerTerminationMs >= 0)
      await clean(page)
      assert.equal(downloads.length, 0)
      assert.ok(await primary(page, 'en').isEnabled())
      const next = await savePptx(page, name, samples['bold-cross-page'].saved)
      if (late) await page.waitForFunction(() => window.r3c.late === 1)
      assert.equal(downloads.length, 1)
      assert.equal(await storage(page), before)
      return { ...cancellation, next, terminations: await page.evaluate(() => window.r3c.terminations) }
    }, { late }))
  }
}

async function snapshotCases() {
  for (const change of ['edit', 'blank', 'import', 'load', 'clear', 'ai']) await run('snapshot-' + change, async () => {
    const saved = structuredClone(samples['en-stacked'].saved)
    saved.state.data.personal.fullName = 'Frozen Snapshot'
    saved.state.data.intro = 'FrozenBody FrozenBold'
    saved.state.data.introBold = [{ start: 11, end: 21 }]
    const incoming = structuredClone(saved.state)
    incoming.data.personal.fullName = 'Replacement Name'
    incoming.data.intro = 'ReplacementBody editable'
    delete incoming.data.introBold
    incoming.themeId = 'dark'
    incoming.layout = 'split'
    const mock = change === 'ai' ? [{ section: 'intro', field: 'text', value: 'Approved AI copy' }] : undefined
    return scene(saved, async (page, { mockRequests }) => {
      await page.evaluate(() => { window.r3c.pauseWrite = true })
      const before = await savePptx(page, 'snapshot-' + change, saved, async () => {
        await page.waitForFunction(() => Boolean(window.r3c.resume))
        if (change === 'edit') {
          await page.getByRole('textbox', { name: /Full Name/i }).fill(incoming.data.personal.fullName)
          await button(page, 'Theme Midnight').click()
          await button(page, 'Two columns').click()
          await page.getByLabel('Self Introduction column').selectOption('left')
          await button(page, 'Self Introduction').click()
          const input = page.getByRole('textbox', { name: 'Introduction text' })
          await input.fill(incoming.data.intro)
          await input.evaluate(el => el.setSelectionRange(0, 15))
          await input.press('Control+b')
          await paper(page).locator('strong').filter({ hasText: 'ReplacementBody' }).waitFor()
        } else if (change === 'blank') {
          await button(page, 'New Blank Résumé').click()
          await page.getByRole('dialog').getByRole('button', { name: /^Create/ }).click()
          assert.equal(await page.getByRole('textbox', { name: /Full Name/i }).inputValue(), '')
        } else if (change === 'clear') {
          page.once('dialog', dialog => dialog.accept())
          await draftAction(page, 'clear')
          await page.locator('[data-draft-status="cleared"]').waitFor()
        } else if (change === 'ai') {
          await button(page, 'Polish with AI').click()
          await button(page.getByRole('region', { name: 'AI suggestion preview' }), 'Apply suggestions (1)').click()
          await paper(page).getByText('Approved AI copy', { exact: true }).waitFor()
        } else {
          page.once('dialog', dialog => dialog.accept())
          if (change === 'load') {
            await page.evaluate(([key, data]) => localStorage.setItem(key, JSON.stringify(data)),
              [draft.key, { ...saved, state: incoming }])
            await draftAction(page, 'load')
          } else {
            await page.getByLabel('Choose JSON backup').setInputFiles({
              name: 'replacement.json', mimeType: 'application/json',
              buffer: Buffer.from(JSON.stringify({ schemaVersion: 1, exportedAt: saved.savedAt, state: incoming })),
            })
          }
          await paper(page).getByText('Replacement Name', { exact: true }).waitFor()
        }
        await page.evaluate(() => window.r3c.resume())
      })
      const frozen = JSON.parse(await readFile(join(output, 'plan', 'snapshot-' + change + '.json'), 'utf8')).plan
      assert.equal(frozen.sidebar, false)
      assert.equal(frozen.theme.paper.toLowerCase(), '#ffffff')
      assert.ok(frozen.pages.flat().some(object => object.kind === 'text' && object.lines.flat()
        .some(run => run.text === 'FrozenBold' && run.bold)))
      assert.doesNotMatch(JSON.stringify(frozen), /ReplacementBody|Approved AI copy/)
      if (change === 'clear') {
        assert.equal(await storage(page), null)
        return { before }
      }
      if (change === 'blank') return { before }
      const after = await savePptx(page, 'snapshot-' + change + '-next', { ...saved, state: await backup(page) })
      assert.equal(mockRequests.length, change === 'ai' ? 1 : 0)
      return { before, after, mockOnly: change === 'ai' }
    }, { mock })
  })
}

async function mobileCases() {
  for (const width of [320, 360, 390, 430]) await run('viewport-' + width, () => {
    const lang = [320, 390].includes(width) ? 'en' : 'zh'
    const saved = samples[lang + '-stacked'].saved
    return scene(saved, async (page, { downloads }) => {
      const geometry = () => page.evaluate(() => {
        const describe = (element) => {
          if (!element) return null
          const box = element.getBoundingClientRect()
          const style = getComputedStyle(element)
          return {
            width: box.width, height: box.height, x: box.x, right: box.right, top: box.top, bottom: box.bottom,
            scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, display: style.display,
            minWidth: style.minWidth, cssWidth: style.width, overflowX: style.overflowX,
            flexWrap: style.flexWrap, flexShrink: style.flexShrink, transform: style.transform,
          }
        }
        const selectors = [
          'html', 'body', '.resume-workspace', '.resume-workspace > header', '.resume-workspace > header > div',
          '.resume-workspace > header > div > div:nth-child(2)', '.resume-workspace > main',
          '.resume-workspace > main > section:first-child', '.print-region', '.resume-preview-frame', '#resume-preview',
          '#jd-input', '.jd-input-container', '#jd-settings', '#ai-privacy-note',
          '#export-options', 'section:has(> [data-draft-status])', 'section:has(> [data-draft-status]) fieldset',
          '[aria-label="Color theme"], [aria-label="配色主题"]',
        ]
        return Object.fromEntries(selectors.map(selector => [selector, describe(document.querySelector(selector))]))
      })
      const before = await geometry()
      await page.screenshot({ path: join(output, 'mobile', width + '-workspace.png'), fullPage: true })
      const jd = button(page, lang === 'en' ? 'JD-targeted polishing settings' : 'JD 定向润色设置')
      await jd.tap()
      const expandedJd = (await geometry())['.jd-input-container']
      await jd.tap()
      await menu(page, lang).focus()
      await page.keyboard.press('Enter')
      assert.ok(await pptx(page, lang).isVisible())
      assert.equal(await page.locator('#export-options').getByText(/Experimental|实验性/).count(), 0)
      const openBoxes = await geometry()
      const menuBox = openBoxes['#export-options']
      assert.ok(menuBox.x >= 0 && menuBox.right <= width)
      assert.equal(menuBox.clientWidth, menuBox.scrollWidth)
      for (const option of [pdf(page, lang), pptx(page, lang), printing(page, lang)]) {
        assert.ok(await option.isVisible())
        assert.equal(await option.evaluate(el => el.scrollWidth <= el.clientWidth), true)
      }
      await page.screenshot({ path: join(output, 'mobile', width + '-menu.png') })
      await page.keyboard.press('Escape')
      assert.equal(await menu(page, lang).getAttribute('aria-expanded'), 'false')
      await page.evaluate(() => { window.r3c.pauseWrite = true })
      await menu(page, lang).tap()
      await pptx(page, lang).tap()
      await page.waitForFunction(() => window.r3c.writes === 1)
      const cancelBox = await cancel(page, lang).boundingBox()
      assert.ok(cancelBox && cancelBox.x >= 0 && cancelBox.x + cancelBox.width <= width && cancelBox.y >= 0 && cancelBox.y + cancelBox.height <= 820)
      const busyBoxes = await geometry()
      assert.equal(busyBoxes['.resume-workspace > header'].height, before['.resume-workspace > header'].height)
      await page.screenshot({ path: join(output, 'mobile', width + '-busy.png') })
      await cancel(page, lang).tap()
      assert.equal(downloads.length, 0)
      await clean(page)
      await page.evaluate(() => { window.r3c.pauseWrite = false })
      const generated = await savePptx(page, 'mobile-' + width, saved)
      await menu(page, lang).tap()
      const pdfName = await savePdf(page, 'mobile-' + width, pdf(page, lang))
      await menu(page, lang).tap()
      await printing(page, lang).tap()
      assert.equal(await page.evaluate(() => window.r3c.print), 1)
      await page.evaluate(type => {
        const native = URL.createObjectURL
        URL.createObjectURL = blob => {
          if (blob.type === type) throw Error('Synthetic download error')
          return native(blob)
        }
      }, mime)
      await menu(page, lang).tap()
      await pptx(page, lang).tap()
      await expectedError(page, /无法启动 PPTX 下载|PPTX download could not start/)
      await page.screenshot({ path: join(output, 'mobile', width + '-error.png') })
      await button(page, lang === 'en' ? 'Dismiss' : '关闭提示').tap()
      assert.equal(downloads.length, 2)
      return { before, openBoxes, busyBoxes, expandedJd, generated, pdfName, touch: true, keyboard: true }
    }, { width, mobile: true })
  })
}

async function performanceCases() {
  for (const name of ['en-stacked', 'zh-stacked', 'historical-all-left']) await run('performance-' + name, () =>
    scene(samples[name].saved, async (page, { requests }) => {
      const prefix = 'perf-' + name
      const startIndex = requests.length
      const start = Date.now()
      const cold = await savePptx(page, prefix + '-cold', samples[name].saved)
      const middle = Date.now()
      const coldRequests = requests.slice(startIndex).map(req => new URL(req.path).pathname)
      const warmIndex = requests.length
      const warm = await savePptx(page, prefix + '-warm', samples[name].saved)
      const end = Date.now()
      const warmRequests = requests.slice(warmIndex).map(req => new URL(req.path).pathname)
      const log = process.env.CV_STATIC_LOG
      const transfers = log ? (await readFile(log, 'utf8')).trim().split('\n').map(line => JSON.parse(line)) : []
      const bytes = (paths, from, to) => transfers.filter(row => paths.includes(row.path) && row.time >= from && row.time <= to)
        .reduce((sum, row) => sum + row.size, 0)
      return { cold, warm, coldRequests, warmRequests, coldBytes: bytes(coldRequests, start, middle),
        warmBytes: bytes(warmRequests, middle + 1, end) }
    }, { cache: true }))
}

async function faultCases() {
  for (const [kind, message] of [
    ['load', /could not load/], ['init', /could not start/], ['write', /file could not be generated/],
    ['download', /download could not start/], ['image-invalid', /photo could not be read/],
    ['image-decode', /photo could not be read/], ['image-large', /processing limit/],
    ['unicode', /cannot be safely written/], ['resource-limit', /processing limit/],
    ['page-limit', /processing limit/], ['layout-empty', /could not be safely laid out/],
  ]) await run('fault-' + kind, async () => {
    const source = kind === 'resource-limit' ? 'grapheme-guard' : kind === 'page-limit' ? 'page-guard'
      : kind === 'unicode' ? 'lone-surrogate' : 'en-stacked'
    const saved = structuredClone(samples[source].saved)
    if (kind.startsWith('image-')) {
      saved.state.showPhoto = true
      const img = kind === 'image-large' ? (await readFile(resolve(process.env.CV_LARGE_PHOTO))).toString('base64') : 'AAAA'
      saved.state.data.personal.photo = 'data:image/' + (kind === 'image-invalid' ? 'unknown' : 'png') + ';base64,' + img
    }
    if (kind === 'layout-empty') {
      saved.state.sections.forEach(section => { section.visible = false })
      for (const key of Object.keys(saved.state.data.personal)) saved.state.data.personal[key] = ''
    }
    return scene(saved, async (page, { downloads }) => {
      if (kind === 'load') await page.context().route('**/pptx-writer.js', route => route.abort(), { times: 1 })
      if (kind === 'init') await page.route('**/pptx-worker.js', route => route.abort(), { times: 1 })
      if (kind === 'write') await page.route('**/pptx-worker.js', route => route.fulfill({
        contentType: 'text/javascript', body: 'postMessage({kind:"ready"}); onmessage=()=>postMessage({kind:"error"})',
      }), { times: 1 })
      if (kind === 'download') await page.evaluate(type => {
        const native = URL.createObjectURL
        let hit = false
        URL.createObjectURL = blob => {
          if (blob.type === type && !hit) {
            hit = true
            throw Error('Synthetic object URL failure')
          }
          return native(blob)
        }
      }, mime)
      const before = await storage(page)
      await openPptx(page, 'en')
      await expectedError(page, message)
      assert.equal(downloads.length, 0)
      assert.equal(await storage(page), before)
      assert.ok(await primary(page, 'en').isEnabled())
      if (['init', 'load', 'write', 'download'].includes(kind)) {
        const retry = await savePptx(page, 'retry-' + kind, saved)
        assert.equal(downloads.length, 1)
        return { retry }
      }
      return { expectedFailure: kind }
    })
  })
}
