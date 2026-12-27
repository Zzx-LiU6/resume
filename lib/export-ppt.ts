import PptxGenJS from "pptxgenjs"
import { resumeExportFilename } from "./resume-export-filename"
import type { ResumeDisplay } from "./resume-display"
import type { Lang, ResumeTheme } from "./resume-types"

type Slide = ReturnType<PptxGenJS["addSlide"]>

const PAGE_WIDTH = 21
const PAGE_HEIGHT = 29.7

export async function exportToPPT(
  content: ResumeDisplay,
  theme: ResumeTheme,
  layout: "split" | "stacked",
  lang: Lang,
) {
  try {
    const pptx = new PptxGenJS()
    pptx.defineLayout({ name: "A4_VERTICAL", width: PAGE_WIDTH, height: PAGE_HEIGHT })
    pptx.layout = "A4_VERTICAL"
    const slide = pptx.addSlide()
    const colors = {
      paper: theme.vars.paper.slice(1),
      ink: theme.vars.ink.slice(1),
      line: theme.vars.line.slice(1),
      tagBg: theme.vars.tagBg.slice(1),
    }
    slide.background = { color: colors.paper }

    const { personal, sections } = content
    const contacts = personal.contacts.map(({ text }) => text)
    const hasPersonal = Boolean(personal.fullName || personal.jobIntention || contacts.length)
    const split = layout === "split"
    const margin = split ? 1.2 : 1.8
    const sidebarWidth = 6.5
    const contentX = split && hasPersonal ? margin + sidebarWidth + 0.6 : margin
    const contentWidth = PAGE_WIDTH - contentX - margin
    let y = margin + (split ? 0.3 : 0)

    if (hasPersonal) {
      if (split) {
        slide.addShape(pptx.ShapeType.rect, {
          x: margin, y: margin, w: sidebarWidth, h: PAGE_HEIGHT - margin * 2,
          fill: { color: colors.tagBg },
        })
      }
      const headerX = split ? margin + 0.3 : margin
      const headerWidth = split ? sidebarWidth - 0.6 : contentWidth
      let headerY = split ? margin + 0.8 : y
      if (personal.fullName) {
        addText(slide, colors.ink, personal.fullName, {
          x: headerX, y: headerY, w: headerWidth, h: 1.6, fontSize: split ? 38 : 42, bold: true, align: "center",
        })
        headerY += 1.9
      }
      if (personal.jobIntention) {
        addText(slide, colors.ink, personal.jobIntention, {
          x: headerX, y: headerY, w: headerWidth, h: 0.9, fontSize: 24, bold: true, align: "center",
        })
        headerY += 1.1
      }
      for (const contact of split ? contacts : [contacts.join("  ·  ")].filter(Boolean)) {
        addText(slide, colors.ink, contact, {
          x: headerX, y: headerY, w: headerWidth, h: 0.7, fontSize: split ? 20 : 18, align: "center",
        })
        headerY += split ? 0.7 : 0.8
      }
      if (!split) {
        slide.addShape(pptx.ShapeType.rect, {
          x: margin + 1, y: headerY, w: contentWidth - 2, h: 0.06, fill: { color: colors.line },
        })
        y = headerY + 0.7
      }
    }

    for (const section of sections) {
      if (section.title) {
        // Fit a full-width 48-character title on the existing single title line.
        const fontSize = Math.min(24, Math.floor((contentWidth * 72 - 24) / section.title.length))
        addText(slide, colors.ink, section.title, {
          x: contentX, y, w: contentWidth, h: 0.75, fontSize, bold: true,
        })
        slide.addShape(pptx.ShapeType.rect, {
          x: contentX, y: y + 0.75, w: contentWidth, h: 0.06, fill: { color: colors.line },
        })
        y += 0.8
      }
      if ("text" in section) {
        y += addParagraph(slide, colors.ink, section.text, contentX + 0.2, y, contentWidth - 0.4, 18)
      } else {
        for (const entry of section.entries) {
          const heading = [entry.name, entry.secondary].filter(Boolean).join(" · ")
          const dateWidth = 3.2
          if (heading) {
            addText(slide, colors.ink, heading, {
              x: contentX + 0.2, y, w: contentWidth - (entry.date ? dateWidth : 0) - 0.4,
              h: 0.7, fontSize: 18, bold: Boolean(entry.name),
            })
          }
          if (entry.date) {
            addText(slide, colors.ink, entry.date, {
              x: contentX + contentWidth - dateWidth, y, w: dateWidth, h: 0.7, fontSize: 18, align: "right",
            })
          }
          if (heading || entry.date) y += 0.7

          for (const text of entry.paragraphs ?? []) {
            y += addParagraph(slide, colors.ink, text, contentX + 0.5, y, contentWidth - 0.7)
          }
          for (const text of entry.details ?? []) {
            y += addParagraph(slide, colors.ink, text, contentX + 0.5, y, contentWidth - 0.7)
          }
          for (const bullet of entry.bullets ?? []) {
            y += addParagraph(slide, colors.ink, `• ${bullet}`, contentX + 0.7, y, contentWidth - 1)
          }
          y += 0.25
        }
      }
      y += 0.4
    }

    await pptx.writeFile({ fileName: resumeExportFilename(personal.fullName, "pptx") })
  } catch {
    console.error("PPTX export failed")
    alert(lang === "zh"
      ? "导出 PPT 失败，请重试。如果持续失败，请尝试使用 PDF 导出。"
      : "PPT export failed. Try again or export as PDF.")
  }
}

function addText(slide: Slide, color: string, text: string, options: PptxGenJS.TextPropsOptions) {
  slide.addText(text, { fontFace: "Microsoft YaHei", color, ...options })
}

function addParagraph(slide: Slide, color: string, text: string, x: number, y: number, w: number, fontSize = 16) {
  const firstLineHeight = fontSize === 18 ? 0.85 : 0.6
  const h = firstLineHeight + (text.split("\n").length - 1) * 0.32
  addText(slide, color, text, { x, y, w, h, fontSize, valign: "top" })
  return h
}
