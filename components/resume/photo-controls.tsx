"use client"

import { useEffect, useRef, useState, type ChangeEvent } from "react"
import { ImageIcon, Trash2, Upload } from "lucide-react"
import { PhotoError, processResumePhoto } from "@/lib/resume-photo"
import type { Lang } from "@/lib/resume-types"

const messages = {
  processing: ["正在本地处理照片…", "Processing photo on this device…"],
  saved: ["照片已保存。", "Photo saved."],
  removed: ["照片已移除。", "Photo removed."],
  read: ["无法读取选中的文件。原照片已保留。", "Could not read the selected file. The previous photo was kept."],
  size: ["照片超过 10 MiB。原照片已保留。", "The photo exceeds 10 MiB. The previous photo was kept."],
  pixels: ["照片超过 4000 万像素。原照片已保留。", "The photo exceeds 40 million pixels. The previous photo was kept."],
  format: ["不支持此文件格式，请选择静态 JPEG、PNG 或 WebP。原照片已保留。", "Unsupported file format. Choose a static JPEG, PNG or WebP. The previous photo was kept."],
  animation: ["不支持动画图片。请选择静态照片。原照片已保留。", "Animated images are unsupported. Choose a static photo. The previous photo was kept."],
  structure: ["图片文件结构异常或不完整。原照片已保留。", "The image file is incomplete or malformed. The previous photo was kept."],
  decode: ["浏览器无法解码此图片。原照片已保留。", "The browser could not decode this image. The previous photo was kept."],
  encode: ["无法压缩或编码照片。原照片已保留。", "Could not compress or encode the photo. The previous photo was kept."],
  process: ["无法处理此图片。原照片已保留。", "Could not process this image. The previous photo was kept."],
  storage: ["无法保存新照片，请检查草稿存储状态后重试。原照片已保留。", "Could not save the new photo. Check the draft storage status and try again. The previous photo was kept."],
} as const

export function PhotoControls({ photo, visible, lang, onToggle, onSave, onDelete }: {
  photo: string
  visible: boolean
  lang: Lang
  onToggle: (visible: boolean) => void
  onSave: (photo: string) => boolean
  onDelete: () => void
}) {
  const zh = lang === "zh"
  const input = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | null>(null)
  const [notice, setNotice] = useState<keyof typeof messages>()
  useEffect(() => () => task.current?.abort(), [])

  const select = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!file) return

    task.current?.abort()
    const run = new AbortController()
    task.current = run
    setNotice("processing")
    let failure: "process" | "storage" = "process"
    try {
      const photo = await processResumePhoto(file, run.signal)
      failure = "storage"
      if (!run.signal.aborted) setNotice(onSave(photo) ? "saved" : "storage")
    } catch (error) {
      if (!run.signal.aborted) setNotice(error instanceof PhotoError ? error.reason : failure)
    } finally {
      if (task.current === run) task.current = null
    }
  }

  const remove = () => {
    if (!window.confirm(zh ? "删除证件照？" : "Remove the ID photo?")) return
    task.current?.abort()
    task.current = null
    onDelete()
    setNotice("removed")
  }

  return (
    <div className="mt-4 border-t border-border pt-4">
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <ImageIcon aria-hidden className="size-4 text-muted-foreground" />
          {zh ? "显示证件照" : "Show ID photo"}
        </span>
        <span className="relative inline-flex">
          <input type="checkbox" checked={visible} onChange={(event) => onToggle(event.target.checked)} className="peer sr-only" />
          <span className="h-5 w-9 rounded-full bg-muted transition-colors peer-checked:bg-primary peer-focus-visible:outline-2 peer-focus-visible:outline-ring" />
          <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-background shadow transition-transform peer-checked:translate-x-4" />
        </span>
      </label>
      {visible && (
        <>
          <div className="mt-3 flex items-center gap-3">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt={zh ? "证件照预览" : "ID photo preview"}
                className="h-16 w-[52px] shrink-0 rounded border border-border object-cover" />
            ) : (
              <div aria-hidden className="grid h-16 w-[52px] shrink-0 place-items-center rounded border border-dashed border-border text-muted-foreground">
                <ImageIcon className="size-5" />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => input.current?.click()}
                className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted">
                <Upload aria-hidden className="size-3.5" />
                {zh ? "上传照片" : "Upload photo"}
              </button>
              {photo && (
                <button type="button" onClick={remove}
                  className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:text-destructive">
                  <Trash2 aria-hidden className="size-3.5" />
                  {zh ? "移除照片" : "Remove photo"}
                </button>
              )}
              <input ref={input} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" hidden
                aria-label={zh ? "选择照片" : "Choose photo"} onChange={(event) => void select(event)} />
            </div>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {zh ? "静态 JPEG、PNG、WebP · 最多 10 MiB、4000 万像素" : "Static JPEG, PNG or WebP · Up to 10 MiB and 40 million pixels"}
          </p>
        </>
      )}
      <p role="status" data-photo-status={notice} className={notice ? "mt-2 text-xs text-foreground" : "sr-only"}>
        {notice && messages[notice][zh ? 0 : 1]}
      </p>
    </div>
  )
}
