"use client"

import { useId, useRef, useState, type ChangeEvent } from "react"
import { Menu } from "@base-ui/react/menu"
import { Ellipsis, FileDown, FilePlus2, FileUp, LoaderCircle, Save, FolderOpen, Trash2 } from "lucide-react"
import {
  DEFAULT_DRAFT_STATE, DraftFormatError, EMPTY_RESUME, MAX_BACKUP_BYTES, parseBackup, serializeBackup,
} from "@/lib/resume-draft"
import type { Lang } from "@/lib/resume-types"
import type { ResumeDraft } from "./use-resume-draft"

const statusText = {
  loading: ["正在读取本地草稿…", "Reading the local draft…"],
  unsaved: ["尚未保存", "Not saved"],
  saving: ["正在保存…", "Saving…"],
  saved: ["已保存", "Saved"],
  cleared: ["本地草稿已清除，当前页面内容保留。", "Local draft cleared. Current edits remain open."],
  conflict: [
    "其他标签页已更改或清除草稿，自动保存已暂停。可加载最新草稿、导出当前内容或确认覆盖。",
    "Another tab changed or cleared the draft. Autosave is paused. Load the latest draft, export your edits, or confirm an overwrite.",
  ],
  "read-error": ["无法读取本地草稿，请重试。", "Could not read the local draft. Please retry."],
  "save-error": ["保存失败。当前编辑已保留，可重试或导出 JSON。", "Save failed. Your edits are still open. Retry or export JSON."],
  "clear-error": ["清除本地草稿失败，当前编辑已保留。", "Could not clear the local draft. Your edits are still open."],
  invalid: ["草稿或编辑数据格式不正确，未覆盖原有数据。", "The draft or editor data is invalid. Existing data was preserved."],
  version: ["本地草稿版本不受支持，原记录已保留。", "This local draft version is unsupported. The stored record was preserved."],
  size: ["数据超出当前备份格式的 16 MiB 上限。", "The data exceeds the current backup format's 16 MiB limit."],
  missing: ["暂无新版草稿可加载。", "No current-format draft to load."],
} as const

const normalStatuses = new Set(["loading", "unsaved", "saving", "saved"])
const menuItem = "flex min-h-10 cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm outline-none data-highlighted:bg-muted"

export function DraftSaveIndicator({ status, lang }: { status: ResumeDraft["status"]; lang: Lang }) {
  const zh = lang === "zh"
  const label = normalStatuses.has(status.kind) ? statusText[status.kind][zh ? 0 : 1]
    : status.kind === "cleared" ? (zh ? "草稿已清除" : "Draft cleared")
      : (zh ? "草稿需处理" : "Draft needs attention")
  return (
    <p role="status" className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
      {status.kind === "saving" && <LoaderCircle aria-hidden className="size-3 motion-safe:animate-spin" />}
      <span>{label}</span>
    </p>
  )
}

const button = "rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50"

export function DraftControls({ draft, lang, onReplace, onClear }: {
  draft: ResumeDraft
  lang: Lang
  onReplace: () => void
  onClear: () => void
}) {
  const titleId = useId()
  const file = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [keepSettings, setKeepSettings] = useState(true)
  const [notice, setNotice] = useState<string>()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const t = (zh: string, en: string) => lang === "zh" ? zh : en
  const label = statusText[draft.status.kind][lang === "zh" ? 0 : 1]
  const kind = draft.status.kind
  const normal = normalStatuses.has(kind)
  const disabled = kind === "loading" || importing

  const saveDraft = () => {
    setNotice(undefined)
    draft.save(() => window.confirm(t(
      "保存会覆盖其他标签页写入的版本或当前无法读取的草稿。确定用当前编辑内容覆盖吗？",
      "Saving will replace the other tab's version or the unreadable local draft. Overwrite with your open edits?",
    )))
  }
  const loadDraft = () => {
    setNotice(undefined)
    if (draft.load(() => window.confirm(t("加载会覆盖尚未保存的编辑。继续吗？", "Loading will replace unsaved edits. Continue?")))) onReplace()
  }
  const clearDraft = () => {
    setNotice(undefined)
    if (draft.clear(() => window.confirm(t(
      "仅清除此网站 CVFlow 的新版草稿，保留当前编辑页面、旧版草稿及其他网站数据。继续吗？",
      "Clear only the current-format CVFlow draft for this site. The open editor, legacy draft and other sites' data will remain. Continue?",
    )))) onClear()
  }

  const exportBackup = () => {
    try {
      const now = new Date().toISOString()
      const raw = serializeBackup(draft.currentSnapshot(), now)
      const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }))
      try {
        const link = document.createElement("a")
        link.href = url
        link.download = `CVFlow-resume-${now.replace(/[:.]/g, "-")}.json`
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      setNotice(t("已请求下载 JSON。备份含个人信息，请妥善保管。", "JSON download requested. Keep the backup private."))
      return true
    } catch (error) {
      setNotice(error instanceof DraftFormatError && error.reason === "size"
        ? t("备份超出 16 MiB 上限。", "The backup exceeds 16 MiB.")
        : t("无法导出备份，当前简历已保留。", "Could not export a backup. Your current résumé was preserved."))
      return false
    }
  }

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!chosen) return
    setNotice(undefined)
    setImporting(true)
    try {
      if (chosen.size > MAX_BACKUP_BYTES) throw new DraftFormatError("size")
      const { state } = parseBackup(await chosen.text())
      if (!draft.isCurrentDocument()) {
        setNotice(t("当前简历已切换，请重试导入。", "The active résumé changed. Please retry the import."))
        return
      }
      if (!window.confirm(t(
        "导入会替换当前简历、排版设置和本地草稿。继续吗？",
        "Import will replace the open résumé, layout settings and local draft. Continue?",
      ))) return
      if (draft.replace(state)) {
        onReplace()
        setNotice(t("备份已导入并保存至本地。", "Backup imported and saved locally."))
      } else {
        setNotice(t("未完成导入，当前编辑已保留。", "Import did not complete. Your current edits were preserved."))
      }
    } catch (error) {
      switch (error instanceof DraftFormatError ? error.reason : "invalid") {
        case "size":
          setNotice(t("无法导入超过 16 MiB 的备份。", "Backups larger than 16 MiB cannot be imported."))
          break
        case "version":
          setNotice(t("此 JSON 备份版本不受支持。", "This JSON backup version is unsupported."))
          break
        default:
          setNotice(t("无法读取有效的 CVFlow JSON 备份。", "Could not read a valid CVFlow JSON backup."))
      }
    } finally {
      setImporting(false)
    }
  }

  const createBlank = (withBackup: boolean) => {
    setNotice(undefined)
    if (withBackup && !exportBackup()) return
    const settings = keepSettings ? draft.currentSnapshot() : DEFAULT_DRAFT_STATE
    if (draft.replace({ ...settings, data: EMPTY_RESUME })) {
      dialog.current?.close()
      onReplace()
      setNotice(t("空白简历已建立并保存至本地。", "Blank résumé created and saved locally."))
    } else {
      dialog.current?.close()
      setNotice(t("未完成新建，旧简历仍在当前页面。", "Creation did not complete. The previous résumé remains open."))
    }
  }

  return (
    <section className="workbench-draft rounded-lg border border-border bg-card" aria-labelledby={titleId}>
      <div className="draft-desktop-heading flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-sm font-semibold">{t("简历与草稿", "Résumé and draft")}</h2>
        {normal && <p role="status" data-draft-status={kind} className="text-xs text-muted-foreground">{label}</p>}
      </div>
      <fieldset disabled={disabled} className="draft-actions min-w-0" aria-label={t("简历与草稿操作", "Résumé and draft actions")}>
        <button type="button" className={`${button} draft-action`} aria-label={t("新建空白简历", "New Blank Résumé")} onClick={() => {
          setNotice(undefined)
          setKeepSettings(true)
          dialog.current?.showModal()
          setDialogOpen(true)
        }}>
          <FilePlus2 aria-hidden className="draft-action-icon size-4" />{t("新建", "New")}
        </button>
        <button type="button" className={`${button} draft-action`} aria-label={t("JSON 备份", "Export JSON backup")} onClick={exportBackup}>
          <FileDown aria-hidden className="draft-action-icon size-4" />{t("备份", "Backup")}
        </button>
        <button type="button" className={`${button} draft-action`} aria-label={t("导入 JSON", "Import JSON")} onClick={() => file.current?.click()}>
          <FileUp aria-hidden className="draft-action-icon size-4" />{t("导入", "Import")}
        </button>
        <input ref={file} type="file" accept=".json,application/json" hidden aria-label={t("选择 JSON 备份", "Choose JSON backup")} onChange={importBackup} />
        <Menu.Root modal={false}>
          <Menu.Trigger disabled={disabled} className={`${button} draft-action draft-more`} aria-label={t("更多草稿操作", "More draft actions")}>
            <Ellipsis aria-hidden className="size-4" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner align="end" sideOffset={4} className="no-print z-40">
              <Menu.Popup className="w-48 rounded-md border border-border bg-background p-1 text-foreground shadow-lg outline-none">
                <Menu.Item className={menuItem} onClick={saveDraft}>
                  <Save aria-hidden className="size-4" />{t("立即保存", "Save now")}
                </Menu.Item>
                <Menu.Item className={menuItem} onClick={loadDraft}>
                  <FolderOpen aria-hidden className="size-4" />{t("加载本地草稿", "Load local draft")}
                </Menu.Item>
                <Menu.Item className={`${menuItem} text-destructive`} onClick={clearDraft}>
                  <Trash2 aria-hidden className="size-4" />{t("清除本地草稿", "Clear local draft")}
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </fieldset>
      {!normal && (
        <div className="draft-message mt-2 rounded-md border border-border bg-background px-2.5 py-2 text-xs">
          <p role="status" data-draft-status={kind}>{label}</p>
          {kind !== "cleared" && (
            <div className="mt-1 flex flex-wrap gap-x-4">
              <button type="button" disabled={disabled} className="min-h-8 font-medium text-primary underline underline-offset-2"
                onClick={kind === "clear-error" ? clearDraft : kind === "save-error" ? saveDraft : loadDraft}>
                {kind === "clear-error" ? t("重试清除", "Retry clearing")
                  : kind === "save-error" ? t("重试保存", "Retry saving") : t("尝试加载本地草稿", "Try loading the local draft")}
              </button>
              {(kind === "conflict" || kind === "invalid" || kind === "version") && (
                <button type="button" disabled={disabled} className="min-h-8 font-medium text-primary underline underline-offset-2" onClick={saveDraft}>
                  {t("用当前编辑覆盖", "Overwrite with current edits")}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {notice && !dialogOpen && <p className="mt-2 text-xs text-muted-foreground" role="status">{notice}</p>}
      <dialog ref={dialog} onClose={() => setDialogOpen(false)} aria-labelledby={`${titleId}-blank`} className="fixed inset-0 m-auto w-[min(94vw,30rem)] rounded-lg border border-border bg-card p-5 text-foreground shadow-lg backdrop:bg-black/40">
        <h2 id={`${titleId}-blank`} className="text-base font-semibold">{t("新建空白简历", "New Blank Résumé")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("新建将替换当前简历和本地草稿。JSON 备份可能含个人信息，请妥善保管。", "This replaces the open résumé and local draft. Keep JSON backups private.")}
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={keepSettings} onChange={(event) => setKeepSettings(event.target.checked)} />
          {t("保留当前排版设置", "Keep current layout settings")}
        </label>
        {notice && dialogOpen && <p className="mt-2 text-sm" role="status">{notice}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" autoFocus className={button} onClick={() => dialog.current?.close()}>{t("取消", "Cancel")}</button>
          <button type="button" className={button} onClick={() => createBlank(true)}>{t("先备份再新建", "Back Up and Create")}</button>
          <button type="button" className={`${button} text-destructive`} onClick={() => createBlank(false)}>{t("直接新建", "Create Blank")}</button>
        </div>
      </dialog>
    </section>
  )
}
