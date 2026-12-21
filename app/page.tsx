"use client"

import { useMemo, useState, useRef } from "react"
import { EditPanel } from "@/components/resume/edit-panel"
import { DraftControls } from "@/components/resume/draft-controls"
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
  const [isRewritingWork, setIsRewritingWork] = useState(false)
  const [workRewritten, setWorkRewritten] = useState(false)

  const setField = <K extends keyof DraftState>(key: K, value: DraftState[K]) =>
    draft.edit((current) => Object.is(current[key], value) ? current : { ...current, [key]: value })
  const setData = (update: React.SetStateAction<ResumeData>) =>
    draft.edit((current) => {
      const next = typeof update === "function" ? update(current.data) : update
      return next === current.data ? current : { ...current, data: next }
    })

  const [jd, setJd] = useState("")
  const [jdExpanded, setJdExpanded] = useState(false)
  const [progressText, setProgressText] = useState("")
  const originalDataRef = useRef<ResumeData | null>(null)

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
    originalDataRef.current = null
    setWorkRewritten(false)
    setJd("")
    setJdExpanded(false)
    setProgressText("")
  }

  const restoreOriginal = () => {
    if (!originalDataRef.current) {
      alert("没有可恢复的原文（请先进行一次润色）")
      return
    }
    setData(originalDataRef.current)
    setWorkRewritten(false)
  }

  // ✅ 检查字段是否真正有内容（排除 id 字段）
  const hasContent = (value: unknown): boolean => {
    if (Array.isArray(value)) {
      return value.some((item) => {
        if (typeof item !== "object" || item === null) return false
        return Object.entries(item).some(([key, val]) => {
          if (key === "id") return false
          if (typeof val === "string" && val.trim() !== "") return true
          if (Array.isArray(val) && val.some(v => typeof v === "string" && v.trim() !== "")) return true
          return false
        })
      })
    }
    if (typeof value === "string") {
      return value.trim() !== ""
    }
    return false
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

  const rewriteWork = async () => {
    console.log("1. 按钮被点击了！")
    setIsRewritingWork(true)
    setWorkRewritten(false)

    originalDataRef.current = JSON.parse(JSON.stringify(data))

    try {
      const nonEmptyData: Partial<ResumeData> = {}
      if (hasContent(data.intro)) nonEmptyData.intro = data.intro
      if (hasContent(data.work)) nonEmptyData.work = data.work
      if (hasContent(data.internship)) nonEmptyData.internship = data.internship
      if (hasContent(data.project)) nonEmptyData.project = data.project
      if (hasContent(data.education)) nonEmptyData.education = data.education
      if (hasContent(data.skills)) nonEmptyData.skills = data.skills
      if (hasContent(data.evaluation)) nonEmptyData.evaluation = data.evaluation

      if (Object.keys(nonEmptyData).length === 0) {
        setProgressText("⚠️ 没有可润色的内容，请先填写简历")
        window.setTimeout(() => setProgressText(""), 3000)
        alert("请先填写一些简历内容（如工作经历、项目等）")
        setIsRewritingWork(false)
        return
      }

      const fields = Object.keys(nonEmptyData)
      setProgressText(`📡 正在发送 ${fields.length} 个字段...`)

      console.log("2. 准备发送的数据（仅非空字段）:", nonEmptyData)
      console.log("3. JD 内容:", jd || "(无)")

      const response = await fetch("https://rewrite-psi.vercel.app/api/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullResume: nonEmptyData,
          jd: jd.trim(),
        }),
      })

      if (!draft.isCurrentDocument()) return
      setProgressText("⏳ AI 正在润色中，请稍候...")

      console.log("4. 收到响应，状态码:", response.status)

      const payload = await response.json()
      if (!draft.isCurrentDocument()) return
      console.log("5. 解析后的 payload:", payload)

      if (!response.ok) {
        throw new Error(payload.error || `请求失败（${response.status}）`)
      }

      const content = payload.choices?.[0]?.message?.content
      console.log("6. 提取的 content:", content)

      if (!content) {
        throw new Error("AI 未返回润色内容")
      }

      let result
      try {
        result = JSON.parse(content)
        console.log("7. 解析为 JSON 成功:", result)
      } catch {
        result = { intro: content }
        console.log("7. 解析为纯文本，作为 intro:", result)
      }

      setProgressText("📝 正在应用润色结果...")

      console.log("8. 准备更新 data...")
      setData((oldData) => ({
        ...oldData,
        intro: result.intro ?? oldData.intro,
        work: result.work ?? oldData.work,
        internship: result.internship ?? oldData.internship,
        project: result.project ?? oldData.project,
        education: result.education ?? oldData.education,
        skills: result.skills ?? oldData.skills,
        evaluation: result.evaluation ?? oldData.evaluation,
      }))
      console.log("9. data 更新完成")

      setWorkRewritten(true)
      setProgressText("✅ 润色完成！")
      window.setTimeout(() => setProgressText(""), 3000)
    } catch (error) {
      if (!draft.isCurrentDocument()) return
      console.error("润色失败:", error)
      setProgressText("❌ 润色失败，请重试")
      window.setTimeout(() => setProgressText(""), 3000)
      alert(error instanceof Error ? error.message : "简历润色失败，请重试")
    } finally {
      setIsRewritingWork(false)
    }
  }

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
        onRewriteWork={rewriteWork}
        isRewritingWork={isRewritingWork}
        workRewritten={workRewritten}
        onRestoreOriginal={restoreOriginal}
        progressText={progressText}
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

      <main className="mx-auto flex max-w-[1600px] flex-col gap-6 p-4 sm:p-6 lg:flex-row">
        {/* 编辑区 */}
        <section className="no-print w-full min-w-0 lg:w-[440px] lg:shrink-0">
          <div className="lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto lg:pr-2">
            <div className="mb-4">
              <DraftControls draft={draft} lang={lang} onReplace={resetDocumentSession} />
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
