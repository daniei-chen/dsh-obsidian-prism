// SPDX-License-Identifier: GPL-3.0-only
// Font preview and 180ms edit timing adapted from RMvdesi / Obsidian Prism
// 6a8919dd41ee5db907692d79cbf7094f18787456, src/runtime/settings-ext-beta4.js.
import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { MAX_CUSTOM_FONT_LENGTH, sanitizeCustomFontInput } from '../../shared/fonts.ts'
import type { FontField } from '../runtime/font-customizer.ts'

export type PreviewFont = (field: FontField, value: string) => () => void

/** Keep the uncommitted string editable, including trailing commas and IME input. */
export function useCustomFontEditor(field: FontField, saved: string, active: boolean,
  save: (value: string) => Promise<void>, preview?: PreviewFont) {
  const [draft, setDraft] = useState(saved)
  const [warning, setWarning] = useState(false)
  const state = useRef({ focused: false, composing: false, dirty: false, value: saved,
    timer: undefined as ReturnType<typeof setTimeout> | undefined, release: undefined as (() => void) | undefined,
    revision: 0, saved, active, save, mounted: true })
  const edit = state.current
  edit.saved = saved
  edit.active = active
  edit.save = save

  function cancel() {
    clearTimeout(edit.timer)
    edit.timer = undefined
    edit.revision++
    edit.release?.()
    edit.release = undefined
    edit.dirty = edit.composing = false
  }
  function flush() {
    if (!edit.dirty || edit.composing || !edit.active) return
    clearTimeout(edit.timer)
    edit.timer = undefined
    edit.dirty = false
    const revision = edit.revision
    const release = edit.release
    edit.release = undefined
    void edit.save(edit.value).catch(() => {
      if (edit.mounted && revision === edit.revision && !edit.focused) setDraft(edit.saved)
    }).finally(() => release?.())
  }
  function change(raw: string) {
    setDraft(raw)
    if (edit.composing || !edit.active) return
    const clean = sanitizeCustomFontInput(raw)
    setWarning(clean.hadRejected)
    if (edit.dirty && edit.value === clean.normalized) return
    const previous = edit.release
    edit.release = preview?.(field, clean.normalized)
    previous?.()
    edit.value = clean.normalized
    edit.dirty = true
    edit.revision++
    clearTimeout(edit.timer)
    edit.timer = setTimeout(flush, 180)
  }
  useEffect(() => {
    edit.mounted = true
    return () => { edit.mounted = false; flush(); cancel() }
  }, [])
  useEffect(() => {
    if (!active) { cancel(); edit.focused = false; setWarning(false) }
    if (!edit.focused && !edit.dirty) setDraft(saved)
  }, [saved, active])

  const input: InputHTMLAttributes<HTMLInputElement> = {
    value: draft, maxLength: MAX_CUSTOM_FONT_LENGTH,
    onFocus: () => { edit.focused = true },
    onChange: event => change(event.currentTarget.value),
    onCompositionStart: () => { edit.composing = true; clearTimeout(edit.timer) },
    onCompositionEnd: event => {
      edit.composing = false
      edit.dirty = false
      change(event.currentTarget.value)
    },
    onBlur: event => {
      edit.focused = false
      const reset = field === 'chatFontCustom' ? 'data-prism-clear-chat-font' : 'data-prism-clear-code-font'
      if (event.relatedTarget instanceof Element && event.relatedTarget.hasAttribute(reset)) return
      if (edit.composing) { edit.composing = false; change(event.currentTarget.value) }
      flush()
      setDraft(sanitizeCustomFontInput(event.currentTarget.value).normalized)
    },
    onKeyDown: event => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing || edit.composing) return
      flush()
      setDraft(sanitizeCustomFontInput(event.currentTarget.value).normalized)
    },
  }
  return { input, draft, warning, reset() { cancel(); setDraft(''); setWarning(false) },
    restore() { if (edit.mounted && !edit.focused && !edit.dirty) setDraft(edit.saved) } }
}
