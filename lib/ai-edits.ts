import { hasEditableText, sameValue, targetKey, type AiTarget } from "./ai-contract.ts"
import type { ResumeData } from "./resume-types"

export type AiEdit = { before: AiTarget; after: AiTarget }

export function collectTargets(data: ResumeData): AiTarget[] {
  const targets: AiTarget[] = [
    { section: "intro", field: "text", value: data.intro },
    { section: "evaluation", field: "text", value: data.evaluation },
    ...data.work.map(({ id, bullets }): AiTarget => ({ section: "work", field: "bullets", id, value: [...bullets] })),
    ...data.internship.map(({ id, bullets }): AiTarget => ({ section: "internship", field: "bullets", id, value: [...bullets] })),
    ...data.project.map(({ id, intro }): AiTarget => ({ section: "project", field: "intro", id, value: intro })),
    ...data.skills.map(({ id, desc }): AiTarget => ({ section: "skills", field: "desc", id, value: desc })),
  ]
  return targets.filter(hasEditableText)
}

export function prepareEdits(before: AiTarget[], changes: AiTarget[]): AiEdit[] {
  const original = new Map(before.map((target) => [targetKey(target), target]))
  return changes.flatMap((after) => {
    const value = original.get(targetKey(after))
    return value ? [{ before: value, after }] : []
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

function writeTarget(data: ResumeData, target: AiTarget): ResumeData {
  if (!("id" in target)) return { ...data, [target.section]: target.value }
  switch (target.section) {
    case "work":
    case "internship": return {
      ...data,
      [target.section]: data[target.section].map((item) =>
        item.id === target.id ? { ...item, bullets: target.value } : item),
    }
    case "project": return {
      ...data, project: data.project.map((item) =>
        item.id === target.id ? { ...item, intro: target.value } : item),
    }
    case "skills": return {
      ...data, skills: data.skills.map((item) =>
        item.id === target.id ? { ...item, desc: target.value } : item),
    }
  }
}

export function applyEdits(data: ResumeData, edits: AiEdit[], undo = false) {
  const applied: AiEdit[] = []
  let next = data
  for (const edit of edits) {
    const expected = undo ? edit.after : edit.before
    if (hasConflict(data, expected)) continue
    next = writeTarget(next, undo ? edit.before : edit.after)
    applied.push(edit)
  }
  return { data: next, applied, skipped: edits.length - applied.length }
}
