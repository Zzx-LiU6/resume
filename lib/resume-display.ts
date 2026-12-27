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
}

type DisplaySection = {
  type: SectionType
  column: SectionColumn
  title: string | null
} & ({ text: string } | { entries: DisplayEntry[] })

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
        return data.education.map((item) => ({
          id: item.id,
          name: displayText(item.school),
          secondary: displayText(item.degree),
          date: formatRange(item, lang),
          details: [
            displayText(item.major),
            labelValue(labels.gpa[lang], displayText(item.gpa)),
            labelValue(labels.courses[lang], displayText(item.courses)),
          ].filter(Boolean),
        }))
      case "work":
      case "internship":
      case "campus":
        return data[type].map((item) => ({
          id: item.id,
          name: displayText(item.org),
          secondary: displayText(item.role),
          date: formatRange(item, lang),
          bullets: item.bullets.map(displayText).filter(Boolean),
        }))
      case "project":
        return data.project.map((item) => ({
          id: item.id,
          name: displayText(item.name),
          secondary: displayText(item.role),
          date: formatRange(item, lang),
          paragraphs: [displayText(item.intro)].filter(Boolean),
          details: [labelValue(labels.projectOutcomes[lang], displayText(item.skills))].filter(Boolean),
        }))
      case "awards":
        return data.awards.map((item) => ({
          id: item.id,
          name: displayText(item.name),
          secondary: displayText(item.issuer),
          date: formatMonth(item.date, lang),
        }))
      case "skills":
        return data.skills.map((item) => ({
          id: item.id,
          name: displayText(item.name),
          details: [displayText(item.desc)].filter(Boolean),
        }))
    }
  }

  const visibleSections: DisplaySection[] = []
  for (const section of sections) {
    if (!section.visible) continue
    const { type } = section
    const column = effectiveSectionColumn(section)
    const title = displaySectionTitle(section, lang)
    if (type === "intro" || type === "evaluation") {
      const text = displayText(data[type])
      if (text) visibleSections.push({ type, column, title, text })
    } else {
      const entries = entriesFor(type).filter(hasEntryContent)
      if (entries.length) visibleSections.push({ type, column, title, entries })
    }
  }
  return { personal, sections: visibleSections }
}

export type ResumeDisplay = ReturnType<typeof projectResume>
