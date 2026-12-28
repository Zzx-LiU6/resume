import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import fixtures from '../cvflow-r0/fixtures/resumes.cjs'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import runtime from '../cvflow-r0/runtime.cjs'

const origin = runtime.localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3180')
const browser = await runtime.launch()
const evidence = {}
const order = (page) => page.locator('[data-section-id]').evaluateAll(nodes => nodes.map(n => n.dataset.sectionId))
const saved = draft.stored(fixtures.fixture('en'), {lang:'en'})
const png = (page, color) => page.evaluate((fill) => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 24
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = fill
  ctx.fillRect(0,0,24,24)
  return canvas.toDataURL()
}, color)
const input = (page) => page.locator('input[accept="image/*"]')
const set = (page, name, buffer) => input(page).setInputFiles({name,buffer,mimeType:'image/png'})
const pic = (page) => page.getByAltText('ID photo preview')

async function open(width) {
  const context = await browser.newContext({viewport:{width,height:820}, hasTouch:width<1024, isMobile:width<1024})
  await context.route('**/*', route => route.request().method()==='GET' && route.request().url().startsWith(origin+'/') ? route.continue() : route.abort())
  await context.addInitScript(([key, saved]) => localStorage.setItem(key,JSON.stringify(saved)),[draft.key,saved])
  const page = await context.newPage()
  await page.goto(origin)
  await page.locator('.resume-workspace:not([inert])').waitFor()
  return page
}

try {
  const page = await open(1440)
  const before = await order(page)
  const source = page.locator('[data-section-id=intro]')
  const target = page.locator('[data-section-id=work]')
  await source.dispatchEvent('dragstart')
  await target.dispatchEvent('dragenter')
  await source.dispatchEvent('dragend')
  const after = await order(page)
  assert.notDeepEqual(after,before)
  const grip = source.getByRole('button',{name:'Drag to reorder'})
  for (const key of ['Space','ArrowDown','Enter']) await grip.press(key)
  assert.deepEqual(await order(page),after)
  evidence.sort = {before, cancelledDragChangedOrder:after, keyboardDidNotSort:true}

  const old = await png(page,'red')
  const bytes = Buffer.from(old.split(',')[1],'base64')
  await set(page,'ok.png',bytes)
  await pic(page).waitFor()
  await set(page,'fake.png',Buffer.from('bad image'))
  await page.waitForFunction(() => document.querySelector('img[alt="ID photo preview"]').src.includes('YmFkIGltYWdl'))
  assert.equal(await pic(page).evaluate(n => n.naturalWidth),0)
  await set(page,'oversize.png',Buffer.concat([bytes, Buffer.alloc(10*1024*1024)]))
  await page.waitForFunction(() => document.querySelector('img[alt="ID photo preview"]').src.length>13_981_000)
  const acceptedOversize = await pic(page).evaluate(n=>n.src.length)
  await page.evaluate(() => {
    const read=FileReader.prototype.readAsDataURL
    FileReader.prototype.readAsDataURL=function(file) {
      if (file.name==='A.png') {
        const ready=this.onload
        this.onload=(e)=>setTimeout(()=>ready.call(this,e),200)
      }
      return read.call(this,file)
    }
  })
  const newer = await png(page,'blue')
  await set(page,'A.png',bytes)
  await set(page,'B.png',Buffer.from(newer.split(',')[1],'base64'))
  await page.waitForFunction(expected => document.querySelector('img[alt="ID photo preview"]').src===expected,newer)
  await page.waitForFunction(expected => document.querySelector('img[alt="ID photo preview"]').src===expected,old)
  evidence.photo={damagedAccepted:true,brokenImage:true,acceptedOversizeDataUrlChars:acceptedOversize,earlierSelectionOverwroteLatest:true}
  await page.context().close()

  const mobile = await open(390)
  const initial = await order(mobile)
  const handle = mobile.locator('[data-section-id=intro]').getByRole('button',{name:'Drag to reorder'})
  await handle.scrollIntoViewIfNeeded()
  const box=await handle.boundingBox()
  const cdp=await mobile.context().newCDPSession(mobile)
  const x=box.x+box.width/2,y=box.y+box.height/2
  const scrollBefore=await mobile.evaluate(()=>scrollY)
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]})
  for (const delta of [20,45,75,105]) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+delta}]})
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  assert.deepEqual(await order(mobile),initial)
  evidence.mobile={swipeOnHandleDidNotSort:true,scrollBefore,scrollAfter:await mobile.evaluate(()=>scrollY)}
  await mobile.context().close()
  await writeFile(join(runtime.output,'baseline.json'), JSON.stringify(evidence,null,2))
  console.log(evidence)
} finally { await browser.close() }
