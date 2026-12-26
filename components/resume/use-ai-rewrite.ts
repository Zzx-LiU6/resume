"use client"

import { useEffect, useRef, useState } from "react"
import {
  AI_ERRORS, AI_VERSION, CLIENT_TIMEOUT_MS, MAX_REQUEST_BYTES, parseResponse, record, validRequest,
  type AiError, type AiRequest,
} from "@/lib/ai-contract"
import { applyEdits, collectTargets, prepareEdits, type AiEdit } from "@/lib/ai-edits"
import type { ResumeDraft } from "./use-resume-draft"

const REWRITE_URL = "https://rewrite-psi.vercel.app/api/rewrite"

export type AiNotice =
  | { kind: AiError | "offline" | "invalidated" | "no_targets" | "no_changes" }
  | { kind: "applied" | "undone"; count: number; skipped: number }

type Phase = { kind: "idle" | "loading" } | { kind: "preview"; edits: AiEdit[] }
type Run = { controller: AbortController; timeout: number; isCurrentDocument: () => boolean }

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
  const [undoRecord, setUndoRecord] = useState<{ revision: number; edits: AiEdit[] } | null>(null)
  const canUndo = undoRecord !== null && undoRecord.revision === draft.revision

  useEffect(() => () => {
    const run = active.current
    active.current = null
    if (run) {
      window.clearTimeout(run.timeout)
      run.controller.abort()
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
    const hadResult = active.current !== null || canUndo
    end(hadResult ? { kind: "invalidated" } : null)
    setUndoRecord(null)
  }

  const start = async (inputJD: string) => {
    if (active.current || !draft.isCurrentDocument() || draft.status.kind === "loading") return
    const snapshot = draft.currentSnapshot()
    const targets = collectTargets(snapshot.data)
    if (!targets.length) {
      setNotice({ kind: "no_targets" })
      return
    }

    const jd = inputJD.trim()
    const request: AiRequest = {
      version: AI_VERSION,
      requestId: String(++sequence.current),
      mode: jd ? "targeted" : "general",
      lang: snapshot.lang,
      jd,
      targets,
    }
    const body = JSON.stringify(request)
    if (!validRequest(request) || new TextEncoder().encode(body).length > MAX_REQUEST_BYTES) {
      setNotice({ kind: "invalid_input" })
      return
    }

    const run: Run = {
      controller: new AbortController(),
      timeout: window.setTimeout(() => {
        if (active.current === run) end({ kind: "timeout" })
      }, CLIENT_TIMEOUT_MS),
      isCurrentDocument: draft.isCurrentDocument,
    }
    active.current = run
    setPhase({ kind: "loading" })
    setNotice(null)

    try {
      const response = await fetch(REWRITE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: run.controller.signal,
      })
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (active.current !== run) return
      if (!run.isCurrentDocument()) return end({ kind: "invalidated" })
      if (!response.ok) return end({ kind: responseError(response.status, payload) })
      if (record(payload) && ((Object.hasOwn(payload, "version") && payload.version !== AI_VERSION)
        || (!Object.hasOwn(payload, "version") && Object.hasOwn(payload, "choices")))) {
        return end({ kind: "unsupported_version" })
      }

      const changes = parseResponse(payload, request)
      if (!changes) return end({ kind: "invalid_response" })
      if (!changes.length) return end({ kind: "no_changes" })
      setPhase({ kind: "preview", edits: prepareEdits(targets, changes) })
    } catch {
      if (active.current === run) end({ kind: run.isCurrentDocument() ? "offline" : "invalidated" })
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
      const result = applyEdits(current.data, phase.edits)
      if (result.applied.length) setUndoRecord({ revision: draft.revision, edits: result.applied })
      setNotice({ kind: "applied", count: result.applied.length, skipped: result.skipped })
      return result.data === current.data ? current : { ...current, data: result.data }
    })
  }

  const undo = () => {
    if (!undoRecord || active.current) return
    if (!canUndo || !draft.isCurrentDocument()) return invalidate()
    setUndoRecord(null)
    draft.edit((current) => {
      const result = applyEdits(current.data, undoRecord.edits, true)
      setNotice({ kind: "undone", count: result.applied.length, skipped: result.skipped })
      return result.data === current.data ? current : { ...current, data: result.data }
    })
  }

  return { phase, notice, canUndo, start, confirm, undo, invalidate, cancel: () => end({ kind: "cancelled" }) }
}
