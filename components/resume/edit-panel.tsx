"use client"

import type React from "react"
import { useRef, useState } from "react"
import { ChevronDown, ImageIcon, Plus, Trash2, Upload, X } from "lucide-react"
import {
  type AwardItem,
  type EducationItem,
  type ExperienceItem,
  type Lang,
  type ProjectItem,
  type ResumeData,
  type SectionColumn,
  type SectionMeta,
  type SectionType,
  type SectionTitleSettings,
  DEFAULT_SECTION_TITLE,
  MAX_SECTION_TITLE_LENGTH,
  RESUME_LABELS,
  type SkillItem,
  uid,
  sectionTitle,
} from "@/lib/resume-types"
import type { AiSection } from "@/lib/ai-edits"
import { Field, MonthRange, TextInput } from "./fields"
import { BoldEditor } from "./bold-editor"
import type { BulletBold } from "@/lib/resume-bold"
import { SectionManager } from "./section-manager"
import { cn } from "@/lib/utils"

type SetData = React.Dispatch<React.SetStateAction<ResumeData>>

function Accordion({
  title,
  hidden,
  children,
  lang,
  titleSettings,
  action,
}: {
  title: string
  hidden?: boolean
  children: React.ReactNode
  lang: Lang
  titleSettings: React.ReactNode
  action?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {title}
          {hidden && (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
              {lang === "zh" ? "已隐藏" : "Hidden"}
            </span>
          )}
        </span>
        <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      <div
        inert={!open}
        className={cn(
          "grid transition-all duration-300 ease-in-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <div className="border-t border-border p-4">{open && !hidden && action}{titleSettings}{children}</div>
        </div>
      </div>
    </div>
  )
}

function EntryCard({
  title,
  onDelete,
  lang,
  children,
}: {
  title: string
  onDelete: () => void
  lang: Lang
  children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</span>
        <button
          type="button"
          onClick={onDelete}
          className="flex items-center gap-1 rounded p-1 text-xs text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          aria-label={lang === "zh" ? "删除该条目" : "Delete this entry"}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </div>
  )
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border py-2 text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground"
    >
      <Plus className="h-4 w-4" />
      {label}
    </button>
  )
}

/** Editable list of bullet points */
function Bullets({
  bullets,
  bulletsBold,
  onChange,
  lang,
}: {
  bullets: string[]
  bulletsBold?: BulletBold[]
  onChange: (patch: Pick<ExperienceItem, "bullets" | "bulletsBold">) => void
  lang: Lang
}) {
  const [revision, setRevision] = useState(0)
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">
        {lang === "zh" ? "工作内容" : "Job Description (bullets)"}
      </span>
      {bullets.map((b, i) => (
        <div key={`${revision}-${i}`} className="flex items-start gap-2">
          <span className="mt-9 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground" />
          <BoldEditor
            value={b}
            ranges={bulletsBold?.find(({ index }) => index === i)?.ranges}
            label={lang === "zh" ? `描述 ${i + 1}` : `Bullet ${i + 1}`}
            lang={lang}
            compact
            onEdit={(value, ranges) => {
              const next = bullets.map((text, index) => index === i ? value : text)
              const formats = (bulletsBold ?? []).filter(({ index }) => index !== i)
              if (ranges) formats.push({ index: i, ranges })
              formats.sort((a, b) => a.index - b.index)
              onChange({ bullets: next, bulletsBold: formats.length ? formats : undefined })
            }}
          />
          <button
            type="button"
            onClick={() => {
              const remaining = bulletsBold?.filter(({ index }) => index !== i).map((mark) =>
                mark.index > i ? { ...mark, index: mark.index - 1 } : mark)
              setRevision((current) => current + 1)
              onChange({ bullets: bullets.filter((_, idx) => idx !== i), bulletsBold: remaining?.length ? remaining : undefined })
            }}
            className="mt-7 rounded p-1 text-muted-foreground hover:text-destructive"
            aria-label={lang === "zh" ? "删除该条描述" : "Delete this bullet"}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange({ bullets: [...bullets, ""], bulletsBold })}
        className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
      >
        <Plus className="h-3.5 w-3.5" /> {lang === "zh" ? "添加描述" : "Add bullet"}
      </button>
    </div>
  )
}

export function EditPanel({
  data,
  setData,
  sections,
  canPlaceSections,
  onChangeColumn,
  lang,
  showPhoto,
  onTogglePhoto,
  showBirthDate,
  onToggleBirthDate,
  onChangeTitle,
  onReorder,
  onToggle,
  onRewriteSection,
  rewriteBusy,
}: {
  data: ResumeData
  setData: SetData
  sections: SectionMeta[]
  canPlaceSections: boolean
  onChangeColumn: (type: SectionType, column: SectionColumn) => void
  lang: Lang
  showPhoto: boolean
  onTogglePhoto: (v: boolean) => void
  showBirthDate: boolean
  onToggleBirthDate: (value: boolean) => void
  onChangeTitle: (type: SectionType, patch: Partial<SectionTitleSettings>) => void
  onReorder: (from: number, to: number) => void
  onToggle: (type: SectionType) => void
  onRewriteSection: (section: AiSection) => void
  rewriteBusy: boolean
}) {
  const zh = lang === "zh"
  const sectionProps = (type: SectionType) => {
    const section = sections.find((item) => item.type === type)
    const title = sectionTitle(type, lang)
    const settings = section?.title ?? DEFAULT_SECTION_TITLE
    return {
      lang,
      title,
      hidden: !section?.visible,
      titleSettings: (
        <details className="mb-3 rounded-md border border-border px-2.5 py-2 text-sm">
          <summary className="cursor-pointer rounded text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring"
            aria-label={zh ? `${title}标题设置` : `Title settings for ${title}`}>
            {zh ? "标题设置" : "Title settings"}
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            <Field label={zh ? "中文自定义标题" : "Custom English title"}>
              <TextInput value={settings[lang]} maxLength={MAX_SECTION_TITLE_LENGTH}
                placeholder={title} aria-describedby={`default-title-${type}`}
                onChange={(event) => onChangeTitle(type, { [lang]: event.target.value })} />
            </Field>
            <p id={`default-title-${type}`} className="text-xs text-muted-foreground">
              {zh ? `系统默认标题：${title}（最多 ${MAX_SECTION_TITLE_LENGTH} 字符）`
                : `Default title: ${title} (${MAX_SECTION_TITLE_LENGTH} characters max)`}
            </p>
            <button type="button" disabled={!settings[lang]}
              onClick={() => onChangeTitle(type, { [lang]: "" })}
              className="w-fit rounded border border-border px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">
              {zh ? "恢复默认标题" : "Restore default title"}
            </button>
            <label className="flex w-fit cursor-pointer items-center gap-2 text-xs">
              <input type="checkbox" role="switch" checked={settings.visible}
                onChange={(event) => onChangeTitle(type, { visible: event.target.checked })} />
              {zh ? "显示模块标题" : "Show section title"}
            </label>
          </div>
        </details>
      ),
    }
  }
  const rewriteAction = (section: AiSection) => (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <button type="button" disabled={rewriteBusy} aria-describedby="ai-data-summary" onClick={() => onRewriteSection(section)}
        aria-label={lang === "zh" ? `AI 润色：${sectionTitle(section, lang)}` : `Polish ${sectionTitle(section, lang)} with AI`}
        className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60">
        {lang === "zh" ? "AI 润色此模块" : "Polish this section with AI"}
      </button>
      <a href="#ai-privacy-note" className="text-xs text-muted-foreground underline underline-offset-2" onClick={() => {
        const privacy = document.getElementById("ai-privacy-note")
        if (privacy instanceof HTMLDetailsElement) privacy.open = true
      }}>
        {lang === "zh" ? "AI 隐私说明" : "AI privacy notice"}
      </a>
    </div>
  )
  const fileRef = useRef<HTMLInputElement>(null)

  const onPhotoFile = (file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setData((d) => ({ ...d, personal: { ...d.personal, photo: String(reader.result) } }))
    reader.readAsDataURL(file)
  }

  // ---- generic array helpers ----
  const addTo = <K extends keyof ResumeData>(key: K, item: ResumeData[K] extends Array<infer U> ? U : never) =>
    setData((d) => ({ ...d, [key]: [...(d[key] as unknown[]), item] }) as ResumeData)

  const removeFrom = (key: keyof ResumeData, id: string) =>
    setData((d) => ({ ...d, [key]: (d[key] as { id: string }[]).filter((x) => x.id !== id) }) as ResumeData)

  const patchIn = (key: keyof ResumeData, id: string, patch: Record<string, unknown>) =>
    setData(
      (d) =>
        ({
          ...d,
          [key]: (d[key] as { id: string }[]).map((x) => (x.id === id ? { ...x, ...patch } : x)),
        }) as ResumeData,
    )
  const emptyRange = { start: "", end: "", untilNow: false }

  return (
    <div className="flex flex-col gap-4">
      {/* Fixed personal info */}
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="mb-1 text-sm font-semibold text-foreground">
          {lang === "zh" ? "个人信息" : "Personal Info"}
        </h2>
        <p className="mb-4 text-xs text-muted-foreground">
          {lang === "zh" ? "固定于简历顶部，不可拖动或隐藏" : "Fixed at resume top, cannot drag or hide"}
        </p>
        <div className="editor-field-grid grid grid-cols-1 gap-3">
          <Field label={lang === "zh" ? "姓名" : "Full Name"}>
            <TextInput
              value={data.personal.fullName}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, fullName: e.target.value } }))}
            />
          </Field>
          <Field label={lang === "zh" ? "性别" : "Gender"}>
            <TextInput
              value={data.personal.gender}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, gender: e.target.value } }))}
            />
          </Field>
          <Field label={RESUME_LABELS.birthMonth[lang]}>
            <input
              type="month"
              value={data.personal.birthDate}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, birthDate: e.target.value } }))}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
          </Field>
          <Field label={lang === "zh" ? "电话" : "Phone"}>
            <TextInput
              value={data.personal.phone}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, phone: e.target.value } }))}
            />
          </Field>
          <Field label={lang === "zh" ? "邮箱" : "Email"}>
            <TextInput
              value={data.personal.email}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, email: e.target.value } }))}
            />
          </Field>
          <Field label={lang === "zh" ? "现居城市" : "City"}>
            <TextInput
              value={data.personal.city}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, city: e.target.value } }))}
            />
          </Field>
          <Field label={lang === "zh" ? "求职意向" : "Job Intention"} className="col-span-full">
            <TextInput
              value={data.personal.jobIntention}
              onChange={(e) => setData((d) => ({ ...d, personal: { ...d.personal, jobIntention: e.target.value } }))}
            />
          </Field>
        </div>

        <label className="mt-3 flex w-fit cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" role="switch" checked={showBirthDate}
            onChange={(event) => onToggleBirthDate(event.target.checked)} />
          {zh ? "显示出生年月" : "Show birth month"}
        </label>

        {/* ID photo toggle + upload */}
        <div className="mt-4 border-t border-border pt-4">
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium text-foreground">
              <ImageIcon className="h-4 w-4 text-muted-foreground" />
              {lang === "zh" ? "显示证件照" : "Show ID photo"}
            </span>
            <span className="relative inline-flex">
              <input
                type="checkbox"
                checked={showPhoto}
                onChange={(e) => onTogglePhoto(e.target.checked)}
                className="peer sr-only"
              />
              <span className="h-5 w-9 rounded-full bg-muted transition-colors peer-checked:bg-primary" />
              <span className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-background shadow transition-transform peer-checked:translate-x-4" />
            </span>
          </label>

          {showPhoto && (
            <div className="mt-3 flex items-center gap-3">
              {data.personal.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.personal.photo || "/placeholder.svg"}
                  alt={zh ? "证件照预览" : "ID photo preview"}
                  className="h-16 w-[52px] shrink-0 rounded border border-border object-cover"
                />
              ) : (
                <div className="flex h-16 w-[52px] shrink-0 items-center justify-center rounded border border-dashed border-border text-muted-foreground">
                  <ImageIcon className="h-5 w-5" />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {zh ? "上传照片" : "Upload photo"}
                </button>
                {data.personal.photo && (
                  <button
                    type="button"
                    onClick={() => setData((d) => ({ ...d, personal: { ...d.personal, photo: "" } }))}
                    className="flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {zh ? "移除" : "Remove"}
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => onPhotoFile(e.target.files?.[0])}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Section manager */}
      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="mb-1 text-sm font-semibold text-foreground">
          {lang === "zh" ? "模块管理" : "Sections"}
        </h2>
        <p className="mb-4 text-xs text-muted-foreground">
          {lang === "zh" ? "拖动排序，点击眼睛图标显示 / 隐藏" : "Drag to reorder, click eye icon to show/hide"}
        </p>
        <SectionManager
          sections={sections}
          lang={lang}
          canPlaceSections={canPlaceSections}
          onChangeColumn={onChangeColumn}
          onReorder={onReorder}
          onToggle={onToggle}
        />
      </div>

      {/* Self Introduction */}
      <Accordion {...sectionProps("intro")} action={rewriteAction("intro")}>
        <BoldEditor
          value={data.intro}
          ranges={data.introBold}
          label={lang === "zh" ? "自我介绍正文" : "Introduction text"}
          lang={lang}
          rows={5}
          placeholder={lang === "zh" ? "写下你的自我介绍..." : "Write your self introduction..."}
          onEdit={(value, bold) => setData((d) => ({ ...d, intro: value, introBold: bold }))}
        />
      </Accordion>

      {/* Education */}
      <Accordion {...sectionProps("education")}>
        <div className="flex flex-col gap-3">
          {data.education.map((edu) => (
            <EntryCard lang={lang} key={edu.id} title={edu.school || (lang === "zh" ? "新增院校" : "New School")} onDelete={() => removeFrom("education", edu.id)}>
              <div className="editor-field-grid grid grid-cols-1 gap-3">
                <Field label={lang === "zh" ? "学校" : "School"}>
                  <TextInput value={edu.school} onChange={(e) => patchIn("education", edu.id, { school: e.target.value })} />
                </Field>
                <Field label={lang === "zh" ? "专业" : "Major"}>
                  <TextInput value={edu.major} onChange={(e) => patchIn("education", edu.id, { major: e.target.value })} />
                </Field>
                <Field label={lang === "zh" ? "学位" : "Degree"}>
                  <TextInput value={edu.degree} onChange={(e) => patchIn("education", edu.id, { degree: e.target.value })} />
                </Field>
                <Field label={RESUME_LABELS.gpa[lang]}>
                  <TextInput value={edu.gpa} onChange={(e) => patchIn("education", edu.id, { gpa: e.target.value })} />
                </Field>
              </div>
              <MonthRange lang={lang} value={edu} onChange={(v) => patchIn("education", edu.id, v)} />
              <BoldEditor value={edu.courses} ranges={edu.coursesBold} label={RESUME_LABELS.courses[lang]}
                lang={lang} rows={2}
                onEdit={(value, bold) => patchIn("education", edu.id, { courses: value, coursesBold: bold })} />
            </EntryCard>
          ))}
          <AddButton
            label={lang === "zh" ? "添加教育经历" : "Add Education"}
            onClick={() =>
              addTo("education", {
                id: uid(),
                school: "",
                major: "",
                degree: "",
                gpa: "",
                courses: "",
                ...emptyRange,
              } as EducationItem)
            }
          />
        </div>
      </Accordion>

      {/* Work */}
      <ExperienceSection
        {...sectionProps("work")}
        action={rewriteAction("work")}
        items={data.work}
        onAdd={() => addTo("work", { id: uid(), org: "", role: "", bullets: [""], ...emptyRange } as ExperienceItem)}
        onDelete={(id) => removeFrom("work", id)}
        onPatch={(id, p) => patchIn("work", id, p)}
      />

      {/* Internship */}
      <ExperienceSection
        {...sectionProps("internship")}
        action={rewriteAction("internship")}
        items={data.internship}
        onAdd={() => addTo("internship", { id: uid(), org: "", role: "", bullets: [""], ...emptyRange } as ExperienceItem)}
        onDelete={(id) => removeFrom("internship", id)}
        onPatch={(id, p) => patchIn("internship", id, p)}
      />

      {/* Project */}
      <Accordion {...sectionProps("project")} action={rewriteAction("project")}>
        <div className="flex flex-col gap-3">
          {data.project.map((p) => (
            <EntryCard lang={lang} key={p.id} title={p.name || (lang === "zh" ? "新增项目" : "New Project")} onDelete={() => removeFrom("project", p.id)}>
              <div className="editor-field-grid grid grid-cols-1 gap-3">
                <Field label={lang === "zh" ? "项目名称" : "Project Name"}>
                  <TextInput value={p.name} onChange={(e) => patchIn("project", p.id, { name: e.target.value })} />
                </Field>
                <Field label={lang === "zh" ? "个人角色" : "Personal Role"}>
                  <TextInput value={p.role} onChange={(e) => patchIn("project", p.id, { role: e.target.value })} />
                </Field>
              </div>
              <MonthRange lang={lang} value={p} onChange={(v) => patchIn("project", p.id, v)} />
              <BoldEditor value={p.intro} ranges={p.introBold} label={lang === "zh" ? "项目简介" : "Project Intro"}
                lang={lang} rows={2}
                onEdit={(value, bold) => patchIn("project", p.id, { intro: value, introBold: bold })} />
              <Field label={RESUME_LABELS.projectOutcomes[lang]}>
                <TextInput value={p.skills} onChange={(e) => patchIn("project", p.id, { skills: e.target.value })} />
              </Field>
            </EntryCard>
          ))}
          <AddButton
            label={lang === "zh" ? "添加项目经历" : "Add Project"}
            onClick={() =>
              addTo("project", { id: uid(), name: "", role: "", intro: "", skills: "", ...emptyRange } as ProjectItem)
            }
          />
        </div>
      </Accordion>

      {/* Campus */}
      <ExperienceSection
        {...sectionProps("campus")}
        items={data.campus}
        orgLabel={lang === "zh" ? "部门/社团名称" : "Club / Activity Name"}
        onAdd={() => addTo("campus", { id: uid(), org: "", role: "", bullets: [""], ...emptyRange } as ExperienceItem)}
        onDelete={(id) => removeFrom("campus", id)}
        onPatch={(id, p) => patchIn("campus", id, p)}
      />

      {/* Skills */}
      <Accordion {...sectionProps("skills")} action={rewriteAction("skills")}>
  <div className="flex flex-col gap-3">
    {data.skills.map((sk) => (
      <EntryCard lang={lang} key={sk.id}
        title={sk.name || (lang === "zh" ? "技能/证书" : "Skill / Cert")}
        onDelete={() => removeFrom("skills", sk.id)}
      >
        <Field label={lang === "zh" ? "名称" : "Name"}>
          <TextInput
            value={sk.name}
            onChange={(e) => patchIn("skills", sk.id, { name: e.target.value })}
          />
        </Field>
        {/* 自定义描述输入框，用来写证书说明、技能详情 */}
        <BoldEditor
          rows={2}
          value={sk.desc}
          ranges={sk.descBold}
          label={lang === "zh" ? "自定义描述" : "Description"}
          lang={lang}
          placeholder={lang === "zh" ? "填写证书等级、掌握内容、技能详情等" : "Fill in certificate info or skill details"}
          onEdit={(value, bold) => patchIn("skills", sk.id, { desc: value, descBold: bold })}
        />
      </EntryCard>
    ))}
    <AddButton
      label={lang === "zh" ? "添加技能/证书" : "Add Skill / Certificate"}
      onClick={() => addTo("skills", { id: uid(), name: "", desc: "" } as SkillItem)}
    />
  </div>
</Accordion>

      {/* Awards */}
      <Accordion {...sectionProps("awards")}>
        <div className="flex flex-col gap-3">
          {data.awards.map((a) => (
            <EntryCard lang={lang} key={a.id} title={a.name || (lang === "zh" ? "新增奖项" : "New Award")}
              onDelete={() => removeFrom("awards", a.id)}>
              <div className="editor-field-grid grid grid-cols-1 gap-3">
                <BoldEditor value={a.name} ranges={a.nameBold} label={lang === "zh" ? "奖项名称" : "Award Name"}
                  lang={lang} rows={1} compact
                  onEdit={(value, bold) => patchIn("awards", a.id, { name: value, nameBold: bold })} />
                <Field label={lang === "zh" ? "颁发机构" : "Issuer"}>
                  <TextInput value={a.issuer} onChange={(e) => patchIn("awards", a.id, { issuer: e.target.value })} />
                </Field>
                <Field label={lang === "zh" ? "获奖时间" : "Award Date"}>
                  <input
                    type="month"
                    value={a.date}
                    onChange={(e) => patchIn("awards", a.id, { date: e.target.value })}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                  />
                </Field>
              </div>
            </EntryCard>
          ))}
          <AddButton
            label={lang === "zh" ? "添加荣誉奖项" : "Add Award"}
            onClick={() => addTo("awards", { id: uid(), name: "", issuer: "", date: "" } as AwardItem)}
          />
        </div>
      </Accordion>

      {/* Self Evaluation */}
      <Accordion {...sectionProps("evaluation")} action={rewriteAction("evaluation")}>
        <BoldEditor
          value={data.evaluation}
          ranges={data.evaluationBold}
          label={lang === "zh" ? "自我评价正文" : "Self evaluation text"}
          lang={lang}
          rows={5}
          placeholder={lang === "zh" ? "写下你的自我评价..." : "Write your self evaluation..."}
          onEdit={(value, bold) => setData((d) => ({ ...d, evaluation: value, evaluationBold: bold }))}
        />
      </Accordion>
    </div>
  )
}

function ExperienceSection({
  title,
  hidden,
  titleSettings,
  items,
  orgLabel,
  action,
  onAdd,
  onDelete,
  onPatch,
  lang,
}: {
  title: string
  hidden?: boolean
  titleSettings: React.ReactNode
  items: ExperienceItem[]
  orgLabel?: string
  action?: React.ReactNode
  onAdd: () => void
  onDelete: (id: string) => void
  onPatch: (id: string, patch: Record<string, unknown>) => void
  lang: Lang
}) {
  const label = orgLabel ?? (lang === "zh" ? "公司" : "Company")
  return (
    <Accordion title={title} hidden={hidden} lang={lang} titleSettings={titleSettings} action={action}>
      <div className="flex flex-col gap-3">
        {items.map((it) => (
          <EntryCard lang={lang} key={it.id} title={it.org || (lang === "zh" ? "新增经历" : "New Entry")}
            onDelete={() => onDelete(it.id)}>
            <div className="editor-field-grid grid grid-cols-1 gap-3">
              <Field label={label}>
                <TextInput value={it.org} onChange={(e) => onPatch(it.id, { org: e.target.value })} />
              </Field>
              <Field label={lang === "zh" ? "职位" : "Position / Role"}>
                <TextInput value={it.role} onChange={(e) => onPatch(it.id, { role: e.target.value })} />
              </Field>
            </div>
            <MonthRange lang={lang} value={it} onChange={(v) => onPatch(it.id, v)} />
            <Bullets bullets={it.bullets} bulletsBold={it.bulletsBold} onChange={(patch) => onPatch(it.id, patch)} lang={lang} />
          </EntryCard>
        ))}
        <AddButton label={lang === "zh" ? "添加条目" : "Add Entry"} onClick={onAdd} />
      </div>
    </Accordion>
  )
}
