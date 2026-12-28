import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import runtime from '../cvflow-r0/runtime.cjs'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import fixtures from '../cvflow-r0/fixtures/resumes.cjs'

const origin = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3181')
const fixturesDir = process.env.CV_R4C_FIXTURES || join(runtime.output, 'fixtures')
const browser = await runtime.launch()
const results = {}
const filter = new Set((process.env.CV_R4C_CASES || '').split(',').filter(Boolean))
const evidence = (name) => join(runtime.output, name)
await mkdir(evidence('exports'), { recursive:true })

const btn = (page, name) => page.getByRole('button', {name,exact:true})
const photoInput = (page) => page.getByLabel(/^(Choose photo|选择照片)$/)
const photoImage = (page) => page.getByAltText(/^(ID photo preview|证件照预览)$/)
const previewPaper = (page) => page.locator('#resume-preview')
const rows = (page) => page.locator('[data-section-id]')
const row = (page, type) => page.locator(`[data-section-id="${type}"]`)
const handle = (page, type) => row(page,type).locator('[data-sort-handle]')
const order = (page) => rows(page).evaluateAll(nodes => nodes.map(n => n.dataset.sectionId))
const stored = (page) => page.evaluate(key => JSON.parse(localStorage.getItem(key)).state, draft.key)
const screen = (page, name) => page.screenshot({path:evidence(name+'.png'),animations:'disabled'})
const answer = (page, ok = true) => page.once('dialog', dialog => ok ? dialog.accept() : dialog.dismiss())
const notice = (page, status) => page.locator(`[data-photo-status="${status}"]`).waitFor()
const backupFile = (page, saved) => page.getByLabel('Choose JSON backup').setInputFiles({
  name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    schemaVersion:1, exportedAt:'2026-01-02T03:04:05.000Z',state:saved,
  })),
})

async function scene(id, options, action) {
  if (filter.size && !filter.has(id)) return
  const { width=1440, lang='en', saved=draft.stored(fixtures.fixture(lang),{lang}), setup } = options
  const context = await browser.newContext({viewport:{width,height:900},isMobile:width<1024,hasTouch:width<1024,serviceWorkers:'block'})
  const external = [], errors = []
  try {
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin && route.request().method()==='GET') return route.continue()
      external.push(url.origin+url.pathname)
      return route.abort()
    })
    await context.addInitScript(([key,saved]) => {
      if (!localStorage.getItem(key) && !sessionStorage.getItem('r4c-seeded')) {
        localStorage.setItem(key,JSON.stringify(saved))
        sessionStorage.setItem('r4c-seeded','1')
      }
    },[draft.key,saved])
    if (setup) await context.addInitScript(setup)
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    page.on('pageerror',err=>errors.push(err.message))
    await page.goto(origin)
    await page.locator('.resume-workspace:not([inert])').waitFor()
    const detail = await action(page,context)
    assert.deepEqual(external,[])
    assert.deepEqual(errors,[])
    results[id] = {status:'PASS',...detail}
  } catch (error) {
    results[id] = {status:'FAIL', error:error.stack}
    process.exitCode = 1
  } finally {
    await context.close()
    await writeFile(evidence('browser-results.json'),JSON.stringify(results,null,2))
    console.log(id,results[id].status, results[id].error || '')
  }
}

async function point(locator, left = 0.5) {
  const box = await locator.boundingBox()
  return {x:Math.round(box.x+box.width*left),y:Math.round(box.y+box.height/2)}
}

async function startDrag(page, from, to) {
  await handle(page,from).scrollIntoViewIfNeeded()
  await row(page,to).scrollIntoViewIfNeeded()
  const start = await point(handle(page,from))
  const end = await point(row(page,to))
  await page.mouse.move(start.x,start.y)
  await page.mouse.down()
  await page.mouse.move(end.x,end.y,{steps:8})
}

const sortData = fixtures.fixture('en')
sortData.introBold = [{start:0,end:9}]
const sortDraft = draft.stored(sortData,{lang:'en',layout:'split'})
for (const item of sortDraft.state.sections) {
  if (['intro','work','project'].includes(item.type)) item.column='left'
  if (item.type==='skills') item.visible=false
}
const originalOrder = sortDraft.state.sections.map(({type})=>type)
const types = (page, selector) => previewPaper(page).locator(selector).evaluateAll(nodes => nodes.map(n => n.dataset.resumeSection))

await scene('desktop-sort',{saved:sortDraft},async (page)=>{
  await page.evaluate(() => {
    window.r4cWrites = 0
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function(key, value) {
      if (key === 'cvflow.resume.draft.v1') window.r4cWrites++
      return original.call(this,key,value)
    }
    document.addEventListener('pointerdown', event => { window.r4cPointer = event.pointerId })
  })
  for (const cancel of ['escape','outside','pointercancel','blur']) {
    await startDrag(page,'intro','work')
    await page.locator('[data-sort-destination]').waitFor()
    assert.deepEqual(await order(page),originalOrder)
    if (cancel==='escape') await page.keyboard.press('Escape')
    if (cancel==='outside') await page.mouse.move(1100,400)
    if (cancel==='blur') await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
    if (cancel==='pointercancel') await handle(page,'intro').evaluate(n=>n.dispatchEvent(new PointerEvent('pointercancel',{bubbles:true,pointerId:window.r4cPointer})))
    await page.mouse.up()
    assert.deepEqual(await order(page),originalOrder)
    assert.equal(await page.locator('[data-sort-destination]').count(),0)
  }
  await handle(page,'intro').press('Space')
  await handle(page,'intro').press('ArrowDown')
  await handle(page,'intro').press('Escape')
  assert.deepEqual(await order(page),originalOrder)
  assert.equal(await page.evaluate(()=>window.r4cWrites),0)

  await startDrag(page,'intro','work')
  await page.locator('[data-sort-destination]').waitFor()
  await page.mouse.up()
  assert.deepEqual((await order(page)).slice(0,3),['education','work','intro'])
  assert.deepEqual(await types(page,'.resume-sidebar [data-resume-section]'),['work','intro','project'])
  await handle(page,'intro').press('Enter')
  await handle(page,'intro').press('ArrowDown')
  await handle(page,'intro').press('ArrowDown')
  await screen(page,'keyboard-sort')
  await handle(page,'intro').press('Enter')
  const sorted = await order(page)
  assert.deepEqual(sorted.slice(0,5),['education','work','internship','project','intro'])
  assert.equal(await handle(page,'intro').evaluate(n=>document.activeElement===n),true)
  assert.deepEqual(await types(page,'.resume-sidebar [data-resume-section]'),['work','project','intro'])
  assert.equal(await previewPaper(page).locator('[data-resume-section=skills]').count(),0)
  await btn(page,'Single column').click()
  assert.deepEqual((await types(page,'[data-resume-section]')).slice(0,5),sorted.slice(0,5))
  await page.waitForFunction(([key,expected]) => JSON.parse(localStorage.getItem(key)).state.sections.map(s=>s.type).join()===expected.join(),[draft.key,sorted])
  await page.reload()
  await page.locator('.resume-workspace:not([inert])').waitFor()
  assert.deepEqual(await order(page),sorted)
  const download = page.waitForEvent('download')
  await btn(page,'Export JSON backup').click()
  const backup = JSON.parse(await readFile(await (await download).path(),'utf8'))
  assert.deepEqual(backup.state.data,sortData)
  assert.deepEqual(backup.state.sections.find(s=>s.type==='project'),sortDraft.state.sections.find(s=>s.type==='project'))
  answer(page)
  await backupFile(page,sortDraft.state)
  await page.waitForFunction(expected=>[...document.querySelectorAll('[data-section-id]')].map(n=>n.dataset.sectionId).join()===expected.join(),originalOrder)
  answer(page)
  await backupFile(page,backup.state)
  await page.waitForFunction(expected=>[...document.querySelectorAll('[data-section-id]')].map(n=>n.dataset.sectionId).join()===expected.join(),sorted)
  await startDrag(page,'education','internship')
  await page.locator('[data-sort-destination]').waitFor()
  answer(page)
  await backupFile(page,sortDraft.state)
  await page.waitForFunction(expected=>[...document.querySelectorAll('[data-section-id]')].map(n=>n.dataset.sectionId).join()===expected.join(),originalOrder)
  await page.mouse.up()
  assert.deepEqual(await order(page),originalOrder)
  return { sorted, cancellations:['escape','outside','pointercancel','blur','keyboard','document replacement'] }
})

for (const width of [320,390]) {
  const lang = width===390 ? 'en' : 'zh'
  await scene('touch-sort-'+width,{width,lang},async (page,context)=>{
    const cdp = await context.newCDPSession(page)
    await handle(page,'intro').scrollIntoViewIfNeeded()
    const nearby = await point(row(page,'intro'),0.45)
    const prior = await page.evaluate(()=>scrollY)
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[nearby]})
    for (const delta of [30,65,110]) {
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:nearby.x,y:nearby.y-delta}]})
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    await page.waitForFunction(prior=>scrollY!==prior,prior)
    assert.deepEqual(await order(page),originalOrder)
    // Reset the page to end the previous gesture's inertial scrolling before testing the handle.
    await page.reload()
    await row(page,'work').evaluate(n=>n.scrollIntoView({block:'center', behavior:'instant'}))
    for (const action of ['touchCancel','touchEnd']) {
      const start = await point(handle(page,'intro'))
      const end = await point(row(page,'work'))
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]})
      for (const ratio of [.2,.45,.75,1]) {
        await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
          {x:start.x+(end.x-start.x)*ratio,y:start.y+(end.y-start.y)*ratio},
        ]})
      }
      await row(page,'work').locator(':scope[data-sort-destination]').waitFor()
      if (action==='touchEnd') await screen(page,'touch-sort-'+width)
      await cdp.send('Input.dispatchTouchEvent',{type:action,touchPoints:[]})
      if (action==='touchCancel') assert.deepEqual(await order(page),originalOrder)
    }
    assert.deepEqual((await order(page)).slice(0,3),['education','work','intro'])
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
  })
}

const file = (name) => join(fixturesDir,name)
const upload = async (page, name, state='saved') => {
  const started = Date.now()
  await photoInput(page).setInputFiles(file(name))
  await notice(page,state)
  return Date.now()-started
}
const originalBytes = (name) => readFile(file(name))
const photoData = (page) => photoImage(page).getAttribute('src')
const bytesOf = (url) => Buffer.from(url.split(',')[1],'base64')

async function sampleImage(page) {
  return photoImage(page).evaluate(async node => {
    await node.decode()
    const canvas = document.createElement('canvas')
    canvas.width = node.naturalWidth
    canvas.height = node.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(node,0,0)
    const at = (x,y) => Array.from(ctx.getImageData(Math.floor(x*canvas.width),Math.floor(y*canvas.height),1,1).data)
    return {width:canvas.width,height:canvas.height,corner:at(.02,.02),center:at(.5,.4),end:at(.95,.95)}
  })
}

await scene('photo-format-and-compression',{}, async page => {
  const measurements = []
  for (const [name, dimensions, mime, original] of [
    ['small.jpg',[72,48],'jpeg',true],
    ['small.png',[72,48],'png',true],
    ['small.webp',[72,48],'webp',true],
    ['transparent.png',[1200,750],'png',false],
    ['oriented-2.jpg',[1200,600],'jpeg',false],
    ['oriented-6.jpg',[600,1200],'jpeg',false],
    ['10mib.png',[72,48],'jpeg',false],
    ['40mp.png',[1200,750],'jpeg',false],
  ]) {
    const elapsedMs = await upload(page,name)
    const url = await photoData(page)
    const image = await sampleImage(page)
    assert.deepEqual([image.width,image.height],dimensions)
    assert.ok(url.startsWith(`data:image/${mime};base64,`))
    const input = await originalBytes(name)
    if (original) assert.deepEqual(bytesOf(url),input)
    if (name==='transparent.png') {
      assert.equal(image.corner[3],0)
      assert.ok(image.center[3]>0 && image.center[3]<255)
      await photoImage(page).scrollIntoViewIfNeeded()
      await screen(page,'photo-transparency')
    }
    if (name==='oriented-6.jpg') {
      assert.ok(image.corner[0]>180 && image.end[2]>150)
      await photoImage(page).scrollIntoViewIfNeeded()
      await screen(page,'photo-orientation')
    }
    if (name==='oriented-2.jpg') assert.ok(image.corner[2]>150 && image.end[0]>180)
    assert.equal((await stored(page)).data.personal.photo,url)
    measurements.push({name,bytesIn:input.length,bytesOut:bytesOf(url).length,output:dimensions,mime,elapsedMs})
  }
  return {measurements}
})

function controlPhoto() {
  const decode = window.createImageBitmap.bind(window)
  const arrayBuffer = File.prototype.arrayBuffer
  const toBlob = HTMLCanvasElement.prototype.toBlob
  const setItem = Storage.prototype.setItem
  window.r4cDecodeCount = 0
  File.prototype.arrayBuffer = function() {
    if (window.r4cReadError) return Promise.reject(new DOMException('simulated read error','NotReadableError'))
    return arrayBuffer.call(this)
  }
  window.createImageBitmap = function(bitmap, options) {
    window.r4cDecodeCount++
    if (window.r4cHold) {
      window.r4cHold = false
      return new Promise((resolve,reject) => {
        window.r4cRelease = () => {
          window.r4cRelease = null
          return decode(bitmap,options).then(resolve,reject)
        }
      })
    }
    if (window.r4cDecodeError) return Promise.reject(new Error('simulated decode error'))
    return decode(bitmap,options)
  }
  HTMLCanvasElement.prototype.toBlob = function(callback,...options) {
    if (window.r4cEncodeError) return callback(null)
    return toBlob.call(this,callback,...options)
  }
  Storage.prototype.setItem = function(key,value) {
    if (window.r4cQuota && key==='cvflow.resume.draft.v1') throw new DOMException('simulated quota','QuotaExceededError')
    return setItem.call(this,key,value)
  }
}

await scene('photo-failures',{width:320,lang:'zh',setup:controlPhoto}, async page => {
  await upload(page,'small.jpg')
  const original = await photoData(page)
  for (const [name,state] of [
    ['over-10mib.png','size'],['over-10mib-padded.jpg','size'],['over-40mp.png','pixels'],
    ['unsupported.svg','format'],['animated.gif','format'],['animated.png','animation'],['animated.webp','animation'],
  ]) {
    const reads = await page.evaluate(()=>window.r4cDecodeCount)
    await upload(page,name,state)
    assert.equal(await page.evaluate(()=>window.r4cDecodeCount),reads)
    assert.equal(await photoData(page),original)
  }
  await page.evaluate(()=>{window.r4cReadError=true})
  const reads = await page.evaluate(()=>window.r4cDecodeCount)
  await upload(page,'small.jpg','read')
  assert.match(await page.locator('[data-photo-status=read]').innerText(),/无法读取选中的文件/)
  assert.equal(await page.evaluate(()=>window.r4cDecodeCount),reads)
  assert.equal(await photoData(page),original)
  await page.evaluate(()=>{window.r4cReadError=false})
  await upload(page,'broken.png','decode')
  assert.match(await page.locator('[data-photo-status=decode]').innerText(),/原照片已保留/)
  await page.locator('[data-photo-status=decode]').scrollIntoViewIfNeeded()
  await screen(page,'photo-error-320-zh')
  await page.evaluate(()=>{window.r4cDecodeError=true})
  await upload(page,'small.png','decode')
  await page.evaluate(()=>{window.r4cDecodeError=false;window.r4cEncodeError=true})
  await upload(page,'transparent.png','encode')
  await page.evaluate(()=>{window.r4cEncodeError=false;window.r4cQuota=true})
  await upload(page,'small.png','storage')
  assert.equal(await photoData(page),original)
  assert.equal((await stored(page)).data.personal.photo,original)
  await page.evaluate(()=>{window.r4cQuota=false})
  await upload(page,'fake.jpg')
  assert.ok((await photoData(page)).startsWith('data:image/png;base64,'))
  assert.deepEqual(bytesOf(await photoData(page)),await originalBytes('small.png'))
  assert.notEqual(await photoData(page),original)
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),320)
})

const noticeCount=(page,state)=>page.locator(`[data-photo-status="${state}"]`).count()
const storedIfPresent=(page)=>page.evaluate(key=>JSON.parse(localStorage.getItem(key))?.state,draft.key)

await scene('photo-races-and-draft',{width:390,setup:controlPhoto}, async page => {
  await upload(page,'small.png')
  const initial = await photoData(page)
  const hold = async (name) => {
    await page.evaluate(()=>{window.r4cHold=true})
    await photoInput(page).setInputFiles(file(name))
    await page.waitForFunction(()=>!!window.r4cRelease)
    await notice(page,'processing')
  }
  const release = () => page.evaluate(()=>window.r4cRelease())
  await hold('oriented-6.jpg')
  await page.getByRole('textbox',{name:'Full Name'}).fill('Edited during photo processing')
  await page.getByRole('tab',{name:'Preview résumé'}).click()
  await btn(page,'Appearance').click()
  await btn(page.getByRole('dialog'),'Done').click()
  assert.equal(await previewPaper(page).getByAltText('ID photo').getAttribute('src'),initial)
  await page.getByRole('tab',{name:'Edit résumé'}).click()
  await upload(page,'small.webp')
  const latest = await photoData(page)
  assert.notEqual(latest,initial)
  assert.equal((await stored(page)).data.personal.fullName,'Edited during photo processing')
  await release()
  assert.equal(await photoData(page),latest)
  await upload(page,'small.webp')
  assert.equal(await photoData(page),latest)

  await hold('oriented-6.jpg')
  await upload(page,'broken.png','decode')
  await release()
  assert.equal(await photoData(page),latest)
  await page.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await photoData(page),latest)
  await hold('oriented-6.jpg')
  answer(page,false)
  await btn(page,'Remove photo').click()
  await notice(page,'processing')
  assert.equal(await photoData(page),latest)
  answer(page)
  await btn(page,'Remove photo').click()
  await release()
  await notice(page,'removed')
  assert.equal(await photoImage(page).count(),0)
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).state.data.personal.photo==='',draft.key)

  const historical = structuredClone(sortDraft.state)
  const old = 'data:image/jpeg;base64,'+(await originalBytes('oriented-6.jpg')).toString('base64')
  historical.data.personal.photo = old
  await hold('small.webp')
  answer(page)
  await backupFile(page,historical)
  await page.waitForFunction(value=>document.querySelector('img[alt="ID photo preview"]')?.src===value,old)
  await release()
  await page.getByText('Show ID photo',{exact:true}).click()
  await page.getByRole('tab',{name:'Preview résumé'}).click()
  assert.equal(await previewPaper(page).getByAltText('ID photo').count(),0)
  await page.getByRole('tab',{name:'Edit résumé'}).click()
  await page.getByText('Show ID photo',{exact:true}).click()
  await photoImage(page).waitFor()
  assert.equal(await photoData(page),old)
  await btn(page,'Appearance').click()
  await btn(page.getByRole('dialog'),'Theme Sky Blue').click()
  await btn(page.getByRole('dialog'),'Done').click()
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).state.themeId==='sky',draft.key)
  await page.reload()
  await photoImage(page).waitFor()
  assert.equal(await photoData(page),old)
  const download=page.waitForEvent('download')
  await btn(page,'Export JSON backup').click()
  const back=JSON.parse(await readFile(await (await download).path(),'utf8'))
  assert.equal(back.state.data.personal.photo,old)
  await photoImage(page).scrollIntoViewIfNeeded()
  await screen(page,'photo-390-en')

  for (const action of ['Load local draft','New Blank Résumé','Clear local draft']) {
    await hold('small.webp')
    if (action==='New Blank Résumé') {
      await btn(page,action).click()
      await btn(page.getByRole('dialog'),'Create Blank').click()
    } else {
      if (action === 'Clear local draft') answer(page)
      await btn(page,'More draft actions').click()
      await page.getByRole('menuitem',{name:action,exact:true}).click()
    }
    await release()
    assert.equal(await noticeCount(page,'processing'),0)
    assert.notEqual((await storedIfPresent(page))?.data.personal.photo,latest)
  }
})


function gateWriter() {
  const Native = Worker
  window.Worker = class extends Native {
    constructor(url, options) {
      super(url, options)
      this.writer = options?.name
    }
    postMessage(data, transfer) {
      const writing = (this.writer==='cvflow-pdf' && data.type==='write')
        || (this.writer==='cvflow-pptx' && data.pages)
      if (writing && window.r4cPause) {
        window.r4cPause=false
        window.r4cResume=()=>super.postMessage(data,transfer)
        return
      }
      return super.postMessage(data,transfer)
    }
  }
}

async function startExport(page,format) {
  const download = page.waitForEvent('download',{timeout:45000})
  if (format==='pdf') await btn(page,'Export PDF').click()
  else {
    await btn(page,'Export').click()
    await btn(page,'PPTX presentation').click()
  }
  return {download}
}
const finish=async ({download}, name) => (await download).saveAs(evidence('exports/'+name))

await scene('actual-export',{saved:sortDraft,setup:gateWriter},async page=>{
  await handle(page,'intro').press('Space')
  for (let i=0;i<4;i++) await handle(page,'intro').press('ArrowDown')
  await handle(page,'intro').press('Enter')
  await upload(page,'transparent.png')
  await page.evaluate(()=>{window.r4cPause=true})
  let job = await startExport(page,'pdf')
  await page.waitForFunction(()=>!!window.r4cResume)
  const oriented = await originalBytes('oriented-6.jpg')
  await photoInput(page).setInputFiles({
    name:'portrait.JPG', mimeType:'image/pjpeg', buffer:Buffer.concat([oriented,Buffer.alloc(64)]),
  })
  await notice(page,'saved')
  await page.evaluate(()=>window.r4cResume())
  await finish(job,'frozen-transparent.pdf')
  await page.getByText('Show ID photo',{exact:true}).click()
  await finish(await startExport(page,'pdf'),'hidden.pdf')

  await page.getByText('Show ID photo',{exact:true}).click()
  await page.evaluate(()=>{window.r4cResume=null;window.r4cPause=true})
  job=await startExport(page,'pptx')
  await page.waitForFunction(()=>!!window.r4cResume)
  answer(page)
  await btn(page,'Remove photo').click()
  await notice(page,'removed')
  await page.evaluate(()=>window.r4cResume())
  await finish(job,'frozen-oriented.pptx')
  await finish(await startExport(page,'pptx'),'deleted.pptx')
  return {files:['frozen-transparent.pdf','hidden.pdf','frozen-oriented.pptx','deleted.pptx']}
})

await browser.close()
