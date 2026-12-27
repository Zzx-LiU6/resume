import { clearsBold, hasConflict, hasEditConflict, type AiEdit } from "@/lib/ai-edits"
import { targetKey, type AiTarget } from "@/lib/ai-contract"
import { sectionTitle, type Lang, type ResumeData, type SectionMeta, type SectionType } from "@/lib/resume-types"
import type { AiNotice } from "./use-ai-rewrite"

const labels = {
  configuration: ["润色服务地址配置无效。", "The polishing service endpoint is misconfigured."],
  no_targets: ["填写可润色的文本后再试。", "Add some editable text before polishing."],
  no_changes: ["没有需要应用的变化。", "No changes to apply."],
  invalidated: ["简历已切换，旧润色已失效。", "The résumé changed. The previous request or result expired."],
  invalid_input: ["润色内容的格式或长度不符合要求。", "Some input is invalid or too long."],
  unsupported_version: ["润色服务版本不兼容，请稍后再试。", "The polishing service version is incompatible. Try again later."],
  denied: ["润色请求被拒绝。", "The polishing request was denied."],
  cancelled: ["已取消，简历保持原样。", "Cancelled. Your résumé is unchanged."],
  rate_limited: ["请求过于频繁，请稍后重试。", "Too many requests. Please try again later."],
  service_failure: ["润色后端暂不可用。", "The polishing backend is temporarily unavailable."],
  upstream_failure: ["模型服务暂不可用。", "The model service is temporarily unavailable."],
  invalid_response: ["建议格式不符合要求，未应用任何内容。", "The suggestions failed validation. Nothing was applied."],
  timeout: ["润色等待超时，可重新请求。", "The polishing request timed out. You can try again."],
  offline: ["未能连接润色服务，请检查网络。", "Could not reach the polishing service. Check your connection."],
} as const

export function AiFeedback({ notice, lang }: { notice: AiNotice; lang: Lang }) {
  const zh = lang === "zh"
  let message: string
  if (notice.kind === "applied") {
    message = zh
      ? (notice.count ? `已应用 ${notice.count} 处建议，跳过 ${notice.skipped} 处冲突。` : `未应用建议，${notice.skipped} 处均有冲突。`)
      : (notice.count ? `Applied ${notice.count} suggestions. Skipped ${notice.skipped} conflicts.` : `Nothing applied. All ${notice.skipped} suggestions conflict.`)
    if (notice.hidden) {
      message = zh
        ? `已应用 ${notice.count} 处建议。跳过 ${notice.hidden} 处隐藏模块建议、${notice.skipped} 处冲突。`
        : `Applied ${notice.count} suggestions. Skipped ${notice.hidden} hidden targets and ${notice.skipped} conflicts.`
    }
  } else if (notice.kind === "undone") {
    message = zh
      ? `已恢复 ${notice.count} 处，保留 ${notice.skipped} 处后续修改或已删除内容。`
      : `Restored ${notice.count} fields. Preserved ${notice.skipped} later edits or deletions.`
  } else {
    message = labels[notice.kind][zh ? 0 : 1]
  }
  return <p role="status" className="no-print mx-auto max-w-[1600px] px-4 py-2 text-sm sm:px-6">{message}</p>
}

function entryName(data: ResumeData, target: AiTarget) {
  if (!("id" in target)) return ""
  const entry = data[target.section].find((item) => item.id === target.id)
  return entry && ("org" in entry ? entry.org : entry.name) || target.id
}

const fieldNames = {
  text: ["正文", "Text"], bullets: ["经历要点", "Experience bullets"],
  intro: ["项目简介", "Project description"], desc: ["技能描述", "Skill description"],
} as const

function valueText(value: AiTarget["value"]) {
  return typeof value === "string" ? value : value.map((line) => `• ${line}`).join("\n")
}

export function AiSuggestions({ edits, data, sections, excluded, lang, onConfirm, onCancel }: {
  edits: AiEdit[]
  data: ResumeData
  sections: SectionMeta[]
  excluded: SectionType[]
  lang: Lang
  onConfirm: () => void
  onCancel: () => void
}) {
  const zh = lang === "zh"
  const hidden = (section: SectionType) => excluded.includes(section) || !sections.some((item) => item.type === section && item.visible)
  const eligibleEdits = edits.filter((edit) => !hidden(edit.before.section) && !hasEditConflict(data, edit))
  const eligible = eligibleEdits.length
  const losesBold = eligibleEdits.some(clearsBold)
  return (
    <section aria-label={zh ? "AI 建议预览" : "AI suggestion preview"} className="no-print mx-auto max-w-[1600px] px-4 py-2 sm:px-6">
      <div className="rounded-lg border border-border bg-background p-4">
        <h2 className="text-sm font-semibold">{zh ? "AI 建议预览" : "AI suggestion preview"}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {zh ? "请核对措辞与事实。确认后仅应用未冲突的字段。" : "Check the wording and facts. Only unchanged fields can receive suggestions."}
        </p>
        <ul className="mt-2 max-h-80 space-y-3 overflow-y-auto">
          {edits.map((edit) => {
            const { before, after } = edit
            const wasHidden = hidden(before.section)
            const conflict = hasEditConflict(data, edit)
            const item = entryName(data, before)
            return (
              <li key={targetKey(before)} className="rounded-md border border-border p-2 text-sm">
                <h3 className="font-medium">
                  {[sectionTitle(before.section, lang), item, fieldNames[before.field][zh ? 0 : 1]].filter(Boolean).join(" · ")}
                </h3>
                {wasHidden && <p className="text-xs text-destructive">{zh ? "请求后已隐藏，将跳过" : "Hidden after the request — will be skipped"}</p>}
                {!wasHidden && conflict && <p className="text-xs text-destructive">{hasConflict(data, before)
                  ? (zh ? "已修改或删除，将跳过" : "Edited or deleted — will be skipped")
                  : (zh ? "加粗格式已修改，将跳过" : "Bold formatting changed — will be skipped")}</p>}
                <div className="mt-1 grid gap-2 sm:grid-cols-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">{zh ? "原文" : "Original"}</p>
                    <p className="whitespace-pre-wrap break-words">{valueText(before.value)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">{zh ? "AI 建议" : "AI suggestion"}</p>
                    <p className="whitespace-pre-wrap break-words">{valueText(after.value)}</p>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
        {losesBold && (
          <p className="mt-2 text-xs text-muted-foreground" role="status">
            {zh ? "应用后将清除实际改写文字的局部加粗。" : "Applying these suggestions will clear bold formatting from rewritten text."}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={onConfirm} disabled={!eligible}
            className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
            {zh ? `应用建议（${eligible}）` : `Apply suggestions (${eligible})`}
          </button>
          <button type="button" onClick={onCancel} className="rounded-md border border-border px-3 py-1.5 text-sm">
            {zh ? "关闭建议" : "Dismiss suggestions"}
          </button>
        </div>
      </div>
    </section>
  )
}
