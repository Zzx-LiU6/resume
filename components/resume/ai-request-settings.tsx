import { useState } from "react"
import { ChevronDown, ChevronRight } from "lucide-react"
import { MAX_AI_TEXT } from "@/lib/ai-contract"
import type { AiSection } from "@/lib/ai-edits"
import { sectionTitle, type Lang } from "@/lib/resume-types"

export function AiRequestSettings({ jd, onChange, lang, active }: {
  jd: string
  onChange: (value: string) => void
  lang: Lang
  active?: { mode: "general" | "targeted"; section?: AiSection }
}) {
  const [expanded, setExpanded] = useState(false)
  const zh = lang === "zh"
  const targeted = (active?.mode ?? (jd.trim() ? "targeted" : "general")) === "targeted"
  const mode = targeted ? (zh ? "JD 定向润色" : "JD-targeted polish") : (zh ? "普通润色" : "General polish")
  const scope = active?.section ? sectionTitle(active.section, lang) : (zh ? "可见模块" : "Visible sections")

  return (
    <div className="jd-input-container no-print mx-auto max-w-[1600px] px-4 py-2 sm:px-6">
      <div className="rounded-lg border border-border bg-background p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" aria-expanded={expanded} aria-controls="jd-settings" onClick={() => setExpanded(!expanded)}
            className="inline-flex items-center gap-2 text-sm font-medium hover:text-primary">
            {expanded ? <ChevronDown aria-hidden className="h-4 w-4" /> : <ChevronRight aria-hidden className="h-4 w-4" />}
            {zh ? "JD 定向润色设置" : "JD-targeted polishing settings"}
          </button>
          <span aria-live="polite" className="text-xs font-medium">
            {active ? `${mode} · ${scope}` : mode}
          </span>
        </div>
        {expanded && (
          <div id="jd-settings" className="mt-2">
            <label htmlFor="jd-input" className="text-xs font-medium">{zh ? "岗位描述（可选）" : "Job description (optional)"}</label>
            <textarea id="jd-input" value={jd} maxLength={MAX_AI_TEXT} onChange={(event) => onChange(event.target.value)}
              className="mt-1 min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
            <p className="text-xs text-muted-foreground">{zh
              ? "留空时优化已有文字的语法、组织和专业表达。填写后，全局和单模块润色共用此 JD，只在原文事实支持的范围内调整重点和术语。JD 不会写入简历、草稿或导出文件。"
              : "Leave it blank to improve grammar, organization and wording. Both full and single-section polishing use this JD to adjust emphasis and terms where supported by the original facts. The JD stays out of your résumé, drafts and exports."}</p>
          </div>
        )}
        <p id="ai-privacy-note" className="mt-2 scroll-mt-24 text-xs text-muted-foreground">{zh
          ? "草稿保存在当前浏览器，本地编辑不会自动上传。使用 AI 时，所选可见模块的可润色文本和 JD 会发送至 CVFlow 后端及硅基流动。文字可能包含个人信息，请省略不必要的敏感信息。随后隐藏模块或取消请求，均无法撤回已发送的数据。"
          : "Drafts stay in this browser and local edits do not upload automatically. AI polishing sends eligible text from selected visible sections and your JD to the CVFlow backend and SiliconFlow. Avoid including unnecessary sensitive information. Hiding a section or cancelling cannot recall data already sent."}</p>
      </div>
    </div>
  )
}
