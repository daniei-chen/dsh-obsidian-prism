/** Optional Home Studio contribution; closing it restores the resident native home layout. */
import { useLayoutEffect, useRef, useState } from 'react'
import type { HostObservable, InjectFace, PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { UsageCollectorSnapshot } from '../runtime/usage-collector.ts'
import type { createPrismStore } from '../store.ts'
import { translatePrism } from '../../shared/i18n.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { findComposerInput } from '../runtime/prism-api.ts'
import { HomeStudioPanel } from './HomeStudioPanel.tsx'
import css from './HomeStudio.module.css'

/** Real usage source and durable close action supplied by the Prism plugin. */
export interface PrismHomeInjected {
  hooks: {
    /** Live usage snapshot bound by the slot renderer as useUsage. */
    usage: HostObservable<UsageCollectorSnapshot>
  }
  /** Request a real quota snapshot, retaining the unavailable state without a provider. */
  refreshQuotas: () => Promise<void>
  closeDashboard: () => void | Promise<void>
}

/** Native home slot props with Prism viewing state. */
export type PrismHomeWidgetProps = PropsRuntime<'conversation.hero.widget'>
  & PropsStore<ReturnType<typeof createPrismStore>> & InjectFace<PrismHomeInjected>

/**
 * Render an explicitly enabled dashboard without replacing the host's composer.
 * @param props - Native slot, settings, usage source, and persistent close action.
 * @returns Home Studio, or null for native/off/disabled settings.
 */
export function PrismHomeWidget({ useStore, useUsage, refreshQuotas, closeDashboard }: PrismHomeWidgetProps) {
  const [closeError, setCloseError] = useState(false)
  const seat = useRef<HTMLDivElement>(null)
  const [closedFrom, setClosedFrom] = useState<{ opener: Element; composer: HTMLElement } | null>(null)
  const { settings, localeCode, osReducedMotion, batterySaving } = useStore(state => state)
  const snapshot = useUsage(state => state)
  const visible = settings.enabled && settings.homeLayout === 'studio'
  useLayoutEffect(() => {
    if (visible || closedFrom === null) return
    setClosedFrom(null)
    if (!closedFrom.composer.isConnected) return
    const doc = closedFrom.composer.ownerDocument
    if (doc.activeElement === doc.body || doc.activeElement === closedFrom.opener) {
      closedFrom.composer.focus({ preventScroll: true })
    }
  }, [visible, closedFrom])
  const close = async (): Promise<void> => {
    setCloseError(false)
    setClosedFrom(null)
    const panel = seat.current
    const opener = panel?.ownerDocument.activeElement
    const composer = panel ? findComposerInput(panel.ownerDocument) : null
    const returnTarget = opener != null && panel?.contains(opener) === true && composer != null
      && !composer.matches(':disabled')
      ? { opener, composer }
      : null
    try {
      await closeDashboard()
      setClosedFrom(returnTarget)
    } catch {
      setCloseError(true)
    }
  }
  if (!visible) return null
  return (
    <>
      {closeError && <p role="alert">{translatePrism(localeCode, 'operationError')}</p>}
      <div ref={seat} className={css.seat} data-ag-cs-home-seat="1">
        <HomeStudioPanel
          snapshot={snapshot}
          refreshQuotas={refreshQuotas}
          localeCode={localeCode}
          motionLevel={resolveEffectiveMotionLevel(settings, osReducedMotion, batterySaving)}
          onClose={() => { void close() }}
        />
      </div>
    </>
  )
}
