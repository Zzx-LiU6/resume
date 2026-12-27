"use client"

import { useId, useState } from "react"
import { Eye, EyeOff, GripVertical } from "lucide-react"
import { type Lang, type SectionColumn, type SectionMeta, type SectionType, effectiveSectionColumn, sectionTitle } from "@/lib/resume-types"
import { cn } from "@/lib/utils"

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
  onReorder: (from: number, to: number) => void
  onToggle: (type: SectionType) => void
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [overIndex, setOverIndex] = useState<number | null>(null)

  const columnHelpId = useId()
  const zh = lang === "zh"
  return (
    <>
      <p id={columnHelpId} className="mb-2 text-xs text-muted-foreground">
        {zh ? "栏位只在分栏时生效。单栏会保留已选栏位。" : "Column placement applies in two-column layouts. Single column keeps your selections."}
      </p>
      <ul className="flex flex-col gap-1.5">
        {sections.map((s, i) => (
          <li
            key={s.type}
            data-section-id={s.type}
            draggable
            onDragStart={() => setDragIndex(i)}
            onDragEnter={() => setOverIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDragEnd={() => {
              if (dragIndex !== null && overIndex !== null && dragIndex !== overIndex) {
                onReorder(dragIndex, overIndex)
              }
              setDragIndex(null)
              setOverIndex(null)
            }}
            className={cn(
              "flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-2 transition-all duration-200",
              dragIndex === i && "opacity-50",
              overIndex === i && dragIndex !== i && "border-ring ring-2 ring-ring/30",
              !s.visible && "opacity-60",
            )}
          >
            <button
              type="button"
              className="cursor-grab text-muted-foreground active:cursor-grabbing"
              aria-label={lang === "zh" ? "拖动排序" : "Drag to reorder"}
            >
              <GripVertical className="h-4 w-4" />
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
