"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  DEFAULT_DRAFT_STATE, DRAFT_KEY, DraftFormatError, parseStoredDraft, serializeStoredDraft,
  type DraftState,
} from "@/lib/resume-draft"

type Failure = "read-error" | "save-error" | "clear-error" | "invalid" | "version" | "size" | "missing"
type Status =
  | { kind: "loading" | "unsaved" | "saving" | "cleared" | "conflict" | Failure }
  | { kind: "saved"; savedAt: string }

const SAVE_DELAY = 1000

function formatFailure(error: unknown, fallback: Failure): Failure {
  return error instanceof DraftFormatError ? error.reason : fallback
}

function sameState(a: DraftState, b: DraftState) {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}

export function useResumeDraft() {
  const [view, setView] = useState({ snapshot: DEFAULT_DRAFT_STATE, revision: 0 })
  const [status, setStatus] = useState<Status>({ kind: "loading" })
  const book = useRef({
    snapshot: DEFAULT_DRAFT_STATE,
    baseline: DEFAULT_DRAFT_STATE,
    revision: 0,
    ready: false,
    observed: undefined as string | null | undefined,
    guard: null as "conflict" | "invalid" | null,
    settled: { kind: "unsaved" } as Status,
    timer: null as number | null,
  })

  const cancel = useCallback(() => {
    const draft = book.current
    if (draft.timer !== null) window.clearTimeout(draft.timer)
    draft.timer = null
  }, [])

  const conflicting = useCallback(() => {
    cancel()
    book.current.guard = "conflict"
    setStatus({ kind: "conflict" })
    return false
  }, [cancel])

  const persist = useCallback((snapshot: DraftState, expected: string | null, replace: boolean) => {
    const draft = book.current
    setStatus({ kind: "saving" })
    try {
      const savedAt = new Date().toISOString()
      const raw = serializeStoredDraft(snapshot, savedAt)
      if (window.localStorage.getItem(DRAFT_KEY) !== expected) return conflicting()
      window.localStorage.setItem(DRAFT_KEY, raw)
      draft.observed = raw
      draft.guard = null
      draft.baseline = snapshot
      draft.settled = { kind: "saved", savedAt }
      if (replace) {
        draft.snapshot = snapshot
        draft.revision++
        setView({ snapshot, revision: draft.revision })
      }
      setStatus(draft.settled)
      return true
    } catch (error) {
      setStatus({ kind: formatFailure(error, "save-error") })
      return false
    }
  }, [conflicting])

  const flush = useCallback(() => {
    const draft = book.current
    if (draft.timer === null) return
    cancel()
    if (draft.guard) return
    if (sameState(draft.snapshot, draft.baseline)) {
      setStatus(draft.settled)
      return
    }
    try {
      const current = window.localStorage.getItem(DRAFT_KEY)
      if (current !== (draft.observed ?? null)) {
        conflicting()
        return
      }
      persist(draft.snapshot, current, false)
    } catch {
      setStatus({ kind: "save-error" })
    }
  }, [cancel, conflicting, persist])

  useEffect(() => {
    let disposed = false
    // Restore after hydration, before enabling edits or scheduling writes.
    queueMicrotask(() => {
      if (disposed || book.current.ready) return
      const draft = book.current
      try {
        const raw = window.localStorage.getItem(DRAFT_KEY)
        draft.observed = raw
        if (raw !== null) {
          const restored = parseStoredDraft(raw)
          draft.snapshot = restored.state
          draft.baseline = restored.state
          draft.settled = { kind: "saved", savedAt: restored.savedAt }
        }
        setStatus(draft.settled)
      } catch (error) {
        if (draft.observed !== undefined) draft.guard = "invalid"
        setStatus({ kind: formatFailure(error, "read-error") })
      } finally {
        draft.ready = true
        setView({ snapshot: draft.snapshot, revision: draft.revision })
      }
    })

    const onStorage = (event: StorageEvent) => {
      const draft = book.current
      if (!draft.ready || (event.key !== DRAFT_KEY && event.key !== null)) return
      try {
        // Read the latest value rather than trusting a potentially queued event.
        const current = window.localStorage.getItem(DRAFT_KEY)
        const observed = draft.observed ?? null
        const interveningChange = event.storageArea === window.localStorage
          && event.key === DRAFT_KEY && event.oldValue === observed && event.newValue !== observed
        if (current !== observed || interveningChange) conflicting()
      } catch {
        cancel()
        setStatus({ kind: "read-error" })
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("storage", onStorage)
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      disposed = true
      cancel()
      window.removeEventListener("storage", onStorage)
      window.removeEventListener("pagehide", flush)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [cancel, conflicting, flush])

  const edit = (update: (previous: DraftState) => DraftState) => {
    const draft = book.current
    if (!draft.ready || draft.revision !== view.revision) return
    const next = update(draft.snapshot)
    if (next === draft.snapshot) return
    draft.snapshot = next
    setView({ snapshot: next, revision: draft.revision })
    if (draft.guard) return
    cancel()
    setStatus({ kind: "unsaved" })
    draft.timer = window.setTimeout(flush, SAVE_DELAY)
  }

  const savePhoto = (photo: string) => {
    const draft = book.current
    if (!draft.ready || draft.guard || draft.revision !== view.revision) return false
    const current = draft.snapshot
    if (current.data.personal.photo === photo) return true
    const next = { ...current, data: { ...current.data, personal: { ...current.data.personal, photo } } }
    // Keep the current photo in the editor until the normal draft write succeeds.
    if (!persist(next, draft.observed ?? null, false)) return false
    cancel()
    draft.snapshot = next
    setView({ snapshot: next, revision: draft.revision })
    return true
  }

  const save = (confirmOverwrite: () => boolean) => {
    const draft = book.current
    try {
      const current = window.localStorage.getItem(DRAFT_KEY)
      if (current !== (draft.observed ?? null)) conflicting()
      if (draft.guard && !confirmOverwrite()) return
      cancel()
      persist(draft.snapshot, current, false)
    } catch {
      cancel()
      setStatus({ kind: "save-error" })
    }
  }

  const load = (confirmDiscard: () => boolean) => {
    const draft = book.current
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY)
      if (raw === null) {
        setStatus({ kind: draft.guard === "conflict" ? "conflict" : "missing" })
        return false
      }
      const restored = parseStoredDraft(raw)
      const unsaved = !sameState(draft.snapshot, draft.baseline)
        || (draft.settled.kind === "cleared" && !sameState(draft.snapshot, restored.state))
      if (unsaved && !confirmDiscard()) return false
      if (window.localStorage.getItem(DRAFT_KEY) !== raw) return conflicting()
      cancel()
      draft.guard = null
      draft.observed = raw
      draft.snapshot = restored.state
      draft.baseline = restored.state
      draft.settled = { kind: "saved", savedAt: restored.savedAt }
      draft.revision++
      setView({ snapshot: restored.state, revision: draft.revision })
      setStatus(draft.settled)
      return true
    } catch (error) {
      cancel()
      if (error instanceof DraftFormatError) draft.guard = "invalid"
      setStatus({ kind: formatFailure(error, "read-error") })
      return false
    }
  }

  const clear = (confirmClear: () => boolean) => {
    const draft = book.current
    try {
      const raw = window.localStorage.getItem(DRAFT_KEY)
      if (!confirmClear()) return false
      cancel()
      if (window.localStorage.getItem(DRAFT_KEY) !== raw) return conflicting()
      window.localStorage.removeItem(DRAFT_KEY)
      draft.observed = null
      draft.guard = null
      draft.baseline = draft.snapshot
      draft.settled = { kind: "cleared" }
      // Invalidate async edits started before clearing, without replacing the editor contents.
      draft.revision++
      setView({ snapshot: draft.snapshot, revision: draft.revision })
      setStatus(draft.settled)
      return true
    } catch {
      cancel()
      setStatus({ kind: "clear-error" })
      return false
    }
  }

  const replace = (snapshot: DraftState) => {
    const draft = book.current
    cancel()
    return persist(snapshot, draft.observed ?? null, true)
  }

  return {
    ...view,
    status,
    edit,
    save,
    savePhoto,
    load,
    clear,
    replace,
    isCurrentDocument: () => book.current.revision === view.revision,
    currentSnapshot: () => book.current.snapshot,
  }
}

export type ResumeDraft = ReturnType<typeof useResumeDraft>
