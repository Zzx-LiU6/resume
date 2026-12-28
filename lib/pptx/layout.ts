import { a4Page, collectGroups, continuationMarker, paginateLane, shape, yieldExportWork } from "../resume-export/pagination"
import { PptxExportError } from "./errors"
import { paintIcon, paintPhoto } from "./images"
import type { Decoration, ImageBox, PptxObject, PptxPlan, TextBox, TextRun } from "./plan"

export const officeFontStack = 'Arial, "Noto Sans CJK SC", sans-serif'
const segmenter = new Intl.Segmenter()
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff01-\uffef]/u
const illegalXml = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u
const fields = [
  ["h1", "Name"], [".resume-intention > span", "Job target"], [".resume-contact > span", "Contact"],
  ["h2", "Section title"], [".resume-entry-head > div", "Entry heading"], [".resume-entry-date", "Date"],
  [".resume-section p", "Paragraph"], [".resume-bullets li > span:last-child", "List item"],
  [".resume-bullets li > [aria-hidden]", "Bullet"],
]
const fieldSelector = fields.map(([selector]) => selector).join(", ")

type MeasuredLine = {
  kind: "line"
  el: Element
  x: number
  right: number
  y: number
  bottom: number
  spacing: number
  label: string
  runs: TextRun[]
}

type MeasuredObject = (Decoration | ImageBox) & { bottom: number }

function colorHex(color: string) {
  return color.startsWith("#") ? color.slice(1) : (color.match(/\d+/g) ?? []).slice(0, 3)
    .map((value) => Number(value).toString(16).padStart(2, "0")).join("")
}

function appendRun(runs: TextRun[], text: string, style: Omit<TextRun, "font" | "text">) {
  const previous = runs.at(-1)
  const font = eastAsian.test(text) ? "Noto Sans CJK SC"
    : /^\s+$/u.test(text) && previous ? previous.font : "Arial"
  if (previous?.font === font && previous.size === style.size && previous.color === style.color
    && previous.bold === style.bold && previous.tracking === style.tracking) {
    previous.text += text
  } else {
    runs.push({ text, font, ...style })
  }
}

async function measureFields(paper: HTMLElement, origin: DOMRect, signal: AbortSignal) {
  const range = document.createRange()
  const byField = new Map<Element, MeasuredLine[]>()
  let units = 0
  let deadline = performance.now() + 12

  for (const field of paper.querySelectorAll(fieldSelector)) {
    const label = fields.find(([selector]) => field.matches(selector))![1]
    const lines: MeasuredLine[] = []
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT)
    let line: MeasuredLine | undefined
    let leading = ""
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      // The DOM preview projects B2 BoldText into <strong> without changing text.
      const computed = getComputedStyle(node.parentElement!)
      const style = {
        size: parseFloat(computed.fontSize),
        bold: Number(computed.fontWeight) >= 600,
        color: colorHex(computed.color),
        tracking: parseFloat(computed.letterSpacing) || 0,
      }
      const spacing = parseFloat(computed.lineHeight) || style.size * 1.4
      if (illegalXml.test(node.data)) throw new PptxExportError("PPTX_UNICODE")
      for (const { segment, index } of segmenter.segment(node.data)) {
        if (++units > 120_000) throw new PptxExportError("PPTX_RESOURCE_LIMIT")
        if ((units & 63) === 0 && performance.now() > deadline) {
          await yieldExportWork()
          signal.throwIfAborted()
          deadline = performance.now() + 12
        }
        // Native line breaks are produced from measured rows, including the
        // vertical distance of blank rows in pre-wrap fields.
        if (/^[\r\n]+$/u.test(segment)) continue
        range.setStart(node, index)
        range.setEnd(node, index + segment.length)
        const box = range.getBoundingClientRect()
        if (!box.height || !box.width) {
          if (line) appendRun(line.runs, segment, style)
          else leading += segment
          continue
        }
        const x = box.left - origin.left
        const y = box.top - origin.top
        const right = box.right - origin.left
        // Inline name/subtitle fonts on the same baseline can have different tops.
        if (!line || Math.abs(line.y - y) > Math.min(7, spacing * 0.48)) {
          line = { kind: "line", el: field, label, x, right, y, bottom: y + style.size * 1.28, spacing, runs: [] }
          lines.push(line)
        } else {
          line.x = Math.min(line.x, x)
          line.y = Math.min(line.y, y)
          line.right = Math.max(line.right, right)
          line.bottom = Math.max(line.bottom, y + style.size * 1.28)
        }
        if (leading) {
          appendRun(line.runs, leading, style)
          leading = ""
        }
        appendRun(line.runs, segment, style)
      }
    }
    // A wholly invisible field still needs a text run if it contains legal
    // Unicode controls. Its position comes from the field's own line box.
    if (!lines.length && leading) {
      const box = shape(field, origin)
      const computed = getComputedStyle(field)
      const size = parseFloat(computed.fontSize)
      const runs: TextRun[] = []
      appendRun(runs, leading, { size, bold: Number(computed.fontWeight) >= 600, color: colorHex(computed.color), tracking: 0 })
      lines.push({ kind: "line", el: field, label, x: box.x, right: box.x + 1, y: box.y,
        bottom: box.y + size * 1.28, spacing: size * 1.4, runs })
    }
    for (const [index, row] of lines.entries()) {
      // Use line-box boundaries for page breaks. Font ascenders/descenders may
      // overlap an adjacent line box even when browser rows are safely spaced.
      const next = lines[index + 1]
      row.bottom = Math.min(row.bottom, row.y + row.spacing - 0.15, next ? next.y - 0.15 : Infinity)
    }
    if (lines.length) byField.set(field, lines)
  }
  return byField
}

function measureObjects(paper: HTMLElement, origin: DOMRect) {
  const objects = new Map<Element, MeasuredObject>()
  for (const el of paper.querySelectorAll("img, svg, header, .resume-entry-skill, .resume-section-title")) {
    const { x, y, bottom, width, height } = shape(el, origin)
    if (!width || !height) continue
    const style = getComputedStyle(el)
    if (el instanceof HTMLImageElement) {
      objects.set(el, { kind: "photo", x, y, bottom, width, height, data: paintPhoto(el, width, height), label: el.alt })
    } else if (el instanceof SVGElement) {
      objects.set(el, { kind: "icon", x, y, bottom, width, height, data: paintIcon(el), label: "Contact icon" })
    } else if (el.matches(".resume-entry-skill")) {
      objects.set(el, { kind: "card", x, y, bottom, width, height,
        color: colorHex(style.backgroundColor), radius: parseFloat(style.borderRadius) || 0 })
    } else {
      const border = parseFloat(style.borderBottomWidth)
      if (border > 0) objects.set(el, { kind: "rule", x, y: bottom - border, bottom, width, height: border, color: colorHex(style.borderBottomColor) })
    }
  }
  return objects
}

function textBox(lines: MeasuredLine[], dy: number): TextBox {
  const first = lines[0]
  const x = Math.min(...lines.map((line) => line.x))
  const right = Math.max(...lines.map((line) => line.right))
  const bottom = Math.max(...lines.map((line) => line.bottom))
  const spacing = lines.slice(1).reduce((step, line, index) => Math.min(step, line.y - lines[index].y), Infinity)
  const step = Number.isFinite(spacing)
    ? spacing > first.spacing * 1.6 ? spacing / Math.round(spacing / first.spacing) : spacing
    : first.spacing
  const rows = [first.runs]
  for (let index = 1; index < lines.length; index++) {
    const blankCount = Math.max(0, Math.round((lines[index].y - lines[index - 1].y) / step) - 1)
    for (let blank = 0; blank < blankCount; blank++) rows.push([{ ...first.runs[0], text: "" }])
    rows.push(lines[index].runs)
  }
  return { kind: "text", label: first.label, x, y: first.y + dy, width: Math.max(2, right - x + 1),
    height: bottom - first.y, spacing: step, lines: rows }
}

function pageObjects(selected: (MeasuredLine | MeasuredObject)[], decorations: MeasuredObject[],
  from: number, cut: number, dy: number): PptxObject[] {
  const byField = new Map<Element, MeasuredLine[]>()
  const objects: PptxObject[] = []
  for (const card of decorations) {
    if (card.kind !== "card" || card.y >= cut || card.bottom <= from) continue
    const y = Math.max(card.y, from)
    const bottom = Math.min(card.bottom, cut)
    objects.push({ ...card, y: y + dy, height: bottom - y, radius: y === card.y && bottom === card.bottom ? card.radius : 0 })
  }
  for (const item of selected) {
    if (item.kind === "line") {
      const group = byField.get(item.el)
      if (group) group.push(item)
      else byField.set(item.el, [item])
    } else {
      objects.push({ ...item, y: item.y + dy })
    }
  }
  for (const group of byField.values()) objects.push(textBox(group, dy))
  return objects
}

function markers(name: string, page: number, total: number, color: string): TextBox[] {
  const ctx = document.createElement("canvas").getContext("2d")!
  const { x, y, size, nameWidthRatio } = continuationMarker
  ctx.font = size + "px " + officeFontStack
  const normalized = name.replace(/\s+/gu, " ").trim()
  let shortened = ""
  for (const { segment } of segmenter.segment(normalized)) {
    if (ctx.measureText(shortened + segment + "…").width > a4Page.width * nameWidthRatio) break
    shortened += segment
  }
  if (shortened !== normalized) shortened += "…"
  const counter = page + "/" + total
  const labels = [
    { text: shortened, left: x, width: a4Page.width * nameWidthRatio, label: "Continuation name" },
    { text: counter, left: a4Page.width - x - ctx.measureText(counter).width, width: ctx.measureText(counter).width + 1, label: "Page number" },
  ]
  return labels.filter(({ text }) => text).map(({ text, left, width, label }) => {
    const runs: TextRun[] = []
    for (const { segment } of segmenter.segment(text)) appendRun(runs, segment, { size, color, bold: false, tracking: 0 })
    return { kind: "text", x: left, y, width, height: size * 1.4, spacing: size * 1.4, lines: [runs], label }
  })
}

export async function layoutPptx(paper: HTMLElement, name: string, lang: PptxPlan["lang"],
  theme: PptxPlan["theme"] & { subtle: string }, signal: AbortSignal): Promise<PptxPlan> {
  const origin = paper.getBoundingClientRect()
  const fields = await measureFields(paper, origin, signal)
  const shapes = measureObjects(paper, origin)
  const left = paper.querySelector(":scope > aside")
  const right = paper.querySelector(":scope > .resume-content")
  const split = paper.dataset.resumeLayout === "split"
  const roots = split ? [left, right] : [paper]
  const lanes: PptxObject[][][] = []
  for (const root of roots) {
    if (!root) continue
    const text = [...fields].filter(([el]) => root.contains(el)).flatMap(([, lines]) => lines)
    const decorations = [...shapes].filter(([el]) => root.contains(el) && el !== root).map(([, object]) => object)
    const atoms = [...text, ...decorations.filter(({ kind }) => kind !== "card")]
    const groups = collectGroups(root, origin, text, decorations)
    const slices = await paginateLane(root, origin, atoms, groups, signal, (reason) =>
      new PptxExportError(reason === "limit" ? "PPTX_RESOURCE_LIMIT" : "PPTX_LAYOUT"))
    lanes.push(slices.map(({ selected, from, cut, dy }) => pageObjects(selected, decorations, from, cut, dy)))
  }
  const total = Math.max(0, ...lanes.map((lane) => lane.length))
  if (!total) throw new PptxExportError("PPTX_LAYOUT")
  const pages = Array.from({ length: total }, (_, index) => [
    ...lanes.flatMap((lane) => lane[index] ?? []),
    ...(index ? markers(name, index + 1, total, colorHex(theme.subtle)) : []),
  ])
  for (const objects of pages) {
    if (objects.some(({ x, y, width, height }) => x < -0.05 || y < -0.05 || width <= 0 || height <= 0
      || x + width > a4Page.width + 0.05 || y + height > a4Page.height + 0.05)) {
      throw new PptxExportError("PPTX_LAYOUT")
    }
  }
  return { lang, theme, sidebar: Boolean(left), pages }
}
