/** Native catalog bridge for the retained GPL Prism periodic keyboard. No React internals or DOM-menu writes. */
import upstream from './periodic-upstream/periodic-picker.cjs'
import './periodic-upstream/periodic-i18n-9loc.cjs'
import './periodic-upstream/audio-fx.cjs'
import './periodic-upstream/bento-ui.cjs'
import './periodic-upstream/model-catalog.cjs'
import './periodic-upstream/keyboard-3d-gl.cjs'
import './periodic-upstream/pbr-grain-assets.cjs'
import './periodic-upstream/oled-cyber-screen.cjs'
import './periodic-upstream/orch-live-badge.cjs'
import { createNativePeriodicBridge, type NativePeriodicOptions } from './native-periodic-bridge.ts'
export { periodicNativeContext } from './native-periodic-bridge.ts'
export type { PeriodicSelection, PeriodicDirectory, NativePeriodicOptions } from './native-periodic-bridge.ts'

export function createNativePeriodicPicker(options: NativePeriodicOptions) {
  const { doc, win, bridge, trigger, locked } = createNativePeriodicBridge(options)
  const controller = upstream.mountPeriodicPicker({ root: win, doc, hostBridge: bridge, mode: 'on', initialStageMode: 'fullscreen' })
  return {
    open() { const button = trigger(); if (!button || options.getState().pending !== null || locked(button)) return false; return controller.open(button) },
    destroy() { controller.destroy() },
    getStatus() { return controller.getStatus() },
  }
}
