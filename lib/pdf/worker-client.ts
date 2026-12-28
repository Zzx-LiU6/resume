import { PdfExportError } from "./errors"
import { fontBuffer } from "./fonts"
import { usedFamilies, type FontManifest, type PdfPlan, type WorkerReply, type WorkerRequest, type WriterFonts } from "./plan"

export class PdfWriter {
  private worker?: Worker
  private readiness?: Promise<Worker>
  private sent = new Set<string>()
  private serial = 0
  private pending?: { id: number; reject: (error: PdfExportError) => void }

  dispose() {
    this.pending?.reject(new PdfExportError("PDF_CANCELLED"))
    this.worker?.terminate()
    this.worker = undefined
    this.readiness = undefined
    this.sent.clear()
  }

  private request(worker: Worker, message: WorkerRequest, transfer: Transferable[], signal: AbortSignal) {
    const error = () => new PdfExportError(message.type === "ready" ? "PDF_WORKER_INIT" : "PDF_WRITE_FAILED")
    return new Promise<WorkerReply>((resolve, reject) => {
      let timeout: ReturnType<typeof setTimeout> | undefined
      const finish = () => {
        clearTimeout(timeout)
        worker.removeEventListener("message", onMessage)
        worker.removeEventListener("error", onError)
        worker.removeEventListener("messageerror", onError)
        signal.removeEventListener("abort", onAbort)
        if (this.pending?.id === message.id) this.pending = undefined
      }
      const fail = (failure: PdfExportError) => {
        finish()
        reject(failure)
      }
      const onMessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (data?.id !== message.id) return
        if (data.type === "error") {
          fail(new PdfExportError(data.failure.code, data.failure.detail))
        } else {
          finish()
          resolve(data)
        }
      }
      const onError = () => fail(error())
      const onAbort = () => {
        this.dispose()
      }
      signal.throwIfAborted()
      this.pending = { id: message.id, reject: fail }
      worker.addEventListener("message", onMessage)
      worker.addEventListener("error", onError)
      worker.addEventListener("messageerror", onError)
      signal.addEventListener("abort", onAbort, { once: true })
      if (message.type === "ready") timeout = setTimeout(onError, 60_000)
      try {
        worker.postMessage(message, transfer)
      } catch {
        onError()
      }
    })
  }

  private async connect(signal: AbortSignal) {
    signal.throwIfAborted()
    if (this.worker) return this.worker
    if (typeof Worker === "undefined") throw new PdfExportError("PDF_WORKER_UNAVAILABLE")
    let worker: Worker
    try {
      worker = new Worker("/pdf-worker.js", { type: "module", name: "cvflow-pdf" })
    } catch {
      throw new PdfExportError("PDF_WORKER_INIT")
    }
    this.worker = worker
    try {
      const reply = await this.request(worker, { id: ++this.serial, type: "ready" }, [], signal)
      if (reply.type !== "ready") throw new PdfExportError("PDF_WORKER_INIT")
      return worker
    } catch (error) {
      if (this.worker === worker) this.dispose()
      throw error
    }
  }

  prepare(signal: AbortSignal) {
    signal.throwIfAborted()
    if (this.readiness) return this.readiness
    const readiness = this.connect(signal)
    this.readiness = readiness
    void readiness.catch(() => {
      if (this.readiness === readiness) this.readiness = undefined
    })
    return readiness
  }

  async write(plan: PdfPlan, manifest: FontManifest, signal: AbortSignal) {
    const worker = await this.prepare(signal)
    try {
      const fonts: WriterFonts = {}
      const buffers: [string, ArrayBuffer][] = []
      for (const name of usedFamilies(plan)) {
        const spec = manifest[name]
        fonts[name] = { file: spec.file, ascent: spec.ascent }
        if (!this.sent.has(spec.file)) {
          const original = await fontBuffer(spec, signal)
          buffers.push([spec.file, original.slice(0)])
        }
      }
      signal.throwIfAborted()
      const reply = await this.request(worker, { id: ++this.serial, type: "write", plan, fonts, buffers },
        buffers.map(([, bytes]) => bytes), signal)
      if (reply.type !== "pdf" || reply.blob.type !== "application/pdf" || !reply.blob.size) {
        throw new PdfExportError("PDF_WRITE_FAILED")
      }
      for (const [file] of buffers) this.sent.add(file)
      return reply.blob
    } catch (error) {
      if (this.worker === worker) this.dispose()
      throw error
    }
  }
}
