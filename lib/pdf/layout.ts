import { PdfExportError } from "./errors"
import { activateFaces, fieldFor, glyphFamily, pdfFontStack, unsupportedGlyph, yieldPdfWork, type FontScan } from "./fonts"
import type { Decoration, FontManifest, Icon, Lane, MarkerRun, PdfPlan, Photo, TextLine, TextRun } from "./plan"

type TextRecord = TextLine & { el: Element }
type Shape = (Photo | Icon | Decoration) & { el: Element }

const segmenter = new Intl.Segmenter()
const page = {width:210 * 96 / 25.4, height:297 * 96 / 25.4, margin:14 * 96 / 25.4, sidebar:62 * 96 / 25.4}
const continuation = 22
const canvas = document.createElement('canvas').getContext('2d')!
const weight = (style: CSSStyleDeclaration) => Number(style.fontWeight)
const canvasFont = (size: number, w = 400) => w + ' ' + size + 'px ' + pdfFontStack
const tidyColor = (color: string) => color.startsWith('rgb') ? '#' + (color.match(/\d+/g) ?? []).slice(0,3).map(n=>Number(n).toString(16).padStart(2,'0')).join('') : color
function styleOf(el: Element) {
  const style = getComputedStyle(el)
  return {
    size:parseFloat(style.fontSize), weight:weight(style), color:tidyColor(style.color),
    track:parseFloat(style.letterSpacing)||0, height:parseFloat(style.lineHeight),
  }
}

async function collectText(root: Element, origin: DOMRect, fonts: FontManifest, scan: FontScan, signal: AbortSignal) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const records: TextRecord[] = []
  const metricCache = new Map<string, number>()
  let visited=0, deadline=performance.now()+14
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const el = node.parentElement!
    const style = styleOf(el)
    const key = style.size+':'+style.weight
    if (!metricCache.has(key)) {
      canvas.font = style.weight+' '+style.size+'px CVFlowPdfGeist'
      metricCache.set(key, canvas.measureText('Hg').fontBoundingBoxAscent)
    }
    const ascent = metricCache.get(key)!
    const position=fieldFor(node)
    let line: TextRecord | undefined
    let run: TextRun | undefined
    for (const {segment,index} of segmenter.segment(node.data)) {
      if((++visited&127)===0 && performance.now()>deadline){
        await yieldPdfWork()
        signal?.throwIfAborted()
        deadline=performance.now()+14
      }
      if (/^[\n\r\t]+$/.test(segment)) continue
      const family = scan.cache.get(style.weight+' '+segment)
        ?? glyphFamily(segment,style.weight,fonts,scan.selected,{...position,offset:index})
      range.setStart(node,index)
      range.setEnd(node,index + segment.length)
      const bounds = range.getBoundingClientRect()
      if (!bounds.height || !bounds.width) {
        if (segment === " ") continue
        throw unsupportedGlyph(segment, { ...position, offset:index })
      }
      const x = bounds.x - origin.x, y = bounds.y - origin.y
      if (!line || Math.abs(line.y-y)>1) {
        line = {el, y, bottom:y+Math.min(bounds.height,(Number.isFinite(style.height)?style.height:bounds.height)-0.15), runs:[], kind:'text', ...position}
        records.push(line)
        run = undefined
      }
      if (!run || run.family !== family || Math.abs(run.right-x)>2) {
        run = {x, y, right:x, family, text:'', size:style.size, color:style.color, track:style.track, ascent}
        line.runs.push(run)
      }
      run.text += segment
      run.right = x+bounds.width
    }
  }
  return records
}

function shape(el: Element, origin: DOMRect) {
  const box = el.getBoundingClientRect()
  return { el, x:box.x-origin.x, y:box.y-origin.y, bottom:box.bottom-origin.y,
    width:box.width, height:box.height }
}

function collectShapes(root: Element, origin: DOMRect) {
  const data: Shape[] = []
  for (const el of root.querySelectorAll('.resume-entry-skill, .resume-section-title, header, img, svg')) {
    const style = getComputedStyle(el)
    if (el instanceof HTMLImageElement) {
      if (!/^data:image\/[a-z.+-]+;base64,/i.test(el.src) || !el.naturalWidth) throw new PdfExportError('PDF_WRITE_FAILED')
      if (el.naturalWidth * el.naturalHeight > 40_000_000) throw new PdfExportError('PDF_RESOURCE_LIMIT')
      const box = shape(el,origin)
      const image = document.createElement('canvas')
      image.width = Math.ceil(box.width*3)
      image.height = Math.ceil(box.height*3)
      const scale = Math.max(image.width/el.naturalWidth,image.height/el.naturalHeight)
      const cropWidth = image.width/scale, cropHeight = image.height/scale
      image.getContext('2d')!.drawImage(el,(el.naturalWidth-cropWidth)/2,(el.naturalHeight-cropHeight)/2,
        cropWidth,cropHeight,0,0,image.width,image.height)
      data.push({...box,kind:'photo',border:tidyColor(style.borderColor),radius:parseFloat(style.borderRadius)||0,src:image.toDataURL('image/png')})
    } else if (el.matches('svg')) {
      const paths = Array.from(el.children, child=>({tag:child.localName,
        props:Object.fromEntries(Array.from(child.attributes, ({name,value})=>[name,value]))}))
      data.push({...shape(el,origin),kind:'icon',paths,color:tidyColor(style.color)})
    } else if (el.matches('.resume-entry-skill')) {
      data.push({...shape(el,origin),kind:'card',color:tidyColor(style.backgroundColor),radius:parseFloat(style.borderRadius)||0})
    } else if (parseFloat(style.borderBottomWidth)>0) {
      const box = shape(el,origin)
      box.height = parseFloat(style.borderBottomWidth)
      box.y = box.bottom-box.height
      data.push({...box,kind:'rule',color:tidyColor(style.borderBottomColor)})
    }
  }
  return data
}

function collectGroups(root: Element, origin: DOMRect, text: TextRecord[], shapes: Shape[]) {
  const groups = shapes.filter(shape=>shape.kind==='photo'||shape.kind==='icon').map(({y,bottom})=>[y,bottom])
  for (const section of root.querySelectorAll('section')) {
    const title = section.querySelector(':scope > h2')
    const following = text.find(line=>section.contains(line.el) && !title?.contains(line.el))
    if (title && following) groups.push([shape(title,origin).y,following.bottom])
  }
  for (const field of root.querySelectorAll('.resume-personal h1, header h1, .resume-intention, .resume-contact')) {
    const box=shape(field,origin)
    if(box.height<=210) groups.push([box.y,box.bottom])
  }
  for (const entry of root.querySelectorAll('.resume-entry, .resume-personal')) {
    const box = shape(entry,origin)
    const short = box.height < 210 && (entry.hasAttribute('data-compact') || entry.matches('.resume-entry-skill, [data-resume-section="awards"] .resume-entry, header, .resume-personal'))
    if (short) {
      groups.push([box.y,box.bottom])
      continue
    }
    const header = entry.querySelector(':scope > .resume-entry-head')
    if (header) {
      const geometry = shape(header,origin)
      const firstBody = text.find(line=>entry.contains(line.el)&&!header.contains(line.el))
      const bottom = firstBody?.bottom ?? geometry.bottom
      if (bottom-geometry.y < 240) groups.push([geometry.y,bottom])
    }
    for (const el of entry.querySelectorAll('p, li')) {
      const part = shape(el,origin)
      if (part.height <= 82) groups.push([part.y,part.bottom])
    }
  }
  return groups
}

async function paginate(root: Element, origin: DOMRect, fonts: FontManifest, scan: FontScan, signal: AbortSignal, label: Lane['label']) {
  const text = await collectText(root,origin,fonts,scan,signal)
  const shapes = collectShapes(root,origin)
  const groups = collectGroups(root,origin,text,shapes)
  const atoms = [...text,...shapes.filter(({kind})=>kind!=='card')]
  const personal = root.querySelector('.resume-personal, .resume-paper > header')
  const personalEnd = personal ? personal.getBoundingClientRect().bottom-origin.y : null
  // The personal block can occupy the entire first page even when the next
  // section's first line starts beyond it.
  const personalBoundary = personalEnd!==null && personalEnd<=page.height-page.margin ? [personalEnd] : []
  const starts = [...new Set([...atoms.map(x=>x.y),...groups.map(([start])=>start),...personalBoundary])].sort((a,b)=>a-b)
  const result: Lane[] = []
  let from = 0
  let pending = atoms
  let deadline=performance.now()+14
  while (pending.length) {
    if (result.length >= 200) throw new PdfExportError('PDF_RESOURCE_LIMIT')
    if(performance.now()>deadline){
      await yieldPdfWork()
      signal?.throwIfAborted()
      deadline=performance.now()+14
    }
    const top = result.length ? page.margin+continuation : 0
    const limitY = from+page.height-page.margin-top
    let cut = Infinity
    if (pending.some(a=>a.bottom > limitY+0.05)) {
      const last = pending.reduce((max,a)=>Math.max(max,a.y),0)
      const candidates = starts.filter(y=>y>from+0.05 && y<=limitY+0.05 && y<=last)
      const boundary = candidates.reverse().find(y=>pending.some(a=>a.y<y-0.05)
        && pending.every(a=>a.y>=y-0.05 || a.bottom<=y+0.05)
        && groups.every(([start,end])=>y<=start+0.05 || y>=end-0.05))
      if (boundary === undefined) throw new PdfExportError('PDF_PAGINATION')
      cut = boundary
    }
    const moves = (atom: (typeof atoms)[number])=>atom.y<cut-0.05
    const dy = top-from
    const selected = pending.filter(moves)
    const draw = selected.map(atom=>({...atom,y:atom.y+dy,bottom:atom.bottom+dy,el:undefined}))
    const laneCards = shapes.filter((atom): atom is Decoration & { el: Element } =>atom.kind==='card' && atom.y<cut && atom.bottom>from)
    const cards = laneCards.map(card=>{
      const y = Math.max(from,card.y)
      const bottom = Math.min(cut,card.bottom)
      return {...card,el:undefined,y:y+dy,bottom:bottom+dy,height:bottom-y,radius:y>card.y||bottom<card.bottom?0:card.radius}
    })
    for (const atom of draw) if (atom.kind==='text') {
      atom.runs = atom.runs.map(run=>({...run,y:run.y+dy}))
    }
    result.push({draw:[...cards,...draw],from,cut:Number.isFinite(cut)?cut:null,dy,label})
    pending = pending.filter(atom=>!moves(atom))
    if (pending.length && !selected.length) throw new PdfExportError('PDF_PAGINATION')
    from = cut
  }
  return result
}

export async function makeLayout(paper: HTMLElement, theme: PdfPlan['theme'], name: string, fonts: FontManifest, scan: FontScan, signal: AbortSignal): Promise<PdfPlan> {
  const origin = paper.getBoundingClientRect()
  const left = paper.querySelector(':scope > aside')
  const right = paper.querySelector(':scope > .resume-content')
  const split = paper.dataset.resumeLayout==='split'
  const a = split ? left && await paginate(left,origin,fonts,scan,signal,'left')
    : await paginate(paper,origin,fonts,scan,signal,'single')
  const b = split ? right && await paginate(right,origin,fonts,scan,signal,'right') : null
  const count = Math.max(a?.length ?? 0,b?.length ?? 0,1)
  let continuationName = name.replace(/\s+/gu,' ').trim()
  if (count > 1 && continuationName) {
    const footerFonts=new Set<string>()
    for(const {segment} of segmenter.segment(continuationName)){
      footerFonts.add(glyphFamily(segment,400,fonts,scan.selected,{field:'personal.fullName'}))
    }
    if([...footerFonts].some(family=>!scan.selected.has(family))){
      await activateFaces(new Set([...scan.selected,...footerFonts]),fonts,signal)
    }
    canvas.font=canvasFont(10)
    let shown = ''
    for (const {segment} of segmenter.segment(continuationName)) {
      if (canvas.measureText(shown+segment+'…').width > page.width * 0.62) break
      shown += segment
    }
    continuationName = shown===continuationName?shown:shown+'…'
  }
  const pages = Array.from({length:count}, (_,i)=>{
    const lanes = [a?.[i],b?.[i]].filter((lane): lane is Lane => lane !== undefined)
    const counter=(i+1)+'/'+count
    const marker = i ? {color:theme.subtle,
      nameRuns:markerRuns(continuationName,fonts,scan.selected), counterRuns:markerRuns(counter,fonts,scan.selected)} : null
    return {lanes, marker}
  })
  return {pages,metrics:page,sidebar:Boolean(left), theme}
}

function markerRuns(text: string, fonts: FontManifest, selected: Set<string>) {
  const runs: Omit<MarkerRun, 'width'>[] = []
  canvas.font = canvasFont(10)
  for (const {segment} of segmenter.segment(text)) {
    const family = glyphFamily(segment,400,fonts,selected,{field:'personal.fullName'})
    const last = runs.at(-1)
    if (last?.family === family) last.text += segment
    else runs.push({family,text:segment})
  }
  return runs.map(run=>({...run,width:canvas.measureText(run.text).width}))
}
