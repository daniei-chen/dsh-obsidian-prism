import './periodic-upstream/periodic-i18n-9loc.cjs'
import './periodic-upstream/model-catalog.cjs'
import './periodic-upstream/orch-live-badge.cjs'
import './periodic-upstream/periodic-2d-style.cjs'
import './periodic-upstream/periodic-2d-view.cjs'
import './periodic-upstream/periodic-2d-sync.cjs'
import upstream from './periodic-upstream/periodic-2d-picker.cjs'
import { createNativePeriodicBridge, type NativePeriodicOptions } from './native-periodic-bridge.ts'

export function createNativePeriodicPicker(options: NativePeriodicOptions) {
  const { doc, win, bridge, trigger, locked } = createNativePeriodicBridge(options)
  const controller = upstream.mountPeriodicPicker({ root: win, doc, hostBridge: bridge, mode: 'on' })
  return {
    open() { const button = trigger(); if (!button || options.getState().pending !== null || locked(button)) return false; return controller.open(button) },
    destroy() { controller.destroy() },
    getStatus() { return controller.getStatus() },
  }
}
