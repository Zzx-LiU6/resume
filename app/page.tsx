"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { BoldDocumentRevision } from "@/components/resume/bold-editor"
import { EditPanel } from "@/components/resume/edit-panel"
import { DraftControls } from "@/components/resume/draft-controls"
import { AiFeedback, AiSuggestions } from "@/components/resume/ai-suggestions"
import { useAiRewrite } from "@/components/resume/use-ai-rewrite"
import { useResumeDraft } from "@/components/resume/use-resume-draft"
import { ResumePreview } from "@/components/resume/resume-preview"
import { usePdfExport } from "@/components/resume/use-pdf-export"
import { Toolbar } from "@/components/resume/toolbar"
import type { DraftState } from "@/lib/resume-draft"
import { projectResume } from "@/lib/resume-display"
import {
  DEFAULT_SECTION_TITLE,
  effectiveSectionColumn,
  type SectionColumn,
  type ResumeData,
  type SectionTitleSettings,
  type SectionType,
  THEMES,
} from "@/lib/resume-types"
import { AiRequestSettings } from "@/components/resume/ai-request-settings"

export default function Page() {
  const draft = useResumeDraft()
  const { data, sections, themeId, layout, lang, fontScale, showPhoto, showBirthDate = false } = draft.snapshot
  const ai = useAiRewrite(draft)
  const pdf = usePdfExport()
  const pptTask = useRef(false)
  const [pptBusy, setPptBusy] = useState(false)
  const content = useMemo(
    () => projectResume({ data, sections, lang, showPhoto, showBirthDate }),
    [data, sections, lang, showPhoto, showBirthDate],
  )

  useEffect(() => {
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en"
  }, [lang])

  const setField = <K extends keyof DraftState>(key: K, value: DraftState[K]) =>
    draft.edit((current) => Object.is(current[key], value) ? current : { ...current, [key]: value })
  const setData = (update: React.SetStateAction<ResumeData>) =>
    draft.edit((current) => {
      const next = typeof update === "function" ? update(current.data) : update
      return next === current.data ? current : { ...current, data: next }
    })

  const [jd, setJd] = useState("")
  const [jdSession, setJdSession] = useState(0)

  const theme = useMemo(() => THEMES.find((t) => t.id === themeId) ?? THEMES[0], [themeId])

  const reorder = (from: number, to: number) =>
    draft.edit((current) => {
      const next = [...current.sections]
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return { ...current, sections: next }
    })

  const toggle = (type: SectionType) => {
    if (draft.currentSnapshot().sections.some((item) => item.type === type && item.visible)) ai.excludeSection(type)
    draft.edit((current) => ({
      ...current,
      sections: current.sections.map((section) =>
        section.type === type ? { ...section, visible: !section.visible } : section,
      ),
    }))
  }

  const setSectionTitle = (type: SectionType, patch: Partial<SectionTitleSettings>) =>
    draft.edit((current) => ({
      ...current,
      sections: current.sections.map((section) => section.type === type
        ? { ...section, title: { ...(section.title ?? DEFAULT_SECTION_TITLE), ...patch } }
        : section),
    }))

  const setSectionColumn = (type: SectionType, column: SectionColumn) =>
    draft.edit((current) => {
      const section = current.sections.find((item) => item.type === type)
      if (current.layout !== "split" || !section || effectiveSectionColumn(section) === column) return current
      return {
        ...current,
        sections: current.sections.map((item) => item === section ? { ...item, column } : item),
      }
    })

  const resetDocumentSession = () => {
    ai.invalidate()
    setJd("")
    setJdSession((session) => session + 1)
  }

  const handlePrintPDF = () => window.print()

  const handleExportPPT = async () => {
    if (pdf.isBusy() || pptTask.current) return
    pptTask.current = true
    setPptBusy(true)
    try {
      const { exportToPPT } = await import("@/lib/export-ppt")
      await exportToPPT(content, theme, layout, lang)
    } finally {
      pptTask.current = false
      setPptBusy(false)
    }
  }

  return (
    <div className="resume-workspace min-h-screen bg-muted/40" inert={draft.status.kind === "loading"}>
      <Toolbar
        layout={layout}
        onLayoutChange={(value) => setField("layout", value)}
        themeId={themeId}
        onThemeChange={(value) => setField("themeId", value)}
        lang={lang}
        onLangChange={(value) => setField("lang", value)}
        fontScale={fontScale}
        onFontScaleChange={(value) => setField("fontScale", value)}
        onExportPDF={() => { if (!pptTask.current) void pdf.start(draft.currentSnapshot()) }}
        onPrintPDF={handlePrintPDF}
        pdfStatus={pdf.status}
        onCancelPDF={pdf.cancel}
        onDismissPDF={pdf.dismiss}
        pptBusy={pptBusy}
        onExportPPT={() => void handleExportPPT()}
        onRewriteWork={() => void ai.start(jd)}
        aiPhase={ai.phase.kind}
        canUndoRewrite={ai.canUndo}
        onUndoRewrite={ai.undo}
        onCancelRewrite={ai.cancel}
      />

      <AiRequestSettings key={jdSession} jd={jd} onChange={setJd} lang={lang}
        active={ai.phase.kind === "idle" ? undefined : ai.phase} />

      {ai.notice && <AiFeedback notice={ai.notice} lang={lang} />}
      {ai.phase.kind === "preview" && (
        <AiSuggestions edits={ai.phase.edits} data={data} sections={sections} excluded={ai.phase.excluded} lang={lang} onConfirm={ai.confirm} onCancel={ai.cancel} />
      )}

      <main className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 sm:p-6 lg:flex-row">
        {/* 编辑区 */}
        <section className="no-print w-full min-w-0 lg:w-[440px] lg:shrink-0">
          <div className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-2">
            <div className="mb-4">
              <DraftControls draft={draft} lang={lang} onReplace={resetDocumentSession} onClear={ai.invalidate} />
            </div>
            <BoldDocumentRevision.Provider value={draft.revision}>
              <EditPanel
                data={data}
                setData={setData}
                sections={sections}
                canPlaceSections={layout === "split"}
                onChangeColumn={setSectionColumn}
                lang={lang}
                showPhoto={showPhoto}
                onTogglePhoto={(value) => setField("showPhoto", value)}
                showBirthDate={showBirthDate}
                onToggleBirthDate={(value) => setField("showBirthDate", value)}
                onChangeTitle={setSectionTitle}
                onReorder={reorder}
                onToggle={toggle}
                onRewriteSection={(section) => void ai.start(jd, section)}
                rewriteBusy={ai.phase.kind !== "idle"}
              />
            </BoldDocumentRevision.Provider>
          </div>
        </section>

        {/* 预览区 */}
        <section className="print-region w-full overflow-x-auto">
          <div className="resume-preview-frame mx-auto w-[794px]">
            <ResumePreview
              content={content}
              theme={theme}
              lang={lang}
              layout={layout}
              fontScale={fontScale}
            />
          </div>
        </section>
      </main>
    </div>
  )
}
