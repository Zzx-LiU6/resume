import type { DraftState } from "@/lib/resume-draft"
import { projectResume } from "@/lib/resume-display"
import { resumeExportFilename } from "@/lib/resume-export-filename"
import { measureResume } from "@/lib/resume-export/measurement"
import { THEMES } from "@/lib/resume-types"
import { decodePhoto, validatePhotoSource } from "./images"
import { layoutPptx, officeFontStack } from "./layout"
import { writePptx } from "./worker-client"

export async function generatePptx(snapshot: DraftState, signal: AbortSignal) {
  const content = projectResume(snapshot)
  const theme = THEMES.find(({ id }) => id === snapshot.themeId) ?? THEMES[0]
  const { fullName, photo } = content.personal
  if (photo) validatePhotoSource(photo)
  const blob = await writePptx(() => measureResume("resume-pptx-measurement", snapshot, content, theme, signal, async (paper) => {
    paper.style.fontFamily = officeFontStack
    const image = paper.querySelector("img")
    if (image) await decodePhoto(image, signal)
    signal.throwIfAborted()
    return layoutPptx(paper, fullName, snapshot.lang, theme.vars, signal)
  }), signal)
  signal.throwIfAborted()
  return { blob, filename: resumeExportFilename(fullName, "pptx") }
}
