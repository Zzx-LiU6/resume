import { a4Page as page, collectGroups, paginateLane, shape } from "../resume-export/pagination"
import { PdfExportError } from "./errors"
import { activateFaces, fieldFor, glyphFamily, pdfFontStack, unsupportedGlyph, yieldPdfWork, type FontScan } from "./fonts"
import type { Decoration, FontManifest, Icon, Lane, MarkerRun, PdfPlan, Photo, TextLine, TextRun } from "./plan"

type TextRecord = TextLine & { el: Element }
type Shape = (Photo | Icon | Decoration) & { el: Element }

const segmenter = new Intl.Segmenter()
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


async function paginate(root: Element, origin: DOMRect, fonts: FontManifest, scan: FontScan, signal: AbortSignal, label: Lane['label']) {
  const text = await collectText(root,origin,fonts,scan,signal)
  const shapes = collectShapes(root,origin)
  const groups = collectGroups(root,origin,text,shapes)
  const atoms = [...text,...shapes.filter(({kind})=>kind!=='card')]
  const slices = await paginateLane(root, origin, atoms, groups, signal, (reason) =>
    new PdfExportError(reason === "limit" ? "PDF_RESOURCE_LIMIT" : "PDF_PAGINATION"))
  const result: Lane[] = []
  for (const { selected, from, cut, dy } of slices) {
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
