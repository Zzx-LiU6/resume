"use client"

import type { PdfFailure } from "@/lib/pdf/errors"
import { SECTION_TITLES, type Lang, type SectionType } from "@/lib/resume-types"
import type { PptxFailure } from "@/lib/pptx/errors"
import type { ExportStatus } from "./use-resume-export"

const personalFields: Record<string, [string, string]> = {
  fullName: ["姓名", "Name"], jobIntention: ["求职意向", "Job target"],
  gender: ["性别", "Gender"], birthMonth: ["出生年月", "Birth month"],
  phone: ["电话", "Phone"], email: ["邮箱", "Email"], city: ["城市", "City"],
}
const sectionFields: Record<string, [string, string]> = {
  title: ["模块标题", "Section title"], name: ["条目名称", "Entry name"],
  secondary: ["条目副标题", "Entry subtitle"], date: ["日期", "Date"],
  details: ["条目详情", "Entry details"], description: ["正文描述", "Description"], body: ["正文", "Body"],
}

function describeField(field: string | undefined, lang: Lang) {
  const index = lang === "zh" ? 0 : 1
  const [area, part] = (field ?? "").split(".")
  if (area === "personal") return personalFields[part]?.[index] ?? (lang === "zh" ? "个人信息" : "Personal details")
  if (!Object.hasOwn(SECTION_TITLES, area)) return undefined
  const section = SECTION_TITLES[area as SectionType][lang]
  const label = sectionFields[part]?.[index]
  return label ? `${section} · ${label}` : section
}

function errorMessage(failure: PdfFailure, lang: Lang) {
  const zh = lang === "zh"
  switch (failure.code) {
    case "PDF_FONT_LOAD": return zh ? "本地 PDF 字体加载失败。请重试或使用兼容打印。" : "PDF fonts could not load. Retry or use browser printing."
    case "PDF_FONT_UNSUPPORTED": return zh ? "部分字符暂不支持 PDF 导出。请检查对应字段，或尝试兼容打印。" : "Some characters are not supported in PDF export. Check the field or try browser printing."
    case "PDF_WORKER_UNAVAILABLE": return zh ? "当前浏览器无法运行 PDF 导出。你可以使用兼容打印。" : "This browser cannot run PDF export. You can use browser printing."
    case "PDF_WORKER_INIT": return zh ? "PDF 生成组件未能启动。请重试或使用兼容打印。" : "The PDF generator could not start. Retry or use browser printing."
    case "PDF_RESOURCE_LIMIT": return zh ? "简历超过本地 PDF 生成的处理上限。你可以尝试兼容打印。" : "This résumé exceeds the local PDF processing limit. You can try browser printing."
    case "PDF_PAGINATION": return zh ? "这份简历无法安全分页。你可以尝试兼容打印。" : "This résumé could not be safely paginated. You can try browser printing."
    case "PDF_DOWNLOAD": return zh ? "无法启动 PDF 下载。请重试。" : "The PDF download could not start. Please retry."
    default: return zh ? "生成 PDF 失败。请重试或使用兼容打印。" : "The PDF could not be generated. Retry or use browser printing."
  }
}

const pptxMessages: Record<PptxFailure, [string, string]> = {
  PPTX_LOAD: ["PPTX 生成组件加载失败。请重试。", "The PPTX generator could not load. Please retry."],
  PPTX_INIT: ["PPTX 生成组件未能启动。请重试。", "The PPTX generator could not start. Please retry."],
  PPTX_PHOTO: ["无法读取用于 PPTX 的照片。请更换照片或关闭照片显示后重试。", "The photo could not be read for PPTX. Replace or hide it and retry."],
  PPTX_LAYOUT: ["当前简历无法安全排版为 PPTX。请检查内容后重试。", "This résumé could not be safely laid out as PPTX. Check the content and retry."],
  PPTX_RESOURCE_LIMIT: ["简历或照片超过本地 PPTX 生成的处理上限。", "The résumé or photo exceeds the local PPTX processing limit."],
  PPTX_UNICODE: ["部分字符无法安全写入 PPTX。请检查简历内容后重试。", "Some characters cannot be safely written to PPTX. Check the résumé and retry."],
  PPTX_WRITE: ["生成 PPTX 文件失败。请重试。", "The PPTX file could not be generated. Please retry."],
  PPTX_DOWNLOAD: ["无法启动 PPTX 下载。请重试。", "The PPTX download could not start. Please retry."],
}

const feedbackClass = "absolute right-4 top-full z-40 mt-1 w-max max-w-[calc(100vw-2rem)] rounded-md border border-border bg-background px-3 py-2 text-sm shadow-lg sm:max-w-md"

export function ExportFeedback({ status, lang, onPrint, onCancel, onDismiss }: {
  status: ExportStatus
  lang: Lang
  onPrint: () => void
  onCancel: () => void
  onDismiss: () => void
}) {
  const zh = lang === "zh"
  const format = status.kind === "idle" ? "" : status.format.toUpperCase()
  if (status.kind === "busy") {
    return <div className={feedbackClass}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p role="status">{zh ? `正在生成 ${format}…` : `Generating ${format}…`}</p>
        <button type="button" onClick={onCancel} className="rounded px-2 py-1 hover:bg-muted"
          aria-label={zh ? `取消 ${format} 导出` : `Cancel ${format} export`}>{zh ? "取消" : "Cancel"}</button>
      </div>
    </div>
  }
  if (status.kind !== "error") {
    const live = status.kind === "downloaded" ? (zh ? `${format} 下载已启动。` : `${format} download started.`)
      : status.kind === "cancelled" ? (zh ? `已取消 ${format} 导出。` : `${format} export cancelled.`) : ""
    return <div role="status" className="sr-only">{live}</div>
  }

  const field = status.format === "pdf" ? describeField(status.failure.detail?.field, lang) : undefined
  const codes = status.format === "pdf" ? status.failure.detail?.codes : undefined
  const characters = codes?.map((code) => String.fromCodePoint(Number.parseInt(code.slice(2), 16))).join("")
  return (
    <div className={feedbackClass}>
      <p role="alert">
        {status.format === "pdf" ? errorMessage(status.failure, lang) : pptxMessages[status.failure][zh ? 0 : 1]}
        {field && <> <strong>{field}</strong></>}
        {codes && <> {characters && !/[\p{Cc}\p{Cf}\p{Surrogate}]/u.test(characters) && <><bdi>{characters}</bdi>{" "}</>}<bdi>({codes.join(" ")})</bdi></>}
      </p>
      <div className="mt-1 flex flex-wrap gap-3">
        <button type="button" className="underline underline-offset-2" onClick={onPrint}>{zh ? "兼容打印" : "Browser printing"}</button>
        <button type="button" className="text-muted-foreground underline underline-offset-2" onClick={onDismiss}>{zh ? "关闭提示" : "Dismiss"}</button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{zh ? "兼容打印受浏览器背景、页眉页脚设置及系统字体影响。" : "Browser printing depends on background and header/footer settings and system fonts."}</p>
    </div>
  )
}
