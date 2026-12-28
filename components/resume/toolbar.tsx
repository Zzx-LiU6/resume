"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { Dialog } from "@base-ui/react/dialog"
import { ChevronDown, Columns2, Download, FileText, FileType, Languages, LoaderCircle, Printer, Rows2, Sparkles, Type, RotateCcw, RotateCw, SlidersHorizontal, X } from "lucide-react"
import { APP_TITLE, type Lang, type ThemeId, THEMES } from "@/lib/resume-types"
import { cn } from "@/lib/utils"
import { ExportFeedback } from "./export-feedback"
import type { AiHistoryAction } from "./use-ai-rewrite"
import type { ExportFormat, ExportStatus } from "./use-resume-export"

export type LayoutMode = "split" | "stacked"

const ENGLISH_THEME_NAMES: Record<ThemeId, string> = {
  classic: "Classic Black", blue: "Business Blue", gray: "Neutral Gray", dark: "Midnight",
  mint: "Mint", coffee: "Coffee", sky: "Sky Blue", minimal: "Minimal White",
}

export function Toolbar({
  layout,
  onLayoutChange,
  themeId,
  onThemeChange,
  lang,
  onLangChange,
  fontScale,
  onFontScaleChange,
  onExport,
  onPrintPDF,
  onCancelExport,
  onDismissExport,
  exportStatus,
  onRewriteWork,
  aiPhase,
  historyAction,
  onReplayRewrite,
  onCancelRewrite,
  saveIndicator,
}: AppearanceProps & {
  onExport: (format: ExportFormat) => void
  onPrintPDF: () => void
  onCancelExport: () => void
  onDismissExport: () => void
  exportStatus: ExportStatus
  onRewriteWork: () => void
  aiPhase: "idle" | "loading" | "preview"
  historyAction?: AiHistoryAction
  onReplayRewrite: (action: AiHistoryAction) => void
  onCancelRewrite: () => void
  saveIndicator: ReactNode
}) {
  const appearance = { layout, onLayoutChange, themeId, onThemeChange, lang, onLangChange, fontScale, onFontScaleChange }
  const [exportOpen, setExportOpen] = useState(false)
  const zh = lang === "zh"
  const busy = exportStatus.kind === "busy"
  const header = useRef<HTMLElement>(null)
  useEffect(() => {
    const toolbar = header.current!
    const workspace = toolbar.closest<HTMLElement>(".resume-workspace")!
    const observer = new ResizeObserver(() => {
      workspace.style.setProperty("--workbench-toolbar-height", `${toolbar.offsetHeight}px`)
    })
    observer.observe(toolbar)
    return () => observer.disconnect()
  }, [])
  const exportMenu = useRef<HTMLButtonElement>(null)
  const closeMenu = () => {
    setExportOpen(false)
    exportMenu.current?.focus()
  }
  const exportOptions = [
    { id: "pdf", icon: FileText, title: zh ? "PDF 文档" : "PDF document",
      detail: zh ? "保留主题及排版，直接下载。" : "Download with the theme and layout preserved.",
      action: () => onExport("pdf") },
    { id: "pptx", icon: FileType, title: zh ? "PPTX 演示文稿" : "PPTX presentation",
      detail: zh ? "下载后可继续编辑。不同办公软件及字体环境可能导致排版存在细微差异。"
        : "Edit after downloading. Layout may vary slightly across office apps and installed fonts.",
      action: () => onExport("pptx") },
    { id: "print", icon: Printer, title: zh ? "兼容打印" : "Browser printing",
      detail: zh ? "备用方式，效果受浏览器打印设置影响。"
        : "Fallback option. Results depend on browser print settings.",
      action: onPrintPDF },
  ]

  return (
    <header ref={header} className="workbench-toolbar no-print relative top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="workbench-toolbar-inner mx-auto max-w-[1600px] px-4 py-2 sm:px-6">
        <div className="workbench-brand flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <FileText className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold text-foreground">{APP_TITLE}</h1>
            <p className="workbench-brand-credit mt-0.5 text-[11px] leading-3 font-normal text-muted-foreground">
              Made by <span className="font-semibold text-primary">LiU</span>
            </p>
          </div>
        </div>

        <div className="workbench-mobile-status">{saveIndicator}</div>
        <div className="workbench-actions">
          <div className="workbench-desktop-controls">
            <AppearanceControls {...appearance} />
          </div>
          <AppearanceSheet {...appearance} />
          {historyAction && aiPhase === "idle" && (
            <button type="button" onClick={() => onReplayRewrite(historyAction)}
              className="workbench-ai-secondary flex items-center justify-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60">
              {historyAction === "undo" ? <RotateCcw aria-hidden className="size-4" /> : <RotateCw aria-hidden className="size-4" />}
              {historyAction === "undo" ? (zh ? "撤销润色" : "Undo polishing") : (zh ? "重做润色" : "Redo polishing")}
            </button>
          )}
          <button type="button" onClick={onRewriteWork} disabled={aiPhase !== "idle"}
            aria-describedby="ai-data-summary"
            className="workbench-ai-primary flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60">
            {aiPhase === "loading" ? <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 motion-safe:animate-spin" /> : <Sparkles aria-hidden className="workbench-ai-icon h-4 w-4 shrink-0" />}
            {aiPhase === "loading"
              ? (zh ? "润色中…" : "Polishing…")
              : aiPhase === "preview"
                ? (zh ? "等待确认" : "Review pending")
                : <>
                  <span className="workbench-desktop-controls">{zh ? "AI一键润色" : "Polish with AI"}</span>
                  <span className="workbench-mobile-label">{zh ? "AI 润色" : "AI polish"}</span>
                </>}
          </button>
          {aiPhase === "loading" && (
            <button type="button" onClick={onCancelRewrite}
              className="workbench-ai-secondary rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
              {lang === "zh" ? "取消润色" : "Cancel polishing"}
            </button>
          )}

          <div className="workbench-export relative flex items-center" onKeyDown={(event) => {
            if (exportOpen && event.key === "Escape") closeMenu()
          }} onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setExportOpen(false)
          }}>
            <div className="flex w-full items-stretch rounded-md bg-primary text-primary-foreground shadow-sm">
              <button type="button" onClick={() => onExport("pdf")} disabled={busy} aria-busy={busy}
                className="workbench-export-primary flex flex-1 items-center justify-center gap-1.5 rounded-l-md px-3 py-2 text-sm font-medium hover:opacity-90 disabled:opacity-70">
                {busy
                  ? <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
                  : <Download aria-hidden className="workbench-download-icon h-4 w-4 shrink-0" />}
                {zh ? "导出 PDF" : "Export PDF"}
              </button>
              <button ref={exportMenu} type="button" onClick={() => setExportOpen(!exportOpen)}
                aria-label={zh ? "导出" : "Export"} aria-expanded={exportOpen} aria-controls="export-options"
                className="workbench-export-menu rounded-r-md border-l border-current/25 px-2 hover:opacity-90">
                <ChevronDown aria-hidden className={cn("h-4 w-4 transition-transform", exportOpen && "rotate-180")} />
              </button>
            </div>
            {exportOpen && (
              <div id="export-options" className="absolute right-0 top-full z-50 mt-1 max-h-[60dvh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-md border border-border bg-background shadow-lg">
                {exportOptions.map(({ id, icon: Icon, title, detail, action }) => (
                  <button key={id} type="button" disabled={busy && id !== "print"}
                    aria-labelledby={`export-${id}-title`} aria-describedby={`export-${id}-detail`}
                    onClick={() => { closeMenu(); action() }}
                    className={cn("flex w-full items-start gap-2 border-b border-border px-3 py-2 text-left last:border-0 hover:bg-muted disabled:opacity-60",
                      id === "print" && "text-muted-foreground")}>
                    <Icon aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium" id={`export-${id}-title`}>{title}</span>
                      <span className="block text-xs text-muted-foreground" id={`export-${id}-detail`}>{detail}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <ExportFeedback status={exportStatus} lang={lang} onPrint={onPrintPDF}
        onCancel={onCancelExport} onDismiss={onDismissExport} />
    </header>
  )
}

type AppearanceProps = {
  layout: LayoutMode
  onLayoutChange: (l: LayoutMode) => void
  themeId: ThemeId
  onThemeChange: (t: ThemeId) => void
  lang: Lang
  onLangChange: (l: Lang) => void
  fontScale: number
  onFontScaleChange: (v: number) => void
}

function AppearanceSheet(props: AppearanceProps) {
  const close = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const zh = props.lang === "zh"
  return (
    <Dialog.Root>
      <Dialog.Trigger ref={trigger} className="workbench-appearance-trigger rounded-md border border-border font-medium hover:bg-muted">
        <SlidersHorizontal aria-hidden className="workbench-appearance-icon size-4 shrink-0" />
        {zh ? "外观" : "Appearance"}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="appearance-backdrop no-print fixed inset-0 z-50 bg-black/45" />
        <Dialog.Popup initialFocus={close} finalFocus={trigger}
          className="appearance-sheet no-print fixed inset-x-0 bottom-0 z-50 mx-auto flex max-w-xl flex-col rounded-t-2xl border border-border bg-background text-foreground shadow-xl">
          <div className="shrink-0 px-4 pt-2">
            <div aria-hidden className="mx-auto h-1 w-9 rounded-full bg-muted-foreground/45" />
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-base font-semibold">{zh ? "外观设置" : "Appearance settings"}</Dialog.Title>
              <Dialog.Close ref={close} aria-label={zh ? "关闭外观设置" : "Close appearance settings"}
                className="grid size-11 shrink-0 place-items-center rounded-md hover:bg-muted">
                <X aria-hidden className="size-5" />
              </Dialog.Close>
            </div>
          </div>
          <div className="appearance-sheet-body min-h-0 overflow-y-auto overscroll-contain px-4 pb-3">
            <AppearanceControls {...props} inSheet />
          </div>
          <div className="appearance-sheet-footer shrink-0 border-t border-border px-4 pt-3">
            <Dialog.Close className="min-h-11 w-full rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">
              {zh ? "完成" : "Done"}
            </Dialog.Close>
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function AppearanceControls({
  layout, onLayoutChange, themeId, onThemeChange, lang, onLangChange, fontScale, onFontScaleChange, inSheet = false,
}: AppearanceProps & { inSheet?: boolean }) {
  const zh = lang === "zh"
  return (
    <>
      {inSheet && <p className="appearance-field-label">{zh ? "简历布局" : "Resume layout"}</p>}
      <div className="appearance-toggle flex items-center rounded-md border border-border p-0.5" role="group" aria-label={zh ? "简历布局" : "Resume layout"}>
        <ToggleBtn active={layout === "stacked"} onClick={() => onLayoutChange("stacked")} label={zh ? "单栏" : "Single column"}>
          <Rows2 className="h-4 w-4" />
        </ToggleBtn>
        <ToggleBtn active={layout === "split"} onClick={() => onLayoutChange("split")} label={zh ? "分栏" : "Two columns"}>
          <Columns2 className="h-4 w-4" />
        </ToggleBtn>
      </div>

      {inSheet && <p className="appearance-field-label">{zh ? "简历语言" : "Resume language"}</p>}
      <div className="appearance-toggle flex items-center rounded-md border border-border p-0.5" role="group" aria-label={zh ? "简历语言" : "Resume language"}>
        <Languages className="ml-1.5 h-4 w-4 text-muted-foreground" />
        <ToggleBtn active={lang === "zh"} onClick={() => onLangChange("zh")} label={inSheet ? "中文" : "中"} alwaysLabel />
        <ToggleBtn active={lang === "en"} onClick={() => onLangChange("en")} label={inSheet ? "English" : "EN"} alwaysLabel />
      </div>

      {inSheet && <p className="appearance-field-label">{zh ? "字号" : "Font size"}</p>}
      <div className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5">
        <Type className="h-4 w-4 text-muted-foreground" />
        <input
          type="range"
          min={0.8}
          max={1.3}
          step={0.05}
          value={fontScale}
          onChange={(e) => onFontScaleChange(Number(e.target.value))}
          aria-label={zh ? "字号缩放" : "Font scale"}
          className="appearance-slider h-1.5 w-20 cursor-pointer accent-primary sm:w-24"
        />
        <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {Math.round(fontScale * 100)}%
        </span>
      </div>

      {inSheet && <p className="appearance-field-label">{zh ? "配色主题" : "Color theme"}</p>}
      <ThemeSwitcher themeId={themeId} onThemeChange={onThemeChange} lang={lang} inSheet={inSheet} />
    </>
  )
}

// ===== ToggleBtn 组件 =====
function ToggleBtn({
  active,
  onClick,
  label,
  alwaysLabel,
  children,
}: {
  active: boolean
  onClick: () => void
  label: string
  alwaysLabel?: boolean
  children?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors",
        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      <span className={cn(!alwaysLabel && "hidden sm:inline")}>{label}</span>
    </button>
  )
}

// ===== ThemeSwitcher 组件 =====
function ThemeSwitcher({
  themeId,
  onThemeChange,
  lang,
  inSheet,
}: {
  themeId: ThemeId
  onThemeChange: (t: ThemeId) => void
  lang: Lang
  inSheet: boolean
}) {
  const zh = lang === "zh"
  return (
    <div className="appearance-themes flex items-center gap-1 rounded-md border border-border px-1.5 py-1" role="group" aria-label={zh ? "配色主题" : "Color theme"}>
      {THEMES.map((theme) => {
        const name = zh ? theme.name : ENGLISH_THEME_NAMES[theme.id]
        return (
          <button
            key={theme.id}
            type="button"
            onClick={() => onThemeChange(theme.id)}
            title={name}
            aria-label={zh ? `主题 ${name}` : `Theme ${name}`}
            aria-pressed={themeId === theme.id}
            className={cn(
              "appearance-swatch grid size-6 shrink-0 place-items-center rounded-full border-2 motion-safe:transition-transform",
              themeId === theme.id ? "scale-110 border-ring" : "border-border/50 hover:scale-105",
            )}
            style={{ background: theme.swatch }}
          >{inSheet && themeId === theme.id && <span aria-hidden className="size-2 rounded-full bg-white ring-1 ring-black" />}</button>
        )
      })}
    </div>
  )
}
