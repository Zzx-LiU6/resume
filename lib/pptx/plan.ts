export type TextRun = {
  text: string
  font: string
  size: number
  bold: boolean
  color: string
  tracking: number
}

export type TextBox = {
  kind: "text"
  x: number
  y: number
  width: number
  height: number
  spacing: number
  lines: TextRun[][]
  label: string
}

export type Decoration = {
  kind: "rule" | "card"
  x: number
  y: number
  width: number
  height: number
  color: string
  radius?: number
}

export type ImageBox = {
  kind: "photo" | "icon"
  x: number
  y: number
  width: number
  height: number
  data: string
  label: string
}

export type PptxObject = TextBox | Decoration | ImageBox

export type PptxPlan = {
  lang: "en" | "zh"
  theme: { paper: string; tagBg: string }
  sidebar: boolean
  pages: PptxObject[][]
}

export type PptxReply =
  | { kind: "ready" }
  | { kind: "error" | "load-error" }
  | { kind: "file"; blob: Blob }

export const pptxMime = "application/vnd.openxmlformats-officedocument.presentationml.presentation"
