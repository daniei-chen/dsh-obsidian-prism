import { useMemo, useState, type MouseEvent } from 'react'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import {
  humanErrorActionLabel,
  humanErrorCloseLabel,
  HUMAN_ERROR_LIMITS,
  projectHumanError,
  sanitizeHumanErrorText,
  type ProjectedHumanError,
} from '../../shared/human-error.ts'
import css from './HumanErrorCard.module.css'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isErrorObject(value: unknown): boolean {
  return value instanceof Error || Object.prototype.toString.call(value) === '[object Error]'
}

function safeGet(record: Record<string, unknown>, key: string): unknown {
  try {
    return record[key]
  } catch {
    return undefined
  }
}

function hasHumanError(value: unknown, depth = 0): boolean {
  if (depth > 4 || value === null || typeof value !== 'object') return false
  if (Array.isArray(value)) return value.slice(0, 4).some(item => hasHumanError(item, depth + 1))
  const record = value as Record<string, unknown>
  if (isRecord(safeGet(record, 'humanError'))) return true
  for (const key of ['error', 'cause', 'data', 'response', 'details', 'result']) {
    if (hasHumanError(safeGet(record, key), depth + 1)) return true
  }
  return false
}

function structuredMessage(value: unknown): string {
  if (!isRecord(value) || isErrorObject(value)) return ''
  for (const key of ['error', 'upstreamMessage', 'detail'] as const) {
    const raw = safeGet(value, key)
    if (typeof raw !== 'string') continue
    const safe = sanitizeHumanErrorText(raw, HUMAN_ERROR_LIMITS.why)
    if (safe) return safe
  }
  return ''
}

function projectCardError(value: unknown, locale: PrismLocaleCode): ProjectedHumanError {
  const projected = projectHumanError(value, locale)
  if (projected.code !== 'unknown_error' || hasHumanError(value)) return projected
  const safe = structuredMessage(value)
  if (!safe) return projected
  return {
    ...projected,
    why: safe,
    message: sanitizeHumanErrorText(
      [projected.what, safe, projected.action].filter(Boolean).join(' '),
      HUMAN_ERROR_LIMITS.message,
    ),
  }
}

export interface HumanErrorCardProps {
  /** Arbitrary RPC response, exception, or explicit humanError payload. */
  error: unknown
  locale?: PrismLocaleCode
  className?: string
  /** Overrides the upstream `actClose` accessible label. */
  closeLabel?: string
  /**
   * Additional `data-*` markers for existing host selectors. Reserved
   * `data-error-code` and `data-prism-human-error` values cannot be overridden.
   */
  dataAttributes?: Readonly<Partial<Record<`data-${string}`, string>>>
  /**
   * Local retry callback. The card never performs RPCs or host actions itself,
   * so the retry button only renders when the host surface provides this hook.
   */
  onRetry?: (error: ProjectedHumanError) => void
  onDismiss?: (error: ProjectedHumanError) => void
}

/**
 * Port of beta.10 `createHumanErrorCard` as a text-only React surface.
 * All strings render as text nodes; no HTML or remote/host action is involved.
 */
export function HumanErrorCard({
  error,
  locale = 'en',
  className,
  closeLabel,
  dataAttributes,
  onRetry,
  onDismiss,
}: HumanErrorCardProps) {
  const projected = useMemo(() => projectCardError(error, locale), [error, locale])
  const errorKey = `${locale}\0${projected.code}\0${projected.what}\0${projected.message}`
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)
  const extraDataAttributes: Record<`data-${string}`, string> = {}
  for (const [key, value] of Object.entries(dataAttributes ?? {})) {
    if (
      typeof value === 'string'
      && key.startsWith('data-')
      && key !== 'data-error-code'
      && key !== 'data-prism-human-error'
    ) {
      extraDataAttributes[key as `data-${string}`] = value
    }
  }

  if (dismissedKey === errorKey) return null

  const dismissLabel = closeLabel?.trim() || humanErrorCloseLabel(locale)
  const retryLabel = humanErrorActionLabel(locale, 'retry')
  const handleDismiss = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    setDismissedKey(errorKey)
    onDismiss?.(projected)
  }
  const handleRetry = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    onRetry?.(projected)
  }

  return (
    <div
      {...extraDataAttributes}
      className={['dock-human-error', css.card, className].filter(Boolean).join(' ')}
      role="alert"
      data-error-code={projected.code}
      data-prism-human-error=""
      aria-live="assertive"
    >
      <div className={`dock-human-error-head ${css.head}`}>
        <div className={`err-what ${css.what}`}>{projected.what}</div>
        <button
          type="button"
          className={`dock-human-error-close ${css.close}`}
          aria-label={dismissLabel}
          title={dismissLabel}
          data-error-dismiss="1"
          onClick={handleDismiss}
        >
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {projected.why ? <div className={`err-why ${css.why}`}>{projected.why}</div> : null}
      {projected.action ? <div className={`err-action ${css.action}`}>{projected.action}</div> : null}
      {onRetry ? (
        <div className={`dock-human-error-foot ${css.footer}`}>
          <button
            type="button"
            className={`btn-subtle dock-btn-sm ${css.retry}`}
            data-error-action="retry"
            onClick={handleRetry}
          >
            {retryLabel}
          </button>
        </div>
      ) : null}
    </div>
  )
}
