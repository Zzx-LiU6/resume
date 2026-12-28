"use client"

import type React from "react"
import { CalendarDays, Mail, MapPin, Phone, Target, User } from "lucide-react"
import type { ResumeDisplay } from "@/lib/resume-display"
import type { Lang, ResumeTheme } from "@/lib/resume-types"
import { BoldText } from "./bold-text"
import type { LayoutMode } from "./toolbar"

const CONTACT_ICONS = { gender: User, birthMonth: CalendarDays, phone: Phone, email: Mail, city: MapPin }

function ResumeSection({ section, narrow }: { section: ResumeDisplay["sections"][number]; narrow: boolean }) {
  const { type, title } = section
  return (
    <section className={type === "skills" ? "resume-section resume-skills" : "resume-section"} data-resume-section={type}>
      {title && (
        <h2 className="resume-section-title font-bold tracking-wide">
          {title}
        </h2>
      )}
      {"text" in section ? (
        <p className="resume-body whitespace-pre-wrap"><BoldText text={section.text} ranges={section.bold} /></p>
      ) : (
        <div className={type === "skills" ? "resume-entry-list resume-skills-list" : "resume-entry-list flex flex-col"}>
          {section.entries.map((entry) => {
            const text = [
              entry.name, entry.secondary, entry.date,
              ...(entry.paragraphs ?? []), ...(entry.details ?? []), ...(entry.bullets ?? []),
            ].filter(Boolean).join("\n")
            // The narrow sidebar wraps more lines, so only short items should move as a unit.
            const compact = text.length <= (narrow ? 140 : 400) && text.split("\n").length <= (narrow ? 6 : 10)
            return (
              <div
                key={entry.id}
                className={type === "skills" ? "resume-entry resume-entry-skill rounded px-2 py-1" : "resume-entry"}
                data-compact={compact || undefined}
                data-resume-entry-id={entry.id}
              >
                {(entry.name || entry.secondary || entry.date) && (
                  <div className="resume-entry-head flex items-baseline justify-between gap-3">
                    {(entry.name || entry.secondary) && (
                      <div className="min-w-0">
                        {entry.name && <span className={type === "awards" ? "resume-entry-name resume-award-name" : "resume-entry-name font-semibold"}><BoldText text={entry.name} ranges={entry.nameBold} /></span>}
                        {entry.secondary && (
                          <span className="resume-entry-secondary">
                            {entry.name && (type === "awards" ? " ·\u00a0" : " · ")}{entry.secondary}
                          </span>
                        )}
                      </div>
                    )}
                    {entry.date && (
                      <span className="resume-entry-date ml-auto shrink-0 tabular-nums">
                        {entry.date}
                      </span>
                    )}
                  </div>
                )}
                {entry.paragraphs?.map((text, i) => (
                  <p key={i} className="resume-body whitespace-pre-wrap"><BoldText text={text} ranges={entry.paragraphsBold?.[i]} /></p>
                ))}
                {entry.details?.map((text, i) => (
                  <p key={i} className="resume-detail whitespace-pre-wrap">
                    <BoldText text={text} ranges={entry.detailsBold?.[i]} />
                  </p>
                ))}
                {!!entry.bullets?.length && (
                  <ul className="resume-bullets mt-1 flex flex-col">
                    {entry.bullets.map((text, i) => (
                      <li key={i} className="resume-body flex gap-1.5">
                        <span aria-hidden style={{ color: "var(--accent)" }}>•</span>
                        <span className="min-w-0 whitespace-pre-wrap"><BoldText text={text} ranges={entry.bulletsBold?.[i]} /></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function SectionList({ sections, narrow = false }: { sections: ResumeDisplay["sections"]; narrow?: boolean }) {
  if (!sections.length) return null
  return (
    <div className="resume-sections flex flex-col">
      {sections.map((section) => <ResumeSection key={section.type} section={section} narrow={narrow} />)}
    </div>
  )
}

export function ResumePreview({ content, theme, lang, layout, fontScale, id = "resume-preview" }: {
  content: ResumeDisplay
  theme: ResumeTheme
  lang: Lang
  layout: LayoutMode
  fontScale: number
  id?: string
}) {
  const cssVars = {
    "--theme-paper": theme.vars.paper,
    "--theme-ink": theme.vars.ink,
    "--theme-subtle": theme.vars.subtle,
    "--theme-accent": theme.vars.accent,
    "--theme-accent-text": theme.vars.accentText,
    "--theme-line": theme.vars.line,
    "--theme-tag-bg": theme.vars.tagBg,
    "--theme-tag-ink": theme.vars.tagInk,
    fontSize: `${16 * fontScale}px`,
  } as React.CSSProperties

  const { personal, sections } = content
  const photo = personal.photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={personal.photo}
      alt={lang === "zh" ? "证件照" : "ID photo"}
      className="shrink-0 rounded object-cover"
      style={{ width: "5.5em", height: "7em", border: "1px solid var(--line)" }}
    />
  ) : null

  const nameBlock = (personal.fullName || personal.jobIntention) ? (
    <div className="min-w-0">
      {personal.fullName && (
        <h1 className="font-bold leading-tight" style={{ fontSize: "1.625em" }}>{personal.fullName}</h1>
      )}
      {personal.jobIntention && (
        <div className="resume-intention mt-0.5 flex items-center gap-1.5 font-medium">
          <Target aria-hidden className="shrink-0" style={{ width: "1em", height: "1em" }} />
          <span className="min-w-0">{personal.jobIntention}</span>
        </div>
      )}
    </div>
  ) : null

  const contacts = personal.contacts.length ? (
    <div className={layout === "split" ? "flex flex-col gap-1.5" : "mt-2 flex flex-wrap gap-x-4 gap-y-1"}>
      {personal.contacts.map(({ type, text }) => {
        const Icon = CONTACT_ICONS[type]
        return (
          <span key={type} data-pdf-field={type} className="resume-contact flex min-w-0 max-w-full items-baseline gap-1">
            <Icon aria-hidden className="shrink-0 self-start" style={{ width: "0.9em", height: "0.9em" }} />
            <span className="min-w-0">{text}</span>
          </span>
        )
      })}
    </div>
  ) : null

  const hasPersonal = Boolean(photo || nameBlock || contacts)

  if (layout === "split") {
    const left = sections.filter(({ column }) => column === "left")
    const right = sections.filter(({ column }) => column === "right")
    return (
      <div id={id} data-resume-layout={layout} data-resume-theme={theme.id} className="resume-preview resume-paper mx-auto flex shadow-lg" style={cssVars}>
        {(hasPersonal || left.length > 0) && (
          <aside className="resume-sidebar flex w-[62mm] shrink-0 flex-col gap-[15px] px-[10mm] py-[14mm]" style={{ background: "var(--tag-bg)" }}>
            {hasPersonal && (
              <div className="resume-personal flex flex-col gap-3">
                {photo && <div className="flex justify-center">{photo}</div>}
                {nameBlock}
                {contacts}
              </div>
            )}
            <SectionList sections={left} narrow />
          </aside>
        )}
        {right.length > 0 && (
          <div className="resume-content min-w-0 flex-1 px-[12mm] py-[14mm]">
            <SectionList sections={right} />
          </div>
        )}
      </div>
    )
  }

  return (
    <div id={id} data-resume-layout={layout} data-resume-theme={theme.id} className="resume-preview resume-paper mx-auto px-[16mm] py-[14mm] shadow-lg" style={cssVars}>
      {hasPersonal && (
        <header className="resume-entry flex items-start gap-4 border-b pb-3" style={{ borderColor: "var(--line)" }}>
          {photo}
          <div className="min-w-0 flex-1">
            {nameBlock}
            {contacts}
          </div>
        </header>
      )}
      {sections.length > 0 && (
        <div className={hasPersonal ? "mt-4" : undefined}><SectionList sections={sections} /></div>
      )}
    </div>
  )
}
