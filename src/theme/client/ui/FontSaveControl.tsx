import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import css from './PrismSettings.module.css'

// Dock appearance field-local feedback, adapted for Harness and the Prism form.
const messages: Record<PrismLocaleCode, readonly [string,string,string,string,string,string,string,string]> = {
  'zh-CN': ['未保存','正在保存…','保存失败，草稿已保留。','字体名称无效，未保存。','字体已在其他位置更改。','重试','保留我的字体','使用最新值'],
  'zh-TW': ['未儲存','儲存中…','儲存失敗，已保留草稿。','字型名稱無效，未儲存。','字型已在其他位置變更。','重試','保留我的字型','使用最新值'],
  en: ['Unsaved','Saving…','Save failed. Draft retained.','Invalid font name. Not saved.','Font changed elsewhere.','Retry','Keep mine','Use latest'],
  ja: ['未保存','保存中…','保存できません。下書きは保持されます。','フォント名が無効なため未保存です。','別の場所でフォントが変更されました。','再試行','自分の設定を保存','最新の値を使用'],
  ko: ['저장 안 됨','저장 중…','저장하지 못했습니다. 초안은 유지됩니다.','글꼴 이름이 잘못되어 저장하지 않았습니다.','다른 곳에서 글꼴을 변경했습니다.','다시 시도','내 설정 유지','최신 값 사용'],
  es: ['Sin guardar','Guardando…','Error al guardar. Se conserva el borrador.','Fuente no válida. No se guardó.','La fuente cambió en otro lugar.','Reintentar','Usar mi fuente','Usar la más reciente'],
  fr: ['Non enregistré','Enregistrement…','Échec. Brouillon conservé.','Nom de police incorrect. Non enregistré.','Police modifiée ailleurs.','Réessayer','Garder ma police','Utiliser la dernière valeur'],
  de: ['Ungespeichert','Speichern…','Speichern fehlgeschlagen. Entwurf beibehalten.','Ungültiger Schriftname. Nicht gespeichert.','Schrift wurde anderweitig geändert.','Erneut versuchen','Meine übernehmen','Aktuelle übernehmen'],
  tr: ['Kaydedilmedi','Kaydediliyor…','Kaydedilemedi. Taslak korundu.','Geçersiz yazı tipi adı. Kaydedilmedi.','Yazı tipi başka bir yerde değiştirildi.','Yeniden dene','Benimkini tut','Son değeri kullan'],
}

type Status = 'clean' | 'dirty' | 'saving' | 'failed' | 'invalid' | 'conflict'
export function FontSaveControl({locale, status, commit, discard}: {
  locale: PrismLocaleCode; status: Status; commit: () => void; discard?: (() => void) | undefined
}) {
  if (status === 'clean') return null
  const [dirty,saving,failed,invalid,conflict,retry,keep,latest] = messages[locale]
  const issue = status === 'invalid' || status === 'failed' || status === 'conflict'
  return <span data-prism-font-save={status} className={css.actionRow}>
    <span className={issue ? css.warnMsg : css.statusMsg} role={issue ? 'alert' : 'status'}>
      {({ dirty, saving, failed, invalid, conflict })[status]}
    </span>
    {status !== 'invalid' && status !== 'saving' && <button type="button" className={css.actionBtn}
      aria-keyshortcuts="Control+s Meta+s" onMouseDown={event => event.preventDefault()} onClick={commit}>
      {status === 'failed' ? retry : status === 'conflict' ? keep : translatePrism(locale,'organizationSave')}
    </button>}
    {discard && issue && <button type="button" className={css.actionBtn} onMouseDown={event => event.preventDefault()} onClick={discard}>{latest}</button>}
  </span>
}
