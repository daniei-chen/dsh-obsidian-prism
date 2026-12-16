// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createReadyPrismTestStore } from './prism-test-store.ts'
import { NativePrismSettings } from '../src/settings.ts'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { createMascotCastingStage, mountDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { create as createCodex } from '../src/theme/client/deferred/mascot-codex.ts'
import { PrismSettingsSection } from '../src/theme/client/ui/PrismSettingsSection.tsx'
import { DEFAULT_PRISM_SETTINGS, parsePrismMascotRoster, type PrismSettings } from '../src/theme/shared/schema.ts'
import { translatePrism } from '../src/theme/shared/i18n.ts'

const disposers: Array<() => void> = []

function drawingContext(): CanvasRenderingContext2D {
  return {
    setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), strokeRect: vi.fn(),
    drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(),
    lineTo: vi.fn(), quadraticCurveTo: vi.fn(), arc: vi.fn(), rect: vi.fn(), closePath: vi.fn(),
    fill: vi.fn(), stroke: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(),
    ellipse: vi.fn(), clip: vi.fn(), fillText: vi.fn(),
    createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
    createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  } as unknown as CanvasRenderingContext2D
}

function settingsPanel(initial: Partial<PrismSettings> = {}) {
  const lane = createPrismSettingsMutationLane()
  let stored = { ...DEFAULT_PRISM_SETTINGS, ...initial }
  const listeners = new Set<(value: PrismSettings) => void>()
  const controller = new NativePrismSettings({
    getSnapshot: () => ({ status: 'ready', value: stored, writable: true }),
    subscribe: listener => { const handler = () => listener(); listeners.add(handler); return () => listeners.delete(handler) },
    mutate: async ops => {
      stored = { ...stored, ...Object.fromEntries(ops.map(op => [op.path[0], op.value])) }
      for (const listener of listeners) listener(stored)
      return true
    },
  })
  const instance = createReadyPrismTestStore()
  let revision = 0
  instance.actions.syncEnvironment('en', 'light')
  instance.actions.syncSettings(controller.getSettings(), 'memory', revision)
  listeners.add(settings => { instance.actions.syncSettings(settings, 'memory', ++revision) })
  disposers.push(lane.dispose, () => listeners.clear())
  const setField = vi.fn(<K extends keyof PrismSettings>(key: K, value: PrismSettings[K]) => controller.setField(key, value))
  return {
    controller,
    instance,
    props: {
      runSettingsOperation: lane.run,
      ...lane.revisions,
      useStore: (<T,>(select: (state: ReturnType<typeof instance.store.getSnapshot>) => T) =>
        select(useSyncExternalStore(callback => instance.store.subscribe(callback), () => instance.store.getSnapshot()))) as never,
      actions: instance.actions as never,
      useSessions: (() => undefined) as never,
      useWorkspaces: (() => undefined) as never,
      close: vi.fn(),
      setField,
      applyPreset: vi.fn(),
      exportConfig: vi.fn(() => '{}'),
      importConfig: vi.fn(async () => ({ ok: true as const, settings: {} })),
      resetDefaults: vi.fn(async () => {}),
      loadLocalFonts: vi.fn(async () => []),
    },
  }
}

function openCastingStage() {
  fireEvent.click(document.querySelector('[data-prism-tab="workspace"]')!)
  fireEvent.click(document.querySelector('[data-prism-mascot-stage-open]')!)
  return document.querySelector<HTMLElement>('[data-ag-mascot-stage-view]')!
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(document, 'hidden', { configurable: true, value: false })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((kind: string) =>
    kind === '2d' ? drawingContext() : null)
})

afterEach(() => {
  cleanup()
  for (const dispose of disposers.splice(0)) dispose()
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete (document as unknown as { hidden?: boolean }).hidden
})

describe('upstream mascot settings and native theme integration', () => {
  it('keeps a custom lineup, switches with arrow keys, and only undoes a confirmed local disable', async () => {
    const panel = settingsPanel({ mascot: 'r:c1,w1+m' })
    render(<PrismSettingsSection {...panel.props} />)
    fireEvent.click(document.querySelector('[data-prism-tab="workspace"]')!)
    const roles = () => [...document.querySelectorAll<HTMLElement>('[data-prism-roster] [data-mascot-role]')].map(node => node.dataset.mascotRole)
    const card = (id: string) => document.querySelector<HTMLButtonElement>(`[data-mascot-preset="${id}"]`)!
    const disable = () => document.querySelector<HTMLButtonElement>('[data-prism-mascot-disable]')!
    const undo = () => document.querySelector<HTMLButtonElement>('[data-prism-mascot-undo]')
    expect(roles()).toEqual(['c', 'w', 'm'])
    expect(document.querySelector('[data-prism-roster-custom]')).not.toBeNull()
    expect(document.querySelector('[data-mascot-preset][aria-checked="true"]')).toBeNull()
    await act(async () => { fireEvent.click(disable()) })
    expect(roles()).toEqual(['off'])
    await act(async () => { fireEvent.click(undo()!) })
    expect(panel.controller.getSettings().mascot).toBe('r:c1,w1+m')
    await act(async () => { fireEvent.keyDown(card('crab'), { key:'ArrowRight' }) })
    expect(document.activeElement).toBe(card('minis'))
    expect(card('minis').getAttribute('aria-checked')).toBe('true')
    expect(roles()).toEqual(['c', 'k', 'm'])
    expect(document.querySelector<HTMLSelectElement>('[data-prism-mascot-select]')!.value).toBe('minis')
    await act(async () => { fireEvent.click(disable()) })
    expect(undo()).not.toBeNull()
    await act(async () => { await panel.controller.setField('mascot', 'whale') })
    await act(async () => { await panel.controller.setField('mascot', 'off') })
    expect(undo()).toBeNull()
  })

  it('does not arm undo for a rejected disable or retain a local undo beyond the grace period', async () => {
    const panel = settingsPanel({mascot: 'whale'})
    panel.props.setField.mockRejectedValueOnce(new Error('write rejected'))
    render(<PrismSettingsSection {...panel.props} />)
    fireEvent.click(document.querySelector('[data-prism-tab="workspace"]')!)
    await act(async () => { fireEvent.click(document.querySelector('[data-prism-mascot-disable]')!) })
    expect(panel.controller.getSettings().mascot).toBe('whale')
    await act(async () => { await panel.controller.setField('mascot', 'off') })
    expect(document.querySelector('[data-prism-mascot-undo]')).toBeNull()
    await act(async () => { await panel.controller.setField('mascot', 'crew') })
    await act(async () => { fireEvent.click(document.querySelector('[data-prism-mascot-disable]')!) })
    expect(document.querySelector('[data-prism-mascot-undo]')).not.toBeNull()
    act(() => { vi.advanceTimersByTime(8001) })
    expect(document.querySelector('[data-prism-mascot-undo]')).toBeNull()
  })

  it('focuses search destinations without selecting a new roster or requesting optional chunks', async () => {
    const panel = settingsPanel({ mascot: 'whale' })
    const loadMascotCodex = vi.fn(), loadMascotStage = vi.fn()
    render(<PrismSettingsSection {...panel.props} loadMascotCodex={loadMascotCodex} loadMascotStage={loadMascotStage} />)
    const input = screen.getByRole('searchbox', { name: translatePrism('en','settingsSearchTitle') })
    for (const [term, target] of [['mascot full','quad-minis'], ['bond xp','codex'], ['star pixel','tavern'], ['mascot disable','disable']]) {
      await act(async () => { fireEvent.change(input, {target:{value:term}}) })
      fireEvent.click(document.querySelector(`[data-prism-search-target="${target}"]`)!)
      expect(document.activeElement).toBe(document.querySelector(`[data-roster-target="${target}"]`))
    }
    expect(panel.props.setField).not.toHaveBeenCalled()
    expect(loadMascotCodex).not.toHaveBeenCalled()
    expect(loadMascotStage).not.toHaveBeenCalled()
    fireEvent.change(input, {target:{value:'chatFont'}})
    expect(document.querySelector('[data-prism-mascot-block]')?.getAttribute('data-prism-search-hidden')).toBe('true')
    fireEvent.click(document.querySelector('[data-prism-tab="workspace"]')!)
    expect(document.querySelector('[data-prism-mascot-block]')?.hasAttribute('data-prism-search-hidden')).toBe(false)
  })

  it('keeps roster edits usable when the Tavern chunk fails and retries with the updated roster', async () => {
    const panel = settingsPanel({ mascot: 'quad-minis' })
    const openStage = vi.fn(() => ({wrap:document.createElement('div'),dispose:vi.fn()}))
    const loadMascotStage = vi.fn().mockRejectedValueOnce(new Error('load failed')).mockResolvedValueOnce({ openStage })
    render(<PrismSettingsSection {...panel.props} loadMascotStage={loadMascotStage} />)
    fireEvent.click(document.querySelector('[data-prism-tab="workspace"]')!)
    await act(async () => { fireEvent.click(document.querySelector('[data-prism-mascot-theater-open]')!) })
    expect(document.querySelectorAll('[data-prism-mascot-lite-stage] button')).toHaveLength(5)
    await act(async () => { fireEvent.click(document.querySelector('[data-tavern-slot="d"]')!) })
    expect(panel.controller.getSettings().mascot).toBe('r:c1,k1,w1+m')
    await act(async () => { fireEvent.click(document.querySelector('[data-prism-mascot-theater-retry]')!) })
    expect(openStage).toHaveBeenCalledOnce()
    expect(document.querySelector('[data-prism-mascot-lite-stage]')).toBeNull()
    expect(document.querySelector('[data-prism-mascot-theater-host]')?.closest('dialog')?.open).toBe(true)
  })

  it('uses the injected Codex chunk from settings and disposes it when the plugin is disabled', async () => {
    const panel = settingsPanel({ mascot: 'quad', motionLevel: 'off' })
    const loadMascotCodex = vi.fn(async dependencies => createCodex(dependencies))
    const stageHost = document.createElement('div'); document.body.append(stageHost)
    const rig = mountDualMascotStage(stageHost, { mascot: 'quad', reducedMotion: true })!
    disposers.push(() => { rig.destroy(); stageHost.remove(); localStorage.clear() })
    rig.poke('cat')
    render(<PrismSettingsSection {...panel.props} loadMascotCodex={loadMascotCodex} />)
    const stage = openCastingStage()
    expect(loadMascotCodex).not.toHaveBeenCalled()
    await act(async () => { fireEvent.click(stage.querySelector('[data-ag-stage-codex-load]')!) })
    expect(loadMascotCodex).toHaveBeenCalledOnce()
    expect(stage.querySelector('[data-ag-codex-entry="poke"]')?.getAttribute('data-discovered')).toBe('1')
    await act(async () => { await panel.controller.setField('enabled', false) })
    expect(stage.hidden).toBe(true)
    expect(stage.querySelector('[data-ag-mascot-codex-view]')).toBeNull()
    expect(document.getElementById('ag-prism-mascot-codex-css')).toBeNull()
    rig.destroy()
    vi.advanceTimersByTime(0) // Native jsdom StorageEvent from the closing flush.
    expect(vi.getTimerCount()).toBe(0)
  })

  it('persists individual species and miniature switches through the real settings controller and panel remount', async () => {
    const panel = settingsPanel({ mascot: 'quad-minis', motionLevel: 'off' })
    const view = render(<PrismSettingsSection {...panel.props} />)
    let stage = openCastingStage()
    expect(stage.hidden).toBe(false)
    expect(stage.querySelector('[data-ag-mascot-count]')?.textContent).toBe('Main 4/4')
    expect(stage.querySelectorAll('[data-ag-mascot-toggle]')).toHaveLength(5)
    expect(stage.querySelector('[data-ag-mascot-toggle="d"]')?.textContent).toContain('GPT Dragon')
    await act(async () => {
      fireEvent.click(stage.querySelector('[data-ag-mascot-toggle="k"]')!)
    })
    expect(parsePrismMascotRoster(panel.controller.getSettings().mascot)).toEqual({ c: 1, k: 0, d: 1, w: 1, minis: true })
    await act(async () => {
      fireEvent.click(stage.querySelector('[data-ag-mascot-toggle="minis"]')!)
    })
    expect(panel.controller.getSettings().mascot).toBe('r:c1,d1,w1')
    expect(stage.querySelector('[data-ag-mascot-toggle="minis"]')?.getAttribute('aria-pressed')).toBe('false')
    expect(stage.querySelector('[data-ag-mascot-toggle="k"]')?.getAttribute('aria-pressed')).toBe('false')

    const canvas = stage.querySelector('canvas')!
    view.unmount()
    expect([canvas.width, canvas.height]).toEqual([0, 0])
    render(<PrismSettingsSection {...panel.props} />)
    stage = openCastingStage()
    expect(stage.querySelector('[data-ag-mascot-count]')?.textContent).toBe('Main 3/4')
    expect(stage.querySelector('[data-ag-mascot-toggle="d"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(stage.querySelector('[data-ag-mascot-toggle="k"]')?.getAttribute('aria-pressed')).toBe('false')
    expect(stage.querySelector('[data-ag-mascot-toggle="minis"]')?.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      fireEvent.click(stage.querySelector('[data-ag-stage-preset="quad-minis"]')!)
    })
    expect(panel.controller.getSettings().mascot).toBe('quad-minis')
    await act(async () => {
      fireEvent.click(stage.querySelector('[data-ag-stage-preset="off"]')!)
    })
    expect(panel.controller.getSettings().mascot).toBe('off')
    expect(stage.hidden).toBe(false)
    fireEvent.click(stage.querySelector('[data-ag-mascot-stage-back]')!)
    expect(stage.hidden).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rolls failed roster saves back to the authoritative selection and reports the native settings error', async () => {
    const panel = settingsPanel({ mascot: 'quad', motionLevel: 'off' })
    panel.props.setField.mockRejectedValueOnce(new Error('native persistence rejected'))
    render(<PrismSettingsSection {...panel.props} />)
    const stage = openCastingStage()
    await act(async () => {
      fireEvent.click(stage.querySelector('[data-ag-mascot-toggle="d"]')!)
    })
    expect(panel.controller.getSettings().mascot).toBe('quad')
    expect(stage.querySelector('[data-ag-mascot-toggle="d"]')?.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe(translatePrism('en', 'operationError'))
  })

  it('keeps a newer repeated selection when an older save of the same roster fails', async () => {
    const panel = settingsPanel({ mascot: 'quad', motionLevel: 'off' })
    let rejectFirst: (error: Error) => void = () => undefined
    const first = new Promise<void>((_resolve, reject) => { rejectFirst = reject })
    const pending: Array<() => void> = []
    panel.props.setField.mockReturnValueOnce(first).mockImplementation(() => new Promise<void>((resolve) => { pending.push(resolve) }))
    render(<PrismSettingsSection {...panel.props} />)
    const stage = openCastingStage()
    const dragon = stage.querySelector('[data-ag-mascot-toggle="d"]')!
    fireEvent.click(dragon)
    fireEvent.click(dragon)
    fireEvent.click(dragon)
    expect(panel.props.setField.mock.calls.map(([, value]) => value)).toEqual(['r:c1,k1,w1', 'quad', 'r:c1,k1,w1'])
    await act(async () => { rejectFirst(new Error('older save failed')) })
    expect(dragon.getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByRole('alert')).toBeNull()
    await act(async () => { for (const resolve of pending) resolve() })
  })

  it('uses the upstream art and canvas fallback, resumes motion after a setting change, and reclaims frames on close', () => {
    const host = document.createElement('div')
    document.body.append(host)
    let reduced = true
    let mascot = 'quad-minis'
    const stage = createMascotCastingStage({
      doc: document, sec: host, foldBody: host, getMainBlocks: () => [], getLang: () => 'en',
      uiText: () => ({}), getCurMascot: () => mascot, setMascotValue: (value) => { mascot = value },
      isLightThemeNow: () => true, isReducedMotion: () => reduced, syncRoot: () => undefined, BTN: '',
    })
    try {
      expect([stage.canvas.width, stage.canvas.height]).toEqual([0, 0])
      stage.open()
      expect(stage.getBackend()).toBe('canvas2d')
      expect(stage.getArtSource()).toBe('ch10-rig')
      expect(stage.canvas.width).toBeGreaterThan(0)
      expect(stage.getActiveRafId()).toBe(0)
      reduced = false
      stage.refresh()
      expect(stage.getActiveRafId()).not.toBe(0)
      vi.advanceTimersByTime(100)
      expect(stage.getFrameCount()).toBeGreaterThan(1)
      reduced = true
      stage.refresh()
      expect(stage.getActiveRafId()).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      stage.close()
      expect([stage.canvas.width, stage.canvas.height]).toEqual([0, 0])
    } finally {
      stage.dispose()
      host.remove()
    }
    expect(vi.getTimerCount()).toBe(0)
    expect((globalThis as { __agOctopathStageWebGL?: unknown }).__agOctopathStageWebGL).toBeUndefined()
    expect((globalThis as { __agOctopathTavernAtlas?: unknown }).__agOctopathTavernAtlas).toBeUndefined()
  })

  it('previews the idle aura tiers only on dark surfaces and honors zero ambient light', async () => {
    const panel = settingsPanel({ ambientIntensity: '100', darkAura: 'subtle' })
    render(<PrismSettingsSection {...panel.props} />)
    const shadow = () => document.querySelector<HTMLElement>('[data-prism-live-preview]')!.style.boxShadow
    const light = shadow()
    const set = async (key: 'darkAura' | 'darkAuraStyle' | 'ambientIntensity', value: string) => {
      await act(async () => { fireEvent.click(document.querySelector(`[data-prism-setting="${key}"][data-prism-setting-value="${value}"]`)!) })
    }
    await set('darkAuraStyle', 'neon')
    await set('darkAura', 'vivid')
    expect(shadow()).toBe(light)
    act(() => panel.instance.actions.syncEnvironment('en', 'dark'))
    const samples = []
    for (const tier of ['subtle', 'balanced', 'vivid']) {
      await set('darkAura', tier)
      samples.push(Number(shadow().match(/(\d+)%/)?.[1]))
    }
    expect(samples[0]).toBeGreaterThan(0)
    expect(samples[1]).toBeGreaterThan(samples[0]!)
    expect(samples[2]).toBeGreaterThan(samples[1]!)
    await set('ambientIntensity', '0')
    expect(shadow()).toBe('none')
  })

  it('delegates light, dark, and system preferences to the host without writing Prism settings', async () => {
    const panel = settingsPanel()
    const setHostTheme = vi.fn()
    const view = render(<PrismSettingsSection {...panel.props} hostThemePreference="system" setHostTheme={setHostTheme} />)
    for (const preference of ['light', 'dark', 'system'] as const) {
      await act(async () => {
        fireEvent.click(document.querySelector(`[data-prism-host-theme-opt="${preference}"]`)!)
      })
      expect(setHostTheme).toHaveBeenLastCalledWith(preference)
      view.rerender(<PrismSettingsSection {...panel.props} hostThemePreference={preference} setHostTheme={setHostTheme} />)
      expect(document.querySelector(`[data-prism-host-theme-opt="${preference}"]`)?.getAttribute('aria-pressed')).toBe('true')
    }
    expect(panel.props.setField).not.toHaveBeenCalled()
    expect(document.querySelectorAll('[data-prism-palette-opt]')).toHaveLength(3)
    expect(document.querySelectorAll('[data-prism-light-preset-opt]')).toHaveLength(2)
    expect(document.querySelectorAll('[data-prism-accent-opt]')).toHaveLength(5)
    expect(panel.controller.getSettings().palette).toBe('host')
    expect(document.querySelector<HTMLElement>('[data-prism-live-preview]')?.style.background).toBe('var(--dsw-alias-bg-base)')
  })
})
