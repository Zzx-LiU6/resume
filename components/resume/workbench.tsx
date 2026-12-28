"use client"

import {
  useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type KeyboardEvent, type PointerEvent, type ReactNode,
} from "react"
import { EllipsisVertical, Eye, PencilLine } from "lucide-react"
import type { Lang } from "@/lib/resume-types"

const desktopQuery = "(min-width: 1024px)"
const preferenceKey = "cvflow.workbench.editor-ratio.v1"
const separatorWidth = 20
const defaultEditorWidth = 440
const minEditorWidth = 336
const minPreviewWidth = 360
const tabs = ["edit", "preview"] as const
type Tab = typeof tabs[number]

function subscribeDesktop(notify: () => void) {
  const media = window.matchMedia(desktopQuery)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

function readRatio() {
  try {
    const value = Number(localStorage.getItem(preferenceKey))
    return value >= 0.3 && value <= 0.7 ? value : null
  } catch {
    return null
  }
}

function saveRatio(ratio: number | null) {
  try {
    if (ratio === null) localStorage.removeItem(preferenceKey)
    else localStorage.setItem(preferenceKey, String(ratio))
  } catch {
    // The preference remains usable in this tab when storage is disabled.
  }
}

export function Workbench({ lang, draftControls, editor, preview }: {
  lang: Lang
  draftControls: ReactNode
  editor: ReactNode
  preview: (desktop: boolean) => ReactNode
}) {
  const zh = lang === "zh"
  const desktop = useSyncExternalStore(subscribeDesktop, () => window.matchMedia(desktopQuery).matches, () => false)
  const panes = useRef<HTMLDivElement>(null)
  const tabAnchor = useRef<HTMLDivElement>(null)
  const tabList = useRef<HTMLDivElement>(null)
  const separator = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<Tab>("edit")
  const [available, setAvailable] = useState(0)
  const [ratio, setRatio] = useState<number | null>(null)
  const [dragRatio, setDragRatio] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ pointerId: number; offset: number; ratio: number | null } | null>(null)
  const scroll = useRef<Record<Tab, number>>({ edit: 0, preview: 0 })
  const restore = useRef<number | null>(null)

  useEffect(() => {
    const node = panes.current!
    const observer = new ResizeObserver(([entry]) => setAvailable(Math.max(0, entry.contentRect.width - separatorWidth)))
    observer.observe(node)
    const frame = requestAnimationFrame(() => setRatio(readRatio()))
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])

  const endDrag = useCallback((commit: boolean) => {
    const active = drag.current
    if (!active) return
    drag.current = null
    if (separator.current?.hasPointerCapture(active.pointerId)) separator.current.releasePointerCapture(active.pointerId)
    setDragging(false)
    setDragRatio(null)
    if (commit && active.ratio !== null) {
      setRatio(active.ratio)
      saveRatio(active.ratio)
    }
  }, [setDragging, setDragRatio, setRatio])

  useEffect(() => {
    const cancel = () => endDrag(false)
    window.addEventListener("blur", cancel)
    const unsubscribe = subscribeDesktop(cancel)
    return () => {
      window.removeEventListener("blur", cancel)
      unsubscribe()
    }
  }, [endDrag])

  const min = Math.max(available * 0.3, minEditorWidth)
  const max = Math.max(min, Math.min(available * 0.7, available - minPreviewWidth))
  const clamp = (width: number) => Math.min(max, Math.max(min, width))
  const activeRatio = dragRatio ?? ratio
  const editorWidth = clamp(activeRatio === null ? defaultEditorWidth : activeRatio * available)
  const percent = (width: number) => Math.round(width / available * 100) || 0

  const resizeByPointer = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== drag.current?.pointerId || !available) return
    const width = event.clientX - panes.current!.getBoundingClientRect().left - drag.current.offset
    const next = clamp(width) / available
    drag.current.ratio = next
    setDragRatio(next)
  }

  const resizeByKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!available) return
    const step = event.shiftKey ? 40 : 16
    const widths: Record<string, number> = {
      ArrowLeft: editorWidth - step, ArrowRight: editorWidth + step, Home: min, End: max,
    }
    const width = widths[event.key]
    if (width === undefined) return
    event.preventDefault()
    const next = clamp(width) / available
    setRatio(next)
    saveRatio(next)
  }

  const switchTab = (next: Tab) => {
    if (next === tab) return
    const tabTop = tabAnchor.current!.getBoundingClientRect().top + window.scrollY
    scroll.current[tab] = Math.max(0, window.scrollY - tabTop)
    restore.current = scroll.current[next] > 0 || window.scrollY > tabTop
      ? tabTop + scroll.current[next] : null
    setTab(next)
  }

  useLayoutEffect(() => {
    if (restore.current === null) return
    window.scrollTo({ top: restore.current, behavior: "instant" })
    restore.current = null
  }, [tab])

  const panelProps = (name: Tab) => ({
    id: `workbench-${name}-panel`,
    role: desktop ? undefined : "tabpanel",
    "aria-labelledby": desktop ? undefined : `workbench-${name}-tab`,
    "aria-label": desktop ? (name === "edit" ? (zh ? "编辑简历" : "Edit résumé") : (zh ? "预览简历" : "Preview résumé")) : undefined,
    tabIndex: desktop ? undefined : 0,
  })

  return (
    <main className="workbench-main mx-auto max-w-[1600px] px-4 sm:px-6">
      <div ref={panes} className="workbench-panes" data-tab={tab} data-resizing={dragging}
        style={available ? { gridTemplateColumns: `${editorWidth}px ${separatorWidth}px minmax(0, 1fr)` } : undefined}>
        <div className="workbench-editor-shell no-print">
          {draftControls}
          <div ref={tabAnchor} className="workbench-tab-anchor" aria-hidden />
          <div ref={tabList} className="workbench-tabs" role="tablist" aria-label={zh ? "工作台视图" : "Workspace view"}>
            {tabs.map((name) => {
              const Icon = name === "edit" ? PencilLine : Eye
              return (
                <button key={name} type="button" role="tab" id={`workbench-${name}-tab`}
                  aria-controls={`workbench-${name}-panel`} aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
                  onClick={() => switchTab(name)}
                  onKeyDown={(event) => {
                    let next: Tab
                    if (event.key === "Home") next = "edit"
                    else if (event.key === "End") next = "preview"
                    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") next = name === "edit" ? "preview" : "edit"
                    else return
                    event.preventDefault()
                    tabList.current?.querySelector<HTMLButtonElement>(`#workbench-${next}-tab`)?.focus({ preventScroll: true })
                    switchTab(next)
                  }}>
                  <Icon aria-hidden className="size-4" />
                  {name === "edit" ? (zh ? "编辑简历" : "Edit résumé") : (zh ? "预览简历" : "Preview résumé")}
                </button>
              )
            })}
          </div>
          <section className="workbench-editor" {...panelProps("edit")}>{editor}</section>
        </div>

        <div ref={separator} className="workbench-separator no-print" role="separator" aria-orientation="vertical"
          aria-label={zh ? "调整编辑区宽度" : "Resize editor pane"} aria-controls="workbench-edit-panel"
          aria-valuemin={available ? percent(min) : undefined} aria-valuemax={available ? percent(max) : undefined}
          aria-valuenow={available ? percent(editorWidth) : undefined} tabIndex={0}
          title={zh ? "拖动调整宽度，双击恢复" : "Drag to resize, double-click to reset"}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0 || !available) return
            event.preventDefault()
            event.currentTarget.focus({ preventScroll: true })
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { pointerId: event.pointerId, offset: event.clientX - event.currentTarget.getBoundingClientRect().left, ratio: null }
            setDragging(true)
          }}
          onPointerMove={resizeByPointer}
          onPointerUp={(event) => { if (drag.current?.pointerId === event.pointerId) endDrag(true) }}
          onPointerCancel={(event) => { if (drag.current?.pointerId === event.pointerId) endDrag(false) }}
          onLostPointerCapture={(event) => { if (drag.current?.pointerId === event.pointerId) endDrag(false) }}
          onDoubleClick={() => { setRatio(null); saveRatio(null) }}
          onKeyDown={resizeByKeyboard}>
          <span aria-hidden className="workbench-separator-grip"><EllipsisVertical className="size-3.5" /></span>
        </div>

        <section className="workbench-preview print-region" {...panelProps("preview")}>{preview(desktop)}</section>
      </div>
    </main>
  )
}
