// Wire contract shared verbatim with Zzx-LiU6/rewrite. Keep both copies in sync.
export const AI_VERSION = 2
export const MODEL_TIMEOUT_MS = 20_000
export const CLIENT_TIMEOUT_MS = 25_000
export const MAX_REQUEST_BYTES = 256 * 1024
export const MAX_TARGETS = 200
export const MAX_AI_TEXT = 16_000

export type AiTarget =
  | { section: "intro" | "evaluation"; field: "text"; value: string }
  | { section: "work" | "internship"; id: string; field: "bullets"; value: string[] }
  | { section: "project"; id: string; field: "intro"; value: string }
  | { section: "skills"; id: string; field: "desc"; value: string }

export type AiRequest = {
  version: typeof AI_VERSION
  requestId: string
  mode: "general" | "targeted"
  lang: "zh" | "en"
  jd: string
  targets: AiTarget[]
}

export const AI_ERRORS = {
  invalid_input: 400,
  unsupported_version: 400,
  denied: 403,
  cancelled: 499,
  rate_limited: 429,
  service_failure: 500,
  upstream_failure: 502,
  invalid_response: 502,
  timeout: 504,
} as const
export type AiError = keyof typeof AI_ERRORS

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function exactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key))
}

export function validId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 128 && value.trim().length > 0
}

export function validText(value: unknown): value is string {
  return typeof value === "string" && value.length <= MAX_AI_TEXT
}

export function validTarget(value: unknown): value is AiTarget {
  if (!record(value)) return false
  if (value.section === "intro" || value.section === "evaluation") {
    return exactKeys(value, ["section", "field", "value"]) && value.field === "text" && validText(value.value)
  }
  if (!exactKeys(value, ["section", "id", "field", "value"]) || !validId(value.id)) return false
  switch (value.section) {
    case "work":
    case "internship":
      return value.field === "bullets" && Array.isArray(value.value)
        && value.value.length <= 100 && value.value.every(validText)
    case "project": return value.field === "intro" && validText(value.value)
    case "skills": return value.field === "desc" && validText(value.value)
    default: return false
  }
}

export function targetKey(target: AiTarget) {
  return JSON.stringify([target.section, "id" in target ? target.id : null, target.field])
}

export function sameValue(first: AiTarget["value"], second: AiTarget["value"]) {
  if (typeof first === "string" || typeof second === "string") return first === second
  return first.length === second.length && first.every((line, index) => line === second[index])
}

export function hasEditableText(target: AiTarget) {
  return typeof target.value === "string" ? !!target.value.trim() : target.value.some((line) => !!line.trim())
}

function uniqueTargets(value: unknown, min: number): value is AiTarget[] {
  return Array.isArray(value) && value.length >= min && value.length <= MAX_TARGETS
    && value.every(validTarget) && new Set(value.map(targetKey)).size === value.length
}

export function validRequest(value: unknown): value is AiRequest {
  return record(value) && exactKeys(value, ["version", "requestId", "mode", "lang", "jd", "targets"])
    && value.version === AI_VERSION && validId(value.requestId)
    && (value.lang === "zh" || value.lang === "en")
    && typeof value.jd === "string" && value.jd.length <= MAX_AI_TEXT
    && value.mode === (value.jd.trim() ? "targeted" : "general")
    && uniqueTargets(value.targets, 1) && value.targets.every(hasEditableText)
}

export function parseChanges(value: unknown, original: AiTarget[]): AiTarget[] | null {
  if (!uniqueTargets(value, 0)) return null
  const allowed = new Map(original.map((target) => [targetKey(target), target]))
  for (const change of value) {
    const before = allowed.get(targetKey(change))
    if (!before) return null
    if (typeof before.value === "string") {
      if (typeof change.value !== "string" || !change.value.trim()) return null
    } else {
      const after = change.value
      if (!Array.isArray(after) || after.length !== before.value.length
        || !before.value.every((line, index) => line.trim() ? !!after[index].trim() : line === after[index])) return null
    }
  }
  return value.filter((change) => {
    const before = allowed.get(targetKey(change))
    return before && !sameValue(before.value, change.value)
  })
}

export function parseResponse(value: unknown, request: AiRequest) {
  if (!record(value) || !exactKeys(value, ["version", "requestId", "changes"])
    || value.version !== AI_VERSION || value.requestId !== request.requestId) return null
  return parseChanges(value.changes, request.targets)
}
