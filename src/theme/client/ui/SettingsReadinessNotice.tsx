import type { PrismStoreState } from '../store.ts'
import { translatePrism } from '../../shared/i18n.ts'
import css from './SettingsReadinessNotice.module.css'

export function SettingsReadinessNotice({
  locale,
  status,
  hasConfirmedValue,
  retryable = false,
  onRetry,
}: {
  locale: PrismStoreState['localeCode']
  status: Exclude<PrismStoreState['settingsStatus'], 'ready'>
  hasConfirmedValue: boolean
  retryable?: boolean
  onRetry?: () => void
}) {
  const titleKey = status === 'loading' ? 'settingsLoadingTitle'
    : status === 'unavailable' ? 'settingsUnavailableTitle'
      : status === 'invalid' ? 'settingsInvalidTitle' : 'settingsReadErrorTitle'
  const descriptionKey = hasConfirmedValue ? 'settingsReadPaused'
    : status === 'loading' ? 'settingsLoadingDesc'
      : status === 'unavailable' ? 'settingsUnavailableDesc'
        : 'settingsReadErrorDesc'
  return <section className={css.notice} role={status === 'error' || status === 'invalid' || status === 'unavailable' ? 'alert' : 'status'}
    data-prism-settings-readiness={status} aria-live="polite">
    <strong>{translatePrism(locale, titleKey)}</strong>
    <p>{translatePrism(locale, descriptionKey)}</p>
    {retryable && onRetry && <button type="button" onClick={onRetry}>{translatePrism(locale, 'settingsRetry')}</button>}
  </section>
}
