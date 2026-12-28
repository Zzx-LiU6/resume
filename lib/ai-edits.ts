import { hasEditableText, sameValue, targetKey, type AiTarget } from "./ai-contract.ts"
import type { BoldRange, BulletBold } from "./resume-bold"
import type { ResumeData, SectionMeta } from "./resume-types"

type AiFormat = { text?: BoldRange[]; bullets?: BulletBold[] }
export type AiEdit = { before: AiTarget; after: AiTarget; beforeFormat?: AiFormat; afterFormat?: AiFormat }

export type AiSection = AiTarget["section"]

export function collectTargetScope(data: ResumeData, sections: SectionMeta[], section?: AiSection) {
  const candidates: AiTarget[] = [
    { section: "intro", field: "text", value: data.intro },
    { section: "evaluation", field: "text", value: data.evaluation },
    ...data.work.map(({ id, bullets }): AiTarget => ({ section: "work", field: "bullets", id, value: [...bullets] })),
    ...data.internship.map(({ id, bullets }): AiTarget => ({ section: "internship", field: "bullets", id, value: [...bullets] })),
    ...data.project.map(({ id, intro }): AiTarget => ({ section: "project", field: "intro", id, value: intro })),
    ...data.skills.map(({ id, desc }): AiTarget => ({ section: "skills", field: "desc", id, value: desc })),
  ]
  const visible = new Set(sections.filter((item) => item.visible).map((item) => item.type))
  const targets: AiTarget[] = []
  let hidden = 0
  let empty = 0
  for (const target of candidates) {
    if (section && target.section !== section) continue
    if (!visible.has(target.section)) hidden++
    else if (!hasEditableText(target)) empty++
    else targets.push(target)
  }
  return { targets, hidden, empty }
}

export function collectTargets(data: ResumeData, sections: SectionMeta[], section?: AiSection): AiTarget[] {
  return collectTargetScope(data, sections, section).targets
}

export function prepareEdits(before: AiTarget[], changes: AiTarget[], snapshot?: ResumeData): AiEdit[] {
  const original = new Map(before.map((target) => [targetKey(target), target]))
  return changes.flatMap((after) => {
    const value = original.get(targetKey(after))
    if (!value || sameValue(value.value, after.value)) return []
    const beforeFormat = snapshot && targetFormat(snapshot, value)
    const retained = beforeFormat?.bullets?.filter(({ index }) => value.value[index] === after.value[index])
    return [{ before: value, after, beforeFormat, afterFormat: retained?.length ? { bullets: retained } : undefined }]
  })
}

export function targetValue(data: ResumeData, target: AiTarget) {
  if (!("id" in target)) return data[target.section]
  switch (target.section) {
    case "work":
    case "internship": return data[target.section].find((item) => item.id === target.id)?.bullets
    case "project": return data.project.find((item) => item.id === target.id)?.intro
    case "skills": return data.skills.find((item) => item.id === target.id)?.desc
  }
}

export function hasConflict(data: ResumeData, expected: AiTarget) {
  const current = targetValue(data, expected)
  return current === undefined || !sameValue(current, expected.value)
}

function targetFormat(data: ResumeData, target: AiTarget): AiFormat | undefined {
  if (target.section === "work" || target.section === "internship") {
    const bullets = data[target.section].find((item) => item.id === target.id)?.bulletsBold
    return bullets?.length ? { bullets } : undefined
  }
  let text: BoldRange[] | undefined
  switch (target.section) {
    case "intro": text = data.introBold; break
    case "evaluation": text = data.evaluationBold; break
    case "project": text = data.project.find((item) => item.id === target.id)?.introBold; break
    case "skills": text = data.skills.find((item) => item.id === target.id)?.descBold; break
  }
  return text?.length ? { text } : undefined
}

function sameFormat(a?: AiFormat, b?: AiFormat) {
  return JSON.stringify(a) === JSON.stringify(b)
}

export function clearsBold(edit: AiEdit) {
  return !sameFormat(edit.beforeFormat, edit.afterFormat)
}

export function hasEditConflict(data: ResumeData, edit: AiEdit, undo = false) {
  const target = undo ? edit.after : edit.before
  return hasConflict(data, target) || !sameFormat(targetFormat(data, target), undo ? edit.afterFormat : edit.beforeFormat)
}

function writeTarget(data: ResumeData, target: AiTarget, format?: AiFormat): ResumeData {
  switch (target.section) {
    case "intro": return { ...data, intro: target.value, ...(data.introBold || format?.text ? { introBold: format?.text } : {}) }
    case "evaluation": return {
      ...data, evaluation: target.value, ...(data.evaluationBold || format?.text ? { evaluationBold: format?.text } : {}),
    }
    case "work":
    case "internship": return {
      ...data,
      [target.section]: data[target.section].map((item) => item.id === target.id
        ? { ...item, bullets: target.value, ...(item.bulletsBold || format?.bullets ? { bulletsBold: format?.bullets } : {}) } : item),
    }
    case "project": return {
      ...data, project: data.project.map((item) => item.id === target.id
        ? { ...item, intro: target.value, ...(item.introBold || format?.text ? { introBold: format?.text } : {}) } : item),
    }
    case "skills": return {
      ...data, skills: data.skills.map((item) => item.id === target.id
        ? { ...item, desc: target.value, ...(item.descBold || format?.text ? { descBold: format?.text } : {}) } : item),
    }
  }
}

export function applyEdits(data: ResumeData, edits: AiEdit[], undo = false, excluded: readonly AiSection[] = []) {
  const applied: AiEdit[] = []
  let next = data
  for (const edit of edits) {
    const expected = undo ? edit.after : edit.before
    if (excluded.includes(expected.section) || hasEditConflict(data, edit, undo)) continue
    next = writeTarget(next, undo ? edit.before : edit.after, undo ? edit.beforeFormat : edit.afterFormat)
    applied.push(edit)
  }
  return { data: next, applied, skipped: edits.length - applied.length }
}
