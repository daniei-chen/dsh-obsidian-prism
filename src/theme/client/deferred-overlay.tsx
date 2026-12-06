/** Native overlay slot adapter; disabled layers do not request their private presentation factories. */
import { useEffect, useState, type ComponentType } from 'react'
import type { PrismOverlayComponentProps } from './ui/PrismOverlay.tsx'
import type { DeferredOmniPaneProps } from './deferred/omni-pane.ts'
import { resolveEffectiveMotionLevel } from './theme-tokens.ts'
import css from './ui/PrismSettings.module.css'

/** Native module access supplied by the apply world to this plugin-private adapter. */
export type DeferredOverlayProps = PrismOverlayComponentProps & {
  loadModule: (id: string) => Promise<unknown>
  onModuleError: (error: unknown) => void
  onOmniReady: (ready: boolean) => void
}

function useDeferredLayer<Props>(
  enabled: boolean,
  name: string,
  loadModule: DeferredOverlayProps['loadModule'],
  onModuleError: DeferredOverlayProps['onModuleError'],
): ComponentType<Props> | undefined {
  const [loaded, setLoaded] = useState<{ component: ComponentType<Props> }>()
  useEffect(() => {
    if (!enabled) return
    let current = true
    void loadModule(`@deepseek-ai/dsh-client-ui-prism/deferred/${name}`).then((module) => {
      if (current) setLoaded({ component: (module as { component: ComponentType<Props> }).component })
    }).catch((error: unknown) => {
      if (current) onModuleError(error)
    })
    return () => { current = false }
  }, [enabled, name, loadModule, onModuleError])
  return enabled ? loaded?.component : undefined
}

/**
 * Preserve the native overlay contribution while loading enabled layers through ctx.modules.
 * @param props - Native store hooks and plugin-owned module access.
 * @returns The existing overlay anchor and any enabled, resolved layers.
 */
export function DeferredPrismOverlay({ useStore, loadModule, onModuleError, onOmniReady }: DeferredOverlayProps) {
  const settings = useStore(state => state.settings)
  const localeCode = useStore(state => state.localeCode)
  const osReducedMotion = useStore(state => state.osReducedMotion)
  const batterySaving = useStore(state => state.batterySaving)
  const omniEnabled = settings.enabled && settings.omniModule === 'on'
  const effectiveMotion = resolveEffectiveMotionLevel(settings, osReducedMotion, batterySaving)
  const Omni = useDeferredLayer<DeferredOmniPaneProps>(omniEnabled, 'omni-pane', loadModule, onModuleError)
  if (!settings.enabled) return null
  return <>
    <div className={css.overlayRoot} data-ag-prism-root="overlay" data-ag-prism-overlay="" aria-hidden="true" />
    {Omni && <Omni enabled={omniEnabled} localeCode={localeCode} motionLevel={effectiveMotion} onReady={onOmniReady} />}
  </>
}
