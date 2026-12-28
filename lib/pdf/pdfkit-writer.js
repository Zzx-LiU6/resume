import PDFDocument, {registerStdFonts} from 'pdfkit'
import Helvetica from 'pdfkit/standard-fonts/Helvetica'
import {create as openFont} from 'fontkit'
import {usedFamilies} from './plan'

const pt = x=>x*.75
registerStdFonts(Helvetica)
function writeRun(doc,run,fonts,{x=run.x,y=run.y}={}) {
  doc.font(run.family).fontSize(pt(run.size)).fillColor(run.color)
  const ascender=run.ascent ?? fonts[run.family].ascent*run.size
  doc.text(run.text,pt(x),pt(y+ascender),{
    lineBreak:false,baseline:'alphabetic',characterSpacing:pt(run.track||0),features:{liga:false,clig:false},
  })
}
function paintIcon(doc,atom) {
  const scale=pt(atom.width)/24
  doc.save().translate(pt(atom.x),pt(atom.y)).scale(scale)
    .lineWidth(2).lineCap('round').lineJoin('round').strokeColor(atom.color)
  for(const {tag,props:p} of atom.paths){
    if(tag==='path') doc.path(p.d).stroke()
    else if(tag==='circle') doc.circle(+p.cx,+p.cy,+p.r).stroke()
    else if(tag==='line') doc.moveTo(+p.x1,+p.y1).lineTo(+p.x2,+p.y2).stroke()
    else if(tag==='rect') doc.roundedRect(+p.x,+p.y,+p.width,+p.height,+p.rx||0).stroke()
    else if(tag==='polyline'){
      const points=p.points.trim().split(/[,\s]+/).map(Number)
      doc.moveTo(points[0],points[1])
      for(let i=2;i<points.length;i+=2)doc.lineTo(points[i],points[i+1])
      doc.stroke()
    }
  }
  doc.restore()
}
function paint(doc,atom,fonts) {
  const [x,y,w,h]=[atom.x,atom.y,atom.width,atom.height].map(pt)
  if(atom.kind==='text'){
    for(const run of atom.runs)writeRun(doc,run,fonts)
  }else if(atom.kind==='photo'){
    doc.save().roundedRect(x,y,w,h,pt(atom.radius)).clip().image(atom.src,x,y,{width:w,height:h}).restore()
    doc.roundedRect(x,y,w,h,pt(atom.radius)).lineWidth(.75).strokeColor(atom.border).stroke()
  }else if(atom.kind==='icon'){
    paintIcon(doc,atom)
  }else{
    doc.roundedRect(x,y,w,h,pt(atom.radius||0)).fill(atom.color)
  }
}
function paintLane(doc,atoms,fonts){
  for(let i=0;i<atoms.length;){
    const first=atoms[i++]
    if(first.kind!=='text'){
      paint(doc,first,fonts)
      continue
    }
    const group=[first]
    while(i<atoms.length && atoms[i].kind==='text'){
      const [next]=atoms[i].runs
      const end=group.at(-1).runs.at(-1)
      if(Math.abs(next.y+next.ascent-end.y-end.ascent)>1.25 || Math.abs(next.x-end.right)>2.5)break
      group.push(atoms[i++])
    }
    const original=group.flatMap(atom=>atom.runs).map(run=>run.text).join('')
    const tagged=original!==original.normalize('NFC')
    if(tagged)doc.markContent('Span',{actual:original})
    for(const atom of group)paint(doc,atom,fonts)
    if(tagged)doc.endMarkedContent()
  }
}
function marker(doc,runs,color,x,right,fonts){
  let next=right?x-runs.reduce((sum,r)=>sum+r.width,0):x
  for(const run of runs){
    writeRun(doc,{...run,x:next,y:37,size:10,color},fonts)
    next+=run.width
  }
}
const parsedFonts = new Map()
export async function renderPdfKit(layout,fonts,readFont) {
  const {metrics,theme,sidebar,pages}=layout
  for(const name of usedFamilies(layout)){
    const spec=fonts[name]
    if(!parsedFonts.has(spec.file)){
      const buffer=await readFont(spec)
      parsedFonts.set(spec.file,openFont(new Uint8Array(buffer)))
    }
  }
  const doc=new PDFDocument({autoFirstPage:false,margin:0,info:{Title:'CVFlow'}})
  const result=new Promise((resolve,reject)=>{
    const chunks=[]
    doc.on('data',chunk=>chunks.push(chunk))
    doc.on('end',()=>resolve(new Blob(chunks,{type:'application/pdf'})))
    doc.on('error',reject)
  })
  for(const name of usedFamilies(layout))doc.registerFont(name,parsedFonts.get(fonts[name].file))
  for(const {lanes,marker:header} of pages){
    doc.addPage({size:[pt(metrics.width),pt(metrics.height)],margin:0})
    doc.rect(0,0,pt(metrics.width),pt(metrics.height)).fill(theme.paper)
    if(sidebar)doc.rect(0,0,pt(metrics.sidebar),pt(metrics.height)).fill(theme.tagBg)
    for(const lane of lanes)paintLane(doc,lane.draw,fonts)
    if(header){
      marker(doc,header.nameRuns,header.color,61,false,fonts)
      marker(doc,header.counterRuns,header.color,metrics.width-61,true,fonts)
    }
  }
  doc.end()
  return result
}
