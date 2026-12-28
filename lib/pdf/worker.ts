import type { WorkerReply, WorkerRequest } from "./plan"
import { renderPdfKit } from "./pdfkit-writer.js"

const uploaded = new Map<string, ArrayBuffer>()
const scope = self as unknown as {
  addEventListener(type: "message", handler: (event: MessageEvent<WorkerRequest>) => void): void
  postMessage(reply: WorkerReply): void
}

scope.addEventListener("message", async ({ data }) => {
  if (data.type === "ready") {
    scope.postMessage({ id: data.id, type: "ready" })
    return
  }
  try {
    for (const [file, bytes] of data.buffers) uploaded.set(file, bytes)
    const blob: Blob = await renderPdfKit(data.plan, data.fonts, (font: { file: string }) => {
      const bytes = uploaded.get(font.file)
      if (!bytes) throw new Error("Missing PDF font")
      return bytes
    })
    scope.postMessage({ id: data.id, type: "pdf", blob })
  } catch {
    scope.postMessage({ id: data.id, type: "error", failure: { code: "PDF_WRITE_FAILED" } })
  }
})
