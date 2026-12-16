import { useEffect, useId, useRef, useState } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import type { PrismSettings } from '../../shared/schema.ts'
import { CSS_TEMPLATE_COPY, CUSTOM_CSS_TEMPLATE } from './custom-css-template.ts'
import { HumanErrorCard } from './HumanErrorCard.tsx'
import css from './PrismSettings.module.css'

const COPY: Record<PrismLocaleCode, readonly [string, string, string, string, string]> = {
  'zh-CN': ['自定义 CSS', '本地样式即时预览。保存时使用上游清理器移除远程导入及危险表达式；升级保留文件。', '保存样式', '重新载入', '本地样式已保存'],
  'zh-TW': ['自訂 CSS', '本機樣式即時預覽。儲存時使用上游清理器移除遠端匯入及危險運算式；升級保留檔案。', '儲存樣式', '重新載入', '本機樣式已儲存'],
  en: ['Custom CSS', 'Preview local styles. The upstream sanitizer removes remote imports and unsafe expressions when saving; upgrades preserve the file.', 'Save styles', 'Reload', 'Local styles saved'],
  ja: ['カスタム CSS', 'ローカルスタイルを反映します。上流の検証で外部参照や危険な式を除去し、更新後も保存します。', 'スタイルを保存', '再読み込み', 'ローカルスタイルを保存しました'],
  ko: ['사용자 CSS', '로컬 스타일을 적용합니다. 원본 검증기로 외부 가져오기와 위험한 식을 제거하고 업데이트 후에도 파일을 보존합니다.', '스타일 저장', '새로 고침', '로컬 스타일을 저장했습니다'],
  es: ['CSS personalizado', 'Vista previa local. El saneador original elimina importaciones remotas y expresiones peligrosas. Las actualizaciones conservan el archivo.', 'Guardar estilos', 'Recargar', 'Estilos locales guardados'],
  fr: ['CSS personnalisé', 'Aperçu local. Le filtre amont retire les imports distants et expressions dangereuses. Le fichier est conservé après mise à jour.', 'Enregistrer', 'Recharger', 'Styles locaux enregistrés'],
  de: ['Eigenes CSS', 'Lokale Vorschau. Der Originalfilter entfernt entfernte Importe und gefährliche Ausdrücke. Die Datei bleibt bei Updates erhalten.', 'Stile speichern', 'Neu laden', 'Lokale Stile gespeichert'],
  tr: ['Özel CSS', 'Yerel önizleme. Kaynak temizleyici uzak içe aktarmaları ve tehlikeli ifadeleri kaldırır. Güncellemeler dosyayı korur.', 'Stilleri kaydet', 'Yenile', 'Yerel stiller kaydedildi'],
}

interface CssState { ok: boolean; status: string; css: string; revision: string; blockedImports: number; blockedRemoteUrls: number; blockedDangerousExprs: number }

function isCssState(value: unknown): value is CssState {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const state = value as Partial<CssState>
  return state.ok === true
    && typeof state.css === 'string'
    && typeof state.revision === 'string'
    && typeof state.status === 'string'
    && ['active', 'empty', 'missing'].includes(state.status)
    && typeof state.blockedImports === 'number'
    && typeof state.blockedRemoteUrls === 'number'
    && typeof state.blockedDangerousExprs === 'number'
}

function cssErrorState(value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const state = value as Record<string, unknown>
    return state.ok === false ? value : { ...state, ok: false, code: 'invalid_response' }
  }
  return { code: 'invalid_response' }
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
  const lastFailed = useRef<'load' | 'save'>('load')
  const id = useId()
  const copy = COPY[locale]
  const [insertLabel, templateHint, discardPrompt] = CSS_TEMPLATE_COPY[locale]
  const canInsert = !busy && !!saved?.revision && saved.css === '' && text === ''
  const reload = () => {
    if (saved && text !== saved.css && !window.confirm(discardPrompt)) return false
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
  const save = async () => {
    if (busy || !saved?.revision) return
    const write = new AbortController()
    request.current = write; setBusy(true); setResult(''); setErrorValue(undefined)
    try {
      const state = await callPrismApi<CssState>('/prism-api/custom-css', { body: { css: text, revision: saved.revision }, signal: write.signal })
      if (!isCssState(state)) {
        if (active.current && !write.signal.aborted) {
          lastFailed.current = 'save'
          setErrorValue(cssErrorState(state))
          setResult('error')
        }
        return
      }
      window.dispatchEvent(new CustomEvent('dsh:prism:custom-css-changed'))
      if (!active.current || write.signal.aborted) return
      setText(state.css); setSaved(state); setResult('saved'); setErrorValue(undefined)
      setRemoved(state.blockedImports + state.blockedRemoteUrls + state.blockedDangerousExprs)
    } catch (error: unknown) {
      if (active.current && !write.signal.aborted) {
        lastFailed.current = 'save'
        setErrorValue(error)
        setResult('error')
      }
    }
    finally { if (active.current && !write.signal.aborted) setBusy(false) }
  }
  const retry = () => {
    if (busy) return
    if (lastFailed.current === 'save') { void save(); return }
    reload()
  }
  const dismissError = () => { setResult(''); setErrorValue(undefined) }
  return <fieldset className={css.customCssEditor} data-prism-custom-css-editor="">
    <legend>{copy[0]}</legend><p className={css.rowHint}>{copy[1]}</p>
    <label className={css.row}><span className={css.rowTitle}>{copy[0]}</span><input type="checkbox" data-prism-custom-css-enabled=""
      data-prism-setting="customCss" data-prism-setting-value={settings.customCss}
      checked={settings.customCss === 'on'} onChange={event => setField('customCss', event.target.checked ? 'on' : 'off')} /></label>
    <label htmlFor={id}>custom.css · 256 KiB</label>
    <textarea id={id} data-prism-custom-css-source="" value={text} spellCheck={false} disabled={busy || !saved?.revision}
      onChange={event => { setText(event.target.value); setResult(''); setErrorValue(undefined) }} />
    <div className={css.customCssActions} style={{ flexWrap: 'wrap' }}>
      <button type="button" data-prism-custom-css-save="" disabled={busy || !saved?.revision} onClick={() => { void save() }}>{copy[2]}</button>
      <button type="button" data-prism-custom-css-template="" data-testid="prism-custom-css-template" disabled={!canInsert}
        aria-describedby={`${id}-template`} onClick={() => { setText(CUSTOM_CSS_TEMPLATE); setResult(''); setErrorValue(undefined) }}>{insertLabel}</button>
      <button type="button" data-prism-custom-css-reload="" disabled={busy} onClick={reload}>{copy[3]}</button>
    </div>
    <p id={`${id}-template`} className={css.rowHint}>{templateHint}</p>
    {result === 'error' ? <HumanErrorCard
      locale={locale}
      error={errorValue ?? { code: 'invalid_response' }}
      dataAttributes={{ 'data-prism-custom-css-status': '' }}
      onRetry={retry}
      onDismiss={dismissError}
    /> : result === 'saved' ? <p role="status" data-prism-custom-css-status="">
      {`${copy[4]}${removed ? ` · ${removed}` : ''}`}
    </p> : null}
  </fieldset>
}
