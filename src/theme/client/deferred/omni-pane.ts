/** Private Omni presentation factory; readiness follows the pane's listener installation. */
import { createElement, useEffect } from 'react'
import { OmniSidePane, type OmniSidePaneProps } from '../ui/OmniSidePane.tsx'

/** Private presentation props and the owning plugin's readiness callback. */
export type DeferredOmniPaneProps = OmniSidePaneProps & { onReady: (ready: boolean) => void }

/**
 * Mount the existing pane and acknowledge readiness after its child effects run.
 * @param props - Native pane settings and plugin-owned command readiness.
 * @returns The unchanged Omni pane.
 */
export function component(props: DeferredOmniPaneProps): ReturnType<typeof createElement> {
  const { onReady, ...paneProps } = props
  useEffect(() => {
    if (!props.enabled) return
    onReady(true)
    return () => { onReady(false) }
  }, [props.enabled, onReady])
  return createElement(OmniSidePane, paneProps)
}
