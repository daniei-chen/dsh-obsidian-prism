// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismEngines } from '../src/theme/client/runtime/engines.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'
import * as omniFactory from '../src/theme/client/deferred/omni.ts'
import * as thoughtFactory from '../src/theme/client/deferred/thought.ts'
import * as suggesterFactory from '../src/theme/client/deferred/suggester.ts'
import * as wallpaperFactory from '../src/theme/client/deferred/wallpaper.ts'

const engines = new Set<PrismEngines>()
const settings = {
  ...DEFAULT_PRISM_SETTINGS,
  contextMenu: false,
  inlineDiff: 'off' as const,
  omniModule: 'off' as const,
  thoughtTranslate: 'off' as const,
  mascot: 'off' as const,
  motionLevel: 'off' as const,
  homeRipple: false, homeGlow: false,
  convRipple: 'off' as const,
}
const factories: Record<string, unknown> = {
  omni: omniFactory, thought: thoughtFactory, suggester: suggesterFactory, wallpaper: wallpaperFactory,
}

function observeNative() {
  const Native = MutationObserver
  const instances: TrackedObserver[] = []
  class TrackedObserver implements MutationObserver {
    readonly native: MutationObserver
    readonly targets = new Set<Node>()
    callbacks = 0
    constructor(receive: MutationCallback) {
      this.native = new Native((records) => { this.callbacks++; receive(records, this) })
      instances.push(this)
    }
    observe(target: Node, options?: MutationObserverInit): void {
      this.native.observe(target, options)
      this.targets.add(target)
    }
    disconnect(): void { this.native.disconnect(); this.targets.clear() }
    takeRecords(): MutationRecord[] { return this.native.takeRecords() }
  }
  vi.stubGlobal('MutationObserver', TrackedObserver)
  return { instances, live: () => instances.filter(instance => instance.targets.size > 0).length }
}

function open() {
  const errors: unknown[] = []
  const instance = new PrismEngines({
    doc: document, win: window, settings, localeCode: 'en', betaState: {},
    loadModule: async id => factories[id.slice(id.lastIndexOf('/') + 1)],
    onModuleError: (error) => { errors.push(error) }, onOpenOmniPane: vi.fn(),
    getSessions: () => undefined, getWorkspaceRoot: () => '/repo',
    hasActiveSession: () => false, isStreamingActive: () => false,
  })
  engines.add(instance)
  instance.inkStream.setEnabled(false)
  instance.deepyMascot.configure({ enabled: false, mascot: 'off', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
  instance.homeRipple.configure({
    enabled: true, homeRipple: false, homeGlow: false, motionLevel: 'off', osReducedMotion: true,
    colorScheme: 'dark', palette: 'obsidian', accentTone: 'follow', ambientMul: 0,
  })
  instance.configureOptional(settings, 'en', { toolSummaries: false, titles: false })
  instance.attach()
  return { instance, errors }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  document.head.replaceChildren()
  document.body.innerHTML = '<main><article data-assistant-markdown>Read https://example.test/guide</article></main>'
})
afterEach(() => {
  for (const instance of engines) instance.destroy()
  engines.clear()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('production engine DOM observation ownership', () => {
  it('shares one native observer across residents and deferred controllers, then releases it and starts a fresh lifetime', async () => {
    const observed = observeNative()
    const { instance, errors } = open()
    expect(observed.instances).toHaveLength(1)
    expect(observed.live()).toBe(1)
    instance.configureOptional({ ...settings, omniModule: 'on' }, 'en', { toolSummaries: false, titles: false })
    await vi.advanceTimersByTimeAsync(100)
    expect(document.querySelector('.ag-omni-autolink')?.textContent).toBe('https://example.test/guide')
    expect(observed.instances).toHaveLength(1)
    const prose = document.querySelector('article')!
    prose.append(document.createTextNode(' and https://example.test/next'))
    await vi.advanceTimersByTimeAsync(300)
    expect(document.querySelectorAll('.ag-omni-autolink')).toHaveLength(2)
    instance.configureOptional(settings, 'en', { toolSummaries: false, titles: false })
    await vi.advanceTimersByTimeAsync(300)
    expect(document.querySelector('.ag-omni-autolink')).toBeNull()
    expect(observed.live()).toBe(1)
    expect(observed.instances).toHaveLength(1)
    expect(errors).toEqual([])
    instance.destroy()
    expect(observed.live()).toBe(0)
    const retiredCallbacks = observed.instances[0]!.callbacks
    document.body.append(document.createElement('aside'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(observed.instances[0]!.callbacks).toBe(retiredCallbacks)
    const next = open()
    expect(observed.instances).toHaveLength(2)
    expect(observed.live()).toBe(1)
    next.instance.destroy()
    expect(observed.live()).toBe(0)
    expect(next.errors).toEqual([])
  })

  it('settles without native mutation callbacks or scheduled scans recurring in an unchanged document', async () => {
    const observed = observeNative()
    const { instance } = open()
    instance.configureOptional({ ...settings, omniModule: 'on' }, 'en', { toolSummaries: false, titles: false })
    await vi.advanceTimersByTimeAsync(1000)
    const callbacks = observed.instances[0]!.callbacks
    const timers = vi.getTimerCount()
    await vi.advanceTimersByTimeAsync(2000)
    expect(observed.instances[0]!.callbacks).toBe(callbacks)
    expect(vi.getTimerCount()).toBe(timers)
    expect(observed.live()).toBe(1)
    instance.destroy()
    await vi.advanceTimersByTimeAsync(1000)
    expect(observed.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
