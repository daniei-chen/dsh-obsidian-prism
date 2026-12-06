// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import upstream from '../src/theme/client/runtime/upstream-battery-power.cjs'
import { DEFAULT_PRISM_SETTINGS, normalizePrismSettings } from '../src/theme/shared/schema.ts'
import { resolveEffectiveMotionLevel } from '../src/theme/client/theme-tokens.ts'

afterEach(() => { upstream.dispose(document, window); vi.restoreAllMocks() })

describe('retained upstream battery power guard', () => {
  it('pauses on battery and restores the latest baseline without changing saved settings', async () => {
    const manager = Object.assign(new EventTarget(), { charging: true })
    const getBattery = vi.fn(async () => manager)
    Object.defineProperty(window.navigator, 'getBattery', { configurable: true, value: getBattery })
    const preferences = normalizePrismSettings({ batterySaver: 'on', motionLevel: 'ultra', performanceMode: 'quality', ignoreReducedMotion: true })
    const original = JSON.stringify(preferences)
    const onStateChange = vi.fn()
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: false, baseline: preferences, onStateChange })
    expect(getBattery).not.toHaveBeenCalled()
    guard.setEnabled(true)
    await vi.waitFor(() => expect(guard.getState().charging).toBe(true))
    manager.charging = false; manager.dispatchEvent(new Event('chargingchange'))
    expect(guard.isSaving()).toBe(true)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('performance')
    expect(resolveEffectiveMotionLevel(preferences, false, guard.isSaving())).toBe('off')
    expect(JSON.stringify(preferences)).toBe(original)
    guard.updateBaseline({ motionLevel: 'standard', performanceMode: 'balanced' })
    manager.charging = true; manager.dispatchEvent(new Event('chargingchange'))
    expect(guard.isSaving()).toBe(false)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('standard')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('balanced')
    expect(onStateChange).toHaveBeenCalledTimes(2)
    guard.destroy()
    manager.charging = false; manager.dispatchEvent(new Event('chargingchange'))
    expect(guard.isSaving()).toBe(false)
  })

  it('ignores a late hardware probe after disabling or disposing', async () => {
    let complete: (value: unknown) => void
    Object.defineProperty(window.navigator, 'getBattery', { configurable: true, value: () => new Promise(resolve => { complete = resolve }) })
    const manager = Object.assign(new EventTarget(), { charging: false })
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true, baseline: DEFAULT_PRISM_SETTINGS })
    guard.setEnabled(false)
    complete!(manager)
    await Promise.resolve()
    expect(guard.getState()).toMatchObject({ enabled: false, saving: false, charging: null })
    expect(document.documentElement.hasAttribute('data-ag-cs-battery-saving')).toBe(false)
    guard.destroy()
  })
})
