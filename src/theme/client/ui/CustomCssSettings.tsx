import { useEffect, useId, useRef, useState } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { PrismSettings } from '../../shared/schema.ts'
import { CSS_TEMPLATE_COPY, CUSTOM_CSS_TEMPLATE } from './custom-css-template.ts'
import { CUSTOM_CSS_COPY, type CustomCssCopy } from './custom-assets-copy.ts'
import { HumanErrorCard } from './HumanErrorCard.tsx'
import css from './PrismSettings.module.css'

type CssFileStatus = 'active' | 'empty' | 'missing' | 'rejected-too-large' | 'rejected-symlink'
  | 'rejected-non-file' | 'error'
interface CssState {
  ok: boolean
  status: CssFileStatus
  css: string
  revision: string
  blockedImports: number
  blockedRemoteUrls: number
  blockedDangerousExprs: number
}

const EDITABLE_CSS_STATUSES = new Set<CssFileStatus>(['active', 'empty', 'missing'])
const CSS_FILE_STATUSES = new Set<CssFileStatus>(['active', 'empty', 'missing', 'rejected-too-large',
  'rejected-symlink', 'rejected-non-file', 'error'])

function isCssState(value: unknown): value is CssState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const state = value as Partial<CssState>
  return state.ok === true
    && typeof state.css === 'string'
    && typeof state.revision === 'string'
    && typeof state.status === 'string'
    && CSS_FILE_STATUSES.has(state.status as CssFileStatus)
    && typeof state.blockedImports === 'number'
    && typeof state.blockedRemoteUrls === 'number'
    && typeof state.blockedDangerousExprs === 'number'
}

function isCssConflict(value: unknown): boolean {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  const code = typeof record.code === 'string' ? record.code : ''
  const error = typeof record.error === 'string' ? record.error
    : typeof record.message === 'string' ? record.message : ''
  const status = typeof record.status === 'number' ? record.status : Number(record.status)
  return /(?:^|[-_\s])settings[-_\s]?conflict(?:$|[-_\s])/i.test(code)
    || /(?:stale|conflict).*(?:revision|write)|(?:revision|write).*(?:stale|conflict)/i.test(error)
    // Prism's custom-css gateway maps its sole 409 response to a stale revision.
    // callPrismApi preserves only "HTTP 409" from that response body.
    || status === 409
    || /\bhttp\s+409\b/i.test(error)
}

function cssErrorState(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const state = value as Record<string, unknown>
    return state.ok === false ? value : { ...state, ok: false, code: 'invalid_response' }
  }
  return { code: 'invalid_response' }
}

function cssConflictError(copy: CustomCssCopy): unknown {
  return {
    ok: false,
    code: 'settings-conflict',
    humanError: {
      code: 'unknown_error',
      what: copy.conflictWhat,
      why: copy.conflictWhy,
      action: copy.conflictAction,
      actionId: 'retry',
    },
  }
}

function cssStatusText(copy: CustomCssCopy, state: CssState | undefined, enabled: boolean): string {
  if (!enabled) return copy.disabled
  if (!state) return copy.loading
  switch (state.status) {
    case 'active': return copy.active(Math.max(1, Math.ceil(new TextEncoder().encode(state.css).byteLength / 1024)))
    case 'empty': return copy.empty
    case 'missing': return copy.missing
    case 'rejected-too-large': return copy.rejectedTooLarge
    case 'rejected-symlink': return copy.rejectedSymlink
    case 'rejected-non-file': return copy.rejectedNonFile
    case 'error': return copy.error
  }
}

export function CustomCssSettings({ settings, locale, setField }: {
  settings: PrismSettings
  locale: PrismLocaleCode
  setField: (key: 'customCss', value: 'on' | 'off') => void
}) {
  const [text, setText] = useState('')
  const [saved, setSaved] = useState<CssState>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'saved' | 'error' | ''>('')
  const [errorValue, setErrorValue] = useState<unknown>(undefined)
  const [removed, setRemoved] = useState(0)
  const [generation, setGeneration] = useState(0)
  const request = useRef<AbortController>()
  const active = useRef(true)
  const lastFailed = useRef<'load' | 'save' | 'conflict'>('load')
  const id = useId()
  const copy = CUSTOM_CSS_COPY[locale]
  const [insertLabel, templateHint, discardPrompt] = CSS_TEMPLATE_COPY[locale]
  const editable = Boolean(saved?.revision && EDITABLE_CSS_STATUSES.has(saved.status))
  const dirty = editable && text !== saved?.css
  const canInsert = !busy && editable && saved.css === '' && text === ''
  const blocked = saved ? saved.blockedImports + saved.blockedRemoteUrls + saved.blockedDangerousExprs : 0
  const reload = () => {
    if (dirty && !window.confirm(discardPrompt)) return false
    setResult(''); setErrorValue(undefined)
    setGeneration(value => value + 1)
    return true
  }
  useEffect(() => {
    active.current = true
    return () => { active.current = false; request.current?.abort() }
  }, [])
  useEffect(() => {
    const read = new AbortController()
    setBusy(true)
    void callPrismApi<CssState>('/prism-api/custom-css', { method: 'GET', signal: read.signal }).then(state => {
      if (read.signal.aborted) return
      if (!isCssState(state)) {
        lastFailed.current = 'load'
        setErrorValue(cssErrorState(state))
        setResult('error')
        return
      }
      setText(state.css); setSaved(state); setResult(''); setErrorValue(undefined); setRemoved(0)
    }).catch((error: unknown) => {
      if (read.signal.aborted) return
      lastFailed.current = 'load'
      setErrorValue(error)
      setResult('error')
    })
      .finally(() => { if (!read.signal.aborted) setBusy(false) })
    return () => read.abort()
  }, [generation])
  const write = async (cssText: string, revision: string): Promise<boolean> => {
    const write = new AbortController()
    request.current = write; setBusy(true); setResult(''); setErrorValue(undefined)
    try {
      const state = await callPrismApi<CssState>('/prism-api/custom-css', { body: { css: cssText, revision }, signal: write.signal })
      if (!isCssState(state)) {
        if (active.current && !write.signal.aborted) {
          const conflict = isCssConflict(state)
          lastFailed.current = conflict ? 'conflict' : 'save'
          setErrorValue(conflict ? cssConflictError(copy) : cssErrorState(state))
          setResult('error')
        }
        return false
      }
      if (!active.current || write.signal.aborted) return false
      window.dispatchEvent(new CustomEvent('dsh:prism:custom-css-changed'))
      setText(state.css); setSaved(state); setResult('saved'); setErrorValue(undefined)
      setRemoved(state.blockedImports + state.blockedRemoteUrls + state.blockedDangerousExprs)
      return true
    } catch (error: unknown) {
      if (active.current && !write.signal.aborted) {
        const conflict = isCssConflict(error)
        lastFailed.current = conflict ? 'conflict' : 'save'
        setErrorValue(conflict ? cssConflictError(copy) : error)
        setResult('error')
      }
      return false
    }
    finally { if (active.current && !write.signal.aborted) setBusy(false) }
  }
  const save = async () => {
    if (busy || !editable || !saved?.revision || !dirty) return
    await write(text, saved.revision)
  }
  const retryConflict = async () => {
    if (busy) return
    const read = new AbortController()
    request.current = read
    setBusy(true); setResult(''); setErrorValue(undefined)
    try {
      const state = await callPrismApi<CssState>('/prism-api/custom-css', { method: 'GET', signal: read.signal })
      if (!active.current || read.signal.aborted) return
      if (!isCssState(state)) {
        lastFailed.current = 'load'
        setErrorValue(cssErrorState(state))
        setResult('error')
        return
      }
      setSaved(state)
      if (!EDITABLE_CSS_STATUSES.has(state.status)) {
        lastFailed.current = 'load'
        setResult('')
        return
      }
      await write(text, state.revision)
    } catch (error: unknown) {
      if (active.current && !read.signal.aborted) {
        lastFailed.current = 'load'
        setErrorValue(error)
        setResult('error')
      }
    } finally {
      if (request.current === read) {
        request.current = undefined
        if (active.current && !read.signal.aborted) setBusy(false)
      }
    }
  }
  const retry = () => {
    if (busy) return
    if (lastFailed.current === 'save') { void save(); return }
    if (lastFailed.current === 'conflict') { void retryConflict(); return }
    reload()
  }
  const dismissError = () => { setResult(''); setErrorValue(undefined) }
  return <fieldset className={css.customCssEditor} data-prism-custom-css-editor=""
    data-prism-custom-css-dirty={dirty ? '1' : '0'}>
    <legend>{copy.title}</legend><p className={css.rowHint}>{copy.description}</p>
    <label className={css.row}><span className={css.rowTitle}>{copy.title}</span><input type="checkbox" data-prism-custom-css-enabled=""
      data-prism-setting="customCss" data-prism-setting-value={settings.customCss}
      checked={settings.customCss === 'on'} onChange={event => setField('customCss', event.target.checked ? 'on' : 'off')} /></label>
    <label htmlFor={id}>custom.css · 256 KiB</label>
    <textarea id={id} data-prism-custom-css-source="" value={text} spellCheck={false} disabled={busy || !editable}
      onChange={event => { setText(event.target.value); setResult(''); setErrorValue(undefined) }} />
    <div className={css.customCssActions} style={{ flexWrap: 'wrap' }}>
      <button type="button" data-prism-custom-css-save="" disabled={busy || !editable || !dirty} onClick={() => { void save() }}>{copy.save}</button>
      <button type="button" data-prism-custom-css-template="" data-testid="prism-custom-css-template" disabled={!canInsert}
        aria-describedby={`${id}-template`} onClick={() => { setText(CUSTOM_CSS_TEMPLATE); setResult(''); setErrorValue(undefined) }}>{insertLabel}</button>
      <button type="button" data-prism-custom-css-reload="" disabled={busy} onClick={reload}>{copy.reload}</button>
    </div>
    <p id={`${id}-template`} className={css.rowHint}>{templateHint}</p>
    <p className={css.rowHint} aria-live="polite" data-prism-custom-css-file-status={saved?.status ?? 'loading'}>
      {cssStatusText(copy, saved, settings.customCss === 'on')}
    </p>
    {dirty && <p className={css.warnMsg} aria-live="polite" data-prism-custom-css-draft-state="dirty">{copy.unsaved}</p>}
    {blocked > 0 && <p className={css.rowHint} data-prism-custom-css-blocked="">{copy.blocked(blocked)}</p>}
    {result === 'error' ? <HumanErrorCard
      locale={locale}
      error={errorValue ?? { code: 'invalid_response' }}
      dataAttributes={{ 'data-prism-custom-css-status': '' }}
      onRetry={retry}
      onDismiss={dismissError}
    /> : result === 'saved' ? <p role="status" data-prism-custom-css-status="">
      {`${copy.saved}${removed ? ` · ${removed}` : ''}`}
    </p> : null}
  </fieldset>
}
