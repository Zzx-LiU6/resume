import { normalizedText, type BoldRange } from "./resume-bold.ts"
import type { DraftState } from "./resume-draft"
import {
  type DateRange, type Lang, type SectionColumn, type SectionMeta, type SectionType,
  DEFAULT_SECTION_TITLE, MONTH_PATTERN, RESUME_LABELS, effectiveSectionColumn, sectionTitle,
} from "./resume-types.ts"

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export function formatMonth(value: string, lang: Lang): string {
  if (!MONTH_PATTERN.test(value)) return ""
  const [year, month] = value.split("-")
  if (!Number(year)) return ""
  return lang === "zh" ? `${year}年${Number(month)}月` : `${MONTHS_EN[Number(month) - 1]} ${year}`
}

export function formatRange(range: DateRange, lang: Lang): string {
  const end = range.untilNow ? RESUME_LABELS.present[lang] : formatMonth(range.end, lang)
  return [formatMonth(range.start, lang), end].filter(Boolean).join(" – ")
}

export function displaySectionTitle(section: SectionMeta, lang: Lang): string | null {
  const settings = section.title ?? DEFAULT_SECTION_TITLE
  return settings.visible ? settings[lang].trim().replace(/\s+/g, " ") || sectionTitle(section.type, lang) : null
}

// Keep interior line breaks and paragraph gaps. Only the display copy is trimmed.
const displayText = (value: string) => value.replace(/\r\n?/g, "\n").trim()
const labelValue = (label: string, value: string) => value ? `${label}: ${value}` : ""

function projectText(raw: string, format?: BoldRange[], label?: string) {
  const { text, ranges } = normalizedText(raw, format)
  const trimmed = text.trim()
  const start = text.length - text.trimStart().length
  const prefix = label && trimmed ? `${label}: ` : ""
  const bold = ranges?.flatMap((mark) => {
    const left = Math.max(mark.start - start, 0)
    const right = Math.min(mark.end - start, trimmed.length)
    return left < right ? [{ start: left + prefix.length, end: right + prefix.length }] : []
  })
  return { text: prefix + trimmed, bold: bold?.length ? bold : undefined }
}

function projectList(items: ReturnType<typeof projectText>[]) {
  const visible = items.filter(({ text }) => text)
  return { text: visible.map((item) => item.text), bold: visible.map((item) => item.bold) }
}

// Recognize a plain ASCII dot-atom and DNS domain without interpreting URI data.
function displayEmail(value: string) {
  const text = displayText(value)
  const match = /^mailto:([^@]+)@([^@]+)$/i.exec(text)
  if (!match) return text

  const [, local, domain] = match
  const plainLocal = /^[-a-z0-9_+!$'*]+(?:\.[-a-z0-9_+!$'*]+)*$/i
  const dnsDomain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
  return text.length - "mailto:".length <= 254 && local.length <= 64 &&
    plainLocal.test(local) && dnsDomain.test(domain) ? text.slice("mailto:".length) : text
}

type DisplayEntry = {
  id: string
  name: string
  secondary?: string
  date?: string
  details?: string[]
  paragraphs?: string[]
  bullets?: string[]
  nameBold?: BoldRange[]
  detailsBold?: (BoldRange[] | undefined)[]
  paragraphsBold?: (BoldRange[] | undefined)[]
  bulletsBold?: (BoldRange[] | undefined)[]
}

type DisplaySection = {
  type: SectionType
  column: SectionColumn
  title: string | null
} & ({ text: string; bold?: BoldRange[] } | { entries: DisplayEntry[] })

const hasEntryContent = (entry: DisplayEntry) =>
  Boolean(entry.name || entry.secondary || entry.date || entry.details?.length ||
    entry.paragraphs?.length || entry.bullets?.length)

type DisplayPreferences = Pick<DraftState, "data" | "sections" | "lang" | "showPhoto" | "showBirthDate">

export function projectResume({ data, sections, lang, showPhoto, showBirthDate }: DisplayPreferences) {
  const labels = RESUME_LABELS
  const p = data.personal
  const birthMonth = showBirthDate ? formatMonth(p.birthDate, lang) : ""
  const personal = {
    fullName: displayText(p.fullName),
    jobIntention: displayText(p.jobIntention),
    photo: showPhoto ? p.photo : "",
    contacts: ([
      { type: "gender", text: displayText(p.gender) },
      { type: "birthMonth", text: labelValue(labels.birthMonth[lang], birthMonth) },
      { type: "phone", text: displayText(p.phone) },
      { type: "email", text: displayEmail(p.email) },
      { type: "city", text: displayText(p.city) },
    ] as const).filter(({ text }) => text),
  }

  const entriesFor = (type: Exclude<SectionType, "intro" | "evaluation">): DisplayEntry[] => {
    switch (type) {
      case "education":
        return data.education.map((item) => {
          const details = projectList([
            projectText(item.major),
            projectText(item.gpa, undefined, labels.gpa[lang]),
            projectText(item.courses, item.coursesBold, labels.courses[lang]),
          ])
          return {
            id: item.id, name: displayText(item.school), secondary: displayText(item.degree),
            date: formatRange(item, lang), details: details.text, detailsBold: details.bold,
          }
        })
      case "work":
      case "internship":
      case "campus":
        return data[type].map((item) => {
          const format = new Map(item.bulletsBold?.map(({ index, ranges }) => [index, ranges]))
          const bullets = projectList(item.bullets.map((text, index) => projectText(text, format.get(index))))
          return {
            id: item.id, name: displayText(item.org), secondary: displayText(item.role),
            date: formatRange(item, lang), bullets: bullets.text, bulletsBold: bullets.bold,
          }
        })
      case "project":
        return data.project.map((item) => {
          const body = projectText(item.intro, item.introBold)
          return {
            id: item.id, name: displayText(item.name), secondary: displayText(item.role),
            date: formatRange(item, lang), paragraphs: [body.text].filter(Boolean), paragraphsBold: [body.bold],
            details: [labelValue(labels.projectOutcomes[lang], displayText(item.skills))].filter(Boolean),
          }
        })
      case "awards":
        return data.awards.map((item) => {
          const name = projectText(item.name, item.nameBold)
          return {
            id: item.id, name: name.text, nameBold: name.bold, secondary: displayText(item.issuer),
            date: formatMonth(item.date, lang),
          }
        })
      case "skills":
        return data.skills.map((item) => {
          const detail = projectText(item.desc, item.descBold)
          return { id: item.id, name: displayText(item.name), details: [detail.text].filter(Boolean), detailsBold: [detail.bold] }
        })
    }
  }

  const visibleSections: DisplaySection[] = []
  for (const section of sections) {
    if (!section.visible) continue
    const { type } = section
    const column = effectiveSectionColumn(section)
    const title = displaySectionTitle(section, lang)
    if (type === "intro" || type === "evaluation") {
      const body = projectText(data[type], type === "intro" ? data.introBold : data.evaluationBold)
      if (body.text) visibleSections.push({ type, column, title, ...body })
    } else {
      const entries = entriesFor(type).filter(hasEntryContent)
      if (entries.length) visibleSections.push({ type, column, title, entries })
    }
  }
  return { personal, sections: visibleSections }
}

export type ResumeDisplay = ReturnType<typeof projectResume>
