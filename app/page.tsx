"use client"

import { useMemo, useState } from "react"
import { EditPanel } from "@/components/resume/edit-panel"
import { DraftControls } from "@/components/resume/draft-controls"
import { AiFeedback, AiSuggestions } from "@/components/resume/ai-suggestions"
import { useAiRewrite } from "@/components/resume/use-ai-rewrite"
import { useResumeDraft } from "@/components/resume/use-resume-draft"
import { ResumePreview } from "@/components/resume/resume-preview"
import { Toolbar } from "@/components/resume/toolbar"
import type { DraftState } from "@/lib/resume-draft"
import {
  type ResumeData,
  type SectionType,
  THEMES,
} from "@/lib/resume-types"
import { ChevronDown, ChevronRight } from "lucide-react"

export default function Page() {
  const draft = useResumeDraft()
  const { data, sections, themeId, layout, lang, fontScale, showPhoto } = draft.snapshot
  const ai = useAiRewrite(draft)

  const setField = <K extends keyof DraftState>(key: K, value: DraftState[K]) =>
    draft.edit((current) => Object.is(current[key], value) ? current : { ...current, [key]: value })
  const setData = (update: React.SetStateAction<ResumeData>) =>
    draft.edit((current) => {
      const next = typeof update === "function" ? update(current.data) : update
      return next === current.data ? current : { ...current, data: next }
    })

  const [jd, setJd] = useState("")
  const [jdExpanded, setJdExpanded] = useState(false)

  const theme = useMemo(() => THEMES.find((t) => t.id === themeId) ?? THEMES[0], [themeId])

  const reorder = (from: number, to: number) =>
    draft.edit((current) => {
      const next = [...current.sections]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return { ...current, sections: next }
    })

  const toggle = (type: SectionType) =>
    draft.edit((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.type === type ? { ...section, visible: !section.visible } : section,
      ),
    }))

  const resetDocumentSession = () => {
    ai.invalidate()
    setJd("")
    setJdExpanded(false)
  }

  // 导出 PDF
  const handleExportPDF = () => {
    window.print()
  }

  // 导出 PPT
  const handleExportPPT = () => {
    import("@/lib/export-ppt").then(({ exportToPPT }) => {
      exportToPPT(data, theme,sections, layout);
    });
  };


  return (
    <div className="min-h-screen bg-muted/40" inert={draft.status.kind === "loading"}>
      <Toolbar
        layout={layout}
        onLayoutChange={(value) => setField("layout", value)}
        themeId={themeId}
        onThemeChange={(value) => setField("themeId", value)}
        lang={lang}
        onLangChange={(value) => setField("lang", value)}
        fontScale={fontScale}
        onFontScaleChange={(value) => setField("fontScale", value)}
        onExportPDF={handleExportPDF}
        onExportPPT={handleExportPPT}
        onRewriteWork={() => void ai.start(jd)}
        aiPhase={ai.phase.kind}
        canUndoRewrite={ai.canUndo}
        onUndoRewrite={ai.undo}
        onCancelRewrite={ai.cancel}
      />

      {/* JD 输入框（可折叠） */}
      <div className="jd-input-container mx-auto max-w-[1600px] px-4 py-2 sm:px-6">
        <div className="rounded-lg border border-border bg-background p-2">
          <button
            type="button"
            onClick={() => setJdExpanded(!jdExpanded)}
            className="flex w-full items-center gap-2 text-sm font-medium text-foreground hover:text-primary transition-colors"
          >
            {jdExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            🎯 JD 定向润色
            {jd.trim() && (
              <span className="ml-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">
                {jd.length > 20 ? jd.slice(0, 20) + "..." : jd}
              </span>
            )}
            <span className="ml-auto text-xs text-muted-foreground">
              {jdExpanded ? "点击收起" : "点击展开"}
            </span>
          </button>

          {jdExpanded && (
            <div className="mt-2">
              <textarea
                id="jd-input"
                placeholder="粘贴目标岗位的职责描述（选填）。填写后，AI 会针对该岗位定向润色简历。"
                value={jd}
                onChange={(e) => setJd(e.target.value)}
                className="w-full min-h-[80px] rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30 resize-y"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                💡 填写 JD 后，AI 会针对该岗位关键词定向优化简历内容
              </p>
            </div>
          )}
        </div>
      </div>

      {ai.notice && <AiFeedback notice={ai.notice} lang={lang} />}
      {ai.phase.kind === "preview" && (
        <AiSuggestions edits={ai.phase.edits} data={data} lang={lang} onConfirm={ai.confirm} onCancel={ai.cancel} />
      )}

      <main className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 sm:p-6 lg:flex-row">
        {/* 编辑区 */}
        <section className="no-print w-full min-w-0 lg:w-[440px] lg:shrink-0">
          <div className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-2">
            <div className="mb-4">
              <DraftControls draft={draft} lang={lang} onReplace={resetDocumentSession} onClear={ai.invalidate} />
            </div>
            <EditPanel
              data={data}
              setData={setData}
              sections={sections}
              lang={lang}
              showPhoto={showPhoto}
              onTogglePhoto={(value) => setField("showPhoto", value)}
              onReorder={reorder}
              onToggle={toggle}
            />
          </div>
        </section>

        {/* 预览区 */}
        <section className="print-region w-full overflow-x-auto">
          <div className="mx-auto" style={{ width: '794px' }}>
            <ResumePreview
              data={data}
              theme={theme}
              sections={sections}
              lang={lang}
              layout={layout}
              fontScale={fontScale}
              showPhoto={showPhoto}
            />
          </div>
        </section>
      </main>
    </div>
  )
}
