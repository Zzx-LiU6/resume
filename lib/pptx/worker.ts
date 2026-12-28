import type { PptxPlan, PptxReply } from "./plan"

function reply(result: PptxReply) {
  self.postMessage(result)
}

async function start() {
  let writer: typeof import("./writer")
  try {
    const url = new URL("pptx-writer.js", self.location.href).href
    writer = await import(url)
  } catch {
    reply({ kind: "load-error" })
    return
  }
  self.onmessage = async ({ data }: MessageEvent<PptxPlan>) => {
    try {
      reply({ kind: "file", blob: await writer.write(data) })
    } catch {
      reply({ kind: "error" })
    }
  }
  reply({ kind: "ready" })
}

void start()
