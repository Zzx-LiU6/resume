import assert from 'node:assert/strict'
import { copyFile, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import { chromium, localOrigin, output } from '../cvflow-r0/runtime.cjs'
import { button, open, origin } from '../cvflow-r3b-plus-b/runtime.mjs'
import { samples } from './fixtures.mjs'

const log = process.env.CV_STATIC_LOG
assert.ok(log, 'Set CV_STATIC_LOG to the test server log')
const browser = await chromium.launch({executablePath:process.env.CV_AUDIT_CHROMIUM, args:['--enable-precise-memory-info','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
const rows = []
const isExternal = url => /^https?:/.test(url) && !url.startsWith(origin+'/')
const font = path => path.startsWith('/pdf-fonts/assets/')
const label = lang => lang === 'zh' ? '导出 PDF' : 'Export PDF'

async function context(name) {
  const ctx = await browser.newContext({ acceptDownloads:true, serviceWorkers:'block' })
  await ctx.addInitScript(({key, saved}) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(saved))
    const events = window.cvDPerformance = { tasks:[], beats:[], writes:[], ready:[], heap:[] }
    let last = performance.now()
    setInterval(() => {
      const now = performance.now()
      events.beats.push({start:last, end:now})
      events.heap.push({time:now, bytes:performance.memory?.usedJSHeapSize})
      last = now
    }, 35)
    if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
      new PerformanceObserver(entries => events.tasks.push(...entries.getEntries().map(
        entry => ({time:entry.startTime, ms:entry.duration}),
      ))).observe({type:'longtask',buffered:true})
    }
    const NativeWorker = window.Worker
    window.Worker = class extends NativeWorker {
      constructor(url, options) {
        super(url, options)
        this.addEventListener('message', ({data}) => {
          if (['pdf','error'].includes(data.type)) events.ready.push({time:performance.now(), id:data.id})
        })
      }
      postMessage(data, transfers) {
        if (data.type === 'write') events.writes.push({time:performance.now(), pages:data.plan.pages.length, id:data.id})
        super.postMessage(data, transfers)
      }
    }
  }, {key:draft.key, saved:samples[name].saved})
  return ctx
}

async function enableThrottle(cdp) {
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
  await cdp.send('Network.emulateNetworkConditions',{
    offline:false,latency:80,downloadThroughput:1_250_000,uploadThroughput:500_000,connectionType:'cellular4g',
  })
}

async function prepared(ctx, throttle = false) {
  const page = await ctx.newPage()
  const cdp = await ctx.newCDPSession(page)
  const wire = []
  await cdp.send('Network.enable')
  cdp.on('Network.responseReceived', ({requestId,response}) => {
    wire.push({requestId, url:response.url, status:response.status, disk:response.fromDiskCache})
  })
  cdp.on('Network.requestServedFromCache', ({requestId}) => wire.push({requestId, memory:true}))
  cdp.on('Network.loadingFinished', ({requestId,encodedDataLength}) => wire.push({requestId, wireBytes:encodedDataLength}))
  if (throttle) await enableThrottle(cdp)
  const nav = performance.now()
  await open(page)
  await page.locator('[data-draft-status="saved"]').waitFor()
  await page.evaluate(() => document.fonts.ready)
  const initial = { ms:performance.now()-nav, urls:wire.map(row=>row.url).filter(Boolean) }
  assert.ok(!initial.urls.some(url => /pdf-worker\.js|\/pdf-fonts\//.test(url)), 'Eager PDF resource')
  assert.deepEqual(initial.urls.filter(isExternal), [], 'Cross-origin request')
  return {page,wire,initial}
}

async function record(doc, sample, kind, validate = () => {}) {
  const {page,wire,initial} = doc
  const lang = samples[sample].saved.state.lang
  const startWire = wire.length
  const offset = (await readFile(log)).length
  const start = await page.evaluate(()=>performance.now())
  const wall = performance.now()
  const download = page.waitForEvent('download',{timeout:90_000})
  await button(page,label(lang)).click()
  const file = await download
  const ms = performance.now()-wall
  const bytes = (await stat(await file.path())).size
  await page.waitForTimeout(95)
  const instrumentation = await page.evaluate(start=>{
    const events = window.cvDPerformance
    const write = events.writes.find(event=>event.time>=start)
    const ready = events.ready.find(event=>event.id===write?.id)
    const end = ready?.time ?? performance.now()
    const beats = events.beats.filter(event=>event.end>=start && event.start<=end)
    const tasks = events.tasks.filter(event=>event.time+event.ms>=start && event.time<=end)
    return { pages:write?.pages, beforeWorkerMs:write?.time-start, workerMs:ready?.time-write?.time,
      maxTaskMs:Math.max(0,...tasks.map(task=>task.ms)), tasks,
      maxBeatMs:Math.max(0,...beats.map(beat=>beat.end-beat.start)), beats,
      heap:events.heap.filter(event=>event.time>=start && event.time<=end+50),
      resources:performance.getEntriesByType('resource').filter(e=>e.startTime>=start && e.startTime<=end)
        .map(e=>({url:e.name,ms:e.duration,body:e.encodedBodySize,transfer:e.transferSize})),
    }
  },start)
  const raw = await readFile(log)
  const served = raw.subarray(offset).toString('utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  const fontResponses = served.filter(row => font(row.path) && row.size > 0)
  const row = { sample,kind,ms,pdfBytes:bytes, filename:file.suggestedFilename(), ...instrumentation, initial,
    wire:wire.slice(startWire), served, fontBytes:fontResponses.reduce((sum,row)=>sum+row.size,0),
    fontPaths:fontResponses.map(row=>row.path), totalBytes:served.reduce((sum,row)=>sum+row.size,0),
  }
  rows.push(row)
  await writeFile(join(output,'performance.json'), JSON.stringify(rows,null,2))
  console.log(JSON.stringify({sample,kind,ms:Math.round(ms),pdfBytes:bytes,fontBytes:row.fontBytes,
    totalBytes:row.totalBytes,pages:row.pages,maxTaskMs:row.maxTaskMs,maxBeatMs:Math.round(row.maxBeatMs)}))
  assert.deepEqual(row.wire.filter(event => event.url && isExternal(event.url)), [])
  assert.ok(row.pages > 0)
  validate(row)
  return row
}

async function switchDraft(doc, ctx, sample) {
  await doc.page.evaluate(([key,saved])=>localStorage.setItem(key,JSON.stringify(saved)),[draft.key,samples[sample].saved])
  await doc.page.close()
  return prepared(ctx)
}

const noFontTransfer = row => assert.equal(row.fontBytes,0)

async function compareReference(reference) {
  for (const name of ['zh-stacked','bold-cross-page']) for (const throttle of [false,true]) {
    const prefix = throttle ? 'throttled-' : ''
    const current = await context(name)
    const doc = await prepared(current,throttle)
    await record(doc,name,prefix+'cold')
    await record(doc,name,prefix+'warm',noFontTransfer)
    await current.close()

    const baseline = await context(name)
    const page = await baseline.newPage()
    if (throttle) await enableThrottle(await baseline.newCDPSession(page))
    await page.goto(reference)
    await page.waitForFunction(()=>window.cvLab && document.querySelector('#resume-preview'))
    for (const cache of ['cold','warm']) {
      const result = await page.evaluate(async state=>{
        window.cvLab.preview(state)
        const start = performance.now()
        const {blob,layout,timings} = await window.cvLab.generate(false,{kind:'kit'})
        const end = performance.now()
        await new Promise(resolve=>setTimeout(resolve,95))
        const {tasks,beats,heap} = window.cvDPerformance
        const longTasks = tasks.filter(event=>event.time+event.ms>=start && event.time<=end)
        return {ms:end-start,timings,pages:layout.pages.length,pdfBytes:blob.size,tasks:longTasks,
          maxTaskMs:Math.max(0,...longTasks.map(event=>event.ms)),
          maxBeatMs:Math.max(0,...beats.filter(beat=>beat.end>=start&&beat.start<=end).map(beat=>beat.end-beat.start)),
          heap:heap.filter(event=>event.time>=start&&event.time<=end+50)}
      },samples[name].saved.state)
      const kind = 'c2-'+prefix+cache
      rows.push({sample:name,kind,...result})
      await writeFile(join(output,'performance.json'),JSON.stringify(rows,null,2))
      console.log(JSON.stringify({sample:name,kind,ms:Math.round(result.ms),pages:result.pages,
        maxTaskMs:result.maxTaskMs,maxBeatMs:Math.round(result.maxBeatMs)}))
    }
    await baseline.close()
  }
}

try {
  if (process.env.CV_PDF_REFERENCE_ORIGIN) {
    await compareReference(localOrigin(process.env.CV_PDF_REFERENCE_ORIGIN))
  } else {
  if (process.env.CV_PDF_PERF !== 'cache') for (const name of [
    'en-stacked','zh-stacked','ordinary-zh','rare-name-c2','bold-cross-page','historical-all-left',
  ]) {
    const ctx = await context(name)
    const doc = await prepared(ctx)
    await record(doc,name,'cold')
    await record(doc,name,'warm',noFontTransfer)
    await ctx.close()
  }
  if (process.env.CV_PDF_PERF !== 'live') {
    const ctx = await context('en-stacked')
    let doc = await prepared(ctx)
    await record(doc,'en-stacked','english',row=>assert.ok(!row.fontPaths.some(path=>path.includes('/cjk'))))
    doc = await switchDraft(doc,ctx,'zh-stacked')
    await record(doc,'zh-stacked','english-to-chinese',row=>assert.ok(row.fontPaths.some(path=>path.includes('/cjkCore'))))
    await record(doc,'zh-stacked','same-document',noFontTransfer)
    await doc.page.reload()
    await doc.page.locator('[data-draft-status="saved"]').waitFor()
    await record(doc,'zh-stacked','reload',noFontTransfer)
    const tab = await prepared(ctx)
    await record(tab,'zh-stacked','new-tab',noFontTransfer)
    await tab.page.close()
    await doc.page.close()
    doc = await prepared(ctx)
    await record(doc,'zh-stacked','reopen',noFontTransfer)

    doc = await switchDraft(doc,ctx,'rules')
    await record(doc,'rules','ordinary-to-rare',row=>{
      assert.ok(row.fontPaths.some(path=>/\/cjk-400\./.test(path)))
      assert.ok(!row.fontPaths.some(path=>path.includes('/cjkCore-400')))
    })
    doc = await switchDraft(doc,ctx,'regular-only')
    await record(doc,'regular-only','regular-only',row=>assert.ok(!row.fontPaths.some(path=>path.includes('-700'))))
    doc = await switchDraft(doc,ctx,'regular-plus-bold')
    await record(doc,'regular-plus-bold','regular-to-bold',noFontTransfer)
    await ctx.close()

    const weights = await context('regular-only')
    doc = await prepared(weights)
    await record(doc,'regular-only','cold-regular-only',row=>{
      assert.ok(row.fontPaths.some(path=>path.includes('/cjkCore-400')))
      assert.ok(!row.fontPaths.some(path=>path.includes('-700')))
    })
    doc = await switchDraft(doc,weights,'regular-plus-bold')
    await record(doc,'regular-plus-bold','demand-bold',row=>{
      assert.ok(row.fontPaths.some(path=>path.includes('/cjkCore-700')))
      assert.ok(!row.fontPaths.some(path=>path.includes('/cjkCore-400')))
    })
    await weights.close()

    for (const name of ['zh-stacked','bold-cross-page']) {
      const slow = await context(name)
      const slowDoc = await prepared(slow,true)
      await record(slowDoc,name,'throttled-cold')
      await record(slowDoc,name,'throttled-warm',noFontTransfer)
      await slow.close()
    }

    const revision = process.env.CV_PDF_REVISED_FONTS
    const testBuild = process.env.CV_PDF_SCRATCH_BUILD
    if (revision && testBuild) {
      const source = join(revision,'optimized-rev2.json')
      const target = join(testBuild,'pdf-fonts','manifest.json')
      const contents = await readFile(target)
      const original = JSON.parse(contents)
      const updated = JSON.parse(await readFile(source))
      const asset = updated['geist-400'].file
      assert.notEqual(original['geist-400'].file,asset)
      const revisionContext = await context('zh-stacked')
      const old = await prepared(revisionContext)
      await record(old,'zh-stacked','before-revision')
      await old.page.close()
      try {
        await copyFile(join(revision,asset),join(testBuild,'pdf-fonts','assets',asset))
        await copyFile(source,target)
        const newer = await prepared(revisionContext)
        await record(newer,'zh-stacked','hash-revision',row=>{
          assert.deepEqual(row.fontPaths,['/pdf-fonts/assets/'+asset])
          assert.equal(row.fontBytes,updated['geist-400'].bytes)
        })
      } finally {
        await writeFile(target,contents)
        await revisionContext.close()
      }
    }
  }
  }
} finally { await browser.close() }
