"use client"

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react"
import { flushSync } from "react-dom"
import { FileText, Minus, Plus } from "lucide-react"
import { ResumePreview } from "./resume-preview"

const zoomSteps = [1, 1.25, 1.5, 2, 2.5, 3]

export function WorkbenchPreview({ allowZoom, ...props }: Omit<ComponentProps<typeof ResumePreview>, "id"> & { allowZoom: boolean }) {
  const { content, lang } = props
  const zh = lang === "zh"
  const viewport = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const toolbar = useRef<HTMLDivElement>(null)
  const [zoomStep, setZoomStep] = useState(0)
  const [size, setSize] = useState({ fit: 1, width: 0, height: 0 })
  const { personal, sections } = content
  const empty = !(personal.fullName || personal.jobIntention || personal.photo || personal.contacts.length || sections.length)

  useLayoutEffect(() => {
    const view = viewport.current!
    const paper = frame.current!
    let width = 0
    let height = 0
    let available = 0
    const observer = new ResizeObserver((entries) => {
      for (const { target, contentRect } of entries) {
        if (target === view) available = contentRect.width
        else {
          width = contentRect.width
          height = contentRect.height
        }
      }
      // A hidden mobile tab reports zero. Keep the last measurement until it becomes visible.
      if (available && width && height) {
        const fit = Math.min(1, available / width)
        setSize((current) => current.fit === fit && current.width === width && current.height === height
          ? current : { fit, width, height })
      }
    })
    observer.observe(view)
    observer.observe(paper)
    return () => observer.disconnect()
  }, [])

  function changeZoom(update: (step: number) => number) {
    const controls = toolbar.current
    if (!allowZoom || !controls) return
    const next = update(zoomStep)
    if (zoomStep === next) return

    const visibleTop = () => controls.getBoundingClientRect().top - (window.visualViewport?.offsetTop ?? 0)
    const previousTop = visibleTop()
    // Commit the new paper height and restore the anchor before another tap can land.
    flushSync(() => setZoomStep(next))
    // Round the endpoints separately so fractional layout pixels do not accumulate across taps.
    const offset = Math.round(visibleTop()) - Math.round(previousTop)
    if (offset) window.scrollBy({ top: offset, behavior: "instant" })
  }

  const zoomed = allowZoom && zoomStep > 0
  const scale = size.fit * (zoomed ? zoomSteps[zoomStep] : 1)
  const zoomButton = "grid size-10 shrink-0 place-items-center rounded hover:bg-muted disabled:opacity-40"
  return (
    <>
      <div className="relative">
        <div ref={viewport} className="workbench-preview-viewport" data-zoomed={zoomed}
          role={zoomed ? "region" : undefined} aria-label={zoomed ? (zh ? "缩放后的简历" : "Zoomed résumé") : undefined}
          tabIndex={zoomed ? 0 : undefined}>
          <div className="workbench-preview-stage" style={size.width ? { width: size.width * scale, height: size.height * scale } : undefined}>
            <div ref={frame} className="resume-preview-frame" style={{ transform: `scale(${scale})` }}>
              <ResumePreview {...props} />
            </div>
          </div>
        </div>
        {empty && (
          <div className="workbench-empty no-print absolute inset-x-0 top-0 mx-auto grid max-w-sm justify-items-center gap-2 px-5 pt-8 text-center">
            <FileText aria-hidden className="size-5 text-muted-foreground" />
            <p className="text-sm font-semibold">{zh ? "你的简历将在这里呈现" : "Your résumé will appear here"}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {zh ? "填写个人信息或添加经历，即可实时查看排版效果。" : "Add personal details or experience to see your layout update as you edit."}
            </p>
          </div>
        )}
      </div>
      <div ref={toolbar} className="workbench-zoom no-print" role="group" aria-label={zh ? "预览缩放" : "Preview zoom"}>
        <button type="button" className={zoomButton} aria-label={zh ? "缩小预览" : "Zoom out"} disabled={zoomStep === 0}
          onClick={() => changeZoom((step) => Math.max(0, step - 1))}><Minus aria-hidden className="size-4" /></button>
        <span className="min-w-10 text-center tabular-nums" aria-live="polite">{Math.round(scale * 100)}%</span>
        <button type="button" className={zoomButton} aria-label={zh ? "放大预览" : "Zoom in"} disabled={zoomStep === zoomSteps.length - 1}
          onClick={() => changeZoom((step) => Math.min(zoomSteps.length - 1, step + 1))}><Plus aria-hidden className="size-4" /></button>
        <button type="button" className="min-h-10 rounded px-2.5 hover:bg-muted disabled:opacity-60" disabled={zoomStep === 0}
          onClick={() => { changeZoom(() => 0); viewport.current?.scrollTo({ left: 0, behavior: "instant" }) }}>
          {zh ? "适应宽度" : "Fit width"}
        </button>
      </div>
    </>
  )
}
