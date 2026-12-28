const {output: evidence, localOrigin, launch, mockURL} = require('./runtime.cjs');
const fs=require('node:fs/promises');
const assert=require('node:assert/strict');
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3100');
const devOrigin = localOrigin(process.env.CV_AUDIT_DEV || 'http://127.0.0.1:3101');
(async()=>{
 const browser=await launch();
 const result={};
 const device=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const page=await device.newPage();
 await page.route('**/*',r=>r.request().url() !== mockURL && r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 await page.goto(origin);
 await page.locator('[data-draft-status]:not([data-draft-status="loading"])').waitFor();
 await page.getByLabel('姓名').fill('Synthetic Mobile');
 await page.getByRole('button',{name:'自我介绍',exact:true}).tap();
 await page.getByPlaceholder('写下你的自我介绍...').fill('合成触屏正文');
 await page.getByRole('button',{name:/JD 定向润色/}).tap();
 await page.locator('#jd-input').fill('Synthetic mobile JD');
 await page.getByRole('button',{name:'保存草稿'}).tap();
 await page.locator('header.no-print button').evaluateAll(bs=>bs.length);
 const exportBtn=page.locator('header.no-print button').filter({has:page.locator('svg.lucide-download')});
 await exportBtn.tap();
 const menu=page.getByRole('button',{name:/^(兼容打印|导出为 PDF)/});
 await menu.waitFor();
 const menuRect=await menu.boundingBox();
 await page.screenshot({path:evidence+'/mobile-export-menu.png'});
 await page.keyboard.press('Escape');
 const escapeDismissed=!(await menu.count());
 await page.getByRole('button',{name:/PPTX 演示文稿/}).waitFor();
 const d=page.waitForEvent('download');
 await page.getByRole('button',{name:/PPTX 演示文稿/}).tap();
 const download=await d;
 result.touch390={name:await page.getByLabel('姓名').inputValue(),previewUpdated:(await page.locator('#resume-preview').textContent()).includes('合成触屏正文'),jd:await page.locator('#jd-input').inputValue(),export:download.suggestedFilename(),menuRect,escapeDismissed};
 await device.close();
 const p=await browser.newPage({viewport:{width:1440,height:950}});
 const dialogs=[];
 p.on('dialog',d=>{dialogs.push(d.message());d.accept();});
 let devRequestCaught=false;
 await p.route('**/*',r=> {
   const url=r.request().url();
   if(url===mockURL){
     devRequestCaught=true;
     return r.fulfill({json:{
       version:2,requestId:r.request().postDataJSON().requestId,
       changes:[{section:'intro',field:'text',value:'Dev mocked result'}],
     }});
   }
   return url.startsWith(devOrigin+'/')?r.continue():r.abort();
 });
 await p.goto(devOrigin+'/');
 await p.locator('[data-draft-status]:not([data-draft-status="loading"])').waitFor();
 await p.getByLabel('姓名').fill('Dev synthetic');
 await p.getByRole('button',{name:'自我介绍',exact:true}).click();
 await p.getByPlaceholder('写下你的自我介绍...').fill('Dev synthetic text');
 await p.getByRole('button',{name:'AI一键润色'}).click();
 await p.getByRole('button',{name:'应用建议（1）',exact:true}).click();
 result.dev={name:await p.getByLabel('姓名').inputValue(),externalConfigured:devRequestCaught,previewMockApplied:(await p.locator('#resume-preview').textContent()).includes('Dev mocked result'),dialogs};
 assert.equal(result.touch390.name,'Synthetic Mobile');
 assert.equal(result.dev.name,'Dev synthetic');
 assert.ok(result.touch390.previewUpdated && result.dev.previewMockApplied);
 await browser.close();
 await fs.writeFile(evidence+'/additional-browser.json',JSON.stringify(result,null,2));
 console.log(result);
})().catch(e=>{console.error(e);process.exit(1);});
