// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPrismDomObserver, type PrismDomObservation, type PrismDomSubscribe } from '../src/theme/client/runtime/dom-observation.ts'
import { InkStreamController } from '../src/theme/client/runtime/ink-stream.ts'
import { MotionChoreographyController } from '../src/theme/client/runtime/motion-choreography.ts'
import { HostI18nRuntime } from '../src/theme/client/runtime/host-i18n.ts'
import { DeepyMascotController } from '../src/theme/client/runtime/deepy-mascot.ts'
import { HomeRippleController } from '../src/theme/client/runtime/home-ripple-controller.ts'
import { ConvAuraController } from '../src/theme/client/runtime/conv-aura-controller.ts'
import { ModelGlyphController } from '../src/theme/client/runtime/model-glyphs.ts'
import { WorkbenchEnhancer } from '../src/theme/client/runtime/workbench-enhancer.ts'
import { DEFAULT_PRISM_SETTINGS } from '../src/theme/shared/schema.ts'

const disposers: Array<() => void> = []

function trackNativeObservers() {
  const NativeObserver = globalThis.MutationObserver
  const instances: TrackedObserver[] = []
  class TrackedObserver extends NativeObserver {
    readonly targets = new Map<Node, MutationObserverInit>()
    batches = 0

    constructor(receive: MutationCallback) {
      super((records, observer) => { this.batches++; receive(records, observer) })
      instances.push(this)
    }

    override observe(target: Node, options: MutationObserverInit): void {
      super.observe(target, options)
      this.targets.set(target, options)
    }

    override disconnect(): void {
      super.disconnect()
      this.targets.clear()
    }
  }
  vi.stubGlobal('MutationObserver', TrackedObserver)
  return {
    instances,
    live: () => instances.filter(instance => instance.targets.size > 0).length,
    batches: () => instances.reduce((count, instance) => count + instance.batches, 0),
  }
}

function createGroup(doc: Document | undefined, observeDom?: PrismDomSubscribe) {
  const ink = new InkStreamController(doc, observeDom)
  const motion = new MotionChoreographyController(doc, observeDom)
  const host = new HostI18nRuntime(doc, observeDom)
  const deepy = new DeepyMascotController(doc, undefined, observeDom)
  const home = new HomeRippleController(doc, observeDom)
  const aura = new ConvAuraController(doc, undefined, observeDom)
  const models = new ModelGlyphController(doc, observeDom)
  const workbench = new WorkbenchEnhancer(
    { ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off', placeholderStyle: 'studio' }, 'en', doc, window, observeDom,
  )
  const controllers = [ink, motion, host, deepy, home, aura, models, workbench]
  const destroy = () => { for (const controller of controllers.toReversed()) controller.destroy() }
  disposers.push(destroy)
  return {
    ink, motion, host, deepy, home, aura, models, workbench, controllers, destroy,
    attach() {
      motion.configure({ enabled: true, effectiveMotion: 'standard', composerRestyle: true, performanceMode: 'balanced' })
      deepy.configure({ enabled: true, mascot: 'whale', habitat: 'auto', motionLevel: 'standard', osReducedMotion: true })
      home.configure({
        enabled: true, homeRipple: true, homeGlow: true, motionLevel: 'standard', osReducedMotion: true,
        colorScheme: 'dark', palette: 'obsidian', accentTone: 'follow', ambientMul: 1,
      })
      aura.configure({
        enabled: true, convRipple: 'medium', darkAuraStyle: 'prism', darkAura: 'balanced',
        motionLevel: 'standard', osReducedMotion: true, colorScheme: 'dark', palette: 'obsidian', accentTone: 'follow', ambientMul: 1,
      })
      models.configure({ enabled: true, composerRestyle: true, accentTone: 'follow', reduceMotion: true })
      ink.attach()
      motion.attach()
      host.configure('on', 'en')
      deepy.attach()
      home.attach()
      aura.attach()
      models.attach()
      workbench.attach()
    },
  }
}

function createOwner(): PrismDomObservation {
  const owner = createPrismDomObserver(document)
  disposers.push(owner.dispose)
  return owner
}

function nativeLayout() {
  document.body.innerHTML = `
    <main data-phase="hero"></main>
    <section data-phase="active">
      <div data-chat-flow><div data-user-message><div data-user-bubble>First heading</div></div></div>
      <div data-assistant-markdown data-streaming="true"><p>Initial</p></div>
      <div data-composer-seat><div data-composer-stack><div data-composer-root><div data-composer-card>
        <textarea placeholder="Native placeholder"></textarea>
        <button data-composer-submit></button>
      </div></div></div></div>
      <div data-model-selector-root><button data-testid="model-selector-trigger" data-model-id="deepseek-v4" data-effort-id="high">
        <span data-model-label>DeepSeek V4</span>
      </button></div>
    </section>`
  const draft = document.querySelector('textarea')!
  draft.value = 'Keep this native draft'
  return {
    draft,
    heading: document.querySelector('[data-user-bubble]')!.firstChild as Text,
    markdown: document.querySelector('p')!,
    submit: document.querySelector<HTMLButtonElement>('[data-composer-submit]')!,
    model: document.querySelector<HTMLButtonElement>('[data-testid="model-selector-trigger"]')!,
  }
}

function nativeSidebar() {
  const slot = document.createElement('div')
  slot.setAttribute('data-slot', 'sidebar')
  const root = document.createElement('div')
  root.innerHTML = `<div data-sidebar-scrollport><div data-slot="sidebar.workspaces"><div>
    <div data-sidebar-list-area><div role="tree">
      <div role="treeitem" data-row-key="session:first" aria-selected="true" tabindex="0">First session</div>
      <div role="treeitem" data-row-key="session:second" aria-selected="false" tabindex="0">Second session</div>
    </div></div>
  </div></div></div>`
  slot.appendChild(root)
  document.body.prepend(slot)
  return { slot, root, scrollport: root.firstElementChild!, row: root.querySelector<HTMLElement>('[role="treeitem"]')! }
}

async function deliverMutations() { await Promise.resolve(); await Promise.resolve() }
async function settle() { await deliverMutations(); await vi.runAllTimersAsync(); await deliverMutations() }

beforeEach(() => {
  vi.useFakeTimers({ loopLimit: 100 })
  document.body.replaceChildren()
  for (const root of [document.documentElement, document.body]) {
    for (const attribute of [...root.attributes]) if (attribute.name.startsWith('data-')) root.removeAttribute(attribute.name)
  }
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhdGlj')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (kind: string) {
    return kind === '2d' ? {
      imageSmoothingEnabled: false, font: '', textBaseline: '', fillStyle: '',
      globalAlpha: 1, globalCompositeOperation: 'source-over',
      setTransform: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(),
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), rotate: vi.fn(),
      drawImage: vi.fn(), beginPath: vi.fn(), ellipse: vi.fn(), fill: vi.fn(),
      createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: vi.fn(),
      createLinearGradient: () => ({ addColorStop: vi.fn() }),
      createRadialGradient: () => ({ addColorStop: vi.fn() }),
    } as unknown as CanvasRenderingContext2D : null
  } as typeof HTMLCanvasElement.prototype.getContext)
})

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('resident controllers sharing native DOM observation', () => {
  it('keeps streamed assistant chunks away from document-wide layout and localization passes', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const conversation = ui.markdown.closest<HTMLElement>('[data-phase="active"]')!
    conversation.setAttribute('data-conversation-content', '')
    conversation.setAttribute('data-conversation-session', 'stream-fixture')
    const group = createGroup(document, createOwner().subscribe)
    group.attach()
    await settle()
    const expensive = [
      vi.spyOn(group.motion, 'syncPass'), vi.spyOn(group.host, 'translateSubtree'),
      vi.spyOn(group.deepy, 'syncStageState'), vi.spyOn(group.home, 'syncMount'),
      vi.spyOn(group.aura, 'syncState'), vi.spyOn(group.models, 'syncAll'), vi.spyOn(group.workbench, 'syncAll'),
    ]
    const before = native.batches()
    for (let index = 0; index < 80; index += 1) {
      const chunk = document.createElement('span')
      chunk.textContent = ` reply chunk ${index}`
      ui.markdown.append(chunk)
    }
    await deliverMutations()
    expect(native.batches()).toBeGreaterThan(before)
    for (const sync of expensive) expect(sync).not.toHaveBeenCalled()
    await settle()
    for (const sync of expensive) expect(sync).not.toHaveBeenCalled()
  })

  it('constructs lazily, drives eight controllers through the shared owner and retains the upstream rig observer', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const owner = createOwner()
    const group = createGroup(document, owner.subscribe)
    expect(native.instances).toHaveLength(0)
    group.attach()
    document.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-trigger')!.click()
    await settle()
    expect(native.instances).toHaveLength(2)
    expect(native.live()).toBe(2)
    const sharedObserver = native.instances.find(instance => instance.targets.has(document.body))
    expect(sharedObserver).toBeDefined()
    expect(sharedObserver!.targets.get(document.body)).toMatchObject({
      childList: true, subtree: true, characterData: true, attributes: true,
    })
    expect(sharedObserver!.targets.get(document.body)!.attributeFilter).toEqual(
      expect.arrayContaining(['data-effort-id', 'title', 'data-streaming', 'data-state', 'data-row-key', 'aria-selected', 'data-session-running', 'data-sidebar-scrollport']),
    )
    expect(sharedObserver!.targets.get(document.body)!.attributeFilter).not.toContain('style')
    expect(sharedObserver!.targets.get(document.body)!.attributeFilter).not.toContain('class')
    expect(sharedObserver!.targets.get(document.documentElement)).toMatchObject({
      attributes: true, subtree: false, childList: false,
    })
    expect(sharedObserver!.targets.get(document.documentElement)!.attributeFilter).toEqual(
      expect.arrayContaining(['data-ag-cs-win-blur', 'data-ag-cs-wallpaper', 'data-ag-cs-motion']),
    )
    expect(group.home.isMounted()).toBe(true)
    expect(group.aura.isMounted()).toBe(true)

    const chrome = document.createElement('button')
    chrome.setAttribute('data-sidebar-toggle', '')
    chrome.textContent = 'Settings'
    document.body.appendChild(chrome)
    ui.markdown.firstChild!.textContent = 'Initial plus streamed tokens'
    ui.heading.data = 'Edited heading'
    ui.model.setAttribute('data-effort-id', 'xhigh')
    ui.submit.setAttribute('data-composer-stop', '')
    await deliverMutations()
    await vi.advanceTimersByTimeAsync(60)
    expect(ui.markdown.classList.contains('ag-cs-stream-chunk')).toBe(true)
    await settle()
    expect(chrome.textContent).toBe('设置')
    expect(chrome.getAttribute('data-ag-cs-icon-injected')).toBe('panel-left')
    expect(ui.markdown.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(document.querySelector('.ag-cs-nav-outline-item')!.textContent).toBe('1. Edited heading')
    expect(ui.model.querySelector('.ag-cs-model-glyph')!.getAttribute('data-tier')).toBe('xhigh')
    expect(group.aura.getPhase()).toBe('running')
    expect(group.deepy.getPose()).toBe('streaming')

    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    await deliverMutations()
    expect(group.deepy.isSleeping()).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-win-blur')
    document.documentElement.setAttribute('data-ag-cs-wallpaper', 'true')
    await settle()
    expect(group.deepy.isSleeping()).toBe(false)
    expect(group.home.isMounted()).toBe(false)
    expect(group.aura.isMounted()).toBe(false)
    document.documentElement.removeAttribute('data-ag-cs-wallpaper')
    await settle()
    expect(group.home.isMounted()).toBe(true)
    expect(group.aura.isMounted()).toBe(true)
    expect(document.querySelector('textarea')).toBe(ui.draft)
    expect(ui.draft.value).toBe('Keep this native draft')
    expect(native.instances).toHaveLength(2)
    expect(vi.getTimerCount()).toBe(0)
    const batches = native.batches()
    await vi.advanceTimersByTimeAsync(5000)
    expect(native.batches()).toBe(batches)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retains each controller filter and the glyph self-mutation exclusion', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const group = createGroup(document, createOwner().subscribe)
    group.attach()
    await settle()
    const motion = vi.spyOn(group.motion, 'syncPass')
    const deepy = vi.spyOn(group.deepy, 'syncStageState')
    const home = vi.spyOn(group.home, 'syncMount')
    const aura = vi.spyOn(group.aura, 'syncState')
    const models = vi.spyOn(group.models, 'syncAll')
    const workbench = vi.spyOn(group.workbench, 'syncAll')
    const batches = native.batches()
    ui.model.style.opacity = '0.5'
    ui.model.classList.add('native-hover')
    await deliverMutations()
    expect(native.batches()).toBe(batches)

    // A same-value native attribute emits a record without requiring a glyph rebuild.
    ui.model.setAttribute('data-effort-id', 'high')
    await deliverMutations()
    expect(models).toHaveBeenCalledOnce()
    for (const unrelated of [motion, deepy, home, aura, workbench]) expect(unrelated).not.toHaveBeenCalled()
    models.mockClear()
    ui.model.querySelector('.ag-cs-model-glyph')!.setAttribute('data-selected', 'true')
    await deliverMutations()
    expect(models).not.toHaveBeenCalled()

    document.documentElement.setAttribute('data-ag-cs-style', 'prism')
    await deliverMutations()
    expect(deepy).toHaveBeenCalledOnce()
    for (const unrelated of [motion, home, aura, models, workbench]) expect(unrelated).not.toHaveBeenCalled()
    deepy.mockClear()
    document.body.setAttribute('data-ag-cs-style', 'body-is-not-the-root')
    await deliverMutations()
    expect(deepy).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('observes only the native sidebar root styles and remains quiet during descendant and model animation', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const sidebar = nativeSidebar()
    const group = createGroup(document, createOwner().subscribe)
    group.attach()
    await settle()
    const shared = native.instances.find(instance => instance.targets.has(document.body))!
    expect(shared.targets.get(document.body)!.attributeFilter).not.toContain('style')
    expect(shared.targets.get(document.body)!.attributeFilter).not.toContain('class')
    expect(shared.targets.get(sidebar.root)).toMatchObject({
      attributes: true, attributeFilter: ['class', 'style'], subtree: false, childList: false,
    })
    const workbench = vi.spyOn(group.workbench, 'syncAll')
    const peers = [
      vi.spyOn(group.ink, 'processNodes'), vi.spyOn(group.motion, 'syncPass'),
      vi.spyOn(group.host, 'translateSubtree'), vi.spyOn(group.deepy, 'syncStageState'),
      vi.spyOn(group.home, 'syncMount'), vi.spyOn(group.aura, 'syncState'), vi.spyOn(group.models, 'syncAll'),
    ]
    const batches = native.batches()
    ui.model.style.opacity = '0.5'
    ui.model.classList.add('native-hover')
    ui.model.querySelector<HTMLElement>('.ag-cs-model-glyph')!.style.transform = 'scale(1.1)'
    document.querySelector<HTMLElement>('[data-mascot-id]')!.style.transform = 'translate3d(4px, 0, 0)'
    sidebar.row.style.opacity = '0.75'
    sidebar.row.classList.add('native-hover')
    await settle()
    expect(native.batches()).toBe(batches)
    expect(workbench).not.toHaveBeenCalled()
    for (const peer of peers) expect(peer).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)

    sidebar.root.style.width = '52px'
    sidebar.root.classList.add('native-collapsed')
    await settle()
    expect(workbench).toHaveBeenCalledOnce()
    for (const peer of peers) expect(peer).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    workbench.mockClear()
    sidebar.scrollport.removeAttribute('data-sidebar-scrollport')
    await settle()
    expect(workbench).toHaveBeenCalledOnce()
    expect(sidebar.root.getAttribute('data-sidebar-collapsed')).toBe('true')
    const settledBatches = native.batches()
    await vi.advanceTimersByTimeAsync(5000)
    expect(native.batches()).toBe(settledBatches)
    expect(workbench).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('moves sidebar style ownership on remount and releases it on disable and teardown', async () => {
    const native = trackNativeObservers()
    nativeLayout()
    const previous = nativeSidebar()
    const group = createGroup(document, createOwner().subscribe)
    group.attach()
    await settle()
    const shared = native.instances.find(instance => instance.targets.has(document.body))!
    expect(shared.targets.has(previous.root)).toBe(true)
    const next = nativeSidebar()
    previous.slot.replaceWith(next.slot)
    await settle()
    expect(shared.targets.has(previous.root)).toBe(false)
    expect(shared.targets.has(next.root)).toBe(true)
    expect(native.instances).toHaveLength(2)
    const batches = native.batches()
    previous.root.style.width = '52px'
    next.row.style.opacity = '0.5'
    await settle()
    expect(native.batches()).toBe(batches)
    expect(vi.getTimerCount()).toBe(0)

    group.workbench.update({ ...DEFAULT_PRISM_SETTINGS, enabled: false }, 'en')
    await settle()
    expect(shared.targets.has(next.root)).toBe(false)
    const disabledBatches = native.batches()
    next.root.style.width = '52px'
    next.root.classList.add('native-collapsed')
    await settle()
    expect(native.batches()).toBe(disabledBatches)
    expect(vi.getTimerCount()).toBe(0)
    group.workbench.update({ ...DEFAULT_PRISM_SETTINGS, motionLevel: 'off' }, 'en')
    await settle()
    expect(shared.targets.has(next.root)).toBe(true)
    expect(native.instances).toHaveLength(2)
    const workbench = vi.spyOn(group.workbench, 'syncAll')
    next.root.style.width = '280px'
    group.destroy()
    workbench.mockClear()
    expect(native.live()).toBe(0)
    await settle()
    expect(workbench).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retires queued callbacks, reaches zero, and starts a fresh group on the same owner', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const owner = createOwner()
    const group = createGroup(document, owner.subscribe)
    group.attach()
    await settle()
    const retired = [
      [group.ink, vi.spyOn(group.ink, 'processNodes')],
      [group.motion, vi.spyOn(group.motion, 'syncPass')],
      [group.host, vi.spyOn(group.host, 'translateSubtree')],
      [group.deepy, vi.spyOn(group.deepy, 'syncStageState')],
      [group.home, vi.spyOn(group.home, 'syncMount')],
      [group.aura, vi.spyOn(group.aura, 'syncState')],
      [group.models, vi.spyOn(group.models, 'syncAll')],
      [group.workbench, vi.spyOn(group.workbench, 'syncAll')],
    ] as const
    ui.heading.data = 'Queued before retirement'
    ui.submit.setAttribute('data-composer-stop', '')
    for (const [controller, spy] of retired.toReversed()) {
      controller.destroy()
      spy.mockClear()
    }
    expect(native.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
    ui.markdown.firstChild!.textContent = 'Retired controllers must ignore this'
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    await settle()
    for (const [, spy] of retired) expect(spy).not.toHaveBeenCalled()
    expect(document.querySelector('.ag-cs-nav-outline-trigger')).toBeNull()
    expect(document.querySelector('.ag-cs-mascot-stage')).toBeNull()
    expect(document.querySelector('.ag-cs-model-glyph')).toBeNull()
    expect(ui.draft.placeholder).toBe('Native placeholder')

    const next = createGroup(document, owner.subscribe)
    next.attach()
    await settle()
    expect(native.instances).toHaveLength(4)
    expect(native.live()).toBe(2)
    expect(document.querySelector('.ag-cs-mascot-stage')).not.toBeNull()
    ui.model.setAttribute('data-effort-id', 'low')
    await settle()
    expect(ui.model.querySelector('.ag-cs-model-glyph')!.getAttribute('data-tier')).toBe('low')
    for (const [, spy] of retired) expect(spy).not.toHaveBeenCalled()
    next.destroy()
    expect(native.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('reattaches ink and localization without disconnecting peers or duplicating subscriptions', async () => {
    const native = trackNativeObservers()
    const ui = nativeLayout()
    const group = createGroup(document, createOwner().subscribe)
    group.attach()
    await settle()
    group.ink.detach()
    group.host.deactivate()
    group.ink.attach(ui.markdown)
    group.host.configure('on', 'en')
    group.models.attach()
    group.workbench.attach()
    await settle()
    const models = vi.spyOn(group.models, 'syncAll')
    ui.model.setAttribute('data-effort-id', 'high')
    await deliverMutations()
    expect(models).toHaveBeenCalledOnce()
    const outside = document.createElement('div')
    outside.setAttribute('data-assistant-markdown', '')
    outside.setAttribute('data-streaming', 'true')
    outside.textContent = 'Outside the explicit ink root'
    const chrome = document.createElement('button')
    chrome.textContent = 'Save'
    document.body.append(outside, chrome)
    ui.markdown.firstChild!.textContent = 'Inside the explicit ink root'
    await deliverMutations()
    await vi.advanceTimersByTimeAsync(60)
    expect(ui.markdown.classList.contains('ag-cs-stream-chunk')).toBe(true)
    expect(outside.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(chrome.textContent).toBe('保存')
    await settle()
    expect(ui.markdown.classList.contains('ag-cs-stream-chunk')).toBe(false)
    expect(native.instances).toHaveLength(2)
    group.destroy()
    expect(native.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps standalone fallback owners local and releases every native lifetime', async () => {
    const native = trackNativeObservers()
    nativeLayout()
    const group = createGroup(document)
    expect(native.instances).toHaveLength(0)
    group.attach()
    await settle()
    expect(native.instances).toHaveLength(9)
    expect(native.live()).toBe(9)
    group.destroy()
    expect(native.live()).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not construct or subscribe without a Document or a native fallback', async () => {
    const native = trackNativeObservers()
    vi.stubGlobal('document', undefined)
    const subscribe = vi.fn<PrismDomSubscribe>(() => { throw new Error('SSR must not subscribe') })
    const ssr = createGroup(undefined, subscribe)
    ssr.attach()
    ssr.destroy()
    expect(subscribe).not.toHaveBeenCalled()
    expect(native.instances).toHaveLength(0)
    vi.unstubAllGlobals()

    nativeLayout()
    vi.stubGlobal('MutationObserver', undefined)
    const standalone = createGroup(document)
    standalone.attach()
    await settle()
    expect(document.querySelector('.ag-cs-model-glyph')).not.toBeNull()
    standalone.destroy()
    expect(vi.getTimerCount()).toBe(0)
  })
})
