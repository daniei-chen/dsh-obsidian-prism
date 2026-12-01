/**
 * Lightweight `shell.overlay` mount container (`pointer-events: none` root)
 * reserving the overlay host for Prism interactive layers. The optional home
 * dashboard uses the native conversation.hero.widget slot.
 */

import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { createPrismStore } from '../store.ts'
import { resolveEffectiveMotionLevel } from '../theme-tokens.ts'
import { OmniSidePane } from './OmniSidePane.tsx'
import { PeriodicModelPickerHost } from './PeriodicModelPicker.tsx'
import css from './PrismSettings.module.css'

/** Full props for {@link PrismOverlay}. */
export type PrismOverlayComponentProps =
  PropsRuntime<'shell.overlay'>
  & PropsStore<ReturnType<typeof createPrismStore>>

/**
 * Render the inert Prism shell overlay container and enabled interactive layers.
 * @param props - Composed slot props.
 * @returns Overlay anchor and interactive layers, or null when disabled.
 */
export function PrismOverlay({ useStore }: PrismOverlayComponentProps) {
  const settings = useStore(s => s.settings)
  const enabled = settings.enabled
  const localeCode = useStore(s => s.localeCode)
  const colorScheme = useStore(s => s.colorScheme)
  const osReducedMotion = useStore(s => s.osReducedMotion)

  const periodicEnabled = enabled && settings.periodicModelPicker === 'on'
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion)
  const reduceMotion = effectiveMotion === 'off'

  if (!enabled) return null

  return (
    <>
      <div
        className={css.overlayRoot}
        data-ag-prism-root="overlay"
        data-ag-prism-overlay=""
        aria-hidden="true"
      />
      {periodicEnabled && (
        <PeriodicModelPickerHost
          enabled={periodicEnabled}
          localeCode={localeCode}
          colorScheme={colorScheme}
          accentTone={settings.accentTone}
          palette={settings.palette}
          lightPreset={settings.lightPreset}
          targetFps={settings.targetFps}
          reduceMotion={reduceMotion}
          effortMemory={settings.effortMemory}
          pickerMode={settings.periodicPickerMode}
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
