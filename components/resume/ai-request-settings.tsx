import { useRef, useState } from "react"
import { ChevronDown, ShieldCheck } from "lucide-react"
import { MAX_AI_TEXT } from "@/lib/ai-contract"
import type { AiSection } from "@/lib/ai-edits"
import { cn } from "@/lib/utils"
import { sectionTitle, type Lang } from "@/lib/resume-types"

export function AiRequestSettings({ jd, onChange, lang, active }: {
  jd: string
  onChange: (value: string) => void
  lang: Lang
  active?: { mode: "general" | "targeted"; section?: AiSection }
}) {
  const [expanded, setExpanded] = useState(false)
  const privacy = useRef<HTMLDetailsElement>(null)
  const zh = lang === "zh"
  const hasJd = Boolean(jd.trim())
  const targeted = (active?.mode ?? (hasJd ? "targeted" : "general")) === "targeted"
  const mode = targeted ? (zh ? "JD 定向润色" : "JD-targeted polish") : (zh ? "普通润色" : "General polish")
  const scope = active?.section ? sectionTitle(active.section, lang) : (zh ? "可见模块" : "Visible sections")

  return (
    <div className="jd-input-container no-print mx-auto max-w-[1600px] px-4 pt-2 sm:px-6">
      <div className="rounded-lg border border-border bg-background px-3 pb-1.5">
        <button type="button" aria-expanded={expanded} aria-controls="jd-settings" onClick={() => {
          setExpanded(!expanded)
          if (privacy.current) privacy.current.open = !expanded
        }}
          className="flex min-h-10 w-full items-center gap-2 text-left text-sm font-medium hover:text-primary">
          <span>{zh ? "目标岗位 JD" : "Target job (JD)"}</span>
          <span className="ml-auto text-right text-xs text-muted-foreground" aria-live="polite">
            {active ? `${mode} · ${scope}` : hasJd ? (zh ? "已设置" : "Set") : (zh ? "未设置" : "Not set")}
          </span>
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 motion-safe:transition-transform", expanded && "rotate-180")} />
        </button>
        <div id="jd-settings" hidden={!expanded} className="mb-2 border-t border-border pt-2">
          <label htmlFor="jd-input" className="text-xs font-medium">{zh ? "岗位描述（可选）" : "Job description (optional)"}</label>
          <textarea id="jd-input" value={jd} maxLength={MAX_AI_TEXT} onChange={(event) => onChange(event.target.value)}
            className="mt-1 min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" />
          <p className="text-xs text-muted-foreground">{zh
            ? "留空时优化已有文字的语法、组织和专业表达。填写后，全局和单模块润色共用此 JD，只在原文事实支持的范围内调整重点和术语。JD 不会写入简历、草稿或导出文件。"
            : "Leave it blank to improve grammar, organization and wording. Both full and single-section polishing use this JD to adjust emphasis and terms where supported by the original facts. The JD stays out of your résumé, drafts and exports."}</p>
        </div>
        <details ref={privacy} id="ai-privacy-note" className="scroll-mt-24 text-xs text-muted-foreground">
          <summary className="flex min-h-6 w-fit cursor-pointer list-none items-center gap-1.5 rounded underline decoration-dotted underline-offset-2">
            <ShieldCheck aria-hidden className="size-3.5 shrink-0" />
            <span id="ai-data-summary">{zh ? "AI 会发送相关文本和 JD · 隐私说明" : "AI sends eligible text and JD · Privacy"}</span>
          </summary>
          <p className="py-2 leading-relaxed">{zh
            ? "草稿保存在当前浏览器，文件导出在本地处理，本地编辑不会自动上传。使用 AI 时，所选可见模块的可润色文本和 JD 会发送至 CVFlow 后端及硅基流动。自由文本可能包含个人信息，请省略不必要的敏感信息。随后隐藏模块或取消请求，均无法撤回已发送的数据。"
            : "Drafts stay in this browser, and files are exported locally. Local edits do not upload automatically. AI polishing sends eligible text from selected visible sections and your JD to the CVFlow backend and SiliconFlow. Free text may include personal information. Avoid unnecessary sensitive details. Hiding a section or cancelling cannot recall data already sent."}</p>
        </details>
      </div>
    </div>
  )
}
