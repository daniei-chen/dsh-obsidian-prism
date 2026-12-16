import { useEffect, useId, useRef, useState } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import { createPrismSettingsWindowSync, type PrismSettingsWindowSync } from '../runtime/settings-window-sync.ts'
import { enhancerCopy } from './enhancer-settings-copy.ts'
import { HumanErrorCard } from './HumanErrorCard.tsx'
import css from './PrismSettings.module.css'

interface Config {
  profileId: string
  model: string
  includeRecentContext: boolean
  recentContextCount: number
}
interface Settings {
  revision: string
  profilesRevision?: string
  config: Config
  activeProfileId?: string
  resolvedProfileId?: string
  profiles: { id: string; name: string; model: string; enabled: boolean; protocol?: string }[]
}
// Keep endpoint and model together. A locally typed model must never be silently
// paired with another window's selection. Untouched context choices follow the Host.
function reconcileDraft(previous: Config, draft: Config, saved: Config): Config {
  const bindingEdited = previous.profileId !== draft.profileId || previous.model !== draft.model
  return {
    ...saved,
    ...(bindingEdited ? { profileId: draft.profileId, model: draft.model } : {}),
    ...(previous.includeRecentContext !== draft.includeRecentContext ? { includeRecentContext: draft.includeRecentContext } : {}),
    ...(previous.recentContextCount !== draft.recentContextCount ? { recentContextCount: draft.recentContextCount } : {}),
  }
}

function hasEdits(a: Config, b: Config): boolean {
  return a.profileId !== b.profileId || a.model !== b.model || a.includeRecentContext !== b.includeRecentContext
    || a.recentContextCount !== b.recentContextCount
}

type Action = 'get-config' | 'save-config' | 'fetch-models' | 'test-connection'
type Reply = ({ ok: false; reason?: string; code?: string; error: string } & Partial<Settings>) | ({ ok: true } & (
  Settings | { models: string[]; latencyMs: number; protocol?: string } | { model: string; protocol: string; latencyMs: number; reply?: string }
))

export function EnhancerSettings({ locale, onSetup, onBindingSaved }: {
  locale: PrismLocaleCode; onSetup?: () => void; onBindingSaved?: (id: string) => void
}) {
  const [settings, setSettings] = useState<Settings>()
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState<Action>()
  const [result, setResult] = useState<Reply & { probeOnly?: boolean }>()
  const [errorSource, setErrorSource] = useState<unknown>(undefined)
  const request = useRef<AbortController | undefined>(undefined)
  const lastAction = useRef<Action | 'refresh' | undefined>(undefined)
  const baseline = useRef<Settings | undefined>(undefined)
  const currentDraft = useRef<Config | undefined>(undefined)
  const saving = useRef(false)
  const refreshPending = useRef(false)
  const refreshPeer = useRef<(() => void) | undefined>(undefined)
  const warningId = useId()
  const effectiveId = useId()
  const copy = enhancerCopy[locale]
  const draft = settings?.config
  const profiles = settings?.profiles ?? []
  const selected = profiles.find(profile => profile.id === (draft?.profileId || settings?.activeProfileId))
  const available = selected?.enabled === true
  const override = draft?.model.trim()
  const effectiveModel = override || selected?.model
  const configuring = busy === 'get-config' || busy === 'save-config'
  const peers = useRef<PrismSettingsWindowSync | undefined>(undefined)
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    const refresh = () => {
      // Do not activate a dormant editor or interrupt an explicit save. A
      // notification can arrive before the earlier save acknowledgement.
      if (saving.current) { refreshPending.current = true; return }
      if (!baseline.current && !request.current) return
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      setBusy(undefined)
      setModels([])
      setResult(undefined)
      setErrorSource(undefined)
      void callPrismApi<Reply>('/prism-api/enhancer/rpc', {
        method: 'POST', body: { action: 'get-config' }, signal: controller.signal,
      }).then(response => {
        if (controller.signal.aborted) return
        if (!response.ok) {
          lastAction.current = 'refresh'
          setErrorSource(response)
          setResult(response)
          return
        }
        if (!('config' in response)) {
          lastAction.current = 'refresh'
          setErrorSource({ code: 'invalid_response' })
          setResult({ ok: false, reason: 'invalid-response', error: '' })
          return
        }
        const previous = baseline.current
        const config = previous && currentDraft.current
          ? reconcileDraft(previous.config, currentDraft.current, response.config) : response.config
        const updated = !previous || previous.revision !== response.revision || previous.profilesRevision !== response.profilesRevision
        baseline.current = response
        currentDraft.current = config
        setSettings({ ...response, config })
        setChanged(wasChanged => hasEdits(config, response.config) && (updated || wasChanged))
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) {
          lastAction.current = 'refresh'
          setErrorSource(error)
          setResult({ ok: false, reason: 'request-failed', error: '' })
        }
      }).finally(() => {
        if (request.current === controller) request.current = undefined
      })
    }
    refreshPeer.current = refresh
    const sync = createPrismSettingsWindowSync(window, areas => {
      // A missed acknowledgement or unavailable channel can be reconciled on
      // foreground return. A focus event alone must never interrupt a diagnostic.
      if (areas?.includes('thought') || (!areas && baseline.current && !request.current)) refresh()
    }, refresh)
    peers.current = sync
    return () => { request.current?.abort(); sync.dispose(); peers.current = undefined; refreshPeer.current = undefined }
  }, [])

  const edit = (change: Partial<Config>) => {
    if (!settings || configuring) return
    if (change.profileId !== undefined || change.model !== undefined) {
      if (busy) { request.current?.abort(); request.current = undefined }
      setBusy(undefined)
      if (change.profileId !== undefined) setModels([])
    }
    setResult(undefined)
    setErrorSource(undefined)
    const config = { ...settings.config, ...change }
    currentDraft.current = config
    if (baseline.current && !hasEdits(config, baseline.current.config)) setChanged(false)
    setSettings({ ...settings, config })
  }

  const run = async (action: Action) => {
    const query = action === 'fetch-models' || action === 'test-connection'
    if (configuring || (query && (!available || busy))) return
    if (action !== 'get-config' && !settings) return
    // An explicit reload or save supersedes any pending query, even for the same profile ID.
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    saving.current = action === 'save-config'
    setBusy(action)
    setResult(undefined)
    setErrorSource(undefined)
    if (action === 'fetch-models' || action === 'get-config') setModels([])
    try {
      const guard = settings?.profilesRevision ? { expectedRevision: settings.revision, expectedProfilesRevision: settings.profilesRevision } : {}
      const params = action === 'get-config' ? undefined
        : action === 'save-config' ? { ...draft, expectedRevision: settings?.revision, ...guard }
          : { profileId: draft?.profileId, model: draft?.model, ...guard }
      const response = await callPrismApi<Reply>('/prism-api/enhancer/rpc', {
        method: 'POST', body: { action, params }, signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!response.ok) {
        if (response.code === 'settings-conflict' && response.revision && response.profiles && response.config && draft) {
          const saved = { ...response, config: response.config, revision: response.revision, profiles: response.profiles }
          const local = currentDraft.current ?? draft
          const config = baseline.current ? reconcileDraft(baseline.current.config, local, saved.config) : local
          baseline.current = saved
          currentDraft.current = config
          setSettings({ ...saved, config })
          setChanged(true)
          setModels([])
        } else {
          lastAction.current = action
          setErrorSource(response)
          setResult(response)
        }
      } else if (query && 'models' in response) {
        // Testing an endpoint without a model probes its catalog only.
        const list = [...new Set(response.models.filter(model => typeof model === 'string' && model.trim()))]
        setModels(list)
        setResult({ ...response, models: list, probeOnly: action === 'test-connection' })
      } else if (action === 'test-connection' && 'model' in response) {
        setResult(response)
      } else if (!query && 'config' in response) {
        // On earlier hosts the resolved ID describes the active service only when following it.
        const activeProfileId = response.activeProfileId ?? (response.config.profileId ? undefined : response.resolvedProfileId)
        const changedRevision = baseline.current?.revision !== response.revision
        baseline.current = { ...response, activeProfileId }
        currentDraft.current = response.config
        setSettings(baseline.current)
        setChanged(false)
        setModels([])
        if (action === 'save-config') {
          setResult(response)
          onBindingSaved?.(response.config.profileId)
          if (changedRevision) peers.current?.publish(['enhancer'])
          window.dispatchEvent(new CustomEvent('dsh:prism:enhancer-changed'))
        }
      } else {
        lastAction.current = action
        setErrorSource({ code: 'invalid_response' })
        setResult({ ok: false, reason: 'invalid-response', error: '' })
      }
    } catch (error: unknown) {
      if (!controller.signal.aborted) {
        lastAction.current = action
        setErrorSource(error)
        setResult({ ok: false, reason: 'request-failed', error: '' })
      }
    } finally {
      if (request.current === controller) {
        request.current = undefined
        saving.current = false
        setBusy(undefined)
        if (refreshPending.current) { refreshPending.current = false; refreshPeer.current?.() }
      }
    }
  }
  const retry = () => {
    const action = lastAction.current
    if (action === 'refresh') {
      if (baseline.current && refreshPeer.current) refreshPeer.current()
      else void run('get-config')
      return
    }
    if (action) void run(action)
  }
  const dismissError = () => {
    lastAction.current = undefined
    setResult(undefined)
    setErrorSource(undefined)
  }

  return <fieldset className={css.customCssEditor} data-prism-enhancer-settings="">
    <legend>{copy.title}</legend><p className={css.rowHint}>{copy.hint}</p>
    {draft && <>
      {changed && <p role="alert" data-prism-enhancer-conflict="">{translatePrism(locale, 'settingsConflict')}</p>}
      <label className={css.row}>{copy.profile}
        <select className={css.select} data-prism-enhancer-profile="" disabled={configuring} value={draft.profileId}
          aria-invalid={!available} aria-describedby={available ? undefined : warningId}
          onChange={event => edit({ profileId: event.target.value, model: '' })}>
          <option value="">{copy.current}</option>
          {draft.profileId && !selected && <option disabled value={draft.profileId}>{draft.profileId} ({copy.unavailable})</option>}
          {profiles.map(profile => <option key={profile.id} disabled={!profile.enabled} value={profile.id}>
            {profile.enabled ? profile.name : profile.name + ' (' + copy.unavailable + ')'}
          </option>)}
        </select>
      </label>
      {!available && <p id={warningId} role="alert" data-prism-enhancer-profile-unavailable="">
        {draft.profileId ? copy.unavailable : translatePrism(locale, 'suggesterChooseProfile')}
        {onSetup && <button type="button" className={css.actionBtn} data-prism-enhancer-setup="" onClick={onSetup}>{translatePrism(locale, 'tabThought')}</button>}
      </p>}
      <label className={css.row}>{copy.model}
        <input className={css.textInput} data-prism-enhancer-model="" disabled={configuring} value={draft.model}
          aria-describedby={available ? effectiveId : warningId} placeholder={available ? selected.model : undefined}
          onChange={event => edit({ model: event.target.value })} />
      </label>
      {available && <p id={effectiveId} className={css.wbStatus} data-prism-enhancer-effective="" style={{ overflowWrap: 'anywhere' }}>
        {copy.effective} · {[selected.name, selected.protocol].filter(Boolean).join(' · ')} · {effectiveModel
          ? <span data-prism-enhancer-effective-model="">{effectiveModel} ({override ? copy.override : copy.defaultModel})</span>
          : <span data-prism-enhancer-model-missing="">{copy.missingModel}</span>}
      </p>}
      {models.length > 0 && <select className={css.wbSelect} data-prism-enhancer-catalog="" aria-label={copy.catalog}
        disabled={configuring} value={models.includes(draft.model) ? draft.model : ''}
        onChange={event => edit({ model: event.target.value })}>
        <option value="" disabled>{copy.catalog}</option>
        {models.map(model => <option key={model} value={model}>{model}</option>)}
      </select>}
      <div className={css.actionRow}>
        <button type="button" className={css.actionBtn} data-prism-enhancer-fetch="" disabled={!available || !!busy}
          aria-busy={busy === 'fetch-models'} onClick={() => void run('fetch-models')}>{translatePrism(locale, 'suggesterFetchModelsBtn')}</button>
        <button type="button" className={css.actionBtn} data-prism-enhancer-test="" disabled={!available || !!busy}
          aria-busy={busy === 'test-connection'} onClick={() => void run('test-connection')}>{copy.test}</button>
      </div>
      <label className={css.row}>{copy.context}
        <input type="checkbox" data-prism-enhancer-context="" disabled={configuring} checked={draft.includeRecentContext}
          onChange={event => edit({ includeRecentContext: event.target.checked })} />
      </label>
      <label className={css.row}>{copy.turns}
        <input type="number" className={css.textInput} min="1" max="10" data-prism-enhancer-turns="" disabled={configuring}
          value={draft.recentContextCount} onChange={event => edit({ recentContextCount: Math.max(1, Math.min(10, Number(event.target.value) || 1)) })} />
      </label>
    </>}
    <div className={css.customCssActions}>
      {draft && <button type="button" data-prism-enhancer-save="" disabled={configuring} onClick={() => void run('save-config')}>{copy.save}</button>}
      <button type="button" data-prism-enhancer-load="" disabled={configuring} onClick={() => void run('get-config')}>{copy.load}</button>
    </div>
    {result ? (!result.ok ? <HumanErrorCard
      locale={locale}
      error={errorSource ?? result}
      dataAttributes={{ 'data-prism-enhancer-status': '' }}
      onRetry={retry}
      onDismiss={dismissError}
    /> : <p role="status" data-prism-enhancer-status="">
      {'models' in result ? [result.probeOnly && copy.probeOnly, result.probeOnly && result.protocol,
          copy.loaded + ': ' + result.models.length, result.latencyMs + ' ms'].filter(Boolean).join(' · ')
          : 'model' in result ? [copy.connected, result.model, result.protocol, result.latencyMs + ' ms', result.reply].filter(Boolean).join(' · ')
            : copy.saved}
    </p>) : null}
  </fieldset>
}
