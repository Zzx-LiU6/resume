"use client"

import { useState } from "react"
import { ChevronDown, Columns2, Download, FileText, FileType, Languages, LoaderCircle, Rows2, Sparkles, Type, RotateCcw } from "lucide-react"
import { APP_TITLE, type Lang, type ThemeId, THEMES } from "@/lib/resume-types"
import { cn } from "@/lib/utils"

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
  onExportPDF,
  onExportPPT,
  onRewriteWork,
  aiPhase,
  canUndoRewrite,
  onUndoRewrite,
  onCancelRewrite,
}: {
  layout: LayoutMode
  onLayoutChange: (l: LayoutMode) => void
  themeId: ThemeId
  onThemeChange: (t: ThemeId) => void
  lang: Lang
  onLangChange: (l: Lang) => void
  fontScale: number
  onFontScaleChange: (v: number) => void
  onExportPDF: () => void
  onExportPPT: () => void
  onRewriteWork: () => void
  aiPhase: "idle" | "loading" | "preview"
  canUndoRewrite: boolean
  onUndoRewrite: () => void
  onCancelRewrite: () => void
}) {
  const [exportOpen, setExportOpen] = useState(false)
  const zh = lang === "zh"

  return (
    <header className="no-print sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:px-6">
        {/* Logo */}
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <FileText className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold text-foreground">{APP_TITLE}</h1>
          </div>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* 布局切换 */}
          <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label={zh ? "简历布局" : "Resume layout"}>
            <ToggleBtn active={layout === "stacked"} onClick={() => onLayoutChange("stacked")} label={zh ? "单栏" : "Single column"}>
              <Rows2 className="h-4 w-4" />
            </ToggleBtn>
            <ToggleBtn active={layout === "split"} onClick={() => onLayoutChange("split")} label={zh ? "分栏" : "Two columns"}>
              <Columns2 className="h-4 w-4" />
            </ToggleBtn>
          </div>

          {/* 语言切换 */}
          <div className="flex items-center rounded-md border border-border p-0.5" role="group" aria-label={zh ? "简历语言" : "Resume language"}>
            <Languages className="ml-1.5 h-4 w-4 text-muted-foreground" />
            <ToggleBtn active={lang === "zh"} onClick={() => onLangChange("zh")} label="中" alwaysLabel />
            <ToggleBtn active={lang === "en"} onClick={() => onLangChange("en")} label="EN" alwaysLabel />
          </div>

          {/* 字号缩放 */}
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
              className="h-1.5 w-20 cursor-pointer accent-primary sm:w-24"
            />
            <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
              {Math.round(fontScale * 100)}%
            </span>
          </div>

          {/* 主题切换 */}
          <ThemeSwitcher themeId={themeId} onThemeChange={onThemeChange} lang={lang} />

          {canUndoRewrite && (
            <button type="button" onClick={onUndoRewrite} disabled={aiPhase !== "idle"}
              className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60">
              <RotateCcw className="h-4 w-4" />
              {lang === "zh" ? "撤销润色" : "Undo polishing"}
            </button>
          )}
          <button type="button" onClick={onRewriteWork} disabled={aiPhase !== "idle"}
            className="flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-60">
            {aiPhase === "loading" ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {aiPhase === "loading"
              ? (lang === "zh" ? "润色中…" : "Polishing…")
              : aiPhase === "preview"
                ? (lang === "zh" ? "等待确认" : "Review pending")
                : (lang === "zh" ? "AI一键润色" : "Polish with AI")}
          </button>
          {aiPhase === "loading" && (
            <button type="button" onClick={onCancelRewrite}
              className="rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted">
              {lang === "zh" ? "取消润色" : "Cancel polishing"}
            </button>
          )}

          {/* 导出下拉菜单 */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExportOpen(!exportOpen)}
              aria-label={zh ? "导出" : "Export"}
              aria-expanded={exportOpen}
              className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              <span className="hidden sm:inline">{zh ? "导出" : "Export"}</span>
              <ChevronDown className={cn("h-4 w-4 transition-transform", exportOpen && "rotate-180")} />
            </button>

            {exportOpen && (
              <div className="absolute right-0 top-full mt-1 w-56 rounded-md border border-border bg-background shadow-lg z-50">
                <button
                  type="button"
                  onClick={() => { onExportPDF(); setExportOpen(false); }}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors"
                >
                  <FileText className="h-4 w-4" />
                  <span>{zh ? "导出为 PDF" : "Export as PDF"}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{zh ? "推荐" : "Recommended"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => { onExportPPT(); setExportOpen(false); }}
                  className="flex w-full items-center gap-2 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors border-t border-border"
                >
                  <FileType className="h-4 w-4" />
                  <span>{zh ? "导出为 PPT" : "Export as PPT"}</span>
                  <span className="ml-auto text-xs text-amber-500">{zh ? "实验性" : "Experimental"}</span>
                </button>
                <div className="border-t border-border px-4 py-2">
                  <p className="text-xs text-muted-foreground">
                    {zh ? "PPTX 导出为实验性功能，暂不支持自定义栏位及局部加粗，排版可能与预览存在差异。" : "PPTX export is experimental. Custom column placement and partial bold are not yet supported, so the layout may differ from the preview."}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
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
}: {
  themeId: ThemeId
  onThemeChange: (t: ThemeId) => void
  lang: Lang
}) {
  const zh = lang === "zh"
  return (
    <div className="flex items-center gap-1 rounded-md border border-border px-1.5 py-1" role="group" aria-label={zh ? "配色主题" : "Color theme"}>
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
              "h-6 w-6 rounded-full border-2 transition-all",
              themeId === theme.id ? "scale-110 border-ring" : "border-border/50 hover:scale-105",
            )}
            style={{ background: theme.swatch }}
          />
        )
      })}
    </div>
  )
}
