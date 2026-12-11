import { useEffect, useRef, useState } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import {
  evaluateWeCondition, type SceneProperty, type ScenePropertyValue, type ScenePropertyValues,
} from '../../shared/wallpaper-scene-properties.mjs'
import { callPrismApi } from '../runtime/prism-api.ts'
import css from './PrismSettings.module.css'

const copy: Record<PrismLocaleCode, readonly [string, string, string, string, string]> = {
  'zh-CN': ['场景参数', '应用', '恢复默认', '无法更新场景参数', '已保存。场景播放后生效。'],
  'zh-TW': ['場景參數', '套用', '還原預設', '無法更新場景參數', '已儲存。場景播放後生效。'],
  en: ['Scene properties', 'Apply', 'Reset defaults', 'Could not update scene properties', 'Saved. Applies when the scene plays.'],
  ja: ['シーンのプロパティ', '適用', '初期値に戻す', 'シーンのプロパティを更新できません', '保存しました。シーン再生時に適用されます。'],
  ko: ['장면 속성', '적용', '기본값 복원', '장면 속성을 업데이트할 수 없습니다', '저장했습니다. 장면 재생 시 적용됩니다.'],
  es: ['Propiedades de la escena', 'Aplicar', 'Restablecer valores', 'No se pudieron actualizar las propiedades', 'Guardado. Se aplica al reproducir la escena.'],
  fr: ['Propriétés de la scène', 'Appliquer', 'Rétablir les valeurs', 'Impossible de mettre à jour les propriétés', 'Enregistré. Les valeurs seront appliquées à la lecture.'],
  de: ['Szeneneigenschaften', 'Anwenden', 'Standardwerte', 'Szeneneigenschaften konnten nicht aktualisiert werden', 'Gespeichert. Wird bei der Wiedergabe angewendet.'],
  tr: ['Sahne özellikleri', 'Uygula', 'Varsayılanları geri yükle', 'Sahne özellikleri güncellenemedi', 'Kaydedildi. Sahne oynatıldığında uygulanır.'],
}

interface SceneState {
  ok?: boolean
  applied?: boolean
  properties?: SceneProperty[]
  values?: ScenePropertyValues
  revision?: string
  bakeAvailable?: boolean
  cachedRecording?: boolean
  liveAvailable?: boolean
  nativeOverrides?: boolean
}

const bakeCopy: Record<PrismLocaleCode, string> = {
  'zh-CN': '录制 15 秒并用作壁纸', 'zh-TW': '錄製 15 秒並用作桌布', en: 'Record 15 seconds and set as wallpaper',
  ja: '15 秒録画して壁紙に設定', ko: '15초 녹화하여 배경화면으로 설정', es: 'Grabar 15 segundos y usar como fondo',
  fr: 'Enregistrer 15 secondes et définir comme fond', de: '15 Sekunden aufnehmen und als Hintergrund setzen',
  tr: '15 saniye kaydet ve duvar kâğıdı yap',
}

const resumeCopy: Record<PrismLocaleCode, string> = {
  'zh-CN': '切回实时场景', 'zh-TW': '切回即時場景', en: 'Switch back to live scene',
  ja: 'ライブシーンに戻す', ko: '실시간 장면으로 돌아가기', es: 'Volver a la escena en directo',
  fr: 'Revenir à la scène en direct', de: 'Zur Live-Szene zurückkehren', tr: 'Canlı sahneye dön',
}

const recordingCopy: Record<PrismLocaleCode, string> = {
  'zh-CN': '使用已有录制', 'zh-TW': '使用已有錄製', en: 'Use existing recording',
  ja: '保存済みの録画を使う', ko: '기존 녹화 사용', es: 'Usar la grabación existente',
  fr: 'Utiliser l’enregistrement existant', de: 'Vorhandene Aufnahme verwenden', tr: 'Mevcut kaydı kullan',
}

const importCopy: Record<PrismLocaleCode, string> = {
  'zh-CN': '导入 Wallpaper Engine 参数', 'zh-TW': '匯入 Wallpaper Engine 參數', en: 'Import Wallpaper Engine properties',
  ja: 'Wallpaper Engine の設定を読み込む', ko: 'Wallpaper Engine 속성 가져오기', es: 'Importar propiedades de Wallpaper Engine',
  fr: 'Importer les propriétés de Wallpaper Engine', de: 'Wallpaper-Engine-Eigenschaften importieren',
  tr: 'Wallpaper Engine özelliklerini içe aktar',
}

const cancelCopy: Record<PrismLocaleCode, string> = {
  'zh-CN': '取消录制', 'zh-TW': '取消錄製', en: 'Cancel recording', ja: '録画をキャンセル', ko: '녹화 취소',
  es: 'Cancelar grabación', fr: 'Annuler l’enregistrement', de: 'Aufnahme abbrechen', tr: 'Kaydı iptal et',
}

function SceneField({ property, value, edit }: {
  property: SceneProperty
  value: ScenePropertyValue
  edit(value: ScenePropertyValue): void
}) {
  if (property.isDivider) return <hr />
  if (property.isDisplayOnly) return <div className={css.rowHint}>{property.text}</div>
  let input
  if (property.type === 'bool') {
    input = <input type="checkbox" checked={value === true} onChange={event => edit(event.currentTarget.checked)} />
  } else if (property.type === 'combo') {
    const options = property.options ?? []
    input = <select value={options.findIndex(option => option.value === value)}
      onChange={event => edit(options[Number(event.currentTarget.value)]?.value ?? null)}>
      {options.map((option, index) => <option key={index} value={index}>{option.label}</option>)}
    </select>
  } else if (property.type === 'slider') {
    input = <><input type="range" min={property.min ?? undefined} max={property.max ?? undefined} step={property.step ?? undefined}
      value={Number(value)} onChange={event => edit(event.currentTarget.valueAsNumber)} /><output>{value}</output></>
  } else {
    input = <input type={property.type === 'color' ? 'color' : 'text'} value={String(value ?? '')} maxLength={512}
      onChange={event => edit(event.currentTarget.value)} />
  }
  return <label className={css.rowHint} data-prism-scene-property={property.key}>
    <span>{property.label}</span> {input}
  </label>
}

export function WallpaperSceneProperties({ id, mediaPath, locale, onSaved, onBake, onResume, onApplyRecording }: {
  id: string
  mediaPath: string
  locale: PrismLocaleCode
  onSaved(revision: string): void
  onBake?: () => Promise<void>
  onResume?: () => Promise<void>
  onApplyRecording?: () => Promise<void>
}) {
  const [label, apply, reset, error, deferred] = copy[locale]
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<SceneState>()
  const [draft, setDraft] = useState<ScenePropertyValues>({})
  const [saving, setSaving] = useState(false)
  const [baking, setBaking] = useState(false)
  const [changingPlayback, setChangingPlayback] = useState(false)
  const [progress, setProgress] = useState(0)
  const [canCancel, setCanCancel] = useState(false)
  const mutation = useRef<AbortController>()
  useEffect(() => () => mutation.current?.abort(), [])
  useEffect(() => {
    if (!baking) return
    const request = new AbortController()
    let timer: number | undefined
    const poll = async () => {
      try {
        const result = await callPrismApi<{ active?: boolean; progress?: number }>('/prism-api/wallpaper/rpc', {
          body: { action: 'bake-scene-status', params: { id } }, signal: request.signal,
        })
        if (!request.signal.aborted) {
          setProgress(result.progress ?? 0)
          setCanCancel(result.active === true)
        }
      } catch { /* Next poll can recover a dropped status read. */ }
      if (!request.signal.aborted) timer = window.setTimeout(poll, 500)
    }
    void poll()
    return () => { request.abort(); window.clearTimeout(timer) }
  }, [baking, id])
  const startBake = async () => {
    if (!onBake || baking) return
    setBaking(true); setProgress(0)
    try { await onBake() }
    catch { setStatus(error) }
    finally { setBaking(false); setCanCancel(false) }
  }
  const cancelBake = () => {
    void callPrismApi('/prism-api/wallpaper/rpc', { body: { action: 'cancel-scene-bake', params: { id } } })
      .catch(() => setStatus(error))
  }
  const changePlayback = async (action: () => Promise<void>) => {
    if (changingPlayback) return
    setChangingPlayback(true)
    setStatus('')
    try { await action() }
    catch { setStatus(error) }
    finally { setChangingPlayback(false) }
  }
  const [status, setStatus] = useState('')
  useEffect(() => {
    if (!open) return
    const request = new AbortController()
    setState(undefined); setStatus('')
    void callPrismApi<SceneState>('/prism-api/wallpaper/rpc', {
      body: { action: 'get-scene-properties', params: { id, lang: locale } }, signal: request.signal,
    }).then(result => {
      if (request.signal.aborted) return
      if (!result.ok) throw new Error()
      setState(result); setDraft(result.values ?? {})
    }).catch(() => { if (!request.signal.aborted) setStatus(error) })
    return () => request.abort()
  }, [open, id, mediaPath, locale, error])
  const mutate = (action: 'set-scene-properties' | 'reset-scene-properties' | 'import-scene-properties') => {
    if (mutation.current) return
    const request = new AbortController()
    mutation.current = request
    setSaving(true)
    void callPrismApi<SceneState>('/prism-api/wallpaper/rpc', {
      body: { action, params: { id, lang: locale, values: draft, expectedRevision: state?.revision } }, signal: request.signal,
    }).then(result => {
      if (request.signal.aborted) return
      if (!result.ok || !result.revision) throw new Error()
      setState(result); setDraft(result.values ?? {}); onSaved(result.revision)
      setStatus(result.applied === false ? deferred : '')
    }).catch(() => { if (!request.signal.aborted) setStatus(error) })
      .finally(() => { if (!request.signal.aborted) { mutation.current = undefined; setSaving(false) } })
  }
  return <div data-prism-scene-properties="">
    <button type="button" className={css.actionBtn} aria-expanded={open} disabled={saving || baking || changingPlayback}
      onClick={() => setOpen(value => !value)}>{label}</button>
    {open && <>
      {state && <fieldset disabled={saving || baking || changingPlayback} className={css.wbCard}>
        {state.properties?.filter(property => evaluateWeCondition(property.condition, draft)).map(property =>
          <SceneField key={property.key} property={property} value={draft[property.key] ?? property.value}
            edit={value => setDraft(previous => ({ ...previous, [property.key]: value }))} />)}
        <div className={css.actionRow}>
          <button type="button" className={css.actionBtn} onClick={() => mutate('set-scene-properties')}>{apply}</button>
          <button type="button" className={css.actionBtn} onClick={() => mutate('reset-scene-properties')}>{reset}</button>
          {state.nativeOverrides && <button type="button" className={css.actionBtn} onClick={() => mutate('import-scene-properties')}>
            {importCopy[locale]}
          </button>}
          {state.bakeAvailable && onBake && <button type="button" className={css.actionBtn} onClick={() => { void startBake() }}>
            {bakeCopy[locale]}
          </button>}
          {state.cachedRecording && onApplyRecording && <button type="button" className={css.actionBtn}
            onClick={() => { void changePlayback(onApplyRecording) }}>{recordingCopy[locale]}</button>}
          {state.liveAvailable && onResume && <button type="button" className={css.actionBtn} onClick={() => { void changePlayback(onResume) }}>
            {resumeCopy[locale]}
          </button>}
        </div>
      </fieldset>}
      {baking && <div className={css.actionRow}>
        <progress aria-label={bakeCopy[locale]} max={100} value={progress} />
        <button type="button" className={css.actionBtn} disabled={!canCancel} onClick={cancelBake}>{cancelCopy[locale]}</button>
      </div>}
      {status && <div role="status" className={css.wbStatus}>{status}</div>}
    </>}
  </div>
}
