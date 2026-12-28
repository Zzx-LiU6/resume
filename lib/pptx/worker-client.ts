import { PptxExportError } from "./errors"
import { pptxMime, type PptxPlan, type PptxReply } from "./plan"

export async function writePptx(makePlan: () => Promise<PptxPlan>, signal: AbortSignal) {
  signal.throwIfAborted()
  let worker: Worker
  try {
    worker = new Worker("/pptx-worker.js", { type: "module", name: "cvflow-pptx" })
  } catch {
    throw new PptxExportError("PPTX_INIT")
  }
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    worker.terminate()
  }
  signal.addEventListener("abort", stop, { once: true })
  try {
    await exchange(worker, signal, "ready")
    const plan = await makePlan()
    return await exchange(worker, signal, "file", plan)
  } finally {
    signal.removeEventListener("abort", stop)
    stop()
  }
}

function exchange(worker: Worker, signal: AbortSignal, kind: "ready", plan?: undefined): Promise<void>
function exchange(worker: Worker, signal: AbortSignal, kind: "file", plan: PptxPlan): Promise<Blob>
function exchange(worker: Worker, signal: AbortSignal, kind: "ready" | "file", plan?: PptxPlan) {
  signal.throwIfAborted()
  return new Promise<Blob | void>((resolve, reject) => {
    const failed = () => finish(() => reject(new PptxExportError(kind === "ready" ? "PPTX_INIT" : "PPTX_WRITE")))
    const aborted = () => finish(() => reject(signal.reason))
    const message = ({ data }: MessageEvent<PptxReply>) => {
      if (kind === "ready" && data?.kind === "ready") finish(resolve)
      else if (kind === "ready" && data?.kind === "load-error") {
        finish(() => reject(new PptxExportError("PPTX_LOAD")))
      }
      else if (kind === "file" && data?.kind === "file" && data.blob instanceof Blob
        && data.blob.type === pptxMime && data.blob.size > 4) finish(() => resolve(data.blob))
      else failed()
    }
    const timer = setTimeout(failed, kind === "ready" ? 30_000 : 90_000)
    function finish(settle: () => void) {
      clearTimeout(timer)
      worker.removeEventListener("message", message)
      worker.removeEventListener("error", failed)
      worker.removeEventListener("messageerror", failed)
      signal.removeEventListener("abort", aborted)
      settle()
    }
    worker.addEventListener("message", message)
    worker.addEventListener("error", failed)
    worker.addEventListener("messageerror", failed)
    signal.addEventListener("abort", aborted, { once: true })
    if (plan) {
      try {
        worker.postMessage(plan)
      } catch {
        failed()
      }
    }
  })
}
