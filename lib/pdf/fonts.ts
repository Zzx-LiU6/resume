import { PdfExportError, type PdfField } from "./errors"
import type { FontFaceSpec, FontManifest } from "./plan"

export const pdfFontStack = "CVFlowPdfGeist, CVFlowPdfCJK, CVFlowPdfSymbols"
const segmenter = new Intl.Segmenter()
const unsupportedSequence = /[\p{Regional_Indicator}\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}\u{1F3FB}-\u{1F3FF}]/u
const buffers = new Map<string, ArrayBuffer>()
const reloadFonts = new Set<string>()
const browserFaces = new Map<string, FontFace>()
const activeFaces = new Map<string, FontFace>()
let manifest: FontManifest | undefined

export type FontScan = { selected: Set<string>; cache: Map<string, string> }

export function yieldPdfWork() {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  return scheduler?.yield?.() ?? new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function contains(ranges: FontFaceSpec["ranges"], code: number) {
  let left = 0
  let right = ranges.length
  while (left < right) {
    const mid = (left + right) >> 1
    if (ranges[mid][1] < code) left = mid + 1
    else right = mid
  }
  return left < ranges.length && ranges[left][0] <= code
}

export function glyphFamily(
  grapheme: string, weight: number, fonts: FontManifest, selected: Set<string> | undefined,
  position: PdfField & { offset?: number },
) {
  const values = Array.from(grapheme, (char) => char.codePointAt(0)!)
  const cjkWeight = weight >= 600 ? 700 : 400
  const preferred = "geist-" + weight
  const core = "cjkCore-" + cjkWeight
  const full = "cjk-" + cjkWeight
  const auxiliary = "symbol-" + cjkWeight
  const covers = (name: string) => fonts[name] && values.every((code) => contains(fonts[name].ranges, code))
  if (!unsupportedSequence.test(grapheme)) {
    if (covers(preferred)) return preferred
    if (!selected?.has(full) && covers(core)) return core
    if (covers(full)) return full
    if (covers(auxiliary)) return auxiliary
  }
  throw unsupportedGlyph(grapheme, position)
}

export function unsupportedGlyph(grapheme: string, position: PdfField & { offset?: number }) {
  return new PdfExportError("PDF_FONT_UNSUPPORTED", {
    ...position,
    codes: Array.from(grapheme, (char) => "U+" + char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")),
  })
}

export async function loadManifest(signal: AbortSignal) {
  if (manifest) return manifest
  try {
    const response = await fetch("/pdf-fonts/manifest.json", { cache: "no-cache", signal })
    if (!response.ok) throw new PdfExportError("PDF_FONT_LOAD")
    const data: FontManifest = await response.json()
    signal.throwIfAborted()
    manifest = data
    return data
  } catch {
    signal.throwIfAborted()
    throw new PdfExportError("PDF_FONT_LOAD")
  }
}

async function fetchFont(file: string, cache: RequestCache, signal: AbortSignal) {
  const response = await fetch("/pdf-fonts/assets/" + file, { cache, signal })
  if (!response.ok) throw new PdfExportError("PDF_FONT_LOAD")
  return response.arrayBuffer()
}

export async function fontBuffer(spec: FontFaceSpec, signal: AbortSignal) {
  const cached = buffers.get(spec.file)
  if (cached) return cached
  try {
    const cache = reloadFonts.has(spec.file) ? "reload" : "force-cache"
    const chunks = await Promise.all((spec.parts.length ? spec.parts : [spec.file]).map((file) => fetchFont(file, cache, signal)))
    signal.throwIfAborted()
    let offset = 0
    const bytes = new Uint8Array(spec.bytes)
    for (const chunk of chunks) {
      bytes.set(new Uint8Array(chunk), offset)
      offset += chunk.byteLength
    }
    if (offset !== bytes.length) throw new PdfExportError("PDF_FONT_LOAD")
    buffers.set(spec.file, bytes.buffer)
    reloadFonts.delete(spec.file)
    return bytes.buffer
  } catch {
    signal.throwIfAborted()
    reloadFonts.add(spec.file)
    throw new PdfExportError("PDF_FONT_LOAD")
  }
}

export function fieldFor(node: Text): PdfField {
  const el = node.parentElement!
  const personal = el.closest(".resume-personal, .resume-paper > header")
  if (personal) {
    if (el.closest("h1")) return { field: "personal.fullName" }
    if (el.closest(".resume-intention")) return { field: "personal.jobIntention" }
    const contact = el.closest<HTMLElement>(".resume-contact")
    if (contact) return { field: "personal." + (contact.dataset.pdfField ?? "contacts") }
  }
  const section = el.closest<HTMLElement>("[data-resume-section]")
  if (!section) return { field: "resume" }
  const entryId = el.closest<HTMLElement>("[data-resume-entry-id]")?.dataset.resumeEntryId
  const fields = [
    ["title", "h2"], ["name", ".resume-entry-name"], ["secondary", ".resume-entry-secondary"],
    ["date", ".resume-entry-date"], ["details", ".resume-detail"], ["description", ".resume-bullets li, p"],
  ] as const
  const part = fields.find(([, selector]) => el.closest(selector))?.[0] ?? "body"
  return { field: section.dataset.resumeSection + "." + part, entryId }
}

export async function scanFonts(paper: HTMLElement, fonts: FontManifest, signal: AbortSignal): Promise<FontScan> {
  const selected = new Set(["geist-400"])
  const cache = new Map<string, string>()
  const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT)
  let count = 0
  let deadline = performance.now() + 12
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const weight = Number(getComputedStyle(node.parentElement!).fontWeight)
    selected.add("geist-" + weight)
    const field = fieldFor(node)
    for (const { segment, index } of segmenter.segment(node.data)) {
      if (++count > 120_000) throw new PdfExportError("PDF_RESOURCE_LIMIT")
      if ((count & 127) === 0 && performance.now() > deadline) {
        await yieldPdfWork()
        signal.throwIfAborted()
        deadline = performance.now() + 12
      }
      if (/^[\n\r\t]+$/.test(segment)) continue
      const key = weight + " " + segment
      let font = cache.get(key)
      if (!font) {
        font = glyphFamily(segment, weight, fonts, undefined, { ...field, offset: index })
        cache.set(key, font)
      }
      selected.add(font)
    }
  }
  for (const weight of [400, 700]) {
    const full = "cjk-" + weight
    const core = "cjkCore-" + weight
    if (selected.has(full)) {
      selected.delete(core)
      for (const [key, font] of cache) if (font === core) cache.set(key, full)
    }
  }
  return { selected, cache }
}

async function decodeFace(name: string, spec: FontFaceSpec, signal: AbortSignal) {
  const cached = browserFaces.get(spec.file)
  if (cached) return cached
  const [base, weight] = name.split("-")
  const family = base === "geist" ? "CVFlowPdfGeist" : base === "symbol" ? "CVFlowPdfSymbols" : "CVFlowPdfCJK"
  const bytes = await fontBuffer(spec, signal)
  signal.throwIfAborted()
  const url = URL.createObjectURL(new Blob([bytes], { type: "font/" + spec.format }))
  try {
    const face = new FontFace(family, `url("${url}")`, {
      weight: base === "geist" ? weight : weight === "400" ? "100 500" : "600 900",
    })
    await face.load()
    browserFaces.set(spec.file, face)
    return face
  } catch {
    signal.throwIfAborted()
    buffers.delete(spec.file)
    reloadFonts.add(spec.file)
    throw new PdfExportError("PDF_FONT_LOAD")
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function activateFaces(selected: Set<string>, fonts: FontManifest, signal: AbortSignal) {
  const found = await Promise.all([...selected].map(async (name) =>
    [name, await decodeFace(name, fonts[name], signal)] as const))
  signal.throwIfAborted()
  const desired = new Map(found)
  for (const [name, face] of activeFaces) {
    if (desired.get(name) === face) continue
    document.fonts.delete(face)
    activeFaces.delete(name)
  }
  for (const [name, face] of desired) {
    if (activeFaces.has(name)) continue
    document.fonts.add(face)
    activeFaces.set(name, face)
  }
}
