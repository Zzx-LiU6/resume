import {createRequire} from 'node:module'
import runtime from '../cvflow-r0/runtime.cjs'
const { chromium, output, localOrigin } = runtime
const require = createRequire(import.meta.url)
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises'
import path from 'node:path'
const staticDir = path.resolve(process.env.CV_STATIC_OUT || process.env.CV_AUDIT_OUTPUT)
const proofFiles = path.resolve(process.env.CV_PDF_FILES || output)
const origin = localOrigin(process.env.CV_AUDIT_FRONTEND || 'http://127.0.0.1:3155')
const viewer = path.join(staticDir,'viewer')
await mkdir(staticDir,{recursive:true})

await mkdir(viewer,{recursive:true})
for(const file of ['pdf.min.mjs','pdf.worker.min.mjs']){
  await copyFile(require.resolve('pdfjs-dist/build/'+file),path.join(viewer,file))
}
await writeFile(path.join(viewer,'index.html'),`<!doctype html><meta charset="utf-8"><title>CVFlow PDF text test</title>
<style>body{margin:0}.page{position:relative}.textLayer{position:absolute;inset:0;overflow:hidden;text-size-adjust:none;transform-origin:0 0}.textLayer :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0 0}.textLayer span{font-size:calc(var(--total-scale-factor)*var(--font-height));transform:rotate(var(--rotate,0deg)) scaleX(var(--scale-x,1))}.textLayer ::selection{background:#ffcc2680}</style>
<div class="page"><canvas></canvas><div class="textLayer"></div></div>
<script type="module">import {getDocument,GlobalWorkerOptions,TextLayer} from './pdf.min.mjs';
GlobalWorkerOptions.workerSrc='/viewer/pdf.worker.min.mjs';
window.loadProof=async (bytes,mode=false)=>{
 const pdf=await getDocument({data:new Uint8Array(bytes),isEvalSupported:false}).promise;
 const page=await pdf.getPage(1), viewport=page.getViewport({scale:1.45});
 const canvas=document.querySelector('canvas'), container=document.querySelector('.textLayer');
 canvas.width=viewport.width; canvas.height=viewport.height; container.replaceChildren();
 container.style.setProperty('--total-scale-factor','1.45');
 container.style.width=viewport.width+'px';container.style.height=viewport.height+'px';
 const content=await page.getTextContent({disableNormalization:mode});
 const layer=new TextLayer({textContentSource:content,container,viewport});
 await page.render({canvas,viewport}).promise; await layer.render();
 return content.items.map(item=>item.str).filter(Boolean);
}
</script>`)
const browser=await chromium.launch({executablePath:process.env.CV_AUDIT_CHROMIUM||'/usr/bin/chromium'})
const rows=[]
try{
  const ctx=await browser.newContext({permissions:['clipboard-read','clipboard-write'],viewport:{width:950,height:1250}})
  await ctx.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort())
  const page=await ctx.newPage()
  const capture=[]
  page.on('console',message=>capture.push({level:message.type(),text:message.text()}))
  for(const [name,target] of [['ordinary-en','Synthetic School'],['zh-stacked','合成姓名'],['rules','Noe\u0308l'],['unicode-c2','e\u0308\u0301']]){
    const bytes=Array.from(await readFile(path.join(proofFiles,'pdf',name+'.pdf')))
    await page.goto(origin+'/viewer/index.html')
    await page.waitForFunction(()=>typeof loadProof==='function')
    const visible=await page.evaluate(bytes=>loadProof(bytes),bytes)
    const raw=await page.evaluate(bytes=>loadProof(bytes,true),bytes)
    const found = visible.join(' ').normalize('NFC').includes(target.normalize('NFC'))
    const located=await page.evaluate(target=>{
      const spans=[...document.querySelectorAll('.textLayer span')]
      let selectionSpec
      for(const span of spans){
        const text=span.textContent
        const direct=text.indexOf(target)
        if(direct>=0){selectionSpec={span,start:direct,end:direct+target.length};break}
        for(const {index,segment} of new Intl.Segmenter().segment(text)){
          const end=Math.min(text.length,index+target.length+1)
          for(let offset=index+segment.length;offset<=end;offset++){
            if(text.slice(index,offset).normalize('NFC')===target.normalize('NFC')){
              selectionSpec={span,start:index,end:offset};break
            }
          }
          if(selectionSpec)break
        }
        if(selectionSpec)break
      }
      if(!selectionSpec)return null
      const {span,start,end}=selectionSpec
      const range=document.createRange()
      range.setStart(span.firstChild,start)
      range.setEnd(span.firstChild,end)
      const selection=getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      return selection.toString()
    },target)
    await page.keyboard.press('Control+c')
    const clipboard=await page.evaluate(()=>navigator.clipboard.readText())
    await page.screenshot({path:path.join(output,'viewer-'+name+'.png')})
    const equivalent=clipboard.normalize('NFC')===target.normalize('NFC')
    rows.push({name,target,located,clipboard,found,equivalent,strict:clipboard===target,
      sourceCodes:Array.from(target,c=>c.codePointAt(0)),clipboardCodes:Array.from(clipboard,c=>c.codePointAt(0)),visible,raw})
    console.log(JSON.stringify({name,target,located,clipboard,equivalent}))
  }
  await writeFile(path.join(output,'viewer-check.json'),JSON.stringify({rows,capture},null,2))
  if(rows.some(row=>!row.equivalent||!row.found))process.exitCode=1
}finally{await browser.close()}
