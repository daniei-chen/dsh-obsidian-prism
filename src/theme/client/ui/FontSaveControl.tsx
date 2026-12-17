import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import { CUSTOM_FONT_SAVE_COPY, type CustomFontSaveState } from './custom-assets-copy.ts'
import css from './PrismSettings.module.css'

export function FontSaveControl({locale, status, commit, discard}: {
  locale: PrismLocaleCode; status: CustomFontSaveState; commit: () => void; discard?: (() => void) | undefined
}) {
  if (status === 'clean') return null
  const copy = CUSTOM_FONT_SAVE_COPY[locale]
  const issue = status === 'invalid' || status === 'failed' || status === 'conflict'
  return <span data-prism-font-save={status} className={css.actionRow} aria-busy={status === 'saving' || undefined}>
    <span className={issue ? css.warnMsg : css.statusMsg} role={issue ? 'alert' : 'status'} aria-live="polite">
      {copy[status]}
    </span>
    {status !== 'invalid' && status !== 'saving' && <button type="button" className={css.actionBtn}
      aria-keyshortcuts="Control+s Meta+s" onMouseDown={event => event.preventDefault()} onClick={commit}>
      {status === 'failed' ? copy.retry : status === 'conflict' ? copy.keep : translatePrism(locale,'organizationSave')}
    </button>}
    {discard && issue && <button type="button" className={css.actionBtn} onMouseDown={event => event.preventDefault()} onClick={discard}>{copy.latest}</button>}
  </span>
}
