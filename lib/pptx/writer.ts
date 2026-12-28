import PptxGenJS from "pptxgenjs"
import { a4Page } from "../resume-export/pagination"
import { pptxMime, type PptxPlan, type TextBox } from "./plan"

type Slide = ReturnType<PptxGenJS["addSlide"]>

function inches(px: number) {
  return px / 96
}

function points(px: number) {
  return px * 0.75
}

function addText(slide: Slide, box: TextBox, placement: PptxGenJS.TextPropsOptions, lang: string) {
  const runs = box.lines.flatMap((line, row) => line.map((run, index) => ({
    text: run.text,
    options: {
      softBreakBefore: row > 0 && index === 0,
      fontFace: run.font,
      fontSize: points(run.size),
      bold: run.bold,
      color: run.color,
      charSpacing: points(run.tracking),
      lang,
    },
  })))
  slide.addText(runs, {
    ...placement,
    objectName: box.label,
    lang,
    margin: 0,
    valign: "top",
    wrap: false,
    fit: "none",
    lineSpacing: points(box.spacing),
  })
}

export async function write(plan: PptxPlan) {
  const pptx = new PptxGenJS()
  pptx.defineLayout({ name: "A4 portrait", width: 210 / 25.4, height: 297 / 25.4 })
  pptx.layout = "A4 portrait"
  const lang = plan.lang === "zh" ? "zh-CN" : "en-US"

  for (const objects of plan.pages) {
    const slide = pptx.addSlide()
    slide.background = { color: plan.theme.paper.slice(1) }
    if (plan.sidebar) {
      const color = plan.theme.tagBg.slice(1)
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: inches(a4Page.sidebar), h: inches(a4Page.height),
        line: { color, transparency: 100 }, fill: { color }, objectName: "Sidebar" })
    }
    for (const object of objects) {
      const placement = { x: inches(object.x), y: inches(object.y), w: inches(object.width), h: inches(object.height) }
      if (object.kind === "text") {
        addText(slide, object, placement, lang)
      } else if ("data" in object) {
        slide.addImage({ ...placement, data: object.data, altText: object.label,
          objectName: object.kind === "photo" ? "Photo" : "Contact icon" })
      } else {
        const color = object.color
        slide.addShape(object.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect, {
          ...placement,
          rectRadius: inches(object.radius ?? 0),
          line: { color, transparency: 100 },
          fill: { color },
          objectName: object.kind === "card" ? "Skill background" : "Divider",
        })
      }
    }
  }

  const bytes = await pptx.write({ outputType: "arraybuffer" })
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength < 4 || new DataView(bytes).getUint32(0) !== 0x504b0304) {
    throw new Error("Invalid PPTX ZIP")
  }
  return new Blob([bytes], { type: pptxMime })
}
