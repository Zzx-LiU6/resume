import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { ResumePreview } from "@/components/resume/resume-preview"
import type { DraftState } from "@/lib/resume-draft"
import type { ResumeDisplay } from "@/lib/resume-display"
import type { ResumeTheme } from "@/lib/resume-types"

export async function measureResume<T>(
  id: string,
  snapshot: DraftState,
  content: ResumeDisplay,
  theme: ResumeTheme,
  signal: AbortSignal,
  measure: (paper: HTMLElement) => Promise<T>,
) {
  signal.throwIfAborted()
  const host = document.createElement("div")
  host.className = "pdf-measurement no-print"
  host.setAttribute("aria-hidden", "true")
  host.inert = true
  host.lang = snapshot.lang === "zh" ? "zh-CN" : "en"
  document.body.append(host)
  const root = createRoot(host)
  let mounted = true
  const cleanup = () => {
    if (!mounted) return
    mounted = false
    try {
      root.unmount()
    } finally {
      host.remove()
    }
  }
  const cleanupAfterAbort = () => queueMicrotask(cleanup)
  signal.addEventListener("abort", cleanupAfterAbort, { once: true })
  try {
    flushSync(() => root.render(
      <ResumePreview id={id} content={content} theme={theme}
        lang={snapshot.lang} layout={snapshot.layout} fontScale={snapshot.fontScale} />,
    ))
    return await measure(host.querySelector<HTMLElement>(".resume-paper")!)
  } finally {
    signal.removeEventListener("abort", cleanupAfterAbort)
    cleanup()
  }
}
