"use client"

import { useEffect, useRef, useState } from "react"
import type { DraftState } from "@/lib/resume-draft"
import { PdfExportError, pdfFailure, type PdfFailure } from "@/lib/pdf/errors"
import type { createPdfExporter } from "@/lib/pdf/export-resume"

type PdfStatus =
  | { kind: "idle" | "busy" | "downloaded" | "cancelled" }
  | { kind: "error"; failure: PdfFailure }

function downloadPdf(blob: Blob, filename: string) {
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
  } catch {
    throw new PdfExportError("PDF_DOWNLOAD")
  } finally {
    link?.remove()
    if (url) {
      const downloadUrl = url
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 4000)
    }
  }
}

export function usePdfExport() {
  const [status, setStatus] = useState<PdfStatus>({ kind: "idle" })
  const task = useRef<AbortController>(null)
  const exporter = useRef<ReturnType<typeof createPdfExporter>>(null)

  useEffect(() => () => {
    const current = task.current
    task.current = null
    current?.abort(new PdfExportError("PDF_CANCELLED"))
    exporter.current?.dispose()
    exporter.current = null
  }, [])

  async function start(currentSnapshot: DraftState) {
    if (task.current) return
    const controller = new AbortController()
    task.current = controller
    const { signal } = controller
    setStatus({ kind: "busy" })
    try {
      const snapshot = structuredClone(currentSnapshot)
      if (!exporter.current) {
        const { createPdfExporter } = await import("@/lib/pdf/export-resume")
        signal.throwIfAborted()
        exporter.current = createPdfExporter()
      }
      const { blob, filename } = await exporter.current.generate(snapshot, signal)
      if (task.current !== controller || signal.aborted) return
      downloadPdf(blob, filename)
      setStatus({ kind: "downloaded" })
    } catch (error) {
      if (task.current === controller && !signal.aborted) {
        setStatus({ kind: "error", failure: pdfFailure(error) })
        controller.abort()
      }
    } finally {
      if (task.current === controller) task.current = null
    }
  }

  function cancel() {
    const current = task.current
    if (!current) return
    task.current = null
    current.abort(new PdfExportError("PDF_CANCELLED"))
    exporter.current?.dispose()
    setStatus({ kind: "cancelled" })
  }

  return { status, start, cancel, dismiss: () => setStatus({ kind: "idle" }), isBusy: () => Boolean(task.current) }
}

export type PdfExportStatus = ReturnType<typeof usePdfExport>["status"]
