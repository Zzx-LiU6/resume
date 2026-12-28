import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import runtime from '../cvflow-r0/runtime.cjs'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import fixtures from '../cvflow-r0/fixtures/resumes.cjs'

const origin = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3171')
const browser = await runtime.launch()
const results = {}
const filter = new Set((process.env.CV_R4B_CASES || '').split(',').filter(Boolean))
const btn = (page, name) => page.getByRole('button', { name, exact: true })
const global = (page) => btn(page, /^(Polish with AI|AI polish|AI 润色|AI一键润色)$/)
const preview = (page) => page.getByRole('region', { name: /AI suggestion preview|AI 建议预览/ })
const feedback = (page, phrase) => page.getByRole('status').filter({ hasText: phrase })
const apply = (page) => btn(preview(page), /^(Apply suggestions \(\d+\)|应用建议（\d+）)$/)
const storage = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)).state, draft.key)
const screen = (page, id) => page.screenshot({path:join(runtime.output, id+'.png'), animations:'disabled'})
const change = (target, suffix = ' revised') => ({
  ...target, value: Array.isArray(target.value)
    ? target.value.map((line, index) => line.trim() && index === 0 ? line + suffix : line)
    : target.value + suffix,
})

function delayDeadline() {
  const now = Date.now.bind(Date)
  const timeout = window.setTimeout.bind(window)
  window.r4bElapsed = 0
  Date.now = () => now() + window.r4bElapsed
  window.setTimeout = (handler, ms, ...args) => timeout(handler, ms === 25000 ? 90000 : ms, ...args)
}

async function scene(id, options, action) {
  if (filter.size && !filter.has(id)) return
  const { lang = 'en', width = 1440, saved = draft.stored(fixtures.fixture(lang), { lang }), setup, respond } = options
  const context = await browser.newContext({ viewport:{width,height:900}, isMobile:width<1024, hasTouch:width<1024, serviceWorkers:'block' })
  const requests = []
  const unexpected = []
  const errors = []
  let pending = Promise.withResolvers()
  try {
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin && url.pathname === '/api/rewrite' && request.method() === 'POST') {
        const payload = request.postDataJSON()
        requests.push(payload)
        const arrival = pending
        pending = Promise.withResolvers()
        const reply = (changes, status = 200) => route.fulfill({ status, json: { version: 2, requestId: payload.requestId, changes } }).catch(() => {})
        arrival.resolve({ payload, reply })
        if (respond) await respond({ payload, reply, index: requests.length })
      } else if (url.origin === origin && request.method() === 'GET') {
        await route.continue()
      } else {
        unexpected.push([request.method(), url.origin, url.pathname])
        await route.abort()
      }
    })
    await context.addInitScript(([key, saved]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved))
    }, [draft.key, saved])
    if (setup) await context.addInitScript(setup)
    const page = await context.newPage()
    page.on('pageerror', err => errors.push(err.message))
    page.setDefaultTimeout(7500)
    await page.goto(origin)
    await page.locator('.resume-workspace:not([inert])').waitFor()
    const next = () => {
      const current = pending.promise
      const arrival = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Mock AI request did not arrive')), 10000)
        timer.unref()
        current.then(value => { clearTimeout(timer); resolve(value) })
      })
      arrival.catch(() => {})
      return arrival
    }
    const detail = await action(page, { requests, next, context })
    assert.deepEqual(unexpected, [])
    assert.deepEqual(errors, [])
    results[id] = { status:'PASS', mockRequests:requests.length, ...detail }
  } catch (error) {
    results[id] = { status:'FAIL', mockRequests:requests.length, error:error.stack }
    process.exitCode = 1
  } finally {
    await context.close()
    await writeFile(join(runtime.output, 'browser-results.json'), JSON.stringify(results, null, 2))
    console.log(id, results[id].status, results[id].error || results[id].mockRequests)
  }
}

await scene('late-response', { setup: delayDeadline }, async (page, mock) => {
  const arrival = mock.next()
  await global(page).click()
  const run = await arrival
  await page.evaluate(() => { window.r4bElapsed = 25001 })
  await run.reply([change(run.payload.targets[0])])
  await preview(page).or(feedback(page, /request timed out/)).first().waitFor()
  const observed = await preview(page).isVisible() ? 'late response opened suggestions' : 'expired request rejected'
  assert.equal(observed, 'expired request rejected')
  assert.equal(mock.requests.length, 1)
  return { observed, simulation:'wall clock advanced while client timeout callback was delayed' }
})


const polishAll = ({ payload, reply }) => reply(payload.targets.map(target => change(target)))
const undo = (page) => btn(page, /^(Undo polishing|撤销润色)$/)
const redo = (page) => btn(page, /^(Redo polishing|重做润色)$/)
const toggle = (page, section, show = false) => btn(page.locator(`[data-section-id=${section}]`),
  show ? /^(Show this section|显示该模块)$/ : /^(Hide this section|隐藏该模块)$/).click()
const save = async (page) => {
  await btn(page, 'More draft actions').click()
  await page.getByRole('menuitem', {name:'Save now'}).click()
  return storage(page)
}

async function startGlobal(page) {
  await global(page).click()
  await preview(page).waitFor()
}

async function openModule(page, title, action = 'Polish ' + title + ' with AI') {
  const section = btn(page, title)
  if (await section.getAttribute('aria-expanded') === 'false') await section.click()
  return btn(page, action)
}

const localData = fixtures.fixture('en')
localData.introBold = [{start:0,end:9}]
localData.work[0].bulletsBold = [0,1].map(index => ({index, ranges:[{start:0,end:5}]}))
const original = draft.stored(localData, {lang:'en'})

await scene('global-history', { saved:original, respond:polishAll }, async (page, {requests}) => {
  await startGlobal(page)
  await apply(page).click()
  const after = await save(page)
  assert.equal(after.data.intro, localData.intro + ' revised')
  assert.equal(after.data.introBold, undefined)
  assert.deepEqual(after.data.work[0].bulletsBold, [localData.work[0].bulletsBold[1]])
  assert.deepEqual(after.data.personal, localData.personal)
  await undo(page).evaluate((node) => { node.click(); node.click() })
  const before = await save(page)
  assert.equal(before.data.intro, localData.intro)
  assert.deepEqual(before.data.introBold, localData.introBold)
  assert.deepEqual(before.data.work[0], localData.work[0])
  await redo(page).evaluate((node) => { node.click(); node.click() })
  assert.deepEqual(await save(page), after)
  await undo(page).click()
  const backupStarted = page.waitForEvent('download')
  await btn(page, 'Export JSON backup').click()
  const backup = JSON.parse(await readFile(await (await backupStarted).path(), 'utf8'))
  assert.deepEqual(Object.keys(backup).sort(), ['exportedAt','schemaVersion','state'])
  assert.deepEqual(Object.keys(backup.state).sort(), Object.keys(original.state).sort())
  assert.deepEqual(backup.state.data.introBold, localData.introBold)
  await page.waitForFunction(([key, text]) => JSON.parse(localStorage.getItem(key)).state.data.intro === text, [draft.key, localData.intro])
  await page.reload()
  await page.locator('.resume-workspace:not([inert])').waitFor()
  assert.equal(await redo(page).count(), 0)
  assert.deepEqual((await storage(page)).data, backup.state.data)
  assert.equal(requests.length, 1)
})

await scene('partial-history', { saved:original, respond:polishAll }, async (page, {requests}) => {
  await startGlobal(page)
  await apply(page).click()
  await openModule(page, 'Self Introduction')
  const intro = page.getByRole('textbox', { name:'Introduction text' })
  await intro.focus()
  await intro.evaluate(node => node.setSelectionRange(0, 9))
  await intro.press('Control+b')
  await openModule(page, 'Project Experience')
  await btn(btn(page, 'Project Experience').locator('..'), 'Delete this entry').click()
  await openModule(page, 'Self Evaluation')
  await page.getByRole('textbox', {name:'Self evaluation text'}).fill('Later independent edit')
  await toggle(page, 'skills')
  await undo(page).click()
  await feedback(page,/Restored 2 fields.*Skipped 4/).waitFor()
  const partial = await save(page)
  assert.equal(partial.data.evaluation,'Later independent edit')
  assert.equal(partial.data.intro, localData.intro + ' revised')
  assert.deepEqual(partial.data.introBold, localData.introBold)
  assert.equal(partial.data.project.length,0)
  assert.deepEqual(partial.data.work[0], localData.work[0])
  assert.equal(partial.data.skills[0].desc, localData.skills[0].desc + ' revised')
  await toggle(page,'skills',true)
  await toggle(page,'internship')
  await redo(page).click()
  await feedback(page,/Redid 1 field.*Skipped 1/).waitFor()
  await toggle(page,'internship',true)
  const redone = await save(page)
  assert.equal(redone.data.internship[0].bullets[0], localData.internship[0].bullets[0])
  assert.equal(redone.data.work[0].bullets[0], localData.work[0].bullets[0] + ' revised')
  assert.equal(redone.data.skills[0].desc, partial.data.skills[0].desc)
  await toggle(page,'work')
  await undo(page).click()
  await feedback(page,/Nothing to undo.*1 skipped/).waitFor()
  assert.equal(await redo(page).count(), 0)
  assert.equal(await undo(page).count(), 0)
  assert.equal(requests.length, 1)
})

await scene('apply-conflict', { saved:original }, async (page, mock) => {
  const next = mock.next()
  await global(page).click()
  const task = await next
  const suggestions = task.payload.targets.filter(t => ['intro', 'project', 'skills'].includes(t.section))
  await task.reply(suggestions.map(t => change(t)))
  await preview(page).waitFor()
  await openModule(page, 'Self Introduction')
  const intro = page.getByRole('textbox', { name:'Introduction text' })
  await intro.focus()
  await intro.evaluate(node => node.setSelectionRange(0, 9))
  await intro.press('Control+b')
  await openModule(page, 'Project Experience')
  await btn(btn(page, 'Project Experience').locator('..'), 'Delete this entry').click()
  await preview(page).getByText(/1 ready to apply.*2 will be skipped/).waitFor()
  await apply(page).click()
  await feedback(page,/Applied 1 suggestions.*2 conflicts/).waitFor()
  assert.equal(await page.locator('[data-ai-range=suggested]').textContent(), '3')
  const applied = (await save(page)).data
  assert.equal(applied.intro, localData.intro)
  assert.equal(applied.introBold, undefined)
  assert.equal(applied.project.length, 0)
  assert.equal(applied.skills[0].desc, localData.skills[0].desc + ' revised')
  await undo(page).click()
  await feedback(page,/Restored 1 field/).waitFor()
  assert.equal(mock.requests.length, 1)
})

await scene('single-history-retention', { saved:original }, async (page, mock) => {
  const moduleButton = await openModule(page,'Self Introduction')
  async function submit(button = moduleButton) {
    const next = mock.next()
    await button.click()
    return next
  }

  let task = await submit()
  assert.deepEqual(task.payload.targets.map(t => t.section), ['intro'])
  await task.reply([change(task.payload.targets[0], ' first')])
  await apply(page).click()
  await undo(page).click()
  for (const outcome of ['failed','cancelled','dismissed']) {
    task = await submit()
    if (outcome === 'failed') {
      await task.reply([], 502)
      await feedback(page,/temporarily unavailable/).waitFor()
    } else if (outcome === 'cancelled') {
      await btn(page,'Cancel polishing').click()
      await task.reply([change(task.payload.targets[0])])
    } else {
      await task.reply([change(task.payload.targets[0])])
      await btn(preview(page),'Dismiss suggestions').click()
    }
    await redo(page).waitFor()
  }
  await redo(page).click()
  assert.equal((await save(page)).data.intro, localData.intro + ' first')
  const evaluationButton = await openModule(page,'Self Evaluation')
  task = await submit(evaluationButton)
  assert.deepEqual(task.payload.targets.map(t => t.section), ['evaluation'])
  await task.reply([change(task.payload.targets[0], ' second')])
  await apply(page).click()
  await undo(page).click()
  const data = (await save(page)).data
  assert.equal(data.evaluation, localData.evaluation)
  assert.equal(data.intro, localData.intro + ' first')
  assert.equal(mock.requests.length,5)
})

await scene('document-history', {saved:original, respond:polishAll}, async (page, {requests}) => {
  await page.locator('body').evaluate(() => {
    window.confirm = () => true
  })
  for (const action of ['Load local draft','Import JSON','Clear local draft','New Blank Résumé']) {
    await startGlobal(page)
    await apply(page).click()
    await undo(page).waitFor()
    if (action === 'Import JSON') {
      const backup = {schemaVersion:1, exportedAt:'2026-01-02T03:04:05.000Z', state:original.state}
      await page.locator('input[accept=".json,application/json"]').setInputFiles({
        name:'sample.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(backup)),
      })
    } else if (action === 'New Blank Résumé') {
      await btn(page,action).click()
      await btn(page.getByRole('dialog'),'Create Blank').click()
    } else {
      await btn(page,'More draft actions').click()
      await page.getByRole('menuitem',{name:action,exact:true}).click()
    }
    await undo(page).waitFor({state:'hidden'})
    assert.equal(await redo(page).count(),0)
  }
  assert.equal(requests.length,4)
})

for (const [width, lang] of [[320,'en'],[390,'zh']]) {
  const zh = lang === 'zh'
  const sample = fixtures.fixture(lang)
  sample.evaluation = ''
  sample.skills[0].desc = '  '
  const saved = draft.stored(sample,{lang})
  saved.state.sections.find(s => s.type === 'evaluation').visible = false
  await scene('scope-' + width, { saved, width, lang }, async (page, mock) => {
    const summary = page.getByText(zh ? '查看润色范围' : 'View polishing scope',{exact:true})
    const counts = async () => Object.fromEntries(await page.locator('[data-ai-range]').evaluateAll(nodes =>
      nodes.map(node => [node.dataset.aiRange, Number(node.textContent)])))
    await btn(page,/Target job \(JD\).*Not set|目标岗位 JD.*未设置/).click()
    await page.locator('#jd-input').fill('Mock role')
    const arrival = mock.next()
    await global(page).click()
    const {payload,reply} = await arrival
    assert.deepEqual(Object.keys(payload).sort(),['jd','lang','mode','requestId','targets','version'])
    assert.equal(payload.mode,'targeted')
    assert.equal(payload.jd,'Mock role')
    assert.deepEqual(payload.targets.map(t=>t.section),['intro','work','internship','project'])
    assert.doesNotMatch(JSON.stringify(payload),/Example|fullName|2023-02|education|personal|skills/)
    await reply([change(payload.targets[0]), payload.targets[1], change(payload.targets[2])])
    await preview(page).waitFor()
    assert.equal(await page.locator('details[open]').filter({has:summary}).count(),0)
    await summary.press('Enter')
    assert.deepEqual(await counts(),{sent:4,suggested:2,withoutChanges:2,hidden:1,empty:1})
    await summary.scrollIntoViewIfNeeded()
    await screen(page,'scope-'+width)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth),width)
    await toggle(page,'internship')
    await apply(page).click()
    await feedback(page,zh ? /已应用 1.*隐藏/ : /Applied 1.*1 hidden/).waitFor()
    assert.deepEqual(await counts(),{sent:4,suggested:2,withoutChanges:2,hidden:1,empty:1})
    await page.locator('#jd-input').fill('')
    const start = await openModule(page,zh ? '自我介绍' : 'Self Introduction',zh ? 'AI 润色：自我介绍' : undefined)
    const singleArrival = mock.next()
    await start.click()
    const single = await singleArrival
    assert.equal(single.payload.mode,'general')
    assert.deepEqual(single.payload.targets.map(t=>t.section),['intro'])
    await single.reply(single.payload.targets)
    await feedback(page,zh ? /没有需要应用/ : /No changes to apply/).waitFor()
    assert.equal(await preview(page).count(),0)
    await summary.press('Enter')
    assert.deepEqual(await counts(),{sent:1,suggested:0,withoutChanges:1,hidden:0,empty:0})
    const blankModule = await openModule(page,zh ? '专业技能' : 'Professional Skills', zh ? 'AI 润色：专业技能' : undefined)
    await blankModule.click()
    await feedback(page,zh ? /填写可润色/ : /Add some editable/).waitFor()
    assert.deepEqual(await counts(),{sent:0,suggested:0,withoutChanges:0,hidden:0,empty:1})
    assert.equal(mock.requests.length,2)
  })
}

await scene('background-resume', { width:390, setup:delayDeadline, saved:original }, async (page, mock) => {
  let arrival = mock.next()
  await global(page).evaluate(node => { node.click(); node.click() })
  let task = await arrival
  const another = await mock.context.newPage()
  await another.bringToFront()
  await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.bringToFront()
  await page.getByRole('tab',{name:'Preview résumé'}).click()
  await btn(page,'Appearance').click()
  await btn(page.getByRole('dialog'),'Done').click()
  await btn(page,'Cancel polishing').waitFor()
  await another.bringToFront()
  await task.reply([change(task.payload.targets[0])])
  await page.bringToFront()
  await preview(page).waitFor()
  assert.equal((await storage(page)).data.intro, localData.intro)
  await apply(page).click()
  assert.equal(await page.locator('#resume-preview').getByText(localData.intro+' revised',{exact:true}).count(),1)
  await another.close()
  arrival = mock.next()
  await global(page).click()
  task = await arrival
  await page.evaluate(() => {
    window.r4bElapsed = 25001
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('pageshow'))
    window.dispatchEvent(new Event('focus'))
  })
  await feedback(page,/request timed out/).waitFor()
  await task.reply([change(task.payload.targets[0])])
  assert.equal(await preview(page).count(),0)
  await undo(page).waitFor()
  assert.equal(mock.requests.length,2)
})

await scene('cancel-and-replace', { saved:original }, async (page, mock) => {
  let arrival = mock.next()
  await global(page).click()
  let task = await arrival
  await btn(page,'Cancel polishing').click()
  await task.reply([change(task.payload.targets[0])])
  await feedback(page,/Cancelled/).waitFor()
  assert.equal(await preview(page).count(),0)
  arrival = mock.next()
  await global(page).click()
  task = await arrival
  await btn(page,'New Blank Résumé').click()
  await btn(page.getByRole('dialog'),'Create Blank').click()
  await task.reply([change(task.payload.targets[0])])
  await feedback(page,/previous request or result expired/).waitFor()
  assert.equal(await preview(page).count(),0)
  assert.equal((await storage(page)).data.intro,'')
  assert.equal(mock.requests.length,2)
})

await browser.close()
