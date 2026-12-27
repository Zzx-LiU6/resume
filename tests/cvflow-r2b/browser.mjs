import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import draft from '../cvflow-r0/fixtures/draft-v1.cjs';
import runtime from '../cvflow-r0/runtime.cjs';
import { resolveRewriteUrl } from '../../lib/rewrite-url.ts';

const {fixture} = fixtures;
const {key,stored} = draft;
const {launch,localOrigin,mockURL} = runtime;
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const direct = process.env.CV_R2B_DIRECT_ORIGIN && localOrigin(process.env.CV_R2B_DIRECT_ORIGIN)+'/api/rewrite';
const labels = {
  intro:'自我介绍',evaluation:'自我评价',work:'工作经历',internship:'实习经历',project:'项目经历',skills:'专业技能',
};
const btn = (page,name)=>page.getByRole('button',{name,exact:true});
const preview = (page)=>page.getByRole('region',{name:/AI 建议预览|AI suggestion preview/});
const sectionAI = (page,section)=>btn(page,'AI 润色：'+labels[section]);
const globalAI = (page)=>btn(page,'AI一键润色');
const panel = (page)=>page.locator('.jd-input-container');
const toggle = (page,section,show=false)=>page.locator('li[draggable=true]').filter({hasText:labels[section]})
  .getByRole('button',{name:show?'显示该模块':'隐藏该模块'}).click();
const select = (page,section)=>btn(page,labels[section]).click();
const feedback = (page,phrase)=>page.getByRole('status').filter({hasText:phrase}).waitFor();
const draftText = (page)=>page.evaluate((k)=>localStorage.getItem(k),key);
const update = (target)=>({...target,value:Array.isArray(target.value)
  ? target.value.map((line)=>line.trim() ? line+' Synthetic revision' : line) : target.value+' Synthetic revision'});
const reply = (route,req,changes)=>route.fulfill({json:{version:2,requestId:req.requestId,changes}});
const browser = await launch();

async function usingPage(action, {lang='zh', data=fixture(lang), settings={}}={}) {
  const context = await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
  try {
    await context.route('**/*',(route)=>{
      const url = route.request().url();
      return url.startsWith(origin+'/') || url===direct ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    await page.addInitScript(([k,value])=>{
      if (!localStorage.getItem(k)) localStorage.setItem(k,value);
    },[key,JSON.stringify(stored(data,{lang,...settings}))]);
    await page.goto(origin,{waitUntil:"domcontentloaded",timeout:25000});
    await page.locator('[data-draft-status]:not([data-draft-status=loading])').waitFor();
    await action(page);
  } finally {
    await context.close();
  }
}

test('static endpoint defaults, accepts an explicit loopback endpoint and rejects unsafe configuration',()=>{
  assert.equal(resolveRewriteUrl(), 'https://rewrite-psi.vercel.app/api/rewrite');
  assert.equal(resolveRewriteUrl('http://127.0.0.1:3104/api/rewrite'),'http://127.0.0.1:3104/api/rewrite');
  for (const value of ['http://external.example.test/api','https://user:pass@example.test/api','bad','https://example.test/api?key=value']) {
    assert.equal(resolveRewriteUrl(value),null);
  }
});

test('each supported module sends only its own eligible text, with one shared JD', {skip:!!direct,timeout:60000},()=>usingPage(async page=>{
  const requests = [];
  await page.route(mockURL,route=>{
    const req=route.request().postDataJSON();
    requests.push(req);
    return reply(route,req,req.targets.map(update));
  });
  await btn(page,'JD 定向润色设置').click();
  const input = page.locator('#jd-input');
  assert.equal(await input.getAttribute('maxlength'),'16000');
  for (const [index,section] of Object.keys(labels).entries()) {
    const jd = index===0 ? '   ' : 'Synthetic shared JD';
    await input.fill(jd);
    await select(page,section);
    await sectionAI(page,section).click();
    await preview(page).waitFor();
    assert.match(await panel(page).textContent(),new RegExp((index===0?'普通润色':'JD 定向润色')+' · '+labels[section]));
    const req = requests.at(-1);
    assert.equal(req.jd,jd.trim());
    assert.equal(req.mode,index===0?'general':'targeted');
    assert.ok(req.targets.length);
    assert.ok(req.targets.every(target=>target.section===section));
    assert.deepEqual(Object.keys(req).sort(),['jd','lang','mode','requestId','targets','version']);
    await btn(preview(page),'关闭建议').click();
    await select(page,section);
  }
  assert.equal(requests.length,6);
  assert.doesNotMatch(await draftText(page),/Synthetic shared JD/);
  const download = page.waitForEvent('download');
  await btn(page,'导出 JSON').click();
  const backup = JSON.parse(await readFile(await (await download).path(),'utf8'));
  assert.doesNotMatch(JSON.stringify(backup),/Synthetic shared JD/);
  assert.doesNotMatch(await page.locator('#resume-preview').textContent(),/Synthetic shared JD/);
  for (const unsupported of ['教育背景','校园经历','荣誉奖项']) {
    const heading = btn(page,unsupported);
    await heading.click();
    assert.equal(await heading.locator('..').getByRole('button',{name:/^AI 润色/}).count(),0);
  }
}));

test('blank sections skip network and English privacy text is available', {skip:!!direct},()=>usingPage(async page=>{
  let calls=0;
  await page.route(mockURL,route=>{ calls++; return route.abort(); });
  await btn(page,'Self Introduction').click();
  await btn(page,'Polish Self Introduction with AI').click();
  await feedback(page,'Add some editable text');
  assert.equal(calls,0);
  assert.match(await panel(page).textContent(),/SiliconFlow/);
  assert.match(await panel(page).textContent(),/cannot recall data already sent/);
}, {lang:'en',data:{...fixture('en'),intro:' '}}));

test('global request excludes hidden data and hides module controls until re-shown', {skip:!!direct},()=>usingPage(async page=>{
  const {sections}=stored(fixture('zh')).state;
  assert.ok(sections.some(({type})=>type==='work'));
  await select(page,'work');
  await toggle(page,'work');
  assert.equal(await sectionAI(page,'work').count(),0);
  const requests=[];
  await page.route(mockURL,route=>{
    const req=route.request().postDataJSON();
    requests.push(req);
    return reply(route,req,[]);
  });
  await globalAI(page).click();
  await feedback(page,'没有需要应用的变化');
  assert.deepEqual(requests[0].targets.map(x=>x.section),['intro','evaluation','internship','project','skills']);
  assert.doesNotMatch(JSON.stringify(requests[0]),/SENSITIVE_PHOTO|SENSITIVE_PHONE|SENSITIVE_NAME|SENSITIVE_ROLE|themeId|fontScale/);
  await toggle(page,'work',true);
  await sectionAI(page,'work').click();
  await feedback(page,'没有需要应用的变化');
  assert.deepEqual(requests[1].targets.map(x=>x.section),['work']);
},{data:(()=>{
  const data=fixture('zh');
  Object.assign(data.personal,{photo:'data:image/png;base64,U0VOU0lUSVZFX1BIT1RP',phone:'SENSITIVE_PHONE',fullName:'SENSITIVE_NAME'});
  data.internship[0].role='SENSITIVE_ROLE';
  return data;
})()}));

test('hiding during a request or preview excludes the targets for that run, keeps other suggestions and allows undo', {skip:!!direct},()=>usingPage(async page=>{
  const held=Promise.withResolvers();
  const received=Promise.withResolvers();
  await page.route(mockURL,async route=>{
    const req=route.request().postDataJSON();
    received.resolve(req);
    await held.promise;
    await reply(route,req,req.targets.filter(target=>['work','project','intro'].includes(target.section)).map(update));
  });
  await select(page,'work');
  await globalAI(page).click();
  try {
    const submitted=await received.promise;
    assert.ok(submitted.targets.some(x=>x.section==='work'));
    assert.equal(await sectionAI(page,'work').isDisabled(),true);
    await toggle(page,'work');
    await toggle(page,'work',true);
  } finally {
    held.resolve();
  }
  await preview(page).waitFor();
  await toggle(page,'project');
  assert.equal(await preview(page).getByText('请求后已隐藏，将跳过').count(),2);
  await btn(preview(page),'应用建议（1）').click();
  await feedback(page,'跳过 2 处隐藏模块建议');
  await page.waitForFunction((k)=>JSON.parse(localStorage.getItem(k)).state.data.intro.endsWith('Synthetic revision'),key);
  const saved=JSON.parse(await draftText(page)).state;
  assert.deepEqual(saved.data.work,fixture('zh').work);
  assert.deepEqual(saved.data.project,fixture('zh').project);
  await btn(page,'撤销润色').click();
  await feedback(page,'已恢复 1 处');
}));

test('single-module preview shares conflicts, cancellation, writeback and draft lifecycle', {skip:!!direct},()=>usingPage(async page=>{
  await page.route(mockURL,route=>{
    const req=route.request().postDataJSON();
    return reply(route,req,req.targets.map(update));
  });
  await select(page,'intro');
  await sectionAI(page,'intro').click();
  await preview(page).waitFor();
  assert.equal(await btn(page,'等待确认').isDisabled(),true);
  await btn(preview(page),'关闭建议').click();
  await feedback(page,'已取消');
  await sectionAI(page,'intro').click();
  await preview(page).waitFor();
  await page.getByPlaceholder('写下你的自我介绍...').fill('Manual synthetic edit');
  assert.equal(await btn(preview(page),'应用建议（0）').isDisabled(),true);
  page.once('dialog',(dialog)=>dialog.accept());
  await btn(page,'清除本地草稿').click();
  await feedback(page,'旧润色已失效');
  assert.equal(await preview(page).count(),0);
}));

const replace = {
  new: async (page)=>{
    await btn(page,'新建空白简历').click();
    await btn(page.getByRole('dialog'),'直接新建').click();
  },
  load: async (page)=>btn(page,'加载草稿').click(),
  import: async (page)=>{
    page.once('dialog',dialog=>dialog.accept());
    const backup={schemaVersion:1,exportedAt:'2026-01-02T03:04:05.000Z',state:stored(fixture('zh')).state};
    await page.locator('input[accept=".json,application/json"]').setInputFiles({
      name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup)),
    });
  },
  clear: async (page)=>{
    page.once('dialog',dialog=>dialog.accept());
    await btn(page,'清除本地草稿').click();
  },
};

for (const [operation,perform] of Object.entries(replace)) {
  test(`single-module pending result expires after draft ${operation}`,{skip:!!direct},()=>usingPage(async page=>{
    const held=Promise.withResolvers();
    const received=Promise.withResolvers();
    await page.route(mockURL,async route=>{
      const req=route.request().postDataJSON();
      received.resolve(req);
      await held.promise;
      await reply(route,req,req.targets.map(update)).catch(error=>{
        if (!/interception|target.*closed/i.test(error.message)) throw error;
      });
    });
    await select(page,'intro');
    await sectionAI(page,'intro').click();
    try {
      assert.deepEqual((await received.promise).targets.map(x=>x.section),['intro']);
      await perform(page);
      await feedback(page,'旧润色已失效');
    } finally {
      held.resolve();
    }
    assert.equal(await preview(page).count(),0);
    assert.doesNotMatch((await draftText(page)) ?? '',/Synthetic revision/);
  }));
}

test('configured client makes a real CORS request to the local Mock backend', {skip:!direct},()=>usingPage(async page=>{
  const network=page.waitForResponse(response=>response.url()===direct && response.request().method()==='POST');
  await select(page,'intro');
  await sectionAI(page,'intro').click();
  const response=await network;
  assert.equal(response.status(),200);
  assert.equal(response.headers()['access-control-allow-origin'],origin);
  assert.deepEqual(response.request().postDataJSON().targets.map(x=>x.section),['intro']);
  await preview(page).getByText('Joint mock polished introduction',{exact:true}).waitFor();
}));

test.after(()=>browser.close());
