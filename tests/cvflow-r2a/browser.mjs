import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import format from '../cvflow-r0/fixtures/draft-v1.cjs';
import runtime from '../cvflow-r0/runtime.cjs';

const {fixture} = fixtures;
const {key,stored} = format;
const {localOrigin,launch,mockURL,output} = runtime;
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const browser = await launch();
const results = {};
const button = (page,name) => page.getByRole('button',{name,exact:true});
const start = (page) => button(page,/^(AI一键润色|Polish with AI)$/);
const preview = (page) => page.getByRole('region',{name:/^(AI 建议预览|AI suggestion preview)$/});
const raw = (page) => page.evaluate((k)=>localStorage.getItem(k),key);
const saved = async (page) => JSON.parse(await raw(page))?.state;
const ready = (page) => page.locator('[data-draft-status]:not([data-draft-status=loading])').waitFor();
const status = (page,text) => page.getByRole('status').filter({hasText:text}).waitFor();
const apply = (page,count) => button(preview(page),new RegExp(`^(应用建议（${count}）|Apply suggestions \\(${count}\\))$`));
const textChange = (section,value) => ({section,field:'text',value});
const workChange = {section:'work',field:'bullets',id:'w1',value:['Revised synthetic task','Second revised task']};

async function open(page,lang='zh',data=fixture(lang)) {
  await page.addInitScript(([k,initial]) => {
    if (!sessionStorage.getItem('r2a-seeded')) {
      localStorage.setItem(k,initial);
      sessionStorage.setItem('r2a-seeded','1');
    }
  },[key,JSON.stringify(stored(data,{lang}))]);
  await page.goto(origin);
  await ready(page);
}

function reply(route,changes) {
  return route.fulfill({json:{version:2,requestId:route.request().postDataJSON().requestId,changes}});
}

function delayNext(page,changes) {
  const received = Promise.withResolvers();
  const unblocked = Promise.withResolvers();
  return {
    install: () => page.route(mockURL,async (route) => {
      received.resolve(route.request().postDataJSON());
      await unblocked.promise;
      try {
        await reply(route,changes);
      } catch (error) {
        if (!/interception|target.*closed/i.test(error.message)) throw error;
      }
    },{times:1}),
    received: received.promise,
    release: unblocked.resolve,
  };
}

async function editText(page,section,value) {
  const isIntro = section==='intro';
  await button(page,isIntro ? '自我介绍' : '自我评价').click();
  await page.getByPlaceholder(isIntro ? '写下你的自我介绍...' : '写下你的自我评价...').fill(value);
}

async function draftMatches(page,part) {
  await page.waitForFunction(([k,changes]) => {
    const state = JSON.parse(localStorage.getItem(k))?.state;
    return Object.entries(changes).every(([name,value])=>state?.data[name]===value);
  },[key,part]);
}

async function reorderModules(page) {
  const rows = page.locator('li[draggable=true]');
  const source = rows.filter({hasText:'自我介绍'});
  const target = rows.filter({hasText:'工作经历'});
  const original = await rows.allTextContents();
  await source.evaluate((element)=>element.scrollIntoView({block:'center'}));
  await source.dragTo(target);
  if (JSON.stringify(await rows.allTextContents())===JSON.stringify(original)) await source.dragTo(target);
  assert.notDeepEqual(await rows.allTextContents(),original);
}

async function removeWork(page) {
  const heading = button(page,'工作经历');
  await heading.click();
  await heading.locator('..').getByRole('button',{name:'删除该条目'}).click();
}

function browserTest(name,scenario) {
  test(name,{timeout:60_000},async () => {
    const context = await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'});
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    const errors = [];
    page.on('pageerror',(error)=>errors.push(error.message));
    await context.route('**/*',(route)=>route.request().url().startsWith(origin+'/') ? route.continue() : route.abort());
    try {
      await scenario(page);
      assert.deepEqual(errors,[]);
      results[name] = 'PASS';
    } catch (error) {
      results[name] = {status:'FAIL',error:String(error)};
      throw error;
    } finally {
      await context.close();
      await writeFile(join(output,'browser-r2a-results.json'),JSON.stringify(results,null,2));
    }
  });
}

browserTest('English preview is read-only and dismissal writes no draft; empty and protected data are excluded', async (page) => {
  await open(page,'en',{...fixture('en'),evaluation:''});
  const before = await raw(page);
  let request;
  await page.route(mockURL,(route)=>{
    request = route.request().postDataJSON();
    return reply(route,[textChange('intro','New synthetic introduction')]);
  });
  await start(page).click();
  await preview(page).getByText('Original',{exact:true}).waitFor();
  await preview(page).getByText('AI suggestion',{exact:true}).waitFor();
  assert.ok((await preview(page).textContent()).includes('Synthetic Intro'));
  assert.doesNotMatch(await page.locator('#resume-preview').textContent(),/New synthetic introduction/);
  assert.equal(await raw(page),before);
  assert.deepEqual(Object.keys(request).sort(),['jd','lang','mode','requestId','targets','version']);
  assert.equal(request.lang,'en');
  assert.equal(request.mode,'general');
  assert.deepEqual(request.targets.map(({section})=>section),['intro','work','internship','project','skills']);
  assert.doesNotMatch(JSON.stringify(request),/Synthetic School|Synthetic Company|example\.test|Synthetic Name|Synthetic Club/);
  await button(preview(page),'Dismiss suggestions').click();
  await status(page,/Cancelled/);
  await page.waitForTimeout(1200);
  assert.equal(await raw(page),before);
});

browserTest('edits during request and preview skip conflicting fields and preserve unrelated edits, layout, order and visibility', async (page) => {
  await open(page);
  const changes = [textChange('intro','AI intro'),textChange('evaluation','AI evaluation'),workChange];
  const pending = delayNext(page,changes);
  await pending.install();
  await start(page).click();
  await pending.received;
  await editText(page,'intro','User typed during request');
  await page.getByLabel('姓名').fill('Current synthetic name');
  await button(page,'单栏').click();
  await button(page,'主题 商务蓝').click();
  const range = page.locator('input[type=range]');
  await range.focus();
  await range.press('End');
  await reorderModules(page);
  await page.locator('li[draggable=true]').filter({hasText:'项目经历'}).getByRole('button',{name:'隐藏该模块'}).click();
  pending.release();
  await apply(page,2).waitFor();
  assert.equal(await preview(page).getByText('已修改或删除，将跳过').count(),1);
  await editText(page,'evaluation','User typed during review');
  await apply(page,1).click();
  await status(page,'已应用 1 处建议，跳过 2 处冲突。');
  await page.waitForFunction((k)=>JSON.parse(localStorage.getItem(k))?.state.data.work[0].bullets[0]==='Revised synthetic task',key);
  const current = await saved(page);
  assert.equal(current.data.intro,'User typed during request');
  assert.equal(current.data.evaluation,'User typed during review');
  assert.equal(current.data.personal.fullName,'Current synthetic name');
  assert.equal(current.data.work[0].org,fixture('zh').work[0].org);
  assert.equal(current.layout,'stacked');
  assert.equal(current.themeId,'blue');
  assert.equal(current.fontScale,1.3);
  assert.equal(current.sections.find(({type})=>type==='project').visible,false);
  assert.notDeepEqual(current.sections.map(({type})=>type),stored(fixture()).state.sections.map(({type})=>type));
  await page.reload();
  await ready(page);
  assert.equal(await page.getByLabel('姓名').inputValue(),'Current synthetic name');
  assert.equal(await button(page,'撤销润色').count(),0);
  assert.deepEqual(await saved(page),current);
});

browserTest('confirm and safe undo preserve later independent and same-field edits and deleted work; reload restores undo', async (page) => {
  await open(page);
  await page.route(mockURL,(route)=>reply(route,[textChange('intro','AI intro'),textChange('evaluation','AI evaluation'),workChange]));
  await start(page).click();
  await apply(page,3).click();
  await status(page,'已应用 3 处建议');
  await draftMatches(page,{intro:'AI intro',evaluation:'AI evaluation'});
  await page.getByLabel('姓名').fill('Independent updated name');
  await editText(page,'intro','Independent later intro');
  await removeWork(page);
  await button(page,'撤销润色').click();
  await status(page,'已恢复 1 处，保留 2 处');
  await draftMatches(page,{intro:'Independent later intro',evaluation:fixture('zh').evaluation});
  const current = await saved(page);
  assert.equal(current.data.personal.fullName,'Independent updated name');
  assert.deepEqual(current.data.work,[]);
  await page.reload();
  await ready(page);
  assert.match(await page.locator('#resume-preview').textContent(),/Independent later intro/);
  assert.deepEqual(await saved(page),current);
});

browserTest('English confirm and complete undo restore the original state through autosave', async (page) => {
  await open(page,'en');
  const current = await saved(page);
  await page.route(mockURL,(route)=>reply(route,[textChange('intro','New English suggestion')]));
  await start(page).click();
  await apply(page,1).click();
  await status(page,'Applied 1 suggestions');
  await draftMatches(page,{intro:'New English suggestion'});
  await button(page,'Undo polishing').click();
  await status(page,'Restored 1 fields');
  await draftMatches(page,{intro:current.data.intro});
  assert.deepEqual(await saved(page),current);
});

browserTest('deleted target during request is skipped and cannot be recreated', async (page) => {
  await open(page);
  const old = delayNext(page,[workChange]);
  await old.install();
  await start(page).click();
  await old.received;
  try {
    await removeWork(page);
  } finally {
    old.release();
  }
  await apply(page,0).waitFor();
  assert.equal(await apply(page,0).isDisabled(),true);
  await button(preview(page),'关闭建议').click();
  await status(page,'已取消');
  await page.waitForFunction((k)=>JSON.parse(localStorage.getItem(k))?.state.data.work.length===0,key);
});

const replacementActions = {
  'new blank': async (page) => {
    await button(page,'新建空白简历').click();
    await button(page.getByRole('dialog'),'直接新建').click();
  },
  'load same draft': async (page) => {
    await button(page,'加载草稿').click();
  },
  'import same IDs and values': async (page) => {
    page.once('dialog',(dialog)=>dialog.accept());
    await page.locator('input[accept=".json,application/json"]').setInputFiles({
      name:'synthetic.json',mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({schemaVersion:1,exportedAt:'2026-01-02T03:04:05.000Z',state:stored(fixture('zh')).state})),
    });
  },
  'clear draft': async (page) => {
    page.once('dialog',(dialog)=>dialog.accept());
    await button(page,'清除本地草稿').click();
  },
};
for (const [label,action] of Object.entries(replacementActions)) {
  browserTest(`${label} invalidates late request and prior undo`, async (page) => {
    await open(page);
    await page.route(mockURL,(route)=>reply(route,[textChange('evaluation','First approved result')]),{times:1});
    await start(page).click();
    await apply(page,1).click();
    await draftMatches(page,{evaluation:'First approved result'});
    const pending = delayNext(page,[textChange('intro','Late response'),workChange]);
    await pending.install();
    await start(page).click();
    await pending.received;
    try {
      await action(page);
      await status(page,'旧润色已失效');
    } finally {
      pending.release();
    }
    await start(page).waitFor();
    assert.equal(await preview(page).count(),0);
    assert.equal(await button(page,'撤销润色').count(),0);
    await page.waitForTimeout(1150);
    if (label==='clear draft') {
      assert.equal(await raw(page),null);
      assert.match(await page.locator('#resume-preview').textContent(),/First approved result/);
    } else {
      assert.equal((await saved(page)).data.intro,label==='new blank' ? '' : fixture('zh').intro);
    }
    assert.doesNotMatch(await page.locator('#resume-preview').textContent(),/Late response/);
  });
}

browserTest('document replacement retires an already displayed preview with identical target values', async (page) => {
  await open(page);
  await page.route(mockURL,(route)=>reply(route,[workChange]));
  await start(page).click();
  await apply(page,1).waitFor();
  const original = await raw(page);
  await button(page,'加载草稿').click();
  await status(page,'旧润色已失效');
  assert.equal(await preview(page).count(),0);
  assert.equal(await raw(page),original);
});

browserTest('prevent repeat request; cancellation and an older late result cannot replace the next preview', async (page) => {
  await open(page);
  const old = delayNext(page,[textChange('intro','Cancelled response')]);
  let subsequent = 0;
  await page.route(mockURL,(route)=>{
    subsequent++;
    return reply(route,[textChange('intro','New preview has priority')]);
  });
  await old.install();
  try {
    await start(page).evaluate((element)=>{element.click(); element.click();});
    await old.received;
    assert.equal(await button(page,'润色中…').isDisabled(),true);
    assert.equal(subsequent,0);
    await button(page,'取消润色').click();
    await status(page,'已取消');
    await start(page).click();
    await preview(page).getByText('New preview has priority').waitFor();
    old.release();
    await apply(page,1).click();
    await draftMatches(page,{intro:'New preview has priority'});
    assert.equal(subsequent,1);
  } finally {
    old.release();
  }
});

browserTest('25-second deadline aborts waiting and does not apply or retry late responses', async (page) => {
  await page.addInitScript(() => {
    const set = window.setTimeout;
    window.setTimeout = (handler,ms,...args) => {
      if (ms===25_000) window.aiTestDeadline=ms;
      return set(handler,ms===25_000 ? 650 : ms,...args);
    };
  });
  await open(page);
  const initial = await raw(page);
  let retries = 0;
  await page.route(mockURL,(route)=>{retries++;return route.abort();});
  const pending = delayNext(page,[textChange('intro','Late after deadline')]);
  await pending.install();
  try {
    await start(page).click();
    await pending.received;
    await status(page,'润色等待超时');
    assert.equal(await page.evaluate(()=>window.aiTestDeadline),25_000);
    await start(page).waitFor();
  } finally {
    pending.release();
  }
  await page.waitForTimeout(1150);
  assert.equal(retries,0);
  assert.equal(await raw(page),initial);
  assert.equal(await preview(page).count(),0);
});

browserTest('network and HTTP errors, legacy response, invalid response, no changes and an explicit retry', async (page) => {
  await open(page);
  const original = await raw(page);
  const cases = [
    [(route)=>route.abort('internetdisconnected'),'未能连接润色服务'],
    [(route)=>route.fulfill({status:400,json:{version:2,code:'invalid_input'}}),'格式或长度不符合要求'],
    [(route)=>route.fulfill({status:400,json:{error:'No old fullResume'}}),'版本不兼容'],
    [(route)=>route.fulfill({status:403,body:'forbidden'}),'润色请求被拒绝'],
    [(route)=>route.fulfill({status:429,body:'rate limited'}),'请求过于频繁'],
    [(route)=>route.fulfill({status:500,body:'unavailable'}),'润色后端暂不可用'],
    [(route)=>route.fulfill({status:502,json:{version:2,code:'upstream_failure'}}),'模型服务暂不可用'],
    [(route)=>route.fulfill({status:504,json:{version:2,code:'timeout'}}),'润色等待超时'],
    [(route)=>route.fulfill({json:{choices:[{message:{content:'{}'}}]}}),'版本不兼容'],
    [(route)=>route.fulfill({body:'{invalid JSON',contentType:'application/json'}),'建议格式不符合要求'],
    [(route)=>route.fulfill({json:{version:2,requestId:'other-id',changes:[]}}),'建议格式不符合要求'],
    [(route)=>reply(route,[textChange('intro','Valid item ahead of invalid one'),{...workChange,id:'missing'}]),'建议格式不符合要求'],
    [(route)=>reply(route,[textChange('intro',fixture('zh').intro)]),'没有需要应用的变化'],
  ];
  let count = 0;
  await page.route(mockURL,(route)=>{
    const scenario = cases[count++];
    return scenario ? scenario[0](route) : route.abort();
  });
  for (const [,message] of cases) {
    await start(page).click();
    await status(page,message);
    assert.equal(await preview(page).count(),0);
  }
  assert.equal(count,cases.length);
  assert.equal(await raw(page),original);
  await page.route(mockURL,(route)=>reply(route,[textChange('intro','Explicit retry result')]),{times:1});
  await start(page).click();
  await apply(page,1).click();
  await draftMatches(page,{intro:'Explicit retry result'});
});

test.after(async () => browser.close());
