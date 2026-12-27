import { APP_TITLE } from "./resume-types.ts"

const MAX_FILENAME_BYTES = 180
const INVALID_FILENAME_CHARACTERS = /[<>:"/\\|?*\p{Cc}\p{Bidi_Control}\p{Surrogate}]/gu
const trimFilenameEdges = (value: string) => value.replace(/^[.\s]+|[.\s]+$/g, "")

export function resumeExportFilename(fullName: string, format: "pdf" | "pptx"): string {
  const prefix = `${APP_TITLE}-`
  const extension = `.${format}`
  const cleaned = trimFilenameEdges(fullName.replace(INVALID_FILENAME_CHARACTERS, ""))
  const encoder = new TextEncoder()
  let remaining = MAX_FILENAME_BYTES - encoder.encode(prefix + extension).length
  let truncated = ""
  for (const { segment } of new Intl.Segmenter().segment(cleaned)) {
    const bytes = encoder.encode(segment).length
    if (bytes > remaining) break
    truncated += segment
    remaining -= bytes
  }

  const name = trimFilenameEdges(truncated)
  const hasName = /[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)
  return `${prefix}${hasName ? name : "Resume"}${extension}`
}
