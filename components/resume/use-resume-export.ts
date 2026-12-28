"use client"

import { useEffect, useRef, useState } from "react"
import type { DraftState } from "@/lib/resume-draft"
import { pdfFailure, type PdfFailure } from "@/lib/pdf/errors"
import type { createPdfExporter } from "@/lib/pdf/export-resume"
import { generatePptx } from "@/lib/pptx/export-resume"
import { PptxExportError, type PptxFailure } from "@/lib/pptx/errors"

export type ExportFormat = "pdf" | "pptx"
export type ExportStatus =
  | { kind: "idle" }
  | { kind: "busy" | "downloaded" | "cancelled"; format: ExportFormat }
  | { kind: "error"; format: "pdf"; failure: PdfFailure }
  | { kind: "error"; format: "pptx"; failure: PptxFailure }

function downloadFile(blob: Blob, filename: string) {
  let url: string | undefined
  let link: HTMLAnchorElement | undefined
  try {
    url = URL.createObjectURL(blob)
    link = document.createElement("a")
    link.href = url
    link.download = filename
    link.hidden = true
    document.body.append(link)
    link.click()
  } finally {
    link?.remove()
    if (url) {
      const downloadUrl = url
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000)
    }
  }
}

export function useResumeExport() {
  const [status, setStatus] = useState<ExportStatus>({ kind: "idle" })
  const task = useRef<{ controller: AbortController; format: ExportFormat }>(null)
  const pdf = useRef<ReturnType<typeof createPdfExporter>>(null)

  useEffect(() => () => {
    const current = task.current
    task.current = null
    current?.controller.abort()
    pdf.current?.dispose()
    pdf.current = null
  }, [])

  async function generatePdf(snapshot: DraftState, signal: AbortSignal) {
    if (!pdf.current) {
      const { createPdfExporter } = await import("@/lib/pdf/export-resume")
      signal.throwIfAborted()
      pdf.current = createPdfExporter()
    }
    return pdf.current.generate(snapshot, signal)
  }

  async function start(format: ExportFormat, currentSnapshot: DraftState) {
    if (task.current) return
    const controller = new AbortController()
    const { signal } = controller
    const active = { controller, format }
    task.current = active
    setStatus({ kind: "busy", format })
    try {
      const snapshot = structuredClone(currentSnapshot)
      const generate = format === "pdf" ? generatePdf : generatePptx
      const { blob, filename } = await generate(snapshot, signal)
      if (task.current !== active || signal.aborted) return
      try {
        downloadFile(blob, filename)
      } catch {
        setStatus(format === "pdf" ? { kind: "error", format, failure: { code: "PDF_DOWNLOAD" } }
          : { kind: "error", format, failure: "PPTX_DOWNLOAD" })
        return
      }
      setStatus({ kind: "downloaded", format })
    } catch (error) {
      if (task.current === active && !signal.aborted) {
        setStatus(format === "pdf" ? { kind: "error", format, failure: pdfFailure(error) }
          : { kind: "error", format, failure: error instanceof PptxExportError ? error.code : "PPTX_WRITE" })
        controller.abort()
      }
    } finally {
      if (task.current === active) task.current = null
    }
  }

  function cancel() {
    const current = task.current
    if (!current) return
    task.current = null
    current.controller.abort()
    if (current.format === "pdf") pdf.current?.dispose()
    setStatus({ kind: "cancelled", format: current.format })
  }

  return { status, start, cancel, dismiss: () => setStatus({ kind: "idle" }) }
}
