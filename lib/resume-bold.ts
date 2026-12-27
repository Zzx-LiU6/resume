export type BoldRange = { start: number; end: number }
export type BulletBold = { index: number; ranges: BoldRange[] }

export const MAX_BOLD_RANGES = 256
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })

export function validBold(text: string, ranges?: BoldRange[]) {
  if (!ranges) return true
  const segments = graphemes.segment(text)
  const atBoundary = (index: number) => index === text.length || segments.containing(index)?.index === index
  return ranges.every(({ start, end }, i) =>
    start < end && atBoundary(start) && atBoundary(end) && (i === 0 || ranges[i - 1].end < start))
}

export function validBulletBold(bullets: string[], format?: BulletBold[]) {
  return !format || format.every(({ index, ranges }, i) =>
    index < bullets.length && (i === 0 || format[i - 1].index < index) && validBold(bullets[index], ranges))
}

function mergeRanges(ranges: BoldRange[]) {
  const merged: BoldRange[] = []
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    if (range.start >= range.end) continue
    const last = merged.at(-1)
    if (last && last.end >= range.start) last.end = Math.max(last.end, range.end)
    else merged.push({ start: range.start, end: range.end })
  }
  return merged
}

export function wholeGraphemes(text: string, start: number, end: number): BoldRange {
  if (start === end) return { start, end }
  const segments = graphemes.segment(text)
  const left = segments.containing(start)
  const right = segments.containing(end - 1)
  return { start: left?.index ?? start, end: right ? right.index + right.segment.length : end }
}

export function fullyBold(ranges: readonly BoldRange[], selection: BoldRange) {
  return ranges.some(({ start, end }) => start <= selection.start && end >= selection.end)
}

export function toggleBold(ranges: readonly BoldRange[], selection: BoldRange) {
  if (selection.start === selection.end) return ranges
  const next = fullyBold(ranges, selection)
    ? mergeRanges(ranges.flatMap(({ start, end }) => [
      { start, end: Math.min(end, selection.start) },
      { start: Math.max(start, selection.end), end },
    ]))
    : mergeRanges([...ranges, selection])
  return next.length <= MAX_BOLD_RANGES ? next : ranges
}

export type EditOrigin = BoldRange & { inputType: string }

// Anchor native edits to the actual selection (including repeated characters).
// For unlocated replacements keep only an unambiguous prefix and suffix.
export function rebaseBold(previous: string, next: string, ranges: readonly BoldRange[], origin?: EditOrigin): BoldRange[] {
  if (!ranges.length || !next) return []
  if (previous === next) return [...ranges]
  let start = origin?.start ?? 0
  let end = origin?.end ?? 0
  const delta = next.length - previous.length
  if (origin && start === end && delta < 0 && origin.inputType.startsWith("delete")) {
    if (origin.inputType.endsWith("Backward")) start += delta
    else end -= delta
  }
  if (!origin || start < 0 || end > previous.length || end + delta < start ||
    previous.slice(0, start) !== next.slice(0, start) || previous.slice(end) !== next.slice(end + delta)) {
    start = 0
    const limit = Math.min(previous.length, next.length)
    while (start < limit && previous[start] === next[start]) start++
    let suffix = 0
    while (suffix < limit && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]) suffix++
    // Shared duplicated text could belong to either edge. Leave that interval unformatted.
    const overlap = Math.max(0, start + suffix - limit)
    start -= overlap
    end = previous.length - (suffix - overlap)
    origin = undefined
  }

  if (start === 0 && end === previous.length) return []
  const moved = ranges.flatMap((range) => {
    const { start: a, end: b } = range
    if (b <= start) return [range]
    if (a >= end) return [{ start: a + delta, end: b + delta }]
    if (origin && a < start && end < b) return [{ start: a, end: b + delta }]
    return [
      { start: a, end: Math.min(b, start) },
      { start: Math.max(a, end) + delta, end: b + delta },
    ]
  })
  // Composition can join adjacent code points. Keep only complete surviving clusters.
  const breaks = graphemes.segment(next)
  return mergeRanges(moved.map(({ start: a, end: b }) => {
    if (a >= b) return { start: a, end: b }
    const first = breaks.containing(a)
    const last = breaks.containing(b - 1)
    return {
      start: first && first.index < a ? first.index + first.segment.length : a,
      end: last && last.index + last.segment.length > b ? last.index : b,
    }
  })).slice(0, MAX_BOLD_RANGES)
}

export function normalizedText(text: string, ranges?: readonly BoldRange[]) {
  if (!text.includes("\r")) return { text, ranges }
  const removed = Array.from(text.matchAll(/\r\n/g), ({ index }) => index)
  const normalized = text.replace(/\r\n?/g, "\n")
  if (!ranges?.length || !removed.length) return { text: normalized, ranges }
  const offset = (index: number) => index - removed.filter((cr) => cr + 1 < index).length
  return { text: normalized, ranges: ranges.map(({ start, end }) => ({ start: offset(start), end: offset(end) })) }
}

export function rawBold(text: string, normalized: readonly BoldRange[]) {
  if (!text.includes("\r\n")) return [...normalized]
  const removed = Array.from(text.matchAll(/\r\n/g), ({ index }) => index)
  const offset = (index: number) => {
    let source = index
    for (const cr of removed) {
      if (cr >= source) break
      source++
    }
    return source
  }
  return normalized.map(({ start, end }) => ({ start: offset(start), end: offset(end) }))
}

export function boldRuns(text: string, ranges?: readonly BoldRange[]) {
  const runs: { text: string; bold: boolean }[] = []
  let from = 0
  for (const { start, end } of ranges ?? []) {
    if (from < start) runs.push({ text: text.slice(from, start), bold: false })
    runs.push({ text: text.slice(start, end), bold: true })
    from = end
  }
  if (from < text.length) runs.push({ text: text.slice(from), bold: false })
  return runs
}
