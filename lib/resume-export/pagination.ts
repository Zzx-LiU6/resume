export const a4Page = { width: 210 * 96 / 25.4, height: 297 * 96 / 25.4, margin: 14 * 96 / 25.4, sidebar: 62 * 96 / 25.4 }
const continuation = 22
export const continuationMarker = { x: 61, y: 37, size: 10, nameWidthRatio: 0.62 }

type VerticalBounds = { y: number; bottom: number }
type MeasuredText = VerticalBounds & { el: Element }
type MeasuredShape = VerticalBounds & { kind: string }
type PageSlice<T> = { selected: T[]; from: number; cut: number; dy: number }

export function yieldExportWork() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  return scheduler?.yield?.() ?? new Promise<void>((resolve) => setTimeout(resolve, 0))
}

export function shape(el: Element, origin: DOMRect) {
  const box = el.getBoundingClientRect()
  return { el, x:box.x-origin.x, y:box.y-origin.y, bottom:box.bottom-origin.y,
    width:box.width, height:box.height }
}

export function collectGroups(root: Element, origin: DOMRect, text: MeasuredText[], shapes: MeasuredShape[]) {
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

export async function paginateLane<T extends VerticalBounds>(
  root: Element,
  origin: DOMRect,
  atoms: T[],
  groups: number[][],
  signal: AbortSignal,
  onFailure: (reason: "limit" | "pagination") => Error,
) {
  const page = a4Page
  const personal = root.querySelector('.resume-personal, .resume-paper > header')
  const personalEnd = personal ? personal.getBoundingClientRect().bottom-origin.y : null
  // The personal block can occupy the entire first page even when the next
  // section's first line starts beyond it.
  const personalBoundary = personalEnd!==null && personalEnd<=page.height-page.margin ? [personalEnd] : []
  const starts = [...new Set([...atoms.map(x=>x.y),...groups.map(([start])=>start),...personalBoundary])].sort((a,b)=>a-b)
  const result: PageSlice<T>[] = []
  let from = 0
  let pending = atoms
  let deadline=performance.now()+14
  while (pending.length) {
    if (result.length >= 200) throw onFailure("limit")
    if(performance.now()>deadline){
      await yieldExportWork()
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
      if (boundary === undefined) throw onFailure("pagination")
      cut = boundary
    }
    const moves = (atom: (typeof atoms)[number])=>atom.y<cut-0.05
    const dy = top-from
    const selected = pending.filter(moves)
    result.push({ selected, from, cut, dy })
    pending = pending.filter(atom=>!moves(atom))
    if (pending.length && !selected.length) throw onFailure("pagination")
    from = cut
  }
  return result
}
