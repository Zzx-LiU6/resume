"use client"

import { useEffect, useMemo, useState } from "react"
import { BoldDocumentRevision } from "@/components/resume/bold-editor"
import { EditPanel } from "@/components/resume/edit-panel"
import { DraftControls, DraftSaveIndicator } from "@/components/resume/draft-controls"
import { AiFeedback, AiSuggestions } from "@/components/resume/ai-suggestions"
import { useAiRewrite } from "@/components/resume/use-ai-rewrite"
import { useResumeDraft } from "@/components/resume/use-resume-draft"
import { Workbench } from "@/components/resume/workbench"
import { WorkbenchPreview } from "@/components/resume/workbench-preview"
import { useResumeExport } from "@/components/resume/use-resume-export"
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
  const resumeExport = useResumeExport()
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

  const reorder = (source: SectionType, destination: SectionType) =>
    draft.edit((current) => {
      const from = current.sections.findIndex((section) => section.type === source)
      const to = current.sections.findIndex((section) => section.type === destination)
      if (from < 0 || to < 0 || from === to) return current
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
        onExport={(format) => void resumeExport.start(format, draft.currentSnapshot())}
        onPrintPDF={handlePrintPDF}
        exportStatus={resumeExport.status}
        onCancelExport={resumeExport.cancel}
        onDismissExport={resumeExport.dismiss}
        onRewriteWork={() => void ai.start(jd)}
        aiPhase={ai.phase.kind}
        historyAction={ai.historyAction}
        onReplayRewrite={ai.replay}
        onCancelRewrite={ai.cancel}
        saveIndicator={<DraftSaveIndicator status={draft.status} lang={lang} />}
      />

      <AiRequestSettings key={jdSession} jd={jd} onChange={setJd} lang={lang}
        active={ai.phase.kind === "idle" ? undefined : ai.phase} />

      {ai.notice && <AiFeedback notice={ai.notice} lang={lang} />}
      {ai.phase.kind === "preview" && (
        <AiSuggestions range={ai.phase.range} edits={ai.phase.edits} data={data} sections={sections} excluded={ai.phase.excluded} lang={lang} onConfirm={ai.confirm} onCancel={ai.cancel} />
      )}

      <Workbench lang={lang}
        draftControls={<DraftControls draft={draft} lang={lang} onReplace={resetDocumentSession} onClear={ai.invalidate} />}
        editor={
          <BoldDocumentRevision.Provider value={draft.revision}>
            <EditPanel
              data={data}
              setData={setData}
              sections={sections}
              canPlaceSections={layout === "split"}
              onChangeColumn={setSectionColumn}
              lang={lang}
              showPhoto={showPhoto}
              onSavePhoto={draft.savePhoto}
              documentRevision={draft.revision}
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
        }
        preview={(desktop) => <WorkbenchPreview content={content} theme={theme} lang={lang} layout={layout} fontScale={fontScale} allowZoom={!desktop} />}
      />
    </div>
  )
}
