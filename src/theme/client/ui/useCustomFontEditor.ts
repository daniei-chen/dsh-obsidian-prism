// SPDX-License-Identifier: GPL-3.0-only
// Font preview and 180ms edit timing adapted from RMvdesi / Obsidian Prism
// 6a8919dd41ee5db907692d79cbf7094f18787456, src/runtime/settings-ext-beta4.js.
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { MAX_CUSTOM_FONT_LENGTH, sanitizeCustomFontInput } from '../../shared/fonts.ts'
import type { FontField } from '../runtime/font-customizer.ts'
import type { CustomFontSaveState } from './custom-assets-copy.ts'

export type PreviewFont = (field: FontField, value: string) => () => void
export type CustomFontSaveStatus = CustomFontSaveState

interface FontWrite {
  revision: number
  value: string
}

interface ResetSnapshot {
  draft: string
  value: string
  confirmed: string
  status: CustomFontSaveStatus
}

/** Keep the uncommitted string editable, including trailing commas and IME input. */
export function useCustomFontEditor(field: FontField, saved: string, active: boolean,
  save: (value: string) => Promise<void>, preview?: PreviewFont) {
  const [draft, setDraft] = useState(saved)
  const [warning, setWarning] = useState(false)
  const [status, setStatus] = useState<CustomFontSaveStatus>('clean')
  const state = useRef({ focused: false, composing: false, dirty: false, ready: false, resetting: false, invalid: false, value: saved,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
    release: undefined as (() => void) | undefined, inFlight: undefined as FontWrite | undefined,
    revision: 0, confirmed: saved, observedSaved: saved, resetSnapshot: undefined as ResetSnapshot | undefined,
    saved, active, save, mounted: true })
  const edit = state.current
  edit.saved = saved
  edit.active = active
  edit.save = save

  function clearTimer() {
    clearTimeout(edit.timer)
    edit.timer = undefined
  }
  function releasePreview() {
    edit.release?.()
    edit.release = undefined
  }
  function cancel() {
    clearTimer()
    edit.revision++
    edit.ready = false
    edit.resetting = false
    edit.invalid = false
    edit.dirty = edit.composing = false
    releasePreview()
  }
  function updateStatus(next: CustomFontSaveStatus) {
    if (edit.mounted) setStatus(next)
  }
  function send() {
    if (!edit.ready || !edit.dirty || edit.composing || !edit.active || edit.inFlight) return
    if (edit.value === edit.confirmed) {
      edit.dirty = false
      releasePreview()
      updateStatus('clean')
      return
    }

    const request = { revision: edit.revision, value: edit.value }
    edit.inFlight = request
    edit.dirty = false
    updateStatus('saving')
    void Promise.resolve().then(() => edit.save(request.value)).then(() => {
      if (edit.inFlight !== request) return
      edit.inFlight = undefined
      // Record what this serialized write persisted, but only mark the current
      // draft clean when its value still matches the acknowledged write.
      edit.confirmed = request.value
      if (edit.resetting) {
        updateStatus('saving')
        return
      }
      if (edit.invalid) {
        updateStatus('invalid')
        return
      }
      if (request.value === edit.value) {
        edit.dirty = false
        edit.ready = false
        clearTimer()
        releasePreview()
        updateStatus('clean')
      } else if (edit.dirty) {
        updateStatus('dirty')
        if (edit.ready) send()
      } else {
        updateStatus('clean')
      }
    }, () => {
      if (edit.inFlight !== request) return
      edit.inFlight = undefined
      if (edit.resetting) {
        updateStatus('saving')
        return
      }
      if (edit.invalid) {
        updateStatus('invalid')
        return
      }
      if (request.revision === edit.revision || request.value === edit.value) {
        edit.dirty = true
        updateStatus('failed')
      } else if (edit.dirty) {
        updateStatus('dirty')
        if (edit.ready) send()
      } else {
        updateStatus('clean')
      }
    })
  }
  function flush() {
    if (!edit.dirty || edit.composing || !edit.active) return
    clearTimer()
    edit.ready = true
    if (edit.inFlight) {
      if (edit.inFlight.value === edit.value) {
        edit.dirty = false
        setStatus('saving')
      }
      return
    }
    send()
  }
  function schedule() {
    if (edit.timer || !edit.dirty || edit.composing || !edit.active) return
    edit.timer = setTimeout(() => {
      edit.timer = undefined
      edit.ready = true
      send()
    }, 180)
  }
  function change(raw: string) {
    setDraft(raw)
    if (edit.composing || !edit.active) return
    edit.resetting = false
    const clean = sanitizeCustomFontInput(raw)
    setWarning(clean.hadRejected)
    const invalidEmpty = raw.trim().length > 0 && clean.families.length === 0
    if (invalidEmpty) {
      edit.invalid = true
      clearTimer()
      edit.ready = false
      edit.value = clean.normalized
      edit.revision++
      edit.dirty = false
      const previous = edit.release
      edit.release = preview?.(field, clean.normalized)
      previous?.()
      setStatus('invalid')
      return
    }
    const wasInvalid = edit.invalid
    edit.invalid = false
    if (!wasInvalid && edit.value === clean.normalized) {
      schedule()
      return
    }

    clearTimer()
    edit.ready = false
    edit.value = clean.normalized
    edit.revision++
    const needsWrite = clean.normalized !== edit.confirmed
      || (edit.inFlight !== undefined && edit.inFlight.value !== clean.normalized)
    edit.dirty = needsWrite
    const previous = edit.release
    edit.release = needsWrite || edit.inFlight?.value === clean.normalized
      ? preview?.(field, clean.normalized) : undefined
    previous?.()

    if (!needsWrite) {
      setStatus(edit.inFlight ? 'saving' : 'clean')
      return
    }
    setStatus('dirty')
    schedule()
  }
  function settleDraft(raw: string) {
    const clean = sanitizeCustomFontInput(raw)
    if (raw.trim().length > 0 && clean.families.length === 0) {
      edit.invalid = true
      setWarning(true)
      updateStatus('invalid')
      return
    }
    edit.invalid = false
    setDraft(clean.normalized)
  }

  useEffect(() => {
    edit.mounted = true
    return () => {
      flush()
      edit.mounted = false
      if (edit.inFlight && edit.dirty && edit.ready) {
        clearTimer()
        edit.composing = false
        releasePreview()
      } else {
        cancel()
      }
    }
  }, [])
  useEffect(() => {
    if (saved !== edit.observedSaved) {
      edit.observedSaved = saved
      edit.confirmed = saved
      if (edit.resetting && saved === '') {
        edit.resetting = false
        edit.resetSnapshot = undefined
        edit.value = saved
        if (!edit.focused) setDraft(saved)
        setStatus('clean')
      } else if (!edit.resetting && !edit.dirty && !edit.inFlight) {
        edit.value = saved
        if (!edit.focused) setDraft(saved)
        setStatus(edit.invalid ? 'invalid' : 'clean')
      } else if (!edit.resetting && !edit.inFlight && edit.dirty && edit.value === saved) {
        edit.dirty = false
        edit.ready = false
        clearTimer()
        releasePreview()
        setStatus('clean')
      }
    }
    if (!active) {
      cancel()
      edit.resetSnapshot = undefined
      edit.focused = false
      edit.value = saved
      edit.confirmed = saved
      edit.observedSaved = saved
      setWarning(false)
      setStatus('clean')
      setDraft(saved)
    } else if (!edit.resetting && !edit.focused && !edit.dirty && !edit.inFlight) {
      setDraft(saved)
    }
  }, [saved, active])

  const input: InputHTMLAttributes<HTMLInputElement> = {
    value: draft, maxLength: MAX_CUSTOM_FONT_LENGTH,
    onFocus: () => {
      edit.focused = true
      if (edit.dirty && status === 'failed') flush()
    },
    onChange: event => change(event.currentTarget.value),
    onCompositionStart: () => {
      edit.composing = true
      edit.ready = false
      clearTimer()
    },
    onCompositionEnd: event => {
      edit.composing = false
      change(event.currentTarget.value)
    },
    onBlur: event => {
      edit.focused = false
      const reset = field === 'chatFontCustom' ? 'data-prism-clear-chat-font' : 'data-prism-clear-code-font'
      if (event.relatedTarget instanceof Element && event.relatedTarget.hasAttribute(reset)) return
      if (edit.composing) {
        edit.composing = false
        change(event.currentTarget.value)
      }
      flush()
      settleDraft(event.currentTarget.value)
    },
    onKeyDown: event => {
      const native = event.nativeEvent
      if (edit.composing || native.isComposing || native.keyCode === 229) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        event.stopPropagation()
        flush()
        settleDraft(event.currentTarget.value)
        return
      }
      if (event.key !== 'Enter') return
      flush()
      settleDraft(event.currentTarget.value)
    },
  }
  return { input, draft, warning, status, isDirty: status !== 'clean', commit: flush,
    reset() {
      edit.resetSnapshot = { draft, value: edit.value, confirmed: edit.confirmed, status }
      cancel()
      edit.resetting = true
      edit.value = ''
      setDraft('')
      setWarning(false)
      setStatus('saving')
    },
    restore() {
      if (!edit.mounted || edit.focused || edit.dirty || edit.inFlight?.revision === edit.revision) return
      const snapshot = edit.resetSnapshot
      edit.resetSnapshot = undefined
      edit.resetting = false
      if (snapshot) {
        const invalid = snapshot.status === 'invalid'
          || (snapshot.draft.trim().length > 0 && sanitizeCustomFontInput(snapshot.draft).families.length === 0)
        edit.value = snapshot.value
        edit.confirmed = snapshot.confirmed
        edit.observedSaved = edit.saved
        edit.invalid = invalid
        edit.dirty = !invalid && snapshot.value !== snapshot.confirmed
        edit.ready = edit.dirty
        const previous = edit.release
        edit.release = edit.dirty || invalid ? preview?.(field, snapshot.value) : undefined
        previous?.()
        setDraft(snapshot.draft)
        setWarning(sanitizeCustomFontInput(snapshot.draft).hadRejected)
        setStatus(invalid ? 'invalid' : 'failed')
      } else {
        edit.value = edit.saved
        edit.confirmed = edit.saved
        edit.observedSaved = edit.saved
        edit.invalid = false
        edit.dirty = false
        edit.ready = false
        const previous = edit.release
        edit.release = undefined
        previous?.()
        setDraft(edit.saved)
        setWarning(false)
        setStatus('failed')
      }
    } }
}
