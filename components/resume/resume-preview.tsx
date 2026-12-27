"use client"

import type React from "react"
import { CalendarDays, Mail, MapPin, Phone, Target, User } from "lucide-react"
import type { ResumeDisplay } from "@/lib/resume-display"
import type { Lang, ResumeTheme } from "@/lib/resume-types"
import type { LayoutMode } from "./toolbar"

const CONTACT_ICONS = { gender: User, birthMonth: CalendarDays, phone: Phone, email: Mail, city: MapPin }

function ResumeSection({ section }: { section: ResumeDisplay["sections"][number] }) {
  const { type, title } = section
  return (
    <section className="resume-section" data-resume-section={type}>
      {title && (
        <h2
          className="resume-section-title mb-2 font-bold tracking-wide wrap-anywhere"
          style={{ fontSize: "0.8125em", color: "var(--accent)", borderBottom: "2px solid var(--line)", paddingBottom: "3px" }}
        >
          {title}
        </h2>
      )}
      {"text" in section ? (
        <p className="leading-relaxed whitespace-pre-wrap" style={{ fontSize: "0.75em" }}>{section.text}</p>
      ) : (
        <div className={`resume-entry-list ${type === "skills" ? "flex flex-wrap gap-1.5" : type === "awards" ? "flex flex-col gap-1" : "flex flex-col gap-2.5"}`}>
          {section.entries.map((entry) => {
            const text = [
              entry.name, entry.secondary, entry.date,
              ...(entry.paragraphs ?? []), ...(entry.details ?? []), ...(entry.bullets ?? []),
            ].filter(Boolean).join("\n")
            // Prose and long lists should start in the available page space.
            const compact = text.length <= 400 && text.split("\n").length <= 10
            return (
              <div
                key={entry.id}
                className={type === "skills" ? "resume-entry resume-entry-skill max-w-full rounded px-2 py-1" : "resume-entry"}
                data-compact={compact || undefined}
                style={type === "skills" ? { background: "var(--tag-bg)", color: "var(--tag-ink)" } : undefined}
              >
                {(entry.name || entry.secondary || entry.date) && (
                  <div className="resume-entry-head flex items-baseline justify-between gap-3">
                    {(entry.name || entry.secondary) && (
                      <div className="min-w-0">
                        {entry.name && <span className="font-semibold" style={{ fontSize: "0.8125em" }}>{entry.name}</span>}
                        {entry.secondary && (
                          <span style={{ fontSize: "0.75em", color: "var(--subtle)" }}>
                            {entry.name && " · "}{entry.secondary}
                          </span>
                        )}
                      </div>
                    )}
                    {entry.date && (
                      <span className="ml-auto shrink-0 tabular-nums" style={{ fontSize: "0.6875em", color: "var(--subtle)" }}>
                        {entry.date}
                      </span>
                    )}
                  </div>
                )}
                {entry.paragraphs?.map((text, i) => (
                  <p key={i} className="leading-relaxed whitespace-pre-wrap" style={{ fontSize: "0.75em" }}>{text}</p>
                ))}
                {entry.details?.map((text, i) => (
                  <p key={i} className="leading-relaxed whitespace-pre-wrap" style={{ fontSize: "0.6875em", color: type === "skills" && !entry.name ? "var(--tag-ink)" : "var(--subtle)" }}>
                    {text}
                  </p>
                ))}
                {!!entry.bullets?.length && (
                  <ul className="resume-bullets mt-1 flex flex-col gap-0.5">
                    {entry.bullets.map((text, i) => (
                      <li key={i} className="flex gap-1.5 leading-relaxed" style={{ fontSize: "0.75em" }}>
                        <span aria-hidden style={{ color: "var(--accent)" }}>•</span>
                        <span className="min-w-0 whitespace-pre-wrap">{text}</span>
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

export function ResumePreview({ content, theme, lang, layout, fontScale }: {
  content: ResumeDisplay
  theme: ResumeTheme
  lang: Lang
  layout: LayoutMode
  fontScale: number
}) {
  const cssVars = {
    "--theme-paper": theme.vars.paper,
    "--theme-ink": theme.vars.ink,
    "--theme-subtle": theme.vars.subtle,
    "--theme-accent": theme.vars.accent,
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
        <div className="mt-0.5 flex items-center gap-1.5 font-medium" style={{ fontSize: "0.8125em", color: "var(--accent)" }}>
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
          <span key={type} className="flex min-w-0 max-w-full items-baseline gap-1" style={{ fontSize: "0.6875em", color: "var(--subtle)" }}>
            <Icon aria-hidden className="shrink-0 self-start" style={{ width: "0.9em", height: "0.9em" }} />
            <span className="min-w-0">{text}</span>
          </span>
        )
      })}
    </div>
  ) : null

  const sectionList = sections.length ? (
    <div className="resume-sections flex flex-col gap-4">
      {sections.map((section) => <ResumeSection key={section.type} section={section} />)}
    </div>
  ) : null
  const hasPersonal = Boolean(photo || nameBlock || contacts)

  if (layout === "split") {
    return (
      <div id="resume-preview" data-resume-layout={layout} data-resume-theme={theme.id} className="resume-preview resume-paper mx-auto flex shadow-lg" style={cssVars}>
        {hasPersonal && (
          <aside className="resume-sidebar flex w-[62mm] shrink-0 flex-col gap-3 px-[10mm] py-[14mm]" style={{ background: "var(--tag-bg)" }}>
            {photo && <div className="flex justify-center">{photo}</div>}
            {nameBlock}
            {contacts}
          </aside>
        )}
        {sectionList && <div className="resume-content min-w-0 flex-1 px-[12mm] py-[14mm]">{sectionList}</div>}
      </div>
    )
  }

  return (
    <div id="resume-preview" data-resume-layout={layout} data-resume-theme={theme.id} className="resume-preview resume-paper mx-auto px-[16mm] py-[14mm] shadow-lg" style={cssVars}>
      {hasPersonal && (
        <header className="resume-entry flex items-start gap-4 border-b pb-3" style={{ borderColor: "var(--line)" }}>
          {photo}
          <div className="min-w-0 flex-1">
            {nameBlock}
            {contacts}
          </div>
        </header>
      )}
      {sectionList && <div className={hasPersonal ? "mt-4" : undefined}>{sectionList}</div>}
    </div>
  )
}
