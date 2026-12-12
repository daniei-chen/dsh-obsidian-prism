// @vitest-environment jsdom
// SPDX-License-Identifier: GPL-3.0-only
// Retained Obsidian Prism battery guard: Copyright (C) 2026 RMvdesi.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import upstream from '../src/theme/client/runtime/upstream-battery-power.cjs'
import { DEFAULT_PRISM_SETTINGS, normalizePrismSettings } from '../src/theme/shared/schema.ts'
import { clearPrismRootAttributes, resolveEffectiveMotionLevel, syncPrismRootAttributes } from '../src/theme/client/theme-tokens.ts'

const originalBatteryDescriptor = Object.getOwnPropertyDescriptor(window.navigator, 'getBattery')
const ownAttributes = ['data-ag-cs-battery-saving', 'data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-ignore-rm']
beforeEach(() => { ownAttributes.forEach(attribute => document.documentElement.removeAttribute(attribute)) })
afterEach(() => {
  upstream.dispose(document, window)
  clearPrismRootAttributes(document.documentElement)
  if (originalBatteryDescriptor) Object.defineProperty(window.navigator, 'getBattery', originalBatteryDescriptor)
  else Reflect.deleteProperty(window.navigator, 'getBattery')
  vi.restoreAllMocks(); vi.unstubAllGlobals()
})

function batteryManager(charging: boolean | null = false) {
  const manager = Object.assign(new EventTarget(), { charging })
  const added = vi.spyOn(manager, 'addEventListener')
  const removed = vi.spyOn(manager, 'removeEventListener')
  return {
    manager, added, removed,
    charge(next: boolean | null) { manager.charging = next; manager.dispatchEvent(new Event('chargingchange')) },
  }
}

function mockBattery(probe: () => unknown) {
  const getBattery = vi.fn(probe)
  Object.defineProperty(window.navigator, 'getBattery', { configurable: true, value: getBattery })
  return getBattery
}

function deferredProbe() {
  let resolve!: (value: unknown) => void
  let reject!: (reason: Error) => void
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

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

  it.each(['resolve', 'reject'] as const)('does not let a stale probe %s clear a newer in-flight probe', async outcome => {
    const oldProbe = deferredProbe(), currentProbe = deferredProbe()
    const stale = batteryManager(), current = batteryManager()
    const getBattery = mockBattery(vi.fn().mockReturnValueOnce(oldProbe.promise).mockReturnValue(currentProbe.promise))
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true })
    guard.setEnabled(false)
    guard.setEnabled(true)
    if (outcome === 'resolve') oldProbe.resolve(stale.manager)
    else oldProbe.reject(new Error('obsolete probe'))
    await Promise.resolve()
    guard.refresh(); guard.refresh()
    expect(getBattery).toHaveBeenCalledTimes(2)
    expect(stale.added).not.toHaveBeenCalled()
    currentProbe.resolve(current.manager)
    await Promise.resolve()
    expect(current.added).toHaveBeenCalledTimes(1)
    expect(guard.isSaving()).toBe(true)
    guard.destroy()
    expect(current.removed).toHaveBeenCalledWith('chargingchange', current.added.mock.calls[0][1])
  })

  it('does not resurrect native root attributes when the native cleanup runs before guard destruction', async () => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    const preferences = normalizePrismSettings({ batterySaver: 'on', motionLevel: 'ultra', performanceMode: 'quality' })
    syncPrismRootAttributes(document.documentElement, preferences, 'dark')
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true, baseline: preferences })
    await Promise.resolve()
    expect(guard.isSaving()).toBe(true)
    // Mirrors src/client.tsx's current reverse-order lifetime cleanup.
    clearPrismRootAttributes(document.documentElement)
    guard.destroy(); guard.destroy()
    expect(document.documentElement.hasAttribute('data-ag-cs-motion')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-cs-perf-mode')).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-cs-battery-saving')).toBe(false)
    expect(battery.removed).toHaveBeenCalledTimes(1)
  })

  it('restores only overrides it still owns when native motion policy changes while saving', async () => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true,
      baseline: { motionLevel: 'ultra', performanceMode: 'quality' } })
    await Promise.resolve()
    document.documentElement.setAttribute('data-ag-cs-motion', 'subtle')
    battery.charge(true)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('subtle')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('quality')
    battery.charge(false)
    document.documentElement.setAttribute('data-ag-cs-perf-mode', 'balanced')
    guard.destroy()
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('ultra')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('balanced')
  })

  it.each([
    ['manual off', 'off', true, false, true],
    ['OS reduced motion', 'ultra', true, false, true],
    ['explicit OS override', 'ultra', true, true, false],
    ['normal motion', 'standard', false, false, false],
  ] as const)('reports the existing %s policy when leaving battery saving without a global reduced-motion guard', async (_label, motion, osReduced, ignoreReduced, reduced) => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: osReduced })))
    document.documentElement.setAttribute('data-ag-cs-ignore-rm', ignoreReduced ? '1' : '0')
    const received: unknown[] = []
    const listener = (event: Event) => received.push((event as CustomEvent).detail)
    window.addEventListener('ag-prism-rm-change', listener)
    try {
      const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true,
        baseline: { motionLevel: motion, performanceMode: 'quality' } })
      await Promise.resolve()
      expect(received.at(-1)).toEqual({ batterySaving: true, reduced: true })
      battery.charge(true)
      expect(received.at(-1)).toEqual({ batterySaving: false, reduced })
      expect(document.documentElement.getAttribute('data-ag-cs-ignore-rm')).toBe(ignoreReduced ? '1' : '0')
      expect(guard.isSaving()).toBe(false)
    } finally { window.removeEventListener('ag-prism-rm-change', listener) }
  })

  it('keeps native effective-motion projection and the latest user baseline through config refresh', async () => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    let preferences = normalizePrismSettings({ batterySaver: 'on', motionLevel: 'ultra', performanceMode: 'quality' })
    const original = JSON.stringify(preferences)
    const sync = () => {
      guard.updateBaseline(preferences)
      guard.setEnabled(preferences.enabled && preferences.batterySaver === 'on')
      const effective = guard.isSaving() ? { ...preferences, motionLevel: 'off', performanceMode: 'performance' } as typeof preferences : preferences
      syncPrismRootAttributes(document.documentElement, effective, 'dark', true)
    }
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: false, onStateChange: sync })
    sync()
    await Promise.resolve()
    expect(JSON.stringify(preferences)).toBe(original)
    preferences = normalizePrismSettings({ ...preferences, motionLevel: 'off', performanceMode: 'balanced' })
    const updated = JSON.stringify(preferences)
    sync()
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('performance')
    battery.charge(true)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('balanced')
    expect(JSON.stringify(preferences)).toBe(updated)
  })

  it.each(['missing', 'throw', 'reject', 'invalid', 'unknown charging', 'AC'] as const)('keeps %s battery information as a silent no-op and retries only on explicit refresh', async kind => {
    const battery = batteryManager(kind === 'unknown charging' ? null : true)
    const getBattery = mockBattery(() => {
      if (kind === 'throw') throw new Error('battery unavailable')
      if (kind === 'reject') return Promise.reject(new Error('denied'))
      if (kind === 'invalid') return Promise.resolve(null)
      return Promise.resolve(battery.manager)
    })
    if (kind === 'missing') Reflect.deleteProperty(window.navigator, 'getBattery')
    const preferences = normalizePrismSettings({ motionLevel: 'subtle', performanceMode: 'quality' })
    syncPrismRootAttributes(document.documentElement, preferences, 'dark')
    const changed = vi.fn()
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true, onStateChange: changed })
    await Promise.resolve()
    expect(guard.getState()).toMatchObject({ saving: false, supported: kind !== 'missing' })
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('subtle')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('quality')
    expect(changed).not.toHaveBeenCalled()
    guard.refresh()
    await Promise.resolve()
    expect(getBattery).toHaveBeenCalledTimes(kind === 'missing' ? 0 : ['AC', 'unknown charging'].includes(kind) ? 1 : 2)
    guard.destroy()
    if (kind === 'AC' || kind === 'unknown charging') expect(battery.removed).toHaveBeenCalledTimes(1)
  })

  it.each(['absent', 'custom'] as const)('restores an %s snapshot when no supported baseline is supplied', async kind => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    if (kind === 'custom') {
      document.documentElement.setAttribute('data-ag-cs-motion', 'native-tier')
      document.documentElement.setAttribute('data-ag-cs-perf-mode', 'native-mode')
    }
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: '1',
      baseline: { motionLevel: 'invalid', performanceMode: 'invalid' } })
    await Promise.resolve()
    expect(upstream.isBatterySaving(document)).toBe(true)
    battery.charge(true)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe(kind === 'absent' ? null : 'native-tier')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe(kind === 'absent' ? null : 'native-mode')
    expect(upstream.isBatterySaving(document)).toBe(false)
  })

  it.each([['eco', 'performance'], [' AUTO ', 'balanced'], ['quality', 'quality']] as const)('normalizes baseline performance %s without mutating it', async (input, expected) => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    const baseline = Object.freeze({ motionLevel: 'off', performanceMode: input })
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: 1, baseline })
    await Promise.resolve()
    battery.charge(true)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe(expected)
    expect(baseline.performanceMode).toBe(input)
  })

  it('replaces the document guard, releases its exact listener and prevents a destroyed controller from probing', async () => {
    const battery = batteryManager()
    const getBattery = mockBattery(() => Promise.resolve(battery.manager))
    const previous = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true,
      baseline: { motionLevel: 'standard', performanceMode: 'quality' } })
    await Promise.resolve()
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true,
      baseline: { motionLevel: 'off', performanceMode: 'balanced' } })
    await Promise.resolve()
    expect(previous.getState()).toMatchObject({ destroyed: true, enabled: false, saving: false })
    expect(battery.removed).toHaveBeenCalledWith('chargingchange', battery.added.mock.calls[0][1])
    previous.setEnabled(true); previous.refresh(); previous.destroy()
    expect(getBattery).toHaveBeenCalledTimes(2)
    expect(guard.isSaving()).toBe(true)
    upstream.dispose(document, window)
    expect(guard.getState()).toMatchObject({ destroyed: true, saving: false })
    expect(battery.removed).toHaveBeenCalledTimes(2)
    battery.charge(false)
    expect(document.documentElement.getAttribute('data-ag-cs-motion')).toBe('off')
    expect(document.documentElement.getAttribute('data-ag-cs-perf-mode')).toBe('balanced')
  })

  it('does not attach a pending manager after controller replacement or leak it into another document', async () => {
    const pending = deferredProbe(), stale = batteryManager(), current = batteryManager()
    mockBattery(vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(current.manager))
    const previous = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true })
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true })
    const otherDocument = document.implementation.createHTMLDocument('other native owner')
    const other = upstream.mountBatteryPowerGuard({ doc: otherDocument, win: window, enabled: false })
    await Promise.resolve()
    pending.resolve(stale.manager)
    await Promise.resolve()
    expect(previous.getState().destroyed).toBe(true)
    expect(stale.added).not.toHaveBeenCalled()
    expect(guard.isSaving()).toBe(true)
    expect(other.isSaving()).toBe(false)
    upstream.dispose(otherDocument, window)
    expect(guard.isSaving()).toBe(true)
    expect(other.getState().destroyed).toBe(true)
  })

  it('keeps delegated performance and reduced-motion notification contracts without replacing native providers', async () => {
    const battery = batteryManager()
    mockBattery(() => Promise.resolve(battery.manager))
    const applyPerformanceMode = vi.fn((mode: string, doc: Document) => doc.documentElement.setAttribute('data-ag-cs-perf-mode', mode))
    const notifyChange = vi.fn()
    const bus = { applyPerformanceMode }, reducedMotion = { notifyChange }
    vi.stubGlobal('__agPrismDomBus', bus)
    vi.stubGlobal('__agPrismReducedMotionGuard', reducedMotion)
    const guard = upstream.mountBatteryPowerGuard({ doc: document, win: window, enabled: true,
      baseline: { motionLevel: 'standard', performanceMode: 'quality' } })
    await Promise.resolve()
    expect(applyPerformanceMode).toHaveBeenLastCalledWith('performance', document, window)
    expect(notifyChange).toHaveBeenLastCalledWith(document, window)
    battery.charge(true)
    expect(applyPerformanceMode).toHaveBeenLastCalledWith('quality', document, window)
    expect(notifyChange).toHaveBeenCalledTimes(2)
    expect((window as unknown as Record<string, unknown>).__agPrismDomBus).toBe(bus)
    expect((window as unknown as Record<string, unknown>).__agPrismReducedMotionGuard).toBe(reducedMotion)
    guard.destroy()
  })

  it('dispatches one state transition to each native target and isolates callback failure', async () => {
    const battery = batteryManager(true)
    mockBattery(() => Promise.resolve(battery.manager))
    const events: Array<[string, unknown]> = []
    const windowListener = (event: Event) => events.push(['window', (event as CustomEvent).detail])
    const documentListener = (event: Event) => events.push(['document', (event as CustomEvent).detail])
    window.addEventListener(upstream.EVENT_NAME, windowListener)
    document.addEventListener(upstream.EVENT_NAME, documentListener)
    try {
      const guard = upstream.mountBatteryPowerGuard({ win: window, enabled: true,
        onStateChange: () => { throw new Error('consumer failed') } })
      await Promise.resolve()
      battery.charge(false); battery.charge(false)
      expect(events).toHaveLength(2)
      expect(events.map(([target]) => target)).toEqual(['window', 'document'])
      expect(events[0][1]).toMatchObject({ enabled: true, saving: true, charging: false, destroyed: false, supported: true })
      guard.setEnabled(false)
      expect(events).toHaveLength(4)
      expect(guard.isSaving()).toBe(false)
    } finally {
      window.removeEventListener(upstream.EVENT_NAME, windowListener)
      document.removeEventListener(upstream.EVENT_NAME, documentListener)
    }
  })
})
