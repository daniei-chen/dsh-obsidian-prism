import { useLayoutEffect, useRef, useState } from 'react'
import { NATIVE_TERMINAL_FONTS, NATIVE_UI_FONTS, nativeFontPreset, type NativeAppearance } from '../../shared/native-appearance.ts'
import { MAX_CUSTOM_FONT_LENGTH, sanitizeCustomFontInput } from '../../shared/fonts.ts'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { FontSaveControl } from './FontSaveControl.tsx'
import css from './PrismSettings.module.css'

type NativeFontRole = 'text' | 'terminal'
type FontSaveStatus = 'clean' | 'dirty' | 'saving' | 'failed' | 'invalid' | 'conflict'

export interface NativeTypographyActions {
  setFamily(role: NativeFontRole, family: string): void | Promise<void>
  setSize(role: NativeFontRole, size: number): void
}

interface FontWrite {
  value: string
  draft: string
  preset?: string
  actions: NativeTypographyActions
}

interface FontEditorState {
  observed: string
  baseline: string
  draft: string
  selected: string
  status: FontSaveStatus
  pending?: FontWrite
  queued?: FontWrite
  retryPreset?: string
  echoes: string[]
}

// A write belongs to the section, not to the tab mount that started it. Only
// the mounted row subscribes; completions always read the latest draft.
interface FontSession {
  current: FontEditorState
  notify?: (state: FontEditorState) => void
}

export type NativeTypographyDrafts = Partial<Record<NativeFontRole, FontSession>>

function sameFont(a: string, b: string) {
  if (a === b) return true
  const left = sanitizeCustomFontInput(a)
  const right = sanitizeCustomFontInput(b)
  return !left.hadRejected && !right.hadRejected && left.normalized === right.normalized
}

function FontRow({ role, appearance, actions, locale, drafts }: {
  role: NativeFontRole
  appearance: NativeAppearance
  actions: NativeTypographyActions
  locale: PrismLocaleCode
  drafts?: NativeTypographyDrafts
}) {
  const t = (key: Parameters<typeof translatePrism>[1]) => translatePrism(locale, key)
  const presets: Readonly<Record<string, string>> = role === 'text' ? NATIVE_UI_FONTS : NATIVE_TERMINAL_FONTS
  const family = appearance.fontFamilies?.[role] ?? ''
  const [session] = useState<FontSession>(() => drafts?.[role] ?? { current: saved(family) })
  const [editor, setEditor] = useState(session.current)
  const dropdown = useRef<HTMLSelectElement>(null)
  const composing = useRef(false)
  const title = t(role === 'text' ? 'uiFontTitle' : 'terminalFontTitle')
  const customTarget = role === 'text' ? 'uiFontCustom' : 'terminalFontCustom'

  function saved(value: string): FontEditorState {
    return { observed: value, baseline: value, draft: value, selected: nativeFontPreset(value, presets), status: 'clean', echoes: [] }
  }

  function update(next: FontEditorState) {
    session.current = next
    session.notify?.(next)
  }

  useLayoutEffect(() => {
    if (drafts) drafts[role] = session
    session.notify = setEditor
    setEditor(session.current)
    return () => {
      if (session.notify === setEditor) session.notify = undefined
    }
  }, [drafts, role, session])

  useLayoutEffect(() => {
    const current = session.current
    if (current.observed === family) return
    // Native snapshots can trail the setter. Consume acknowledgements in order
    // without replacing a later selection or text typed during the write.
    const echo = current.echoes.findIndex(value => sameFont(value, family))
    if (echo >= 0 || (current.pending && sameFont(current.pending.value, family))) {
      update({ ...current, observed: family, echoes: echo < 0 ? [] : current.echoes.slice(echo + 1) })
      return
    }
    if (current.status === 'clean' || (!current.pending && sameFont(family, current.draft))) {
      update(saved(family))
      return
    }
    if (sameFont(current.baseline, family)) {
      update({ ...current, observed: family, baseline: family })
      return
    }
    // Rebase on the live value, but never flush a queued save across a conflict.
    update({ ...current, observed: family, baseline: family, echoes: [], queued: undefined,
      status: 'conflict', selected: 'custom', retryPreset: undefined })
  }, [family, session])

  function finish(request: FontWrite, success: boolean) {
    const { pending, queued, ...latest } = session.current
    if (pending !== request) return
    if (latest.status === 'conflict') {
      update(latest)
      return
    }
    const newer = latest.draft !== request.draft
    if (success) {
      latest.baseline = request.value
      if (!sameFont(latest.observed, request.value)) latest.echoes = [...latest.echoes, request.value]
      if (!newer) {
        latest.draft = request.value
        latest.selected = request.preset ?? nativeFontPreset(request.value, presets)
      }
    }
    if (queued) {
      write(latest, queued)
    } else if (!success && !newer) {
      update({ ...latest, status: 'failed', retryPreset: request.preset })
    } else if (newer) {
      update({ ...latest, status: latest.draft === latest.baseline ? 'clean' : 'dirty' })
    } else {
      update({ ...latest, status: 'clean' })
    }
  }

  function write(current: FontEditorState, request: FontWrite) {
    const next = { ...current, retryPreset: undefined, status: 'saving' as const }
    if (current.pending) {
      // Coalesce Enter/blur/button repeats. Only a subsequent save request,
      // never an edit alone, may start another write on completion.
      const duplicate = sameFont(current.pending.value, request.value)
      update({ ...next, queued: duplicate ? undefined : request })
      return
    }
    if (sameFont(request.value, current.baseline)) {
      update({ ...next, draft: current.baseline, selected: request.preset ?? current.selected, status: 'clean' })
      return
    }
    update({ ...next, pending: request })
    let result: void | Promise<void>
    try {
      result = request.actions.setFamily(role, request.value)
    } catch {
      finish(request, false)
      return
    }
    if (result) void Promise.resolve(result).then(() => finish(request, true), () => finish(request, false))
    else finish(request, true)
  }

  function commit(explicit = false) {
    const current = session.current
    if (composing.current || current.status === 'clean') return
    if (!explicit && (current.status === 'failed' || current.status === 'conflict')) return
    const preset = current.retryPreset
    if (preset) {
      write(current, { value: presets[preset], draft: current.draft, preset, actions })
      return
    }
    const clean = sanitizeCustomFontInput(current.draft)
    if (clean.hadRejected) {
      update({ ...current, status: 'invalid' })
      return
    }
    write(current, { value: clean.normalized, draft: current.draft, actions })
  }

  function select(next: string) {
    const current = session.current
    if (next === 'custom') {
      update({ ...current, selected: 'custom', retryPreset: undefined,
        status: current.draft === current.baseline ? 'clean' : 'dirty' })
    } else if (Object.hasOwn(presets, next)) {
      write(current, { value: presets[next], preset: next, draft: current.draft, actions })
    }
  }

  function changeDraft(draft: string) {
    const current = session.current
    const status = current.status === 'conflict' ? 'conflict'
      : current.pending ? 'saving' : draft === current.baseline ? 'clean' : 'dirty'
    update({ ...current, draft, status, selected: 'custom', retryPreset: undefined, queued: undefined })
  }

  const selected = (editor.queued ?? editor.pending)?.preset ?? editor.selected
  return <div className={css.row}>
    <span className={css.rowTitle}>{title}</span>
    <div className={css.actionRow}>
      <select ref={dropdown} className={css.select} aria-label={title} data-prism-native-font={role} data-appearance-target={role === 'text' ? 'uiFont' : 'terminalFont'}
        value={selected} disabled={!!editor.pending} onChange={event => select(event.target.value)}>
        {Object.keys(presets).map(key => <option key={key} value={key}>{key === 'default' ? t('chatFontDefault') : key === 'custom' ? t('chatFontCustom') : key}</option>)}
      </select>
      {selected === 'custom' && <input type="text" className={css.wbInput} aria-label={`${title} ${t('chatFontCustom')}`} data-prism-native-font-custom={role}
        data-appearance-target={customTarget} value={editor.draft} aria-invalid={editor.status === 'invalid'}
        maxLength={MAX_CUSTOM_FONT_LENGTH} autoComplete="off" spellCheck={false}
        onChange={event => changeDraft(event.target.value)}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onBlur={event => {
          if (event.relatedTarget !== dropdown.current) commit()
          composing.current = false
        }}
        onKeyDown={event => {
          const native = event.nativeEvent
          if (native.isComposing || native.keyCode === 229 || composing.current) return
          const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's'
          if (event.key !== 'Enter' && !shortcut) return
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) commit()
        }} />}
      <FontSaveControl locale={locale} status={editor.pending && editor.status === 'conflict' ? 'saving' : editor.status} commit={() => commit(true)}
        discard={editor.status === 'conflict' && !editor.pending ? () => update(saved(family)) : undefined} />
    </div>
  </div>
}

export function NativeTypographySettings({ appearance, actions, locale, drafts }: {
  appearance: NativeAppearance
  actions: NativeTypographyActions
  locale: PrismLocaleCode
  drafts?: NativeTypographyDrafts
}) {
  return <div data-prism-native-typography="">
    <FontRow role="text" appearance={appearance} actions={actions} locale={locale} drafts={drafts} />
    <FontRow role="terminal" appearance={appearance} actions={actions} locale={locale} drafts={drafts} />
    <label className={css.row}>
      <span className={css.rowTitle}>{translatePrism(locale, 'uiFontSizeTitle')}</span>
      <select className={css.select} data-prism-native-font-size="text" data-appearance-target="nativeContentSize" value={appearance.fontSizes?.text ?? 14}
        onChange={event => actions.setSize('text', Number(event.target.value))}>
        {Array.from({ length: 13 }, (_, index) => index + 10).map(size => <option key={size} value={size}>{size}px</option>)}
      </select>
    </label>
  </div>
}
