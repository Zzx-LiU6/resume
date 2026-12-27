import { z } from "zod"
import { MAX_BOLD_RANGES, validBold, validBulletBold } from "./resume-bold"
import { DEFAULT_SECTIONS, MOCK_DATA } from "./resume-mock"
import { MAX_SECTION_TITLE_LENGTH, MONTH_PATTERN, THEMES } from "./resume-types"

export const DRAFT_KEY = "cvflow.resume.draft.v1"
export const DRAFT_VERSION = 1
export const MAX_BACKUP_BYTES = 16 * 1024 * 1024

const text = z.string().max(256 * 1024)
const id = z.string().min(1).max(128).refine((value) => value.trim().length > 0)
const month = z.string().refine((value) => value === "" || MONTH_PATTERN.test(value))
const offset = z.number().int().min(0).max(256 * 1024)
const bold = z.array(z.strictObject({ start: offset, end: offset })).min(1).max(MAX_BOLD_RANGES).optional()
const bulletsBold = z.array(z.strictObject({ index: z.number().int().min(0).max(499), ranges: bold.unwrap() })).min(1).max(500).optional()
const titleText = z.string().max(MAX_SECTION_TITLE_LENGTH)
const range = { start: month, end: month, untilNow: z.boolean() }
const photo = z.string().max(15 * 1024 * 1024).refine(
  (value) => value === "" || /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(value),
)
const itemList = <T extends z.ZodType<{ id: string }>>(item: T) =>
  z.array(item).max(2000).refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length)

const experience = itemList(z.strictObject({
  id, org: text, role: text, bullets: z.array(text).max(500), bulletsBold, ...range,
}).refine((item) => validBulletBold(item.bullets, item.bulletsBold)))

const draftState = z.strictObject({
  data: z.strictObject({
    personal: z.strictObject({
      fullName: text, gender: text, birthDate: month, phone: text,
      email: text, city: text, jobIntention: text, photo,
    }),
    intro: text,
    evaluation: text,
    introBold: bold,
    evaluationBold: bold,
    education: itemList(z.strictObject({ id, school: text, major: text, degree: text, gpa: text, courses: text, coursesBold: bold, ...range }).refine((item) => validBold(item.courses, item.coursesBold))),
    internship: experience,
    work: experience,
    campus: experience,
    project: itemList(z.strictObject({ id, name: text, role: text, intro: text, introBold: bold, skills: text, ...range }).refine((item) => validBold(item.intro, item.introBold))),
    awards: itemList(z.strictObject({ id, name: text, nameBold: bold, issuer: text, date: month }).refine((item) => validBold(item.name, item.nameBold))),
    skills: itemList(z.strictObject({ id, name: text, desc: text, descBold: bold }).refine((item) => validBold(item.desc, item.descBold))),
  }).refine((data) => validBold(data.intro, data.introBold) && validBold(data.evaluation, data.evaluationBold)),
  sections: z.array(z.strictObject({
    type: z.enum(DEFAULT_SECTIONS.map((section) => section.type)),
    visible: z.boolean(),
    // Older v1 snapshots omit display preferences. Their semantic defaults
    // are resolved by the editor and display projection without rewriting storage.
    column: z.enum(["left", "right"]).optional(),
    title: z.strictObject({ zh: titleText, en: titleText, visible: z.boolean() }).optional(),
  })).length(DEFAULT_SECTIONS.length).refine(
    (sections) => new Set(sections.map((section) => section.type)).size === DEFAULT_SECTIONS.length,
  ),
  themeId: z.enum(THEMES.map((theme) => theme.id)),
  layout: z.enum(["split", "stacked"]),
  lang: z.enum(["zh", "en"]),
  fontScale: z.number().min(0.8).max(1.3).multipleOf(0.05),
  showPhoto: z.boolean(),
  showBirthDate: z.boolean().optional(),
})

const envelope = z.strictObject({ schemaVersion: z.literal(DRAFT_VERSION), state: draftState })
const storedDraft = envelope.extend({ savedAt: z.iso.datetime() })
const backup = envelope.extend({ exportedAt: z.iso.datetime() })

export type DraftState = z.infer<typeof draftState>
export type StoredDraft = z.infer<typeof storedDraft>

export const DEFAULT_DRAFT_STATE: DraftState = {
  data: MOCK_DATA,
  sections: DEFAULT_SECTIONS,
  themeId: "classic",
  layout: "stacked",
  lang: "zh",
  fontScale: 1,
  showPhoto: true,
}

export const EMPTY_RESUME: DraftState["data"] = {
  ...MOCK_DATA,
  education: [],
  internship: [],
  work: [],
  campus: [],
  project: [],
  awards: [],
  skills: [],
}

export class DraftFormatError extends Error {
  constructor(readonly reason: "invalid" | "version" | "size") {
    super(reason)
  }
}

function checkSize(raw: string) {
  if (raw.length > MAX_BACKUP_BYTES || new TextEncoder().encode(raw).length > MAX_BACKUP_BYTES) {
    throw new DraftFormatError("size")
  }
}

function parseEnvelope<T extends z.ZodType>(raw: string, schema: T): z.infer<T> {
  checkSize(raw)
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new DraftFormatError("invalid")
  }
  if (typeof value === "object" && value !== null && "schemaVersion" in value && value.schemaVersion !== DRAFT_VERSION) {
    throw new DraftFormatError("version")
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) throw new DraftFormatError("invalid")
  return parsed.data
}

export function parseStoredDraft(raw: string) {
  return parseEnvelope(raw, storedDraft)
}

export function parseBackup(raw: string) {
  return parseEnvelope(raw, backup)
}

function serializeEnvelope<T extends z.ZodType>(schema: T, state: DraftState, timestamp: object) {
  const parsed = schema.safeParse({ schemaVersion: DRAFT_VERSION, state, ...timestamp })
  if (!parsed.success) throw new DraftFormatError("invalid")
  const raw = JSON.stringify(parsed.data)
  checkSize(raw)
  return raw
}

export function serializeStoredDraft(state: DraftState, savedAt: string) {
  return serializeEnvelope(storedDraft, state, { savedAt })
}

export function serializeBackup(state: DraftState, exportedAt: string) {
  return serializeEnvelope(backup, state, { exportedAt })
}
