"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { Eye, EyeOff, GripVertical } from "lucide-react"
import { type Lang, type SectionColumn, type SectionMeta, type SectionType, effectiveSectionColumn, sectionTitle } from "@/lib/resume-types"
import { cn } from "@/lib/utils"

const DRAG_DISTANCE = 6

type Selection = { from: SectionType; to: SectionType }
type Session =
  | { kind: "keyboard"; selection: Selection }
  | { kind: "pointer"; from: SectionType; x: number; y: number; id: number;
    handle: HTMLButtonElement; active: boolean; to: SectionType | null }

export function SectionManager({
  sections,
  lang,
  canPlaceSections,
  onChangeColumn,
  onReorder,
  onToggle,
}: {
  sections: SectionMeta[]
  lang: Lang
  canPlaceSections: boolean
  onChangeColumn: (type: SectionType, column: SectionColumn) => void
  onReorder: (from: SectionType, to: SectionType) => void
  onToggle: (type: SectionType) => void
}) {
  const list = useRef<HTMLUListElement>(null)
  const session = useRef<Session | null>(null)
  const pendingFocus = useRef<SectionType>(null)
  const [selection, setSelection] = useState<{ from: SectionType; to: SectionType | null } | null>(null)
  const [notice, setNotice] = useState("")
  const columnHelpId = useId()
  const sortHelpId = useId()
  const zh = lang === "zh"
  const title = (type: SectionType) => sectionTitle(type, lang)

  const row = (type: SectionType) => list.current?.querySelector<HTMLElement>(`[data-section-id="${type}"]`)
  useLayoutEffect(() => {
    const type = pendingFocus.current
    if (!type) return
    pendingFocus.current = null
    list.current?.querySelector<HTMLButtonElement>(`[data-section-id="${type}"] [data-sort-handle]`)?.focus()
  }, [sections])

  const end = (to?: SectionType) => {
    const current = session.current
    if (!current) return
    session.current = null
    setSelection(null)
    const from = current.kind === "keyboard" ? current.selection.from : current.from
    if (current.kind === "pointer" && current.handle.hasPointerCapture(current.id)) {
      current.handle.releasePointerCapture(current.id)
    }
    if (to && from !== to) {
      if (current.kind === "keyboard") pendingFocus.current = from
      onReorder(from, to)
      const position = sections.findIndex((item) => item.type === to) + 1
      setNotice(zh ? `已移动 ${title(from)} 到第 ${position} 项。` : `Moved ${title(from)} to position ${position}.`)
    } else if (current.kind === "keyboard" || current.active) {
      setNotice(zh ? "已取消排序，保留原顺序。" : "Sorting cancelled. Original order kept.")
    }
  }

  useEffect(() => {
    const cancel = () => {
      const current = session.current
      if (!current) return
      session.current = null
      if (current.kind === "pointer" && current.handle.hasPointerCapture(current.id)) {
        current.handle.releasePointerCapture(current.id)
      }
      setSelection(null)
      setNotice(lang === "zh" ? "已取消排序，保留原顺序。" : "Sorting cancelled. Original order kept.")
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && session.current) {
        event.preventDefault()
        cancel()
      }
    }
    const visibility = () => { if (document.hidden) cancel() }
    document.addEventListener("keydown", escape)
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("blur", cancel)
    return () => {
      document.removeEventListener("keydown", escape)
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("blur", cancel)
    }
  }, [lang])

  const dropTarget = (event: PointerEvent<HTMLButtonElement>) => {
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-section-id]")
    return target && list.current?.contains(target) ? target.dataset.sectionId as SectionType : null
  }

  const movePointer = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = session.current
    if (drag?.kind !== "pointer" || drag.id !== event.pointerId) return
    if (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_DISTANCE) return
    const to = dropTarget(event)
    if (drag.active && drag.to === to) return
    drag.active = true
    drag.to = to
    setSelection({ from: drag.from, to })
  }

  const toggleKeyboard = (from: SectionType) => {
    if (session.current?.kind === "keyboard") {
      end(session.current.selection.to)
    } else if (!session.current) {
      const selection = { from, to: from }
      session.current = { kind: "keyboard", selection }
      setSelection(selection)
      setNotice(zh ? `正在排序 ${title(from)}。` : `Sorting ${title(from)}.`)
    }
  }

  const keyboard = (event: KeyboardEvent<HTMLButtonElement>, type: SectionType) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault()
      if (!event.repeat) toggleKeyboard(type)
      return
    }
    const current = session.current
    if (current?.kind !== "keyboard") return
    if (event.key === "Escape") {
      event.preventDefault()
      row(current.selection.from)?.scrollIntoView({ block: "nearest" })
      end()
      return
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
    event.preventDefault()
    const index = sections.findIndex((item) => item.type === current.selection.to)
    const next = index + (event.key === "ArrowDown" ? 1 : -1)
    if (next < 0 || next >= sections.length) return
    const to = sections[next].type
    current.selection = { ...current.selection, to }
    setSelection(current.selection)
    row(to)?.scrollIntoView({ block: "nearest" })
    setNotice(zh ? `目标位置 ${next + 1}／${sections.length}。` : `Destination ${next + 1} of ${sections.length}.`)
  }

  return (
    <>
      <p id={columnHelpId} className="mb-2 text-xs text-muted-foreground">
        {zh ? "栏位只在分栏时生效。单栏会保留已选栏位。" : "Column placement applies in two-column layouts. Single column keeps your selections."}
      </p>
      <p id={sortHelpId} className="sr-only">
        {zh
          ? "按空格或回车开始排序。用上下方向键选择位置，再按空格或回车确认。按 Escape 取消。"
          : "Press Space or Enter to start sorting. Use Up and Down to choose a position. Press Space or Enter to confirm, or Escape to cancel."}
      </p>
      <p role="status" className="sr-only">{notice}</p>
      <ul ref={list} className="flex flex-col gap-1.5">
        {sections.map((s) => (
          <li
            key={s.type}
            data-section-id={s.type}
            data-sort-destination={selection?.to === s.type && selection.from !== s.type ? "" : undefined}
            className={cn(
              "flex items-center gap-2 rounded-md border border-border bg-card p-1.5 pr-2.5",
              selection?.from === s.type && "opacity-60",
              selection?.to === s.type && selection.from !== s.type && "border-ring ring-2 ring-ring/30",
              !s.visible && "opacity-60",
            )}
          >
            <button
              type="button"
              data-sort-handle
              className="grid size-9 shrink-0 touch-none select-none place-items-center rounded text-muted-foreground cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-ring"
              aria-label={zh ? `排序：${title(s.type)}` : `Reorder: ${title(s.type)}`}
              aria-describedby={sortHelpId}
              aria-pressed={selection?.from === s.type}
              onKeyDown={(event) => keyboard(event, s.type)}
              onClick={(event) => { if (event.detail === 0) toggleKeyboard(s.type) }}
              onBlur={() => { if (session.current?.kind === "keyboard") end() }}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0 || session.current) return
                const handle = event.currentTarget
                handle.setPointerCapture(event.pointerId)
                session.current = { kind: "pointer", from: s.type, x: event.clientX, y: event.clientY,
                  id: event.pointerId, handle, active: false, to: null }
                event.preventDefault()
              }}
              onPointerMove={movePointer}
              onPointerUp={(event) => {
                const drag = session.current
                if (drag?.kind === "pointer" && drag.id === event.pointerId) {
                  end(drag.active ? dropTarget(event) ?? undefined : undefined)
                }
              }}
              onPointerCancel={(event) => {
                if (session.current?.kind === "pointer" && session.current.id === event.pointerId) end()
              }}
              onLostPointerCapture={(event) => {
                if (session.current?.kind === "pointer" && session.current.id === event.pointerId) end()
              }}
            >
              <GripVertical aria-hidden className="h-4 w-4" />
            </button>
            <span className="min-w-0 flex-1 truncate text-sm text-foreground">
              {sectionTitle(s.type, lang)}
            </span>
            <select
              value={effectiveSectionColumn(s)}
              disabled={!canPlaceSections}
              aria-label={zh ? `${sectionTitle(s.type, lang)}栏位` : `${sectionTitle(s.type, lang)} column`}
              aria-describedby={columnHelpId}
              onChange={(event) => onChangeColumn(s.type, event.target.value === "left" ? "left" : "right")}
              className="min-h-7 shrink-0 rounded border border-border bg-background px-1 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
            >
              <option value="left">{zh ? "左栏" : "Left"}</option>
              <option value="right">{zh ? "右栏" : "Right"}</option>
            </select>
            <button
              type="button"
              onClick={() => onToggle(s.type)}
              aria-label={s.visible ? (lang === "zh" ? "隐藏该模块" : "Hide this section") : (lang === "zh" ? "显示该模块" : "Show this section")}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {s.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
