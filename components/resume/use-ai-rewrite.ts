"use client"

import { useEffect, useRef, useState } from "react"
import {
  AI_ERRORS, AI_VERSION, CLIENT_TIMEOUT_MS, MAX_REQUEST_BYTES, parseResponse, record, validRequest,
  type AiError, type AiRequest, type AiTarget,
} from "@/lib/ai-contract"
import { applyEdits, collectTargetScope, prepareEdits, type AiEdit, type AiSection } from "@/lib/ai-edits"
import type { ResumeDraft } from "./use-resume-draft"

import { resolveRewriteUrl } from "@/lib/rewrite-url"
import type { SectionType } from "@/lib/resume-types"

const rewriteUrl = resolveRewriteUrl(process.env.NEXT_PUBLIC_CVFLOW_REWRITE_URL)

type Scope = { mode: AiRequest["mode"]; section?: AiSection }
export type AiRange = Scope & { sent: number; suggested: number; hidden: number; empty: number }
export type AiHistoryAction = "undo" | "redo"
type History = { revision: number; action: AiHistoryAction; edits: AiEdit[] }

export type AiNotice =
  | { kind: AiError | "offline" | "invalidated" | "configuration" }
  | { kind: "no_targets" | "no_changes"; range: AiRange }
  | { kind: "applied"; count: number; skipped: number; hidden: number; range: AiRange }
  | { kind: "undone" | "redone"; count: number; skipped: number }

type Phase = { kind: "idle" } | ({ kind: "loading" } & Scope)
  | ({ kind: "preview"; edits: AiEdit[]; excluded: SectionType[]; range: AiRange } & Scope)
type Run = {
  controller: AbortController
  timeout: number
  checkPending: () => boolean
  awaitingResponse: boolean
  isCurrentDocument: () => boolean
  targets: AiTarget[]
  excluded: Set<SectionType>
}

function responseError(status: number, body: unknown): AiError {
  if (status === 401 || status === 403) return "denied"
  if (status === 429) return "rate_limited"
  if (status === 408 || status === 504) return "timeout"
  if (record(body) && body.version === AI_VERSION && typeof body.code === "string"
    && Object.hasOwn(AI_ERRORS, body.code)) {
    const code = body.code as AiError
    if (AI_ERRORS[code] === status) return code
  }
  if (status === 400 && record(body) && typeof body.error === "string" && !Object.hasOwn(body, "version")) {
    return "unsupported_version"
  }
  if (status >= 400 && status < 500) return "invalid_input"
  return "service_failure"
}

export function useAiRewrite(draft: ResumeDraft) {
  const active = useRef<Run | null>(null)
  const sequence = useRef(0)
  const [phase, setPhase] = useState<Phase>({ kind: "idle" })
  const [notice, setNotice] = useState<AiNotice | null>(null)
  const historyRef = useRef<History | null>(null)
  const [history, setHistory] = useState<History | null>(null)
  const historyAction = history?.revision === draft.revision ? history.action : undefined

  const recordHistory = (next: History | null) => {
    historyRef.current = next
    setHistory(next)
  }

  useEffect(() => {
    const resume = () => { active.current?.checkPending() }
    document.addEventListener("visibilitychange", resume)
    document.addEventListener("resume", resume)
    window.addEventListener("pageshow", resume)
    window.addEventListener("focus", resume)
    return () => {
      document.removeEventListener("visibilitychange", resume)
      document.removeEventListener("resume", resume)
      window.removeEventListener("pageshow", resume)
      window.removeEventListener("focus", resume)
      const run = active.current
      active.current = null
      if (run) {
        window.clearTimeout(run.timeout)
        run.controller.abort()
      }
    }
  }, [])

  const end = (reason: AiNotice | null) => {
    const run = active.current
    active.current = null
    if (run) {
      window.clearTimeout(run.timeout)
      run.controller.abort()
    }
    setPhase({ kind: "idle" })
    setNotice(reason)
  }

  const invalidate = () => {
    const hadResult = active.current !== null || historyRef.current !== null
    end(hadResult ? { kind: "invalidated" } : null)
    recordHistory(null)
  }

  const excludeSection = (section: SectionType) => {
    const run = active.current
    if (!run?.targets.some((target) => target.section === section)) return
    run.excluded.add(section)
    setPhase((current) => current.kind === "preview" ? { ...current, excluded: [...run.excluded] } : current)
  }

  const start = async (inputJD: string, section?: AiSection) => {
    if (active.current || !draft.isCurrentDocument() || draft.status.kind === "loading") return
    const snapshot = draft.currentSnapshot()
    const { targets, hidden, empty } = collectTargetScope(snapshot.data, snapshot.sections, section)
    const jd = inputJD.trim()
    const scope: Scope = { mode: jd ? "targeted" : "general", section }
    const range: AiRange = { ...scope, sent: targets.length, suggested: 0, hidden, empty }
    if (!targets.length) {
      setNotice({ kind: "no_targets", range })
      return
    }

    if (!rewriteUrl) {
      setNotice({ kind: "configuration" })
      return
    }
    const request: AiRequest = {
      version: AI_VERSION,
      requestId: String(++sequence.current),
      mode: scope.mode,
      lang: snapshot.lang,
      jd,
      targets,
    }
    const body = JSON.stringify(request)
    if (!validRequest(request) || new TextEncoder().encode(body).length > MAX_REQUEST_BYTES) {
      setNotice({ kind: "invalid_input" })
      return
    }

    const deadline = Date.now() + CLIENT_TIMEOUT_MS
    const run: Run = {
      controller: new AbortController(),
      timeout: window.setTimeout(() => {
        if (active.current === run && run.awaitingResponse) end({ kind: "timeout" })
      }, CLIENT_TIMEOUT_MS),
      awaitingResponse: true,
      checkPending: () => {
        if (active.current !== run || !run.awaitingResponse) return false
        if (!run.isCurrentDocument()) {
          end({ kind: "invalidated" })
          return false
        }
        // Background throttling can delay the timeout callback beyond the wall-clock deadline.
        if (Date.now() >= deadline) {
          end({ kind: "timeout" })
          return false
        }
        return true
      },
      isCurrentDocument: draft.isCurrentDocument,
      targets,
      excluded: new Set(),
    }
    active.current = run
    setPhase({ kind: "loading", ...scope })
    setNotice(null)

    try {
      const response = await fetch(rewriteUrl, {
        method: "POST",
        redirect: "error",
        credentials: "omit",
        headers: { "Content-Type": "application/json" },
        body,
        signal: run.controller.signal,
      })
      if (!run.checkPending()) return
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!run.checkPending()) return
      if (!response.ok) return end({ kind: responseError(response.status, payload) })
      if (record(payload) && ((Object.hasOwn(payload, "version") && payload.version !== AI_VERSION)
        || (!Object.hasOwn(payload, "version") && Object.hasOwn(payload, "choices")))) {
        return end({ kind: "unsupported_version" })
      }

      const changes = parseResponse(payload, request)
      if (!changes) return end({ kind: "invalid_response" })
      const edits = prepareEdits(targets, changes, snapshot.data)
      if (!run.checkPending()) return
      if (!edits.length) return end({ kind: "no_changes", range })
      run.awaitingResponse = false
      setPhase({ kind: "preview", edits, excluded: [...run.excluded], range: { ...range, suggested: edits.length }, ...scope })
    } catch {
      if (run.checkPending()) end({ kind: "offline" })
    } finally {
      window.clearTimeout(run.timeout)
    }
  }

  const confirm = () => {
    const run = active.current
    if (!run || phase.kind !== "preview") return
    if (!run.isCurrentDocument() || !draft.isCurrentDocument()) return invalidate()
    // Consume this result before updating the single R1B draft snapshot.
    end(null)
    draft.edit((current) => {
      const hidden = phase.edits.filter(({ before }) =>
        run.excluded.has(before.section) || !current.sections.some((item) => item.type === before.section && item.visible),
      )
      const result = applyEdits(current.data, phase.edits, false, hidden.map(({ before }) => before.section))
      if (result.applied.length) recordHistory({ revision: draft.revision, action: "undo", edits: result.applied })
      setNotice({ kind: "applied", count: result.applied.length, skipped: result.skipped - hidden.length, hidden: hidden.length, range: phase.range })
      return result.data === current.data ? current : { ...current, data: result.data }
    })
  }

  const replay = (action: AiHistoryAction) => {
    const batch = historyRef.current
    if (!batch || action !== batch.action || active.current) return
    if (batch.revision !== draft.revision || !draft.isCurrentDocument()) return invalidate()
    // Consume this direction synchronously so stale clicks cannot replay it twice.
    historyRef.current = null
    draft.edit((current) => {
      const undo = action === "undo"
      const hidden = batch.edits.filter(({ before }) =>
        !current.sections.some((section) => section.type === before.section && section.visible),
      ).map(({ before }) => before.section)
      const result = applyEdits(current.data, batch.edits, undo, hidden)
      recordHistory(result.applied.length
        ? { revision: batch.revision, action: undo ? "redo" : "undo", edits: result.applied }
        : null)
      setNotice({ kind: undo ? "undone" : "redone", count: result.applied.length, skipped: result.skipped })
      return result.data === current.data ? current : { ...current, data: result.data }
    })
  }

  return { phase, notice, historyAction, start, confirm, replay, invalidate, excludeSection, cancel: () => end({ kind: "cancelled" }) }
}
