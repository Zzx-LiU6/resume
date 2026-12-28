import type { PdfFailure, PdfField } from "./errors"

export type FontFaceSpec = {
  file: string
  bytes: number
  format: "woff" | "woff2"
  sha256: string
  ascent: number
  ranges: [number, number][]
  parts: string[]
}

export type FontManifest = Record<string, FontFaceSpec>
export type WriterFonts = Record<string, Pick<FontFaceSpec, "file" | "ascent">>

export type TextRun = {
  x: number
  y: number
  right: number
  ascent: number
  family: string
  text: string
  color: string
  size: number
  track: number
}

export type TextLine = PdfField & { kind: "text"; y: number; bottom: number; runs: TextRun[] }
type Box = { x: number; y: number; bottom: number; width: number; height: number }
export type Photo = Box & { kind: "photo"; radius: number; border: string; src: string }
export type Icon = Box & { kind: "icon"; color: string; paths: { tag: string; props: Record<string, string> }[] }
export type Decoration = Box & { kind: "card" | "rule"; color: string; radius?: number }
export type PdfAtom = TextLine | Photo | Icon | Decoration
export type Lane = {
  label: "single" | "left" | "right"
  draw: PdfAtom[]
  from: number
  cut: number | null
  dy: number
}
export type MarkerRun = { family: string; text: string; width: number }
export type PdfPlan = {
  metrics: { width: number; height: number; margin: number; sidebar: number }
  theme: { paper: string; tagBg: string; subtle: string }
  sidebar: boolean
  pages: {
    lanes: Lane[]
    marker: { nameRuns: MarkerRun[]; counterRuns: MarkerRun[]; color: string } | null
  }[]
}

export type WorkerRequest =
  | { id: number; type: "ready" }
  | { id: number; type: "write"; plan: PdfPlan; fonts: WriterFonts; buffers: [string, ArrayBuffer][] }

export type WorkerReply =
  | { id: number; type: "ready" }
  | { id: number; type: "pdf"; blob: Blob }
  | { id: number; type: "error"; failure: PdfFailure }

export function usedFamilies(plan: PdfPlan) {
  const used = new Set<string>()
  for (const { lanes, marker } of plan.pages) {
    for (const lane of lanes) for (const atom of lane.draw) {
      if (atom.kind === "text") for (const run of atom.runs) used.add(run.family)
    }
    if (marker) for (const run of [...marker.nameRuns, ...marker.counterRuns]) used.add(run.family)
  }
  return used
}
