"use client"

import { createContext, useContext, useId, useLayoutEffect, useRef, useState } from "react"
import { fullyBold, normalizedText, rawBold, rebaseBold, toggleBold, wholeGraphemes, type BoldRange, type EditOrigin } from "@/lib/resume-bold"
import type { Lang } from "@/lib/resume-types"
import { cn } from "@/lib/utils"
import { BoldText } from "./bold-text"

export const BoldDocumentRevision = createContext(0)

type Props = {
  value: string
  ranges?: BoldRange[]
  onEdit: (value: string, ranges?: BoldRange[]) => void
  label: string
  lang: Lang
  rows?: number
  compact?: boolean
  placeholder?: string
}
type Selection = BoldRange & { value: string; revision: number }

export function BoldEditor({ value, ranges, onEdit, label, lang, rows = 2, compact, placeholder }: Props) {
  const id = useId()
  const revision = useContext(BoldDocumentRevision)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const mirrorRef = useRef<HTMLDivElement>(null)
  const origin = useRef<EditOrigin | undefined>(undefined)
  const composing = useRef<{ raw: string; revision: number; origin: EditOrigin } | null>(null)
  const completedComposition = useRef<{ raw: string; next: string; revision: number } | null>(null)
  const [composition, setComposition] = useState<string | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const { text, ranges: normalized = [] } = normalizedText(value, ranges)
  const currentSelection = composition === null && selection?.value === value && selection.revision === revision ? selection : null
  const mirrored = normalized.length > 0 && composition === null

  function syncView() {
    const input = inputRef.current
    const mirror = mirrorRef.current
    if (!input || !mirror) return
    mirror.style.width = `${input.clientWidth}px`
    mirror.style.height = `${input.clientHeight}px`
    mirror.scrollTop = input.scrollTop
    mirror.scrollLeft = input.scrollLeft
  }

  useLayoutEffect(() => {
    const input = inputRef.current!
    const observer = new ResizeObserver(syncView)
    observer.observe(input)
    function beforeInput(event: Event) {
      origin.current = { start: input.selectionStart, end: input.selectionEnd, inputType: (event as InputEvent).inputType ?? "" }
    }
    input.addEventListener("beforeinput", beforeInput)
    return () => {
      observer.disconnect()
      input.removeEventListener("beforeinput", beforeInput)
    }
  }, [])

  useLayoutEffect(() => {
    const input = inputRef.current!
    input.setSelectionRange(input.selectionEnd, input.selectionEnd)
  }, [revision])

  useLayoutEffect(syncView)

  function readSelection(input: HTMLTextAreaElement) {
    if (composing.current || input.value !== text || input.selectionStart === input.selectionEnd) return null
    return { ...wholeGraphemes(text, input.selectionStart, input.selectionEnd), value, revision }
  }

  function apply(selection: Selection) {
    const next = toggleBold(normalized, selection)
    if (next !== normalized) onEdit(value, next.length ? rawBold(value, next) : undefined)
    const input = inputRef.current!
    input.focus({ preventScroll: true })
    input.setSelectionRange(selection.start, selection.end, input.selectionDirection ?? undefined)
    setSelection(selection)
  }

  function commit(next: string, editOrigin?: EditOrigin) {
    if (next === text) return
    const rebased = rebaseBold(text, next, normalized, editOrigin)
    onEdit(next, rebased.length ? rebased : undefined)
    setSelection(null)
  }

  return (
    <div className="min-w-0 flex-1" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        const input = inputRef.current!
        input.setSelectionRange(input.selectionEnd, input.selectionEnd)
        setSelection(null)
      }
    }}>
      <div className="mb-1 flex min-h-6 items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{label}</label>
        <button type="button" disabled={!currentSelection}
          aria-label={lang === "zh" ? `加粗所选文字：${label}` : `Bold selected text: ${label}`}
          aria-pressed={Boolean(currentSelection && fullyBold(normalized, currentSelection))}
          title={lang === "zh" ? "选中文字后加粗（Ctrl+B / ⌘B）" : "Select text to toggle bold (Ctrl+B / ⌘B)"}
          className="h-6 w-6 rounded border border-border text-xs font-bold hover:bg-muted aria-pressed:bg-primary aria-pressed:text-primary-foreground disabled:opacity-40"
          onPointerDown={(event) => { if (event.button === 0) event.preventDefault() }}
          onClick={() => { if (currentSelection) apply(currentSelection) }}
        >B</button>
      </div>
      <div className="relative rounded-md bg-background">
        {mirrored && (
          <div ref={mirrorRef} aria-hidden="true" className="bold-editor-mirror bold-editor-text pointer-events-none absolute start-px top-px overflow-hidden text-foreground">
            <BoldText text={text} ranges={normalized} />{text.endsWith("\n") && "\u200b"}
          </div>
        )}
        <textarea
          id={id} ref={inputRef} value={composition ?? text} rows={rows} placeholder={placeholder} maxLength={256 * 1024}
          className={cn("bold-editor-text relative block w-full resize-y rounded-md border border-input outline-none focus:ring-2 focus:ring-ring/30", !compact && "min-h-24",
            mirrored ? "bold-editor-input bg-transparent" : "bg-background text-foreground")}
          onScroll={syncView}
          onSelect={(event) => setSelection(readSelection(event.currentTarget))}
          onKeyUp={(event) => setSelection(readSelection(event.currentTarget))}
          onPointerUp={(event) => setSelection(readSelection(event.currentTarget))}
          onKeyDown={(event) => {
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "b" || event.nativeEvent.isComposing) return
            const selected = readSelection(event.currentTarget)
            if (!selected) return
            event.preventDefault()
            apply(selected)
          }}
          onChange={(event) => {
            const next = event.target.value
            const completed = completedComposition.current
            completedComposition.current = null
            if (composing.current) setComposition(next)
            else if (!(completed?.raw === value && completed.revision === revision && completed.next === next)) {
              commit(next, origin.current)
            }
            origin.current = undefined
          }}
          onCompositionStart={(event) => {
            composing.current = { raw: value, revision, origin: {
              start: event.currentTarget.selectionStart, end: event.currentTarget.selectionEnd, inputType: "insertCompositionText",
            } }
            setSelection(null)
            setComposition(event.currentTarget.value)
          }}
          onCompositionEnd={(event) => {
            const session = composing.current
            composing.current = null
            setComposition(null)
            const next = event.currentTarget.value
            completedComposition.current = { raw: value, next, revision }
            if (session?.raw === value && session.revision === revision) commit(next, session.origin)
          }}
        />
      </div>
    </div>
  )
}
