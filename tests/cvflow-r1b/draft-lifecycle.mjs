import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import runtime from '../cvflow-r0/runtime.cjs';
import fixtures from '../cvflow-r0/fixtures/resumes.cjs';
import format from '../cvflow-r0/fixtures/draft-v1.cjs';

const { chromium, launch, localOrigin, mockURL, output } = runtime;
const { fixture } = fixtures;
const { key, state, stored } = format;

const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const legacy = 'resume_editor_draft';
const labels = {
  save: /^(保存草稿|Save Draft)$/,
  load: /^(加载草稿|Load Draft)$/,
  clear: /^(清除本地草稿|Clear Draft)$/,
  name: /^(姓名|Full Name)$/,
  blank: /^(新建空白简历|New Blank Résumé)$/,
  export: /^(导出 JSON|Export JSON)$/,
};
const name = (page) => page.getByLabel(labels.name);
const button = (page, label) => page.getByRole('button', { name: label, exact: true });
const pause = (page) => page.waitForTimeout(1150);
const ready = (page) => page.locator('[data-draft-status]:not([data-draft-status=loading])').waitFor();
const status = (page, kind) => page.locator(`[data-draft-status="${kind}"]`).waitFor();
const get = (page, item = key) => page.evaluate((k) => localStorage.getItem(k), item);
const getState = async (page) => JSON.parse(await get(page)).state;
const confirmNext = (page, accept = true) => page.once('dialog', (dialog) => accept ? dialog.accept() : dialog.dismiss());

async function configure(ctx) {
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    return url.startsWith(origin + '/') && url !== mockURL ? route.continue() : route.abort();
  });
}

async function newPage(ctx, initial) {
  const page = await ctx.newPage();
  if (initial !== undefined) {
    await page.addInitScript(([k, raw]) => {
      if (!sessionStorage.getItem('r1b-seeded')) {
        localStorage.setItem(k, raw);
        sessionStorage.setItem('r1b-seeded', '1');
      }
    }, [key, typeof initial === 'string' ? initial : JSON.stringify(initial)]);
  }
  await page.goto(origin);
  await ready(page);
  return page;
}

async function recordWrites(page) {
  await page.evaluate((k) => {
    const original = Storage.prototype.setItem;
    window.r1bWrites = 0;
    Storage.prototype.setItem = function(item, value) {
      if (item === k) window.r1bWrites++;
      return original.call(this, item, value);
    };
  }, key);
}
const writes = (page) => page.evaluate(() => window.r1bWrites);

function readBackup(page, buffer) {
  return page.locator('input[accept=".json,application/json"]').setInputFiles({
    name: 'synthetic.json', mimeType:'application/json',
    buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(JSON.stringify(buffer)),
  });
}
function backup(data) {
  return { schemaVersion: 1, exportedAt: '2026-01-02T03:04:05.000Z', state: data };
}
async function download(page, trigger) {
  const waiting = page.waitForEvent('download');
  await trigger();
  const file = await waiting;
  assert.match(file.suggestedFilename(), /^CVFlow-resume-.*\.json$/);
  return JSON.parse(await readFile(await file.path(), 'utf8'));
}
async function blank(page, action, keep = true) {
  await button(page, labels.blank).click();
  const modal = page.getByRole('dialog');
  assert.equal(await modal.getByRole('checkbox').isChecked(), true);
  if (!keep) await modal.getByRole('checkbox').uncheck();
  await button(modal, action).click();
}

const photo = 'data:image/png;base64,' + (await readFile(new URL('../cvflow-r0/fixtures/synthetic-photo.png', import.meta.url))).toString('base64');
const data = fixture();
data.personal.photo = photo;
const layout = {
  themeId: 'blue', layout: 'stacked', lang: 'en', fontScale: 1.3, showPhoto:false,
  sections: state(data).sections.reverse().map((section) => section.type === 'work' ? { ...section, visible:false } : section),
};
const original = stored(data, layout);

const browser = await launch();
const results = {};
const selected = new Set((process.env.CV_DRAFT_CASES || '').split(',').filter(Boolean));
async function run(label, action) {
  if (selected.size && !selected.has(label)) return;
  const ctx = await browser.newContext({ viewport:{width:1440,height:1000}, serviceWorkers:'block' });
  await configure(ctx);
  try {
    await action(ctx);
    results[label] = 'PASS';
  } catch (error) {
    results[label] = error.stack;
    process.exitCode = 1;
  } finally {
    await ctx.close();
    console.log(label, results[label]);
    await writeFile(join(output,'draft-lifecycle-results.json'), JSON.stringify(results,null,2));
  }
}

await run('first-open-and-legacy', async (ctx) => {
  await ctx.addInitScript((old) => {
    localStorage.setItem(old, 'legacy-synthetic');
    const methods = ['getItem','setItem','removeItem'];
    window.legacyCalls = [];
    for (const method of methods) {
      const delegate = Storage.prototype[method];
      Storage.prototype[method] = function(k,...args) {
        if (k === old) window.legacyCalls.push(method);
        return delegate.call(this,k,...args);
      };
    }
  }, legacy);
  const page = await newPage(ctx);
  await pause(page);
  assert.equal(await get(page), null);
  assert.equal(await name(page).inputValue(), '');
  await name(page).fill('New local draft');
  await status(page, 'saved');
  confirmNext(page);
  await button(page, labels.clear).click();
  await status(page, 'cleared');
  assert.deepEqual(await page.evaluate(() => window.legacyCalls), []);
  assert.equal(await get(page,legacy), 'legacy-synthetic');
});

await run('restore-layout-and-load-confirmation', async (ctx) => {
  const page = await newPage(ctx, original);
  await status(page,'saved');
  const raw = await get(page);
  await pause(page);
  assert.equal(await get(page), raw);
  assert.equal(await name(page).inputValue(), data.personal.fullName);
  assert.equal(await page.getByRole('button',{name:'EN',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('input[type=range]').inputValue(),'1.3');
  assert.equal(await page.locator('#resume-preview img').count(),0);
  assert.ok(!(await page.locator('#resume-preview h2').allTextContents()).includes('Work Experience'));
  assert.deepEqual((await download(page, () => button(page, labels.export).click())).state, original.state);
  await name(page).fill('Unsaved edit');
  confirmNext(page,false);
  await button(page, labels.load).click();
  assert.equal(await name(page).inputValue(), 'Unsaved edit');
  await name(page).fill('Second unsaved edit');
  confirmNext(page);
  await button(page, labels.load).click();
  assert.equal(await name(page).inputValue(), data.personal.fullName);
  await page.reload();
  await ready(page);
  assert.deepEqual(await getState(page), original.state);
  assert.equal(await name(page).inputValue(), data.personal.fullName);
});

await run('debounce-manual-and-empty', async (ctx) => {
  const page = await newPage(ctx);
  await recordWrites(page);
  for (const value of ['one','two','three']) {
    await name(page).fill(value);
    await page.waitForTimeout(180);
  }
  assert.equal(await writes(page),0);
  await status(page,'saved');
  assert.equal(await writes(page),1);
  assert.equal((await getState(page)).data.personal.fullName,'three');
  await name(page).fill('four');
  await status(page,'saved');
  assert.equal(await writes(page),2);
  await name(page).fill('five');
  await button(page, labels.save).click();
  await status(page,'saved');
  await pause(page);
  assert.equal(await writes(page),3);
  assert.equal((await getState(page)).data.personal.fullName,'five');
  await button(page, labels.save).click();
  assert.equal(await writes(page),4);
  await name(page).fill('');
  await status(page,'saved');
  assert.equal(await writes(page),5);
  await name(page).fill('');
  await pause(page);
  assert.equal(await writes(page),5);
  await page.reload();
  await status(page,'saved');
  assert.equal(await name(page).inputValue(),'');
});

await run('last-chance-flush', async (ctx) => {
  const page = await newPage(ctx);
  await name(page).fill('Visibility flush');
  await page.evaluate(() => {
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal((await getState(page)).data.personal.fullName,'Visibility flush');
  await name(page).fill('Pagehide flush');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.equal((await getState(page)).data.personal.fullName,'Pagehide flush');
  await page.reload();
  await status(page,'saved');
  assert.equal(await name(page).inputValue(),'Pagehide flush');
});

await run('malformed-storage-and-recovery', async (ctx) => {
  const broken = [
    ['{bad json','invalid'],
    [JSON.stringify({...original,state:{...original.state,data:{intro:'partial'}}}),'invalid'],
    [JSON.stringify({...original,state:{...original.state,fontScale:'1.2'}}),'invalid'],
    [JSON.stringify({...original,schemaVersion:9}),'version'],
  ];
  const page = await newPage(ctx,broken[0][0]);
  for (const [raw,kind] of broken) {
    await page.evaluate(([k,value]) => localStorage.setItem(k,value), [key,raw]);
    await page.reload();
    await status(page,kind);
    await name(page).fill('Safe unsaved content');
    await pause(page);
    assert.equal(await get(page),raw);
    await button(page, labels.load).click();
    assert.equal(await name(page).inputValue(),'Safe unsaved content');
  }
  confirmNext(page);
  await button(page,labels.save).click();
  await status(page,'saved');
  assert.equal((await getState(page)).data.personal.fullName,'Safe unsaved content');
});

await run('storage-errors', async (ctx) => {
  const page = await ctx.newPage();
  await page.addInitScript((k) => {
    const read = Storage.prototype.getItem;
    window.r1bReadBlocked = true;
    Storage.prototype.getItem = function(item) {
      if (item === k && window.r1bReadBlocked) throw new DOMException('Synthetic read failure','SecurityError');
      return read.call(this,item);
    };
  },key);
  await page.goto(origin);
  await status(page,'read-error');
  await name(page).fill('Kept during failures');
  await status(page,'save-error');
  await page.evaluate(() => {window.r1bReadBlocked = false;});
  await button(page,labels.save).click();
  await status(page,'saved');
  const raw = await get(page);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Synthetic quota','QuotaExceededError'); };
    Storage.prototype.removeItem = () => { throw new DOMException('Synthetic clear failure','SecurityError'); };
  });
  await name(page).fill('Over quota');
  await status(page,'save-error');
  assert.equal(await get(page),raw);
  assert.equal((await download(page,() => button(page,labels.export).click())).state.data.personal.fullName,'Over quota');
  confirmNext(page);
  await button(page,labels.clear).click();
  await status(page,'clear-error');
  assert.equal(await get(page),raw);
  await blank(page,'直接新建');
  await status(page,'save-error');
  assert.equal(await name(page).inputValue(),'Over quota');
  assert.equal(await get(page),raw);
  confirmNext(page);
  await readBackup(page,backup(original.state));
  await page.getByText('未完成导入，当前编辑已保留。').waitFor();
  assert.equal(await name(page).inputValue(),'Over quota');
  assert.equal(await get(page),raw);
});

await run('clear-keeps-open-and-never-resurrects', async (ctx) => {
  const page = await newPage(ctx,stored(data));
  await name(page).fill('Pending before clear');
  confirmNext(page);
  await button(page,labels.clear).click();
  await status(page,'cleared');
  await page.evaluate(() => {
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
  });
  await pause(page);
  assert.equal(await get(page),null);
  assert.equal(await name(page).inputValue(),'Pending before clear');
  await page.reload();
  await status(page,'unsaved');
  assert.equal(await name(page).inputValue(),'');
  await name(page).fill('New editing after clear');
  await status(page,'saved');
  confirmNext(page);
  await button(page,labels.clear).click();
  await name(page).fill('Recreated by editing');
  await status(page,'saved');
  assert.equal((await getState(page)).data.personal.fullName,'Recreated by editing');
  await name(page).fill('Immediate clear and reload');
  confirmNext(page);
  await button(page,labels.clear).click();
  await page.reload();
  await status(page,'unsaved');
  assert.equal(await name(page).inputValue(),'');
});

await run('blank-and-export-errors', async (ctx) => {
  const page = await newPage(ctx, original);
  await blank(page,'Cancel');
  assert.deepEqual(await getState(page),original.state);
  await page.evaluate(() => {
    window.r1bCreateURL = URL.createObjectURL;
    URL.createObjectURL = () => { throw new Error('Synthetic download error'); };
  });
  await blank(page,'Back Up and Create');
  await page.getByRole('dialog').getByText(/Could not export a backup/).waitFor();
  assert.equal(await name(page).inputValue(),data.personal.fullName);
  assert.deepEqual(await getState(page),original.state);
  await button(page.getByRole('dialog'),'Cancel').click();
  await page.evaluate(() => { URL.createObjectURL = window.r1bCreateURL; });
  await name(page).fill('Latest unsaved backup text');
  const saved = await download(page,() => blank(page,'Back Up and Create'));
  assert.equal(saved.state.data.personal.fullName,'Latest unsaved backup text');
  await pause(page);
  const empty = await getState(page);
  for (const [field,value] of Object.entries(empty.data)) {
    if (field==='personal') assert.ok(Object.values(value).every((part) => part===''));
    else if (Array.isArray(value)) assert.equal(value.length,0);
    else assert.equal(value,'');
  }
  assert.deepEqual({...empty,data}, original.state);
  await page.reload();
  await status(page,'saved');
  assert.equal(await name(page).inputValue(),'');
  await blank(page,'Create Blank',false);
  const defaults = await getState(page);
  assert.deepEqual(defaults, state(defaults.data, {
    layout: 'stacked',
    sections: state(defaults.data).sections.map((section) => ({
      ...section, column: ['skills', 'awards'].includes(section.type) ? 'left' : 'right',
    })),
  }));
});

await run('backup-round-trip-and-invalid-imports', async (ctx) => {
  const page = await newPage(ctx);
  const first = await download(page,() => button(page,labels.export).click());
  assert.equal(await get(page),null);
  assert.ok(first.exportedAt);
  confirmNext(page);
  await readBackup(page,backup(original.state));
  await status(page,'saved');
  assert.deepEqual(await getState(page),original.state);
  const raw = await get(page);
  confirmNext(page,false);
  await readBackup(page,backup(state(fixture('en'))));
  assert.equal(await name(page).inputValue(),data.personal.fullName);
  assert.equal(await get(page),raw);
  const invalidFiles = [
    [Buffer.from('bad JSON'), 'Could not read a valid CVFlow JSON backup.'],
    [{...backup(original.state),schemaVersion:2}, 'This JSON backup version is unsupported.'],
    [backup({...original.state, sections:original.state.sections.slice(1)}), 'Could not read a valid CVFlow JSON backup.'],
    [backup({...original.state, data:{...data,work:[data.work[0],data.work[0]]}}), 'Could not read a valid CVFlow JSON backup.'],
    [backup({...original.state, data:{...data,personal:{...data.personal,apiKey:'synthetic only'}}}), 'Could not read a valid CVFlow JSON backup.'],
    [Buffer.alloc(16 * 1024 * 1024 + 1), 'Backups larger than 16 MiB cannot be imported.'],
  ];
  for (const [input,message] of invalidFiles) {
    await readBackup(page,input);
    await page.getByText(message,{exact:true}).waitFor();
    assert.equal(await get(page),raw);
  }
  const before = await download(page,() => button(page,labels.export).click());
  await blank(page,'Create Blank');
  await name(page).fill('Old pending editor change');
  confirmNext(page);
  await readBackup(page,before);
  await status(page,'saved');
  await pause(page);
  const after = await download(page,() => button(page,labels.export).click());
  assert.deepEqual(after.state,before.state);
  assert.deepEqual(await getState(page),before.state);
});

await run('cross-tab-save-clear-import-new', async (ctx) => {
  const a = await newPage(ctx,stored(data));
  const b = await newPage(ctx);
  await name(a).fill('A pending');
  await name(b).fill('B newest');
  await button(b,labels.save).click();
  await status(a,'conflict');
  await pause(a);
  assert.equal(await name(a).inputValue(),'A pending');
  assert.equal((await getState(b)).data.personal.fullName,'B newest');
  confirmNext(a,false);
  await button(a,labels.load).click();
  assert.equal(await name(a).inputValue(),'A pending');
  confirmNext(a);
  await button(a,labels.load).click();
  await status(a,'saved');
  assert.equal(await name(a).inputValue(),'B newest');

  await name(a).fill('A pending before external clear');
  confirmNext(b);
  await button(b,labels.clear).click();
  await status(a,'conflict');
  await pause(a);
  assert.equal(await get(a),null);
  assert.equal((await download(a,() => button(a,labels.export).click())).state.data.personal.fullName,'A pending before external clear');
  confirmNext(a);
  await button(a,labels.save).click();
  await status(a,'saved');
  await status(b,'conflict');
  confirmNext(b);
  await button(b,labels.load).click();
  await status(b,'saved');
  assert.equal(await name(b).inputValue(),'A pending before external clear');

  await name(a).fill('A pending before B import');
  confirmNext(b);
  await readBackup(b,backup(state(fixture('en'))));
  await status(b,'saved');
  await status(a,'conflict');
  confirmNext(a,false);
  await button(a,labels.save).click();
  assert.equal((await getState(a)).data.personal.fullName,fixture('en').personal.fullName);
  confirmNext(a);
  await button(a,labels.load).click();
  await status(a,'saved');
  await name(a).fill('A pending before B new');
  await blank(b,'直接新建');
  await status(a,'conflict');
  await pause(a);
  assert.equal((await getState(b)).data.personal.fullName,'');
  assert.equal(await name(a).inputValue(),'A pending before B new');
});

await run('prewrite-check-without-storage-event', async (ctx) => {
  const a = await ctx.newPage();
  await a.addInitScript(() => window.addEventListener('storage', (event) => {
    event.stopImmediatePropagation();
  }));
  await a.goto(origin);
  await ready(a);
  const b = await newPage(ctx);
  await name(a).fill('Local pending edit without event delivery');
  await name(b).fill('Other tab committed');
  await button(b,labels.save).click();
  await status(a,'conflict');
  assert.equal((await getState(a)).data.personal.fullName,'Other tab committed');
  assert.equal(await name(a).inputValue(),'Local pending edit without event delivery');
});

await run('photo-and-settings-changes-persist', async (ctx) => {
  const page = await newPage(ctx,stored(fixture()));
  await page.locator('input[accept="image/*"]').setInputFiles(
    fileURLToPath(new URL('../cvflow-r0/fixtures/synthetic-photo.png',import.meta.url)),
  );
  await page.locator('#resume-preview img').waitFor();
  await button(page,'单栏').click();
  await button(page,'主题 商务蓝').click();
  await button(page,'EN').click();
  const font = page.locator('input[type=range]');
  await font.focus();
  await font.press('End');
  const work = page.locator('li[draggable=true]').filter({hasText:'Work Experience'});
  await work.getByRole('button',{name:'Hide this section'}).click();
  await status(page,'saved');
  const saved = await getState(page);
  assert.equal(saved.data.personal.photo,photo);
  assert.equal(saved.themeId,'blue');
  assert.equal(saved.lang,'en');
  assert.equal(saved.layout,'stacked');
  assert.equal(saved.fontScale,1.3);
  assert.equal(saved.sections.find((section) => section.type==='work').visible,false);
  await page.reload();
  await status(page,'saved');
  await page.locator('#resume-preview img').waitFor();
  assert.deepEqual(await getState(page),saved);
});

await run('mock-ai-and-replacement', async (ctx) => {
  const page = await newPage(ctx,stored(data));
  const ai = () => page.getByRole('button',{name:'AI一键润色',exact:true});
  const result = (route,value) => ({
    version:2,requestId:route.request().postDataJSON().requestId,
    changes:[{section:'intro',field:'text',value}],
  });
  await page.route(mockURL, (route) => route.fulfill({ json:result(route,'Synthetic AI result') }));
  await ai().click();
  const apply = page.getByRole('button',{name:'应用建议（1）',exact:true});
  await apply.waitFor();
  assert.equal((await getState(page)).data.intro,data.intro);
  await apply.click();
  await status(page,'saved');
  assert.equal((await getState(page)).data.intro,'Synthetic AI result');
  await page.unroute(mockURL);
  let release;
  let completed;
  const response = new Promise((resolve) => { completed = resolve; });
  await page.route(mockURL, async (route) => {
    await new Promise((resolve) => { release = resolve; });
    try {
      await route.fulfill({ json:result(route,'Old in-flight AI result') });
    } catch (error) {
      // The retired request can already be gone from the browser.
      if (!/interception|target.*closed/i.test(error.message)) throw error;
    } finally {
      completed();
    }
  });
  await ai().click();
  for (let i=0; i<30 && !release; i++) await page.waitForTimeout(50);
  assert.ok(release);
  await blank(page,'直接新建');
  release();
  await response;
  await pause(page);
  assert.equal((await getState(page)).data.intro,'');
  assert.equal(await page.getByRole('button',{name:'撤销润色'}).count(),0);
  await page.getByText('简历已切换，旧润色已失效。').waitFor();
});

await run('browser-crash-restores-successful-save', async () => {
  await mkdir(join(output,'crash-profiles'),{recursive:true});
  const profile = await mkdtemp(join(output,'crash-profiles','profile-'));
  const executablePath = process.env.CV_AUDIT_CHROMIUM || chromium.executablePath();
  const child = spawn(executablePath, [
    '--headless', '--no-sandbox', '--disable-dev-shm-usage', '--disable-background-networking',
    '--disable-extensions', '--no-first-run', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank',
  ], {stdio:'ignore'});
  const exited = once(child,'exit');
  let port;
  try {
    for (let attempt=0; attempt<50 && !port; attempt++) {
      if (child.exitCode !== null) throw new Error('Test Chromium exited before connecting');
      try {
        [port] = (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n');
      } catch {
        await new Promise((resolve) => setTimeout(resolve,100));
      }
    }
    assert.ok(port,'Test Chromium remote debugging port was not available');
    const connected = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    const ctx = connected.contexts()[0];
    await configure(ctx);
    const page = await newPage(ctx);
    await name(page).fill('Saved before browser crash');
    await status(page,'saved');
    // Let Chromium flush the completed localStorage write before the forced termination.
    await page.waitForTimeout(6000);
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await exited;
  }
  const opts = {executablePath};
  const restored = await chromium.launchPersistentContext(profile, {...opts, serviceWorkers:'block'});
  try {
    await configure(restored);
    const page = await newPage(restored);
    await status(page,'saved');
    assert.equal(await name(page).inputValue(),'Saved before browser crash');
  } finally {
    await restored.close();
  }
});

await browser.close();
assert.equal(Object.keys(results).length > 0,true,'No R1B cases executed');
