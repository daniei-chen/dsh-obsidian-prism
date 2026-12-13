import { useEffect, useRef, useState } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { translatePrism } from '../../shared/i18n.ts'
import { callPrismApi } from '../runtime/prism-api.ts'
import css from './PrismSettings.module.css'

const COPY: Record<PrismLocaleCode, readonly string[]> = {
  'zh-CN': ['提示词增强', '复用思考翻译的端点配置；独立选择模型。点击输入栏的增强按钮才会请求，原稿可还原。', '端点配置', '模型', '带入最近对话', '最近轮数', '保存', '已保存', '请先在思考翻译中添加端点配置'],
  'zh-TW': ['提示詞增強', '共用思考翻譯的端點設定；模型獨立。點擊輸入列按鈕才會請求，可還原草稿。', '端點設定', '模型', '帶入最近對話', '最近輪數', '儲存', '已儲存', '請先在思考翻譯中加入端點'],
  en: ['Prompt enhancer', 'Reuse a Thought translator endpoint with a separate model. Only an explicit Enhance click sends a request; the original draft can be restored.', 'Endpoint profile', 'Model', 'Include recent context', 'Recent turns', 'Save', 'Saved', 'Add an endpoint in Thought translator first'],
  ja: ['プロンプト改善', '思考翻訳の接続先を共有し、モデルは個別に選択します。明示操作でのみ送信し、元の下書きを復元できます。', '接続先', 'モデル', '最近の会話を含める', '会話数', '保存', '保存しました', '思考翻訳で接続先を追加してください'],
  ko: ['프롬프트 개선', '생각 번역의 연결을 공유하고 모델은 별도로 선택합니다. 명시적 클릭으로만 요청하며 초안을 복원할 수 있습니다.', '연결 프로필', '모델', '최근 대화 포함', '최근 턴', '저장', '저장됨', '생각 번역에서 연결을 먼저 추가하세요'],
  es: ['Mejorar prompt', 'Comparte la conexión del traductor con un modelo independiente. Solo se envía al pulsar Mejorar y se puede restaurar el borrador.', 'Conexión', 'Modelo', 'Incluir contexto reciente', 'Turnos recientes', 'Guardar', 'Guardado', 'Añade primero una conexión en el traductor'],
  fr: ['Améliorer le prompt', 'Réutilisez la connexion du traducteur avec un modèle distinct. Envoi sur action explicite et restauration du brouillon.', 'Connexion', 'Modèle', 'Contexte récent', 'Échanges récents', 'Enregistrer', 'Enregistré', 'Ajoutez une connexion dans le traducteur'],
  de: ['Prompt verbessern', 'Übersetzungsendpunkt mit separatem Modell verwenden. Nur ein bewusster Klick sendet eine Anfrage; der Entwurf bleibt wiederherstellbar.', 'Verbindung', 'Modell', 'Letzten Kontext einbeziehen', 'Letzte Runden', 'Speichern', 'Gespeichert', 'Zuerst eine Verbindung im Übersetzer hinzufügen'],
  tr: ['İstemi geliştir', 'Çevirinin bağlantısını ayrı modelle kullanır. Yalnızca açık bir tıklama istek gönderir; özgün taslak geri yüklenebilir.', 'Bağlantı', 'Model', 'Son bağlamı ekle', 'Son turlar', 'Kaydet', 'Kaydedildi', 'Önce çeviriye bir bağlantı ekleyin'],
}
const LOAD: Record<PrismLocaleCode, string> = {
  'zh-CN': '载入增强设置', 'zh-TW': '載入增強設定', en: 'Load enhancer settings', ja: '改善設定を読み込む', ko: '개선 설정 불러오기',
  es: 'Cargar ajustes de mejora', fr: 'Charger les réglages d’amélioration', de: 'Optimierungseinstellungen laden', tr: 'İyileştirme ayarlarını yükle',
}
interface State { ok: boolean; revision: string; config: { profileId: string; model: string; includeRecentContext: boolean; recentContextCount: number }; profiles: { id: string; name: string; model: string }[] }

export function EnhancerSettings({ locale }: { locale: PrismLocaleCode }) {
  const [state, setState] = useState<State>()
  const [draft, setDraft] = useState<State['config']>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'saved' | 'error' | ''>('')
  const request = useRef<AbortController>()
  const copy = COPY[locale]
  useEffect(() => () => request.current?.abort(), [])
  const load = () => {
    if (busy) return
    const read = new AbortController(); request.current = read; setBusy(true)
    void callPrismApi<State>('/prism-api/enhancer/rpc', { body: { action: 'get-config' }, signal: read.signal }).then(value => {
      if (read.signal.aborted) return
      if (!value.ok) throw new Error('Unavailable enhancer')
      setState(value); setDraft(value.config); setResult('')
    }).catch(() => { if (!read.signal.aborted) setResult('error') }).finally(() => { if (!read.signal.aborted) setBusy(false) })
  }
  const save = async () => {
    if (!state || !draft || busy) return
    const write = new AbortController(); request.current = write; setBusy(true); setResult('')
    try {
      const value = await callPrismApi<State>('/prism-api/enhancer/rpc', { body: { action: 'save-config', params: { ...draft, expectedRevision: state.revision } }, signal: write.signal })
      if (!value.ok) throw new Error('Settings conflict')
      if (write.signal.aborted) return
      setState(value); setDraft(value.config); setResult('saved')
      window.dispatchEvent(new CustomEvent('dsh:prism:enhancer-changed'))
    } catch { if (!write.signal.aborted) setResult('error') }
    finally { if (!write.signal.aborted) setBusy(false) }
  }
  return <fieldset className={css.customCssEditor} data-prism-enhancer-settings="">
    <legend>{copy[0]}</legend><p className={css.rowHint}>{copy[1]}</p>
    {draft && <><label className={css.row}>{copy[2]}<select className={css.select} data-prism-enhancer-profile="" disabled={busy} value={draft.profileId}
      onChange={event => setDraft(value => value && ({ ...value, profileId: event.target.value }))}>
      <option value="">{state?.profiles.length ? (locale.startsWith('zh') ? '跟随当前端点' : 'Use active endpoint') : copy[8]}</option>{state?.profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
    </select></label>
    <label className={css.row}>{copy[3]}<input className={css.textInput} data-prism-enhancer-model="" disabled={busy} value={draft.model}
      onChange={event => setDraft(value => value && ({ ...value, model: event.target.value }))} /></label>
    <label className={css.row}>{copy[4]}<input type="checkbox" data-prism-enhancer-context="" disabled={busy} checked={draft.includeRecentContext}
      onChange={event => setDraft(value => value && ({ ...value, includeRecentContext: event.target.checked }))} /></label>
    <label className={css.row}>{copy[5]}<input type="number" className={css.textInput} min="1" max="10" data-prism-enhancer-turns="" disabled={busy} value={draft.recentContextCount}
      onChange={event => setDraft(value => value && ({ ...value, recentContextCount: Math.max(1, Math.min(10, Number(event.target.value) || 1)) }))} /></label></>}
    <div className={css.customCssActions}>{draft && <button type="button" data-prism-enhancer-save="" disabled={busy} onClick={() => { void save() }}>{copy[6]}</button>}
      <button type="button" data-prism-enhancer-load="" disabled={busy} onClick={load}>{LOAD[locale]}</button></div>
    {result && <p role={result === 'error' ? 'alert' : 'status'} data-prism-enhancer-status="">{result === 'error' ? translatePrism(locale, 'operationError') : copy[7]}</p>}
  </fieldset>
}
