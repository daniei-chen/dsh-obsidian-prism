import { useEffect, useId, useRef, useState } from 'react'
import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import { createPrismSettingsWindowSync, type PrismSettingsWindowSync } from '../runtime/settings-window-sync.ts'
import { enhancerCopy } from './enhancer-settings-copy.ts'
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
type Action = 'get-config' | 'save-config' | 'fetch-models' | 'test-connection'
type Reply = ({ ok: false; reason?: string; code?: string; error: string } & Partial<Settings>) | ({ ok: true } & (
  Settings | { models: string[]; latencyMs: number; protocol?: string } | { model: string; protocol: string; latencyMs: number; reply?: string }
))

export function EnhancerSettings({ locale, onSetup }: { locale: PrismLocaleCode; onSetup?: () => void }) {
  const [settings, setSettings] = useState<Settings>()
  const [models, setModels] = useState<string[]>([])
  const [busy, setBusy] = useState<Action>()
  const [result, setResult] = useState<Reply & { probeOnly?: boolean }>()
  const request = useRef<AbortController | undefined>(undefined)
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
  const failure = translatePrism(locale, 'operationError')
  const peers = useRef<PrismSettingsWindowSync | undefined>(undefined)
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    const markChanged = () => {
      setChanged(true)
      setModels([])
      setResult(undefined)
    }
    const sync = createPrismSettingsWindowSync(window, areas => {
      if (areas?.includes('thought')) markChanged()
    }, markChanged)
    peers.current = sync
    return () => { request.current?.abort(); sync.dispose(); peers.current = undefined }
  }, [])

  const edit = (change: Partial<Config>) => {
    if (!settings || configuring) return
    if (change.profileId !== undefined || change.model !== undefined) {
      request.current?.abort()
      request.current = undefined
      setBusy(undefined)
      if (change.profileId !== undefined) setModels([])
    }
    setResult(undefined)
    setSettings({ ...settings, config: { ...settings.config, ...change } })
  }

  const run = async (action: Action) => {
    const query = action === 'fetch-models' || action === 'test-connection'
    if (configuring || (query && (!available || request.current))) return
    if (action !== 'get-config' && !settings) return
    // An explicit reload or save supersedes any pending query, even for the same profile ID.
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setBusy(action)
    setResult(undefined)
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
        if (response.code === 'settings-conflict' && response.revision && response.profiles && draft) {
          setSettings({ ...response, config: draft, revision: response.revision, profiles: response.profiles })
          setChanged(true)
          setModels([])
        } else setResult(response)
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
        setSettings({ ...response, activeProfileId })
        setChanged(false)
        setModels([])
        if (action === 'save-config') {
          setResult(response)
          peers.current?.publish(['enhancer'])
          window.dispatchEvent(new CustomEvent('dsh:prism:enhancer-changed'))
        }
      } else throw new Error(failure)
    } catch {
      if (!controller.signal.aborted) setResult({ ok: false, reason: 'request-failed', error: '' })
    } finally {
      if (request.current === controller) {
        request.current = undefined
        setBusy(undefined)
      }
    }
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
    {result && <p role={result.ok ? 'status' : 'alert'} data-prism-enhancer-status="">
      {!result.ok ? result.error || failure
        : 'models' in result ? [result.probeOnly && copy.probeOnly, result.probeOnly && result.protocol,
          copy.loaded + ': ' + result.models.length, result.latencyMs + ' ms'].filter(Boolean).join(' · ')
          : 'model' in result ? [copy.connected, result.model, result.protocol, result.latencyMs + ' ms', result.reply].filter(Boolean).join(' · ')
            : copy.saved}
    </p>}
  </fieldset>
}
