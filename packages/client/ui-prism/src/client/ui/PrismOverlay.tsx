/**
 * Lightweight `shell.overlay` mount container (`pointer-events: none` root)
 * reserving the overlay host for Prism interactive layers and portaling the
 * Home Studio Dashboard into `[data-phase="hero"] [data-conversation-scroll]`
 * without disturbing the resident `InputBar` across `hero` -> `active`.
 */

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { UsageCollector } from '../runtime/usage-collector.ts'
import type { createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { HomeStudioPanel } from './HomeStudioPanel.tsx'
import { OmniSidePane } from './OmniSidePane.tsx'
import { PeriodicModelPickerHost } from './PeriodicModelPicker.tsx'
import homeCss from './HomeStudio.module.css'
import css from './PrismSettings.module.css'

/** Injected props for {@link PrismOverlay}. */
export interface PrismOverlayInjected {
  /** Shared usage collector instance for Home Studio Dashboard. */
  collector?: UsageCollector | undefined
}

/** Full props for {@link PrismOverlay}. */
export type PrismOverlayComponentProps =
  PropsRuntime<'shell.overlay'>
  & PropsStore<ReturnType<typeof createPrismStore>>
  & PrismOverlayInjected

/**
 * Render the inert Prism shell overlay container and portal the Home Studio
 * Dashboard into `[data-phase="hero"] [data-conversation-scroll]`.
 * @param props - Composed slot props.
 * @returns Overlay anchor div (plus React Portal when hero studio seat is mounted), or null when disabled.
 */
export function PrismOverlay({ useStore, collector }: PrismOverlayComponentProps) {
  const settings = useStore(s => s.settings)
  const enabled = settings.enabled
  const homeLayout = settings.homeLayout
  const localeCode = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)
  const [seatEl, setSeatEl] = useState<HTMLDivElement | null>(null)

  const shouldShowStudio = enabled && homeLayout === 'studio' && collector !== undefined
  const periodicEnabled = enabled && settings.periodicModelPicker === 'on'
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const reduceMotion = effectiveMotion === 'off'

  useEffect(() => {
    /* v8 ignore next -- SSR document guard */
    if (typeof document === 'undefined' || !shouldShowStudio) {
      setSeatEl(null)
      return
    }

    let currentSeat: HTMLDivElement | null = null

    const syncSeat = (): void => {
      const heroScroll = document.querySelector<HTMLElement>('[data-phase="hero"] [data-conversation-scroll]')
      if (heroScroll === null) {
        if (currentSeat !== null) {
          currentSeat.remove()
          currentSeat = null
          setSeatEl(null)
        }
        return
      }
      const existing = heroScroll.querySelector<HTMLDivElement>('[data-ag-cs-home-seat="1"]')
      if (existing !== null) {
        if (currentSeat !== existing) {
          currentSeat = existing
          setSeatEl(existing)
        }
        return
      }
      const seat = document.createElement('div')
      seat.className = `${homeCss.seat} ag-cs-home-panel-seat`
      seat.setAttribute('data-ag-cs-home-seat', '1')
      heroScroll.appendChild(seat)
      currentSeat = seat
      setSeatEl(seat)
    }

    syncSeat()
    const observer = new MutationObserver(() => {
      syncSeat()
    })
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-phase'],
    })

    return () => {
      observer.disconnect()
      currentSeat?.remove()
      setSeatEl(null)
    }
  }, [shouldShowStudio])

  if (!enabled) return null

  return (
    <>
      <div
        className={css.overlayRoot}
        data-ag-prism-root="overlay"
        data-ag-prism-overlay=""
        aria-hidden="true"
      />
      {shouldShowStudio && seatEl !== null
        ? createPortal(<HomeStudioPanel collector={collector} localeCode={localeCode} motionLevel={effectiveMotion} />, seatEl)
        : null}
      {periodicEnabled && (
        <PeriodicModelPickerHost
          enabled={periodicEnabled}
          localeCode={localeCode}
          colorScheme={colorScheme}
          accentTone={settings.accentTone}
          reduceMotion={reduceMotion}
          effortMemory={settings.effortMemory}
        />
      )}
      <OmniSidePane
        enabled={settings.omniModule === 'on'}
        localeCode={localeCode}
        motionLevel={effectiveMotion}
      />
    </>
  )
}
