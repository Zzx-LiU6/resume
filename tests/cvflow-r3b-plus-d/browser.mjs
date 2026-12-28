import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectResume } from '../../lib/resume-display.ts'
import { resumeExportFilename } from '../../lib/resume-export-filename.ts'
import { THEMES } from '../../lib/resume-types.ts'
import { button, launch, mockURL, open, origin, output, paper, storage } from '../cvflow-r3b-plus-b/runtime.mjs'
import draft from '../cvflow-r0/fixtures/draft-v1.cjs'
import { samples } from './fixtures.mjs'

const selected = new Set((process.env.CV_PDF_CASES || '').split(',').filter(Boolean))
const mode = process.env.CV_PDF_MODE || 'files'
const browser = await launch()
const results = {}
const files = ['zh-stacked','en-stacked','ordinary-zh','ordinary-en','rules','unicode-c2',
  'left-long','right-long','both-long','bold-cross-page','historical-all-left','historical-80','historical-100',
  'historical-no-photo','zh-long','personal-stacked-overflow','personal-both-lanes','personal-edge-fit','personal-edge-over','personal-three-pages',
  'all-right-no-name','explicit-right-no-personal','filtered-no-personal','two-long-skill-cards','boundary-80',
  'name-zh','name-empty','name-invalid','rare-name-c2','emoji-single',
  ...['classic','blue','gray','dark','mint','coffee','sky','minimal'].map(name=>`theme-${name}`),
  'emoji','emoji-skin','uncovered','lone-surrogate','unsupported-name-c2','grapheme-guard','page-guard','zero-width-format']
const errorText = {
  PDF_FONT_UNSUPPORTED: /Some characters are not supported|部分字符暂不支持/,
  PDF_RESOURCE_LIMIT: /exceeds the local PDF processing limit|超过本地 PDF/,
}
for (const dir of ['pdf','plan','preview']) await mkdir(join(output,dir),{recursive:true})

async function run(name, test) {
  if (selected.size && !selected.has(name)) return
  try {
    results[name] = { status:'PASS', ...await test() }
    console.log(name, 'PASS')
  } catch (error) {
    results[name] = { status:'FAIL', error: String(error.stack ?? error) }
    console.error(name, error)
    process.exitCode=1
  } finally {
    await writeFile(join(output,'browser-results.json'),JSON.stringify(results,null,2))
  }
}

async function scene(saved, fn, options={}) {
  const context = await browser.newContext({
    viewport: { width: options.width || 1440, height: 1050 }, acceptDownloads: true, serviceWorkers: 'block',
  })
  const requests = []
  const errors = []
  const downloadNames = []
  const aiRequests = []
  await context.route('**/*', async route=>{
    const url = route.request().url()
    if (options.mock && url === options.mock.url) {
      const request=route.request().postDataJSON()
      aiRequests.push(request)
      return route.fulfill({json:{version:2,requestId:request.requestId,changes:options.mock.changes}})
    }
    return url.startsWith(origin+'/') ? route.continue() : route.abort()
  })
  context.on('request', req=>requests.push({ url:req.url(), method:req.method(), type:req.resourceType(), hasBody:req.postData()!==null }))
  await context.addInitScript(({key, fixture, fault})=>{
    if (!localStorage.getItem(key) && fixture) localStorage.setItem(key,JSON.stringify(fixture))
    const verification = { print:0, starts:0, writes:0, plan:null, cancellations:0, lateResults:0 }
    window.cvDTest = verification
    window.print = () => { verification.print++ }
    const WorkerClass = window.Worker
    window.Worker = fault==='missing' ? undefined : class extends WorkerClass {
      constructor(url, options) {
        super(url,options)
        verification.starts++
        this.addEventListener('message',({data})=>{ if(data.late) verification.lateResults++ })
      }
      postMessage(data, options) {
        if (data.type === 'write') {
          verification.writes++
          verification.plan = data.plan
          if(verification.pauseWrite){
            verification.resumeWrite=()=>{
              verification.pauseWrite=false
              verification.resumeWrite=undefined
              super.postMessage(data,options)
            }
            return
          }
          if (verification.cancelOnWrite) {
            verification.cancelOnWrite=false
            setTimeout(()=>[...document.querySelectorAll('button')].find(el=>el.getAttribute('aria-label')==='Cancel PDF export')?.click(),10)
          }
        }
        return super.postMessage(data,options)
      }
      terminate() {
        verification.cancellations++
        if (fault !== 'late') super.terminate()
      }
    }
  }, {key:draft.key,fixture:saved,fault:options.fault})
  const page = await context.newPage()
  page.setDefaultTimeout(14000)
  page.on('pageerror', error=>errors.push(error.message))
  page.on('download', file=>downloadNames.push(file.suggestedFilename()))
  try {
    if (options.prepare) await options.prepare(page)
    await open(page)
    if (saved) await page.locator('[data-draft-status="saved"]').waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(requests.some(r=>/pdf-worker\.js|\/pdf-fonts\//.test(r.url)),false,'PDF resources loaded eagerly')
    const result=await fn(page,{requests,downloadNames,aiRequests})
    assert.deepEqual(errors,[])
    const unexpected=requests.filter(r=>!r.url.startsWith(origin+'/') && r.url!==options.mock?.url)
    const allowedLocal = requests.filter(r=>r.url.startsWith(origin+'/') && (r.method!=='GET'||r.hasBody))
    assert.deepEqual(unexpected,[])
    assert.deepEqual(allowedLocal,[])
    return { ...result, viewport:options.width || 1440, requests, aiRequests:aiRequests.length, downloadNames }
  } finally { await context.close() }
}

const langOf = saved => saved.state.lang
const pdfButton = (page,lang) => button(page,lang==='zh'?'导出 PDF':'Export PDF')
const menu = (page,lang) => button(page,lang==='zh'?'导出':'Export')
const cancelButton = (page,lang) => button(page,lang==='zh'?'取消 PDF 导出':'Cancel PDF export')
const printButton = (page,lang) => button(page,lang==='zh'?'兼容打印':'Browser printing')
const busy = page => page.locator('header button[aria-busy=true]')
const state = page => page.evaluate(()=>window.cvDTest)
const cleanMeasurement = async page => {
  await page.locator('.pdf-measurement').waitFor({state:'detached'})
  assert.equal(await page.locator('#resume-preview').count(),1)
}

async function saveFile(page,name,saved,expected,action) {
  const lang=langOf(saved)
  const before=performance.now()
  const pending=page.waitForEvent('download',{timeout:60000})
  await pdfButton(page,lang).click()
  if (action) await action()
  const file=await pending
  const filename=resumeExportFilename(saved.state.data.personal.fullName,'pdf')
  assert.equal(file.suggestedFilename(),expected.filename || filename)
  await file.saveAs(join(output,'pdf',name+'.pdf'))
  const session=await state(page)
  assert.ok(session.plan,name)
  assert.equal(session.print,0)
  await idle(page,lang)
  await cleanMeasurement(page)
  const projected=projectResume({...saved.state,showBirthDate:saved.state.showBirthDate??false})
  const theme = THEMES.find(t=>t.id===saved.state.themeId).vars
  await writeFile(join(output,'plan',name+'.json'),JSON.stringify({ layout:session.plan,projected,expected:{ ...expected,
    theme:{paper:theme.paper,tagBg:theme.tagBg,subtle:theme.subtle},
    sidebar:saved.state.layout==='split' && Boolean(
      projected.personal.fullName||projected.personal.jobIntention||projected.personal.photo||
      projected.personal.contacts.length||projected.sections.some(section=>section.column==='left')),
  },fixture:saved.state }))
  return { filename, pages:session.plan.pages.length, ms:performance.now()-before,writes:session.writes }
}

async function idle(page,lang) {
  await pdfButton(page,lang).waitFor()
  assert.equal(await pdfButton(page,lang).isEnabled(),true)
}

function delayed() {
  let resolve
  const promise = new Promise(done=>{resolve=done})
  return {promise,release:()=>resolve()}
}

function delayManifest() {
  const requested=delayed(), pending=delayed()
  return { requested,release:pending.release,
    prepare:page=>page.route('**/pdf-fonts/manifest.json',async route=>{
      requested.release()
      await pending.promise
      await route.continue().catch(()=>{})
    }) }
}

async function saveJson(page,lang) {
  const ready=page.waitForEvent('download')
  await button(page,lang==='zh'?'导出 JSON':'Export JSON').click()
  const backup=await ready
  return JSON.parse(await readFile(await backup.path(),'utf8')).state
}

try {
  if (mode==='files') for (const name of files) await run(name,async()=>{
    const fixture=samples[name]
    assert.ok(fixture,name)
    const {saved,expected}=fixture
    const lang=langOf(saved)
    return scene(saved,async(page,{downloadNames,requests})=>{
      const before=await storage(page)
      if (expected.error) {
        await pdfButton(page,lang).click()
        await page.getByRole('alert').filter({hasText:errorText[expected.error]}).waitFor({timeout:45000})
        if (expected.codePoint) await page.getByRole('alert').filter({hasText:expected.codePoint}).waitFor()
        if (name==='unsupported-name-c2') await page.getByRole('alert').filter({hasText:'姓名'}).waitFor()
        await idle(page,lang)
        await cleanMeasurement(page)
        assert.deepEqual(downloadNames,[])
        assert.equal((await state(page)).print,0)
        assert.equal(await storage(page),before)
        return { expectedFailure:expected.error }
      }
      if (['historical-all-left','theme-dark','theme-sky','theme-coffee','rules','ordinary-zh','ordinary-en','zh-stacked','both-long','personal-edge-fit'].includes(name)) {
        await paper(page).screenshot({path:join(output,'preview',name+'.png'),style:'header.no-print {visibility:hidden}'})
      }
      const result=await saveFile(page,name,saved,{...expected,
        ...(name==='historical-all-left'&&{pages:8}),
        ...(name==='bold-cross-page'&&{pages:8}),
        ...(name==='rules'&&{bold:['BOLDMARK']}),
      })
      assert.equal(await storage(page),before)
      if (name==='en-stacked') assert.equal(requests.some(r=>r.url.includes('/cjk')),false)
      if (name==='historical-all-left') result.savedFixtureSha256=createHash('sha256').update(JSON.stringify(saved)).digest('hex')
      return result
    })
  })

  if (mode==='interaction') {
    for (const width of [320,390,1440]) await run('viewport-'+width,async()=>scene(samples['en-stacked'].saved,async(page)=>{
      const before=await saveJson(page,'en')
      const gate=delayed()
      await page.route('**/pdf-fonts/manifest.json',async route=>{ await gate.promise; await route.continue() })
      const pending=page.waitForEvent('download',{timeout:45000})
      void pending.catch(()=>{})
      await pdfButton(page,'en').focus()
      await page.keyboard.press('Enter')
      await busy(page).waitFor()
      assert.equal(await busy(page).getAttribute('aria-busy'),'true')
      assert.equal(await busy(page).isEnabled(),false)
      await busy(page).evaluate(el=>el.click())
      await menu(page,'en').click()
      assert.equal(await page.getByRole('button',{name:/^PPTX presentation/}).isEnabled(),false)
      const panel = await page.locator('#export-options').boundingBox()
      assert.ok(panel && panel.x >= 0 && panel.x + panel.width <= width)
      await page.keyboard.press('Escape')
      assert.equal(await menu(page,'en').getAttribute('aria-expanded'),'false')
      gate.release()
      const file=await pending
      assert.equal(file.suggestedFilename(),'CVFlow-Synthetic Name.pdf')
      await idle(page,'en')
      await cleanMeasurement(page)
      assert.equal((await state(page)).writes,1)
      assert.equal((await state(page)).print,0)
      assert.deepEqual(await saveJson(page,'en'),before)
      await menu(page,'en').click()
      await printButton(page,'en').click()
      assert.equal((await state(page)).print,1)
      if(width===320) await page.screenshot({path:join(output,'mobile-320.png')})
      return {keyboard:true,backupUnchanged:true}
    },{width}))

    await run('cancel-restart',async()=>scene(samples['bold-cross-page'].saved,async(page,{downloadNames})=>{
      const gate=delayed()
      const requested=delayed()
      let first=true
      await page.route('**/pdf-fonts/assets/**',async route=>{
        if(first){first=false; requested.release(); await gate.promise}
        await route.continue().catch(()=>{})
      })
      const before=await storage(page)
      await pdfButton(page,'en').click()
      await requested.promise
      await cancelButton(page,'en').click()
      await idle(page,'en')
      assert.deepEqual(downloadNames,[])
      const next=page.waitForEvent('download')
      await pdfButton(page,'en').click()
      gate.release()
      await next
      await cleanMeasurement(page)
      assert.equal(await storage(page),before)
      assert.equal((await state(page)).writes,1)
      assert.equal(downloadNames.length,1)
      return {writes:1,draftUnchanged:true}
    }))

    await run('font-retry',async()=>scene(samples['zh-stacked'].saved,async(page,{downloadNames})=>{
      const fail='**/pdf-fonts/assets/cjkCore-400*.part'
      await page.route(fail, route=>route.fulfill({status:503,body:'Synthetic font miss'}))
      const before=await storage(page)
      await pdfButton(page,'zh').click()
      await page.getByRole('alert').filter({hasText:'本地 PDF 字体加载失败'}).waitFor()
      await idle(page,'zh')
      await cleanMeasurement(page)
      assert.deepEqual(downloadNames,[])
      assert.equal((await state(page)).print,0)
      await printButton(page,'zh').click()
      assert.equal((await state(page)).print,1)
      await page.unroute(fail)
      const next=page.waitForEvent('download')
      await pdfButton(page,'zh').click()
      await next
      assert.equal(await storage(page),before)
      return {retry:true,explicitCompatibilityPrint:true}
    }))

    for(const [type,message] of [
      ['missing','This browser cannot run PDF export'],
      ['init','The PDF generator could not start'],
      ['write','The PDF could not be generated'],
      ['download','The PDF download could not start'],
    ]) await run('error-'+type,async()=>scene(samples['en-stacked'].saved,async(page,{downloadNames})=>{
      if(type==='init') await page.route('**/pdf-worker.js',route=>route.abort())
      if(type==='write') await page.route('**/pdf-worker.js',route=>route.fulfill({
        contentType:'text/javascript',
        body:`self.onmessage=({data})=>postMessage(data.type==='ready'?{id:data.id,type:'ready'}:{id:data.id,type:'error',failure:{code:'PDF_WRITE_FAILED'}})`,
      }))
      if(type==='download') await page.evaluate(()=>{
        const create=URL.createObjectURL
        URL.createObjectURL=blob=>{
          if (blob.type==='application/pdf') throw new Error('Synthetic URL failure')
          return create(blob)
        }
      })
      const before=await storage(page)
      await pdfButton(page,'en').click()
      await page.getByRole('alert').filter({hasText:message}).waitFor()
      await idle(page,'en')
      await cleanMeasurement(page)
      assert.equal(await storage(page),before)
      assert.deepEqual(downloadNames,[])
      assert.equal((await state(page)).print,0)
      return {expectedFailure:type}
    },{fault:type==='missing'?'missing':undefined}))

    await run('cancel-real-write',async()=>scene(samples['bold-cross-page'].saved,async(page,{downloadNames})=>{
      await page.evaluate(()=>{window.cvDTest.cancelOnWrite=true})
      await pdfButton(page,'en').click()
      await page.getByRole('status').filter({hasText:'PDF export cancelled.'}).waitFor()
      assert.equal((await state(page)).writes,1)
      assert.equal((await state(page)).cancellations,1)
      assert.deepEqual(downloadNames,[])
      await cleanMeasurement(page)
      const next=page.waitForEvent('download')
      await pdfButton(page,'en').click()
      await next
      assert.equal(downloadNames.length,1)
      return {cancelledRealWriter:true}
    }))

    await run('late-worker',async()=>scene(samples['en-stacked'].saved,async(page,{downloadNames})=>{
      let workers=0
      await page.route('**/pdf-worker.js',route=>{
        if(++workers!==1)return route.continue()
        return route.fulfill({contentType:'text/javascript',body:`
          self.onmessage=({data})=>{
            if(data.type==='ready')postMessage({id:data.id,type:'ready'})
            else setTimeout(()=>postMessage({id:data.id,type:'pdf',late:true,blob:new Blob(['Late result'],{type:'application/pdf'})}),700)
          }
        `})
      })
      await pdfButton(page,'en').click()
      await page.waitForFunction(()=>window.cvDTest.writes===1)
      await cancelButton(page,'en').click()
      await idle(page,'en')
      const next=page.waitForEvent('download')
      await pdfButton(page,'en').click()
      await next
      await page.waitForFunction(()=>window.cvDTest.lateResults===1)
      await cleanMeasurement(page)
      assert.equal(downloadNames.length,1)
      assert.equal((await state(page)).cancellations,1)
      return {ignoredOldWorker:true}
    },{fault:'late'}))
  }

  if (mode==='snapshot') {
    for (const kind of ['edit','blank','import','load','clear']) await run('snapshot-'+kind,async()=>{
      const saved=structuredClone(samples['en-stacked'].saved)
      saved.state.data.personal.fullName='Frozen Snapshot'
      saved.state.data.intro='FrozenBody FrozenBold'
      saved.state.data.introBold=[{start:11,end:21}]
      const gate=delayManifest()
      return scene(saved,async(page)=>{
        const result=await saveFile(page,'snapshot-'+kind,saved,
          {pages:1,markers:['Frozen Snapshot','FrozenBody','FrozenBold'],bold:['FrozenBold'],absent:['Replacement Name','ReplacementBody']},async()=>{
          await gate.requested.promise
          if(kind==='edit') {
            await page.getByRole('textbox',{name:/Full Name/i}).fill('Replacement Name')
            await button(page,'Theme Midnight').click()
            await button(page,'Two columns').click()
            assert.equal(await paper(page).getAttribute('data-resume-theme'),'dark')
            assert.equal(await paper(page).getAttribute('data-resume-layout'),'split')
            await page.getByLabel('Self Introduction column').selectOption('left')
            await button(page,'Self Introduction').click()
            const intro=page.getByRole('textbox',{name:'Introduction text'})
            await intro.fill('ReplacementBody editable')
            await intro.evaluate(input=>input.setSelectionRange(0,15))
            await intro.press('Control+b')
            assert.equal(await paper(page).getByText('ReplacementBody',{exact:true}).evaluate(node=>node.parentElement.closest('strong')!==null||node.matches('strong')),true)
            const editor=await intro.evaluate(input=>({start:input.selectionStart,end:input.selectionEnd}))
            gate.release()
            await page.waitForFunction(()=>window.cvDTest.writes===1)
            assert.equal(await intro.evaluate(input=>document.activeElement===input),true)
            assert.deepEqual(await intro.evaluate(input=>({start:input.selectionStart,end:input.selectionEnd})),editor)
          } else if(kind==='blank') {
            await button(page,'New Blank Résumé').click()
            const dialog=page.getByRole('dialog')
            await dialog.getByRole('button',{name:/^Create/}).click()
            assert.equal(await page.getByRole('textbox',{name:/Full Name/i}).inputValue(),'')
          } else if(kind==='clear') {
            page.once('dialog',dialog=>dialog.accept())
            await button(page,'Clear Draft').click()
            await page.locator('[data-draft-status="cleared"]').waitFor()
            assert.equal(await storage(page),null)
          } else {
            const incoming=structuredClone(saved.state)
            incoming.data.personal.fullName='Replacement Name'
            incoming.data.intro='ReplacementBody'
            incoming.data.introBold=undefined
            incoming.themeId='dark'
            incoming.layout='split'
            page.once('dialog',dialog=>dialog.accept())
            if(kind==='load') {
              await page.evaluate(([key,newDraft])=>localStorage.setItem(key,JSON.stringify(newDraft)),
                [draft.key,{...saved,state:incoming}])
              await button(page,'Load Draft').click()
            } else {
              await page.getByLabel('Choose JSON backup').setInputFiles({
                name:'replacement.json',mimeType:'application/json',
                buffer:Buffer.from(JSON.stringify({schemaVersion:1,exportedAt:saved.savedAt,state:incoming})),
              })
            }
            await paper(page).getByText('Replacement Name',{exact:true}).waitFor()
          }
          gate.release()
        })
        if (kind==='clear') {
          assert.equal(await storage(page),null)
        } else if (kind==='blank') {
          assert.equal(JSON.parse(await storage(page)).state.data.personal.fullName,'')
        } else {
          assert.equal(await page.getByRole('textbox',{name:/Full Name/i}).inputValue(),'Replacement Name')
          const current={...saved,state:await saveJson(page,'en')}
          assert.equal(current.state.themeId,'dark')
          assert.equal(current.state.layout,'split')
          result.next = await saveFile(page,'snapshot-'+kind+'-next',current,
            {pages:1,markers:['Replacement Name','ReplacementBody'],absent:['Frozen Snapshot','FrozenBody','FrozenBold'],
              ...(kind==='edit'&&{bold:['ReplacementBody']})})
        }
        return result
      },{prepare:gate.prepare})
    })
    await run('snapshot-ai-apply-and-undo',async()=>{
      const saved=structuredClone(samples['en-stacked'].saved)
      saved.state.data.intro='FrozenIntro ExactBeforeAI'
      saved.state.data.introBold=[{start:0,end:11}]
      const change='Approved AI copy'
      const gate=delayManifest()
      return scene(saved,async(page,{aiRequests})=>{
        const before=await saveFile(page,'snapshot-ai-apply',saved,
          {pages:1,markers:['FrozenIntro','ExactBeforeAI'],bold:['FrozenIntro'],absent:[change]}, async()=>{
            await gate.requested.promise
            await button(page,'Polish with AI').click()
            const preview=page.getByRole('region',{name:'AI suggestion preview'})
            await button(preview,'Apply suggestions (1)').click()
            await paper(page).getByText(change,{exact:true}).waitFor()
            gate.release()
          })
        const modified=structuredClone(saved)
        modified.state.data.intro=change
        delete modified.state.data.introBold
        await page.evaluate(()=>{window.cvDTest.pauseWrite=true})
        const after=await saveFile(page,'snapshot-ai-undo',modified,
          {pages:1,markers:[change],absent:['FrozenIntro','ExactBeforeAI']},async()=>{
            await page.waitForFunction(()=>Boolean(window.cvDTest.resumeWrite))
            await button(page,'Undo polishing').click()
            await paper(page).getByText('FrozenIntro',{exact:true}).waitFor()
            await page.evaluate(()=>window.cvDTest.resumeWrite())
          })
        assert.equal(aiRequests.length,1)
        assert.doesNotMatch(JSON.stringify(aiRequests),/"introBold"|"themeId"|"personal"|"sections"/)
        return {before,after,mockOnly:true}
      },{prepare:gate.prepare,mock:{url:mockURL,changes:[{section:'intro',field:'text',value:change}]}})
    })
  }
} finally {
  await browser.close()
}
