import { measureResume } from "@/lib/resume-export/measurement"
import type { DraftState } from "@/lib/resume-draft"
import { projectResume } from "@/lib/resume-display"
import { resumeExportFilename } from "@/lib/resume-export-filename"
import { THEMES } from "@/lib/resume-types"
import { PdfExportError } from "./errors"
import { activateFaces, loadManifest, pdfFontStack, scanFonts } from "./fonts"
import { makeLayout } from "./layout"
import { PdfWriter } from "./worker-client"

export function createPdfExporter() {
  const writer = new PdfWriter()
  return {
    dispose: () => writer.dispose(),
    async generate(snapshot: DraftState, signal: AbortSignal) {
      signal.throwIfAborted()
      const content = projectResume(snapshot)
      const theme = THEMES.find(({ id }) => id === snapshot.themeId) ?? THEMES[0]
      const name = content.personal.fullName
      const filename = resumeExportFilename(name, "pdf")

      // Draft photos are local data URLs. Reject other sources before mounting
      // the measurement tree so it can never request a remote image.
      if (content.personal.photo && !/^data:image\/[a-z.+-]+;base64,/i.test(content.personal.photo)) {
        throw new PdfExportError("PDF_WRITE_FAILED")
      }
      const fonts = await loadManifest(signal)
      signal.throwIfAborted()

      const plan = await measureResume("resume-pdf-measurement", snapshot, content, theme, signal, async (paper) => {
        const scan = await scanFonts(paper, fonts, signal)
        await Promise.all([writer.prepare(signal), activateFaces(scan.selected, fonts, signal)])
        paper.style.fontFamily = pdfFontStack
        await Promise.all([...paper.querySelectorAll("img")].map((image) => image.decode()))
        signal.throwIfAborted()
        return makeLayout(paper, theme.vars, name, fonts, scan, signal)
      })
      signal.throwIfAborted()
      const blob = await writer.write(plan, fonts, signal)
      signal.throwIfAborted()
      return { blob, filename }
    },
  }
}
