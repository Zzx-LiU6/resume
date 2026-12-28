const { output: out, localOrigin, launch, mockURL } = require('./runtime.cjs');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const origin = localOrigin(process.argv[2] || process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const jointOrigin = process.env.CV_AUDIT_JOINED_ORIGIN && localOrigin(process.env.CV_AUDIT_JOINED_ORIGIN);
const failures = [];
const { key, stored } = require('./fixtures/draft-v1.cjs');
const { fixture, tr, evaluation } = require('./fixtures/resumes.cjs');
const selected = new Set((process.env.CV_AUDIT_CASES || '').split(',').filter(Boolean));
const results = {};
const encountered = new Set();
const legacyAiCases = new Set(['ai-overwrite', 'ai-fail-retry', 'ai-invalid-types', 'ai-wait']);

const preview=p=>p.locator('#resume-preview');
const toolbar=p=>p.locator('header.no-print');
const titles=p=>preview(p).locator('h2').allTextContents();
const b=(p,name)=>p.getByRole('button',{name,exact:true});
const editIntro=p=>p.locator('textarea').filter({hasText:''}).and(p.locator('textarea[placeholder*="自我介绍"],textarea[placeholder*="self introduction"]'));
async function click(p,name){await b(p,name).click();}
const active=(p,name)=>b(p,name).getAttribute('aria-pressed');
async function tick(p){await p.waitForTimeout(360);}
async function requestReady(p){
 await p.locator('[data-draft-status]:not([data-draft-status="loading"])').waitFor();
 await preview(p).waitFor();
}
async function setup(ctx,width=1440,height=1000){
 const p=await ctx.newPage({viewport:{width,height}});
 await p.setViewportSize({width,height});
 const dialogs=[],errors=[],logs=[],egress=[];
 p.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{ if(m.text().includes('准备发送的数据')||m.text().includes('JD 内容')||m.text().includes('解析后的 payload')) logs.push(m.text()); });
 await p.route('**/*',r=>{
  const u=r.request().url();
  if (u === mockURL) { egress.push('rewrite API blocked without case mock'); return r.abort(); }
  if (u.startsWith(origin+'/') || u.startsWith('data:')) return r.continue();
  egress.push(u === mockURL ? 'rewrite API intercepted' : new URL(u).origin);
  return r.abort();
 });
 await p.goto(origin);
 await requestReady(p);
 return {p,dialogs,errors,logs,egress};
}
async function setDraft(p,d){await p.evaluate(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(stored(d))]);await click(p,'加载草稿');await tick(p);}
async function toggle(p,label,show=false){
 const row=p.locator('li[draggable=true]').filter({hasText:label});
 await row.getByRole('button',{name:show?'显示该模块':'隐藏该模块'}).click();
}
async function reorder(p,from,to){
 const row=p.locator('li[draggable=true]');
 const src=row.filter({hasText:from});
 const dst=row.filter({hasText:to});
 const before=await row.allTextContents();
 // Keep both rows away from the editor's scroll edges during the native drag.
 await src.evaluate((element) => element.scrollIntoView({block:'center'}));
 await src.dragTo(dst);
 if (JSON.stringify(await row.allTextContents()) === JSON.stringify(before)) {
  await src.dragTo(dst);
 }
 await tick(p);
 assert.notDeepEqual(await row.allTextContents(),before,'Module order did not change after native drag');
}
async function setFont(p,num){const r=p.locator('input[type=range]');await r.focus();await r.press('Home');for(let i=0;i<Math.round((num-.8)/.05);i++) await r.press('ArrowRight');}
async function doCase(name,fn){encountered.add(name);if(selected.size&&!selected.has(name))return;try{results[name]=legacyAiCases.has(name)
 ? { skipped: 'R0 protocol/UI. Run tests/cvflow-r2a/browser.mjs on current code.' }
 : await fn();}catch(e){failures.push(name);results[name]={error:String(e),stack:e.stack.split('\n').slice(0,5)};} finally{fs.writeFileSync(out+'/browser-results.json',JSON.stringify(results,null,2)); console.log(name,JSON.stringify(results[name]).slice(0,500));}}
async function downloads(p,name){
 await p.evaluate(()=>{window.print=()=>{window.__auditPrintCalled=(window.__auditPrintCalled||0)+1;};});
 await click(p,'导出');
 await p.getByRole('button',{name:/^(兼容打印|导出为 PDF)/}).click();
 assert.equal(await p.evaluate(()=>window.__auditPrintCalled),1);
 await p.evaluate(()=>document.fonts.ready.then(()=>true));
 await p.pdf({path:out+'/'+name+'.pdf',preferCSSPageSize:true,printBackground:true});
 await click(p,'导出');
 const deferred=p.waitForEvent('download',{timeout:15000});
 await p.getByRole('button',{name:/PPTX 演示文稿/}).click();
 const download=await deferred;
 await download.saveAs(out+'/'+name+'.pptx');
 return {filename:download.suggestedFilename(),titles:await titles(p),photo:await preview(p).locator('img').count()};
}
(async()=>{
 const browser=await launch();
 const isolated=(fn,opt={})=>async()=>{const ctx=await browser.newContext(opt);try{return await fn(ctx);}finally{await ctx.close();}};
 await doCase('crud',isolated(async ctx=>{
  const {p}=await setup(ctx);
  const initially=await titles(p);
  const sections=[['教育背景','添加教育经历','学校'],['工作经历','添加条目','公司'],['实习经历','添加条目','公司'],['项目经历','添加项目经历','项目名称'],['校园经历','添加条目','部门/社团名称'],['专业技能','添加技能/证书','名称'],['荣誉奖项','添加荣誉奖项','奖项名称']];
  const outcome={};
  for (const [section,add,label] of sections){
   const accordion=b(p,section);
   await accordion.click();
   const box=accordion.locator('..');
   const addBtn=box.getByRole('button',{name:add,exact:true});
   const fields=box.getByLabel(label,{exact:true});
   const before=await fields.count();
   await tick(p); // The accordion animates while the editor's scroll viewport changes.
   await addBtn.scrollIntoViewIfNeeded();
   await addBtn.click();
   await fields.nth(before).waitFor({state:'attached',timeout:5000});
   await addBtn.scrollIntoViewIfNeeded();
   await addBtn.click();
   await fields.nth(before+1).waitFor({state:'attached',timeout:5000});
   assert.equal(await fields.count(),before+2);
   await fields.nth(before).fill('KEEP '+section);
   await fields.nth(before+1).fill('DELETE '+section);
   assert.ok((await preview(p).textContent()).includes('KEEP '+section));
   assert.ok((await preview(p).textContent()).includes('DELETE '+section));
   await box.getByRole('button',{name:'删除该条目'}).last().click();
   assert.ok((await preview(p).textContent()).includes('KEEP '+section));
   assert.ok(!(await preview(p).textContent()).includes('DELETE '+section));
   outcome[section]={before,after:await fields.count(),retained:await fields.nth(before).inputValue()};
   await accordion.click();
  }
  await p.getByLabel('出生日期').fill('1999-02');
  await p.getByLabel('姓名').fill('Synthetic Person');
  await click(p,'自我介绍');
  await editIntro(p).fill('Mixed 甲 & <angle>\nNext line');
  const intro=preview(p).locator('.resume-section').filter({hasText:'Mixed'});
  await click(p,'自我评价');await p.locator('textarea[placeholder*="自我评价"]').fill('Eval 乙');
  await click(p,'保存草稿');
  const ids = await p.evaluate(k=>Object.entries(JSON.parse(localStorage.getItem(k)).state.data).filter(([,v])=>Array.isArray(v)).map(([k,v])=>[k,v.length===new Set(v.map(x=>x.id)).size]),key);
  assert.ok(ids.every(([,unique])=>unique));
  return {initially,outcome,ids,birthVisible:(await preview(p).textContent()).includes('1999'),whitespace:await intro.locator('p').evaluate(e=>getComputedStyle(e).whiteSpace),markupLiteral:(await intro.textContent()).includes('<angle>'),evaluation:(await preview(p).textContent()).includes('Eval 乙')};
 }));
 await doCase('draft-settings',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);
  await setDraft(p,fixture());
  await reorder(p,'自我介绍','工作经历');
  await toggle(p,'工作经历');
  await click(p,'EN');await click(p,'单栏');await click(p,'主题 商务蓝');await setFont(p,1.3);
  const before=await titles(p);
  assert.ok(!before.includes('Work Experience'));
  assert.ok(before.indexOf('Education')<before.indexOf('Self Introduction'));
  assert.ok((await preview(p).textContent()).includes(tr.mix[1]));
  await click(p,'Save Draft');
  const saved = await p.evaluate(k=>JSON.parse(localStorage.getItem(k)),key);
  await p.getByLabel('Full Name').fill('Unsaved Edit Marker');
  await click(p,'Load Draft');
  const loadOverwrite=await p.getByLabel('Full Name').inputValue();
  await p.reload();await requestReady(p);
  const reloaded={name:await p.getByLabel('Full Name').inputValue(),titles:await titles(p),stacked:await active(p,'单栏'),blue:await active(p,'主题 商务蓝'),scale:await p.locator('input[type=range]').inputValue()};
  await click(p,'Load Draft');
  const restored={name:await p.getByLabel('Full Name').inputValue(),titles:await titles(p),workVisible:(await preview(p).textContent()).includes(tr.mix[3])};
  await click(p,'Clear Draft');
  const cleared={stored:await p.evaluate(k=>localStorage.getItem(k),key),name:await p.getByLabel('Full Name').inputValue()};
  return {before,saved:Object.keys(saved),loadOverwrite,reloaded,restored,cleared,dialogs};
 }));
 await doCase('drag-cancel',isolated(async ctx=>{
  const {p}=await setup(ctx);const row=p.locator('li[draggable=true]');
  const names=()=>row.allTextContents();
  const a=await names();
  await row.nth(0).dispatchEvent('dragstart');
  await row.nth(2).dispatchEvent('dragenter');
  await row.nth(0).dispatchEvent('dragend');
  const end=await names();
  return {before:a,after:end};
 }));
 await doCase('draft-malformed',isolated(async ctx=>{
  const {p,dialogs,errors}=await setup(ctx);
  await p.evaluate(k=>localStorage.setItem(k,'{bad json'),key);
  await click(p,'加载草稿');
  await tick(p);
  const bad={running:await preview(p).count(),dialogs:[...dialogs]};
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({intro:'Older draft'})),key);
  await click(p,'加载草稿');await tick(p);
  return {bad,partial:{running:await preview(p).count(),errors,dialogs}};
 }));
 await doCase('storage',isolated(async ctx=>{
  const {p,dialogs,errors}=await setup(ctx);
  const original=fixture();
  await setDraft(p,original);
  await p.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('synthetic quota','QuotaExceededError');};});
  await p.getByLabel('姓名').fill('Latest edit under quota');
  await click(p,'保存草稿');
  const preserved=await p.evaluate(k=>JSON.parse(localStorage.getItem(k)).state.data.personal.fullName,key);
  const live=await p.getByLabel('姓名').inputValue();
  await p.evaluate(()=>{Storage.prototype.removeItem=()=>{throw new DOMException('synthetic unavailable','SecurityError');};Storage.prototype.getItem=()=>{throw new DOMException('synthetic unavailable','SecurityError');};});
  await click(p,'加载草稿');await click(p,'清除本地草稿');await tick(p);
  await p.reload();await requestReady(p);
  await click(p,'加载草稿');
  const recovered=await p.getByLabel('姓名').inputValue();
  return {preserved,live,dialogs,errors,recovered};
 }));
 await doCase('ai-overwrite',isolated(async ctx=>{
  const {p,dialogs,logs}=await setup(ctx);
  await setDraft(p,fixture());
  await reorder(p,'自我介绍','工作经历');
  await toggle(p,'工作经历');
  await click(p,'主题 商务蓝');await click(p,'单栏');await setFont(p,1.2);
  const before=await titles(p);
  await p.getByRole('button',{name:/JD 定向润色/}).click();
  await p.locator('#jd-input').fill('Synthetic JD qa only');
  let request,finish;
  await p.route(mockURL,async route=>{
   request=route.request().postDataJSON();await new Promise(r=>{finish=r;});
   const result={intro:'AI older snapshot',work:[{...fixture().work[0],org:'Hidden org revised'}]};
   await route.fulfill({json:{success:true,result,choices:[{message:{content:JSON.stringify(result)}}]}});
  });
  await click(p,'自我介绍');
  await editIntro(p).fill('Before AI marker');
  await click(p,'AI一键润色');
  await p.waitForFunction(()=>document.querySelector('header.no-print button:disabled')?.disabled);
  for(let i=0;i<30&&!finish;i++) await p.waitForTimeout(100);
  assert.ok(finish);const inFlightDisabled=await toolbar(p).locator('button:disabled').count();
  await editIntro(p).fill('New manual edit during AI');
  await p.getByLabel('姓名').fill('Unrelated new name');
  finish();
  await p.getByRole('button',{name:/已润色/}).waitFor();
  const whileHidden=await titles(p);
  assert.deepEqual(before,whileHidden);
  const afterAI={intro:await editIntro(p).inputValue(),name:await p.getByLabel('姓名').inputValue(),whileHidden,theme:await active(p,'主题 商务蓝'),layout:await active(p,'单栏'),scale:await p.locator('input[type=range]').inputValue()};
  await toggle(p,'工作经历',true);
  const shown=(await preview(p).textContent()).includes('Hidden org revised');
  await editIntro(p).fill('Another new edit');
  await click(p,'恢复原文');
  return {sent:Object.keys(request.fullResume),hiddenSent:request.fullResume.work[0].org,personalSent:!!request.fullResume.personal,jd:request.jd,afterAI,shown,restore:{intro:await editIntro(p).inputValue(),name:await p.getByLabel('姓名').inputValue()},inFlightDisabled,loggedPayload:logs.length,dialogs};
 }));
 await doCase('ai-fail-retry',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);
  await setDraft(p,fixture());
  const cases=[
   ['offline',null],['429',{error:'Synthetic rate limit'}],['401',{error:'Synthetic auth denial'}],['503',{error:'Synthetic upstream unavailable'}],['non-json','not-json'],['empty',{success:true,result:{}}],['result-only',{success:true,result:{intro:'Result only'}}],
   ['plain',{success:true,choices:[{message:{content:'Unstructured result'}}]}],['valid',{success:true,choices:[{message:{content:'{"intro":"Successful retry"}'}}]}]
  ];
  let hit=0;
  await p.route(mockURL,async r=>{
   const [id,value]=cases[hit++];
   if(id==='offline') return r.abort('failed');
   if(id==='non-json')return r.fulfill({status:200,body:value,contentType:'text/plain'});
   await r.fulfill({status:/^\d+$/.test(id)?Number(id):200,json:value});
  });
  await click(p,'自我介绍');
  const returned=[];
  for(const [id] of cases){
   await toolbar(p).getByRole('button',{name:/AI一键润色|已润色/}).click();
   for(let i=0;i<50&&await toolbar(p).locator('button:disabled').count();i++) await p.waitForTimeout(50);
   const v=await editIntro(p).inputValue();
   returned.push({id,value:v,success:await toolbar(p).getByRole('button',{name:/已润色/}).count(),lastDialog:dialogs.at(-1)});
   if(id==='offline') await editIntro(p).fill('Manual edit after network failure');
  }
  return {returned,dialogs,hit};
 }));
 await doCase('ai-invalid-types',isolated(async ctx=>{
  const {p,errors}=await setup(ctx);await setDraft(p,fixture());
  await p.route(mockURL,r=>r.fulfill({json:{success:true,choices:[{message:{content:'{"work":[{"id":"w1","org":"Partial item"}]}'}}]}}));
  await click(p,'AI一键润色');await tick(p);
  return {running:await preview(p).count(),errors};
 }));
 await doCase('responsive-keyboard',isolated(async ctx=>{
  const list=[];
  for(const width of [1440,768,390]){
   const {p}=await setup(ctx,width,900);
   const sizes=await p.evaluate(()=>{
    const r=document.querySelector('.print-region'), b=document.querySelector('#resume-preview');
    return {body:document.documentElement.scrollWidth,window:innerWidth,previewViewport:r.clientWidth,previewScroll:r.scrollWidth,paper:Math.round(b.getBoundingClientRect().width)};
   });
   const a11y=await toolbar(p).getByRole('button').evaluateAll(bs=>bs.map(b=>({label:b.getAttribute('aria-label'),visibleText:b.innerText.trim(),svg:!!b.querySelector('svg')})).filter(b=>b.svg&&!b.label&&!b.visibleText).length);
   const order0=await p.locator('li[draggable=true]').allTextContents();
   const handle=p.getByRole('button',{name:'拖动排序'}).first();await handle.focus();await handle.press('Space');await handle.press('ArrowDown');await handle.press('Enter');
   const order1=await p.locator('li[draggable=true]').allTextContents();
   await b(p,'自我介绍').focus();await p.keyboard.press('Tab');
   const collapsedFocus=await p.evaluate(()=>({tag:document.activeElement?.tagName,placeholder:document.activeElement?.getAttribute('placeholder')}));
   if(width===390) await p.screenshot({path:out+'/mobile-editor.png'});
   list.push({width,sizes,unnamedIconButtons:a11y,keyboardReordered:JSON.stringify(order0)!==JSON.stringify(order1),collapsedFocus});
   await p.close();
  }
  return list;
 }));
 for(const name of ['01-zh','02-en','03-mixed','04-long','05-reordered','06-hidden','07-photo','08-dark']){
  await doCase(name,isolated(async ctx=>{
   const {p}=await setup(ctx);
   const d=name==='01-zh'?tr.zh.fixture():name==='02-en'?tr.en.fixture():fixture();
   if(name==='01-zh'||name==='02-en'){
    d.internship=[];d.project=[];d.campus=[];d.awards=[];d.evaluation='';
   }
   if(name==='04-long'){
    d.intro=Array.from({length:48},(_,i)=>'LINE'+(i+1).toString().padStart(3,'0')+' 长文本 Synthetic paragraph marker. The final statement should remain visible.').join('\n');
    d.work=Array.from({length:45},(_,i)=>({...d.work[0],id:'work'+i,org:'ENTRY'+(i+1).toString().padStart(3,'0')+' 合成组织',bullets:['Mixed 简历 text & angles <abc>. '.repeat(5),'A second text line. '.repeat(5)]}));
    d.evaluation='LastSectionMarker';
   }
   if(name==='06-hidden'){
    d.work[0].org='HiddenWorkMarker';
    d.skills=[{id:'s1',name:'',desc:'DescriptionOnlyMarker'}];
    d.project=[{id:'p1',name:'',role:'',intro:'ProjectOnlyMarker',skills:'',...date}];
    d.awards=[];d.internship=[];
   }
   if(name==='07-photo'){
    d.personal.fullName='NAME'+('LongName'.repeat(22))+'ENDNAME';
    d.personal.email='MAIL'+('LongEmailSegment'.repeat(16))+'@example.test';
    d.personal.phone='+1'+('2025550107'.repeat(10))+'999';
    d.personal.jobIntention='https://example.test/'+('long-link-segment'.repeat(18))+'/LINKEND';
   }
   await setDraft(p,d);
   if(name==='02-en'||name==='03-mixed'||name==='05-reordered') await click(p,'EN');
   if(!['04-long','05-reordered','07-photo'].includes(name)) await click(p,'单栏');
   if(name==='04-long'){await click(p,'主题 商务蓝');await setFont(p,1.3);}
   if(name==='05-reordered') {
    await reorder(p,'自我介绍','工作经历');
    await p.getByLabel('Full Name',{exact:true}).fill('合成 Alice ReorderEdit');
    await click(p,'Save Draft');await p.reload();await requestReady(p);
    assert.equal(await p.getByLabel('Full Name',{exact:true}).inputValue(),'合成 Alice ReorderEdit');
    await click(p,'单栏');await click(p,'分栏');
   }
   if(name==='06-hidden'){
    await toggle(p,'工作经历');
    await click(p,'实习经历');
    const card=b(p,'实习经历').locator('..');
    await card.getByRole('button',{name:'添加条目',exact:true}).click();
    await card.getByLabel('公司',{exact:true}).fill('DeletedInternMarker');
    await card.getByRole('button',{name:'删除该条目'}).click();
   }
   if(name==='07-photo'){
    await p.locator('input[accept="image/*"]').setInputFiles(require('node:path').join(__dirname, 'fixtures', 'synthetic-photo.png'));
    await preview(p).locator('img').waitFor();
    await preview(p).locator('img').evaluate(i=>i.decode());
    const test=await preview(p).evaluate(e=>{
     const side=e.querySelector('aside');const paper=e.getBoundingClientRect();
     const ranges=[...side.querySelectorAll('h1, span, .font-medium')].map(e=>{
      const r=document.createRange();r.selectNodeContents(e);return Math.round(r.getBoundingClientRect().right);
     });
     return {paperRight:Math.round(paper.right),sidebarRight:Math.round(side.getBoundingClientRect().right),maxContentRight:Math.max(...ranges)};
    });
    fs.writeFileSync(out+'/photo-preview-layout.json',JSON.stringify(test,null,2));
    await p.screenshot({path:out+'/photo-preview.png'});
   }
   if(name==='08-dark') await click(p,'主题 暗夜黑');
   const result=await downloads(p,name);
   if(name==='07-photo'){
    await p.getByLabel('显示证件照').locator('xpath=ancestor::label').click();
    await p.pdf({path:out+'/07-photo-hidden.pdf',preferCSSPageSize:true,printBackground:true});
    result.photoHidden=await preview(p).locator('img').count();
   }
   return result;
  }));
 }
 await doCase('export-repeat',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);await setDraft(p,fixture());
  const size=[];
  for(let i=0;i<2;i++){
   await click(p,'导出');
   const download=p.waitForEvent('download');
   await p.getByRole('button',{name:/PPTX 演示文稿/}).click();
   const file=await download;size.push(fs.statSync(await file.path()).size);
  }
  return {size,dialogs,buttonRestored:await b(p,'导出').isEnabled()};
 }));

 await doCase('photo-validation',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);
  const input=p.locator('input[accept="image/*"]');
  await input.setInputFiles({name:'invalid-image.png',mimeType:'image/png',buffer:Buffer.from('synthetic invalid image bytes')});
  const photo=preview(p).locator('img');await photo.waitFor();
  let decoded=true;
  try {await photo.evaluate(i=>i.decode());}catch{decoded=false;}
  await click(p,'移除');
  return {invalidDecode:decoded,photoAfterRemove:await photo.count(),dialogs};
 }));
 await doCase('ai-wait',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);await setDraft(p,fixture());
  let release,hit=0;
  await p.route(mockURL,async route=>{
   hit++;await new Promise(r=>{release=r;});
   await route.fulfill({json:{success:true,choices:[{message:{content:'{"intro":"Released mock"}'}}]}});
  });
  await click(p,'AI一键润色');await p.waitForTimeout(3000);
  const stillDisabled=await toolbar(p).locator('button:disabled').count();
  const status=await toolbar(p).locator('button:disabled').textContent();
  if(release) release();
  await p.getByRole('button',{name:/已润色/}).waitFor();
  return {hit,stillDisabled,status,dialogs};
 }));
 await doCase('export-load-failure',isolated(async ctx=>{
  const {p,dialogs,errors}=await setup(ctx);await setDraft(p,fixture());
  const blocked=[];
  await p.route('**/_next/static/chunks/*.js',r=>{blocked.push(new URL(r.request().url()).pathname);return r.abort('failed');});
  await click(p,'导出');
  await p.getByRole('button',{name:/PPTX 演示文稿/}).click();
  await tick(p);await tick(p);
  return {blocked,dialogs,errors,buttonEnabled:await b(p,'导出').isEnabled()};
 }));
 await doCase('joined-local',isolated(async ctx=>{
  const {p,dialogs}=await setup(ctx);await setDraft(p,fixture());
  if (!jointOrigin) {
   if (selected.has('joined-local')) throw new Error('Set CV_AUDIT_JOINED_ORIGIN to the local mock backend.');
   return { skipped: 'Local mock backend was not configured' };
  }
  let posted,status;
  await p.route(mockURL,async r=>{
   posted=r.request().postDataJSON();
   const local=await fetch(jointOrigin+'/api/rewrite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(posted)});
   status=local.status;
   await r.fulfill({status,json:await local.json()});
  });
  await p.getByRole('button',{name:/JD 定向润色/}).click();
  await p.locator('#jd-input').fill(evaluation.cases[1].jd);
  await click(p,'AI一键润色');
  const apply=p.getByRole('button',{name:'应用建议（1）',exact:true});
  await apply.waitFor({timeout:8000});
  assert.equal((await preview(p).textContent()).includes('Joint mock polished introduction'),false);
  assert.equal(status,200);
  assert.equal(posted.version,2);
  assert.equal(posted.mode,'targeted');
  await apply.click();
  const updated=(await preview(p).textContent()).includes('Joint mock polished introduction');
  assert.ok(updated);
  return {status,updated,mode:posted.mode,sections:posted.targets.map(target=>target.section),dialogs};
 }));
 await browser.close();
 const unknown = [...selected].filter(name => !encountered.has(name));
 if (unknown.length) throw new Error('Unknown cases: ' + unknown.join(', '));
 if (failures.length) process.exitCode = 1;
})().catch(e=>{console.error(e);process.exit(1);});
