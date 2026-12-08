// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import bond from '../src/theme/client/runtime/upstream-mascot-bond-core.cjs'
import { mountDualMascotStage, type UpstreamDualMascotStage } from '../src/theme/client/runtime/upstream-dual-mascot-rig.js'
import { DeepyMascotController } from '../src/theme/client/runtime/deepy-mascot.ts'

const cleanup: Array<() => void> = []
let clock = 1000
beforeEach(() => {
  vi.useFakeTimers()
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 760, height: 100, left: 0, top: 500, right: 760, bottom: 600 } as DOMRect)
  localStorage.clear()
})
afterEach(() => {
  for (const dispose of cleanup.splice(0).reverse()) dispose()
  document.body.replaceChildren()
  document.documentElement.removeAttribute('data-ag-cs-has-mascot')
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function stage(mascot = 'quad-minis', reducedMotion = true) {
  const host = document.createElement('div')
  document.body.append(host)
  const rig = mountDualMascotStage(host, { mascot, reducedMotion, keyboardAccess: true, pauseOnBlur: false })!
  cleanup.push(() => rig.destroy())
  return { rig, host }
}
function actor(host: HTMLElement, id = 'cat') { return host.querySelector<HTMLElement>(`[data-mascot-id="${id}"]`)! }
function pointer(el: Element, type: string, x = 200, y = 500, extra: MouseEventInit = {}) {
  el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, ...extra }))
}
function tap(el: Element) { pointer(el, 'pointerdown'); clock += 10; pointer(el, 'pointerup') }
function snapshot(rig: UpstreamDualMascotStage) { return rig.getBondState()! }
function memoryStorage() {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: vi.fn((key: string, value: string) => { data.set(key, value) }) }
}
function store(storage = memoryStorage()) {
  const value = bond.createBondStore(window, { storage, nowFn: () => clock })
  cleanup.push(value.dispose)
  return { value, storage }
}

describe('real stage interactions feed the independent Bond channel', () => {
  it.each(['textarea', 'editable'])('records punctuation from actual %s input in the active composer and removes the listener on destroy', kind => {
    document.body.innerHTML = `
      <main data-conversation-content data-conversation-session="conversation-a"><div data-composer-card></div></main>
      <main data-conversation-content data-conversation-session="conversation-b"><div data-composer-card></div></main>`
    const cards = [...document.querySelectorAll<HTMLElement>('[data-composer-card]')]
    const active = kind === 'textarea' ? document.createElement('textarea') : document.createElement('div')
    if (kind === 'textarea') (active as HTMLTextAreaElement).value = 'What?'
    else { active.setAttribute('data-composer-input', ''); active.setAttribute('contenteditable', 'true'); active.textContent = 'What?' }
    cards[0]!.append(active)
    const inactive = document.createElement('textarea'); inactive.value = 'Also?'; cards[1]!.append(inactive)

    const controller = new DeepyMascotController(document, undefined, undefined, () => 'conversation-a')
    cleanup.push(() => controller.destroy())
    controller.configure({ enabled: true, mascot: 'quad-minis', habitat: 'off', motionLevel: 'off', osReducedMotion: true })
    controller.attach()
    const input = (target: Element, inputType: string) => target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType, data: '?' }))
    input(inactive, 'insertText')
    expect(controller.getBondState()?.codex.typing_punct).toBeUndefined()
    input(active, 'insertText')
    expect(controller.getBondState()?.codex.typing_punct).toEqual({ n: 1, p: ['cat'] })
    input(active, 'deleteContentBackward')
    expect(controller.getBondState()?.codex.typing_punct?.n).toBe(1)

    const removeListener = vi.spyOn(document, 'removeEventListener')
    controller.destroy()
    expect(removeListener).toHaveBeenCalledWith('input', expect.any(Function), true)
    const saved = localStorage.getItem(bond.STORAGE_KEY)
    input(active, 'insertText')
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBe(saved)
  })

  it('starts locked and grants poke XP once per species per cooldown, while preserving actual interaction counts', () => {
    const { rig } = stage()
    expect(snapshot(rig).codex).toEqual({})
    rig.notify('not-an-upstream-event')
    rig.onUserType('plain text')
    rig.notify('streamDone', { error: true })
    expect(snapshot(rig).codex).toEqual({})
    rig.poke('cat')
    rig.poke('cat')
    rig.poke('whale')
    expect(snapshot(rig).codex.poke).toEqual({ n: 3, p: ['cat', 'whale'] })
    expect(snapshot(rig).pets.cat.xp).toBe(4)
    expect(snapshot(rig).pets.whale.xp).toBe(4)
    clock += 2499; rig.poke('cat')
    expect(snapshot(rig).pets.cat.xp).toBe(4)
    clock += 1; rig.poke('cat')
    expect(snapshot(rig).pets.cat.xp).toBe(8)
    expect(snapshot(rig).codex.poke?.n).toBe(5)
    expect(localStorage.getItem(bond.STORAGE_KEY)).toBeNull()
    rig.destroy()
    expect(JSON.parse(localStorage.getItem(bond.STORAGE_KEY)!).pets.cat.xp).toBe(8)
    const restored = stage().rig
    expect(snapshot(restored).codex.poke).toEqual({ n: 5, p: ['cat', 'whale'] })
  })

  it('records held petting, context-menu donuts, Alt coffee and mini-crab taps from their real DOM handlers', () => {
    const { rig, host } = stage()
    const cat = actor(host)
    pointer(cat, 'pointerdown')
    clock += 360; vi.advanceTimersByTime(360)
    pointer(cat, 'pointerup')
    expect(snapshot(rig).codex.pet).toEqual({ n: 1, p: ['cat'] })
    expect(snapshot(rig).codex.poke).toBeUndefined()
    cat.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    pointer(actor(host, 'whale'), 'pointerdown', 200, 500, { altKey: true })
    const mini = host.querySelector('[data-mini-crab="cowboy"]')!
    expect(mini).not.toBeNull()
    tap(mini)
    expect(snapshot(rig).codex.feed_donut).toEqual({ n: 1, p: ['cat'] })
    expect(snapshot(rig).codex.feed_coffee).toEqual({ n: 1, p: ['whale'] })
    expect(snapshot(rig).codex.mini_crabs).toEqual({ n: 1, p: ['cat', 'clawd', 'dragon', 'whale'] })
    expect(snapshot(rig).pets.cat.xp).toBe(28)
    expect(snapshot(rig).pets.whale.xp).toBe(22)
  })

  it('records waking only when a sleeping actor is clicked and credits only real members of a successful tower', () => {
    const { rig, host } = stage()
    // A nonworking whale naturally sleeps in the 9–18s phase.
    clock = 10_000
    tap(actor(host, 'whale'))
    expect(snapshot(rig).codex.sleep_wake).toEqual({ n: 1, p: ['whale'] })
    expect(snapshot(rig).codex.poke).toBeUndefined()
    expect(rig.stackOnto('cat', 'cat')).toBe(false)
    expect(snapshot(rig).codex.tower_stack).toBeUndefined()
    expect(rig.stackOnto('whale', 'cat')).toBe(true)
    expect(snapshot(rig).codex.tower_stack).toEqual({ n: 1, p: ['cat', 'whale'] })
    expect(snapshot(rig).pets.cat.xp).toBe(10)
    expect(snapshot(rig).pets.whale.xp).toBe(15)
    expect(snapshot(rig).pets.dragon.xp).toBe(0)
  })

  it('requires tuned and forged gates, a cat tower and four actual pokes to discover chroma', () => {
    const { rig } = stage()
    for (let i = 0; i < 5; i++) rig.poke('cat')
    expect(snapshot(rig).codex.chroma_cat).toBeUndefined()
    rig.notify('model-shift')
    rig.notify('code-copied')
    rig.poke('cat')
    expect(snapshot(rig).codex.chroma_cat).toBeUndefined()
    rig.stackOnto('whale', 'cat')
    for (let i = 0; i < 3; i++) { clock += 80; rig.poke('cat') }
    expect(snapshot(rig).codex.chroma_cat).toBeUndefined()
    clock += 80; rig.poke('cat')
    expect(snapshot(rig).codex.chroma_cat).toEqual({ n: 1, p: ['cat'] })
    expect(snapshot(rig).pets.whale.xp).toBe(10)
  })

  it.each([
    ['typing_punct', (rig: UpstreamDualMascotStage) => rig.onUserType('why?'), 3, ['cat']],
    ['send_salute', (rig: UpstreamDualMascotStage) => rig.notify('send'), 4, ['cat']],
    ['slash_theater', (rig: UpstreamDualMascotStage) => rig.notify('slash-cmd', { cmd: 'plan' }), 8, ['cat']],
    ['camp_handoff', (rig: UpstreamDualMascotStage) => rig.notify('model-shift'), 4, ['cat']],
    ['code_copied', (rig: UpstreamDualMascotStage) => rig.notify('code-copied'), 5, ['cat']],
    ['ripple_gaze', (rig: UpstreamDualMascotStage) => rig.notify('ripple', { x: 100 }), 3, ['cat', 'clawd', 'dragon', 'whale']],
    ['task_complete', (rig: UpstreamDualMascotStage) => rig.notify('complete'), 8, ['cat', 'clawd', 'dragon', 'whale']],
    ['files_changed', (rig: UpstreamDualMascotStage) => rig.notify('files-changed'), 5, ['cat']],
  ] as const)('credits %s through the upstream stage operation and preserves cooldowns', (id, action, xp, species) => {
    const { rig } = stage()
    action(rig)
    expect(snapshot(rig).codex[id]).toEqual({ n: 1, p: species })
    for (const [kind, pet] of Object.entries(snapshot(rig).pets)) expect(pet.xp).toBe(species.includes(kind as never) ? xp : 0)
    action(rig)
    expect(snapshot(rig).codex[id]?.n).toBe(2)
    expect(snapshot(rig).pets.cat.xp).toBe(xp)
  })

  it('discovers social interaction from a real drag encounter and limits awards to the encountered pair', () => {
    const { rig, host } = stage('crab', false)
    const states = rig.getLayoutSnapshot().actors as unknown as Array<{ id: string; x: number }>
    const cat = states.find(a => a.id === 'cat')!, crab = states.find(a => a.id === 'clawd')!
    pointer(actor(host), 'pointerdown', 200, 500)
    clock += 20
    pointer(actor(host), 'pointermove', 200 + crab.x - cat.x, 500)
    pointer(actor(host), 'pointerup', 200 + crab.x - cat.x, 500)
    expect(snapshot(rig).codex.drag_social?.p.sort()).toEqual(['cat', 'clawd'])
    expect(snapshot(rig).pets.cat.xp).toBe(6)
    expect(snapshot(rig).pets.clawd.xp).toBe(6)
  })

  it('records toss anger after three actual throws and landings', () => {
    const { rig, host } = stage('r:w1', false)
    const whale = actor(host, 'whale')
    for (let i = 0; i < 3; i++) {
      pointer(whale, 'pointerdown', 200, 500)
      clock += 20; pointer(whale, 'pointermove', 200, 460)
      clock += 50; pointer(whale, 'pointerup', 200, 460)
      for (let frame = 0; frame < 100; frame++) { clock += 16; vi.advanceTimersByTime(16) }
    }
    expect(snapshot(rig).codex.toss_angry).toEqual({ n: 1, p: ['whale'] })
    expect(snapshot(rig).pets.whale.xp).toBe(3)
  })

  it('preserves the same live store and cooldown through existing chat moves, then flushes on disable', () => {
    let route = 'a'
    const makeCard = (id: string) => {
      const view = document.createElement('main')
      view.setAttribute('data-conversation-content', '')
      view.setAttribute('data-conversation-session', id)
      const card = document.createElement('div'); card.setAttribute('data-composer-card', '')
      view.append(card); document.body.append(view)
      return card
    }
    const first = makeCard('a'), second = makeCard('b')
    const controller = new DeepyMascotController(document, undefined, undefined, () => route)
    cleanup.push(() => controller.destroy())
    const config = { enabled: true, mascot: 'whale', habitat: 'off', motionLevel: 'off', osReducedMotion: true } as const
    controller.configure(config)
    controller.attach()
    controller.triggerReaction()
    const original = first.querySelector('[data-mascot-id="whale"]')
    expect(controller.getBondState()?.pets.whale.xp).toBe(4)
    route = 'b'; controller.syncStageState()
    expect(second.querySelector('[data-mascot-id="whale"]')).toBe(original)
    controller.triggerReaction()
    expect(controller.getBondState()?.pets.whale.xp).toBe(4)
    expect(controller.getBondState()?.codex.poke?.n).toBe(2)
    controller.configure({ ...config, enabled: false })
    expect(JSON.parse(localStorage.getItem(bond.STORAGE_KEY)!).pets.whale.xp).toBe(4)
    expect(controller.getBondState()).toBeNull()
    vi.advanceTimersByTime(0) // jsdom's browser-owned StorageEvent after flush.
    expect(vi.getTimerCount()).toBe(0)
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    vi.advanceTimersByTime(3000)
    expect(writes).not.toHaveBeenCalled()
  })
})

describe('upstream storage merging and lifecycle', () => {
  it('deduplicates species per record, retains independent cooldowns, and exposes new levels at the original thresholds', () => {
    const { value } = store()
    value.record('poke', ['cat', 'cat', 'whale', 'cowboy'])
    expect(value.getSnapshot().pets.cat.xp).toBe(4)
    expect(value.getSnapshot().pets.whale.xp).toBe(4)
    expect(value.getSnapshot().codex.poke?.p).toEqual(['cat', 'whale'])
    value.record('feed_donut', 'cat')
    value.record('feed_coffee', 'cat')
    const result = value.record('pet', 'cat')
    expect(value.getSnapshot().pets.cat.xp).toBe(34)
    expect(result.leveledUpSpecies).toEqual(['cat'])
    expect(bond.resolveBondLevel(34).lv).toBe(2)
    expect([90, 200, 360].map(xp => bond.resolveBondLevel(xp).lv)).toEqual([3, 4, 5])
  })

  it('merges two unflushed stores with the latest persisted state without double applying either delta', () => {
    const storage = memoryStorage()
    const a = store(storage).value, b = store(storage).value
    a.record('poke', 'cat')
    b.record('feed_donut', ['whale', 'cat', 'cat'])
    expect(bond.readSnapshot(window, { storage }).pets.cat.xp).toBe(16)
    const external = bond.readSnapshot(null)
    external.pets.dragon.xp = 90
    storage.setItem(bond.STORAGE_KEY, JSON.stringify(external))
    a.flush()
    expect(bond.readSnapshot(window, { storage }).pets.cat.xp).toBe(16)
    b.dispose(); a.dispose()
    const saved = bond.readSnapshot(window, { storage })
    expect(saved.pets).toEqual({ cat: { xp: 16 }, whale: { xp: 12 }, clawd: { xp: 0 }, dragon: { xp: 90 } })
    expect(saved.codex.poke?.n).toBe(1)
    expect(saved.codex.feed_donut?.n).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('flushes at 2.5 seconds, pagehide, invisibility and disposal, then removes its lifecycle listeners', () => {
    const removeDoc = vi.spyOn(document, 'removeEventListener'), removeWin = vi.spyOn(window, 'removeEventListener')
    const { value, storage } = store()
    value.record('poke', 'cat')
    vi.advanceTimersByTime(2499); expect(storage.setItem).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1); expect(storage.setItem).toHaveBeenCalledOnce()
    value.record('pet', 'cat')
    window.dispatchEvent(new Event('pagehide')); expect(storage.setItem).toHaveBeenCalledTimes(2)
    value.record('feed_donut', 'cat')
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange')); expect(storage.setItem).toHaveBeenCalledTimes(3)
    value.record('feed_coffee', 'cat')
    value.dispose()
    expect(storage.setItem).toHaveBeenCalledTimes(4)
    expect(removeDoc.mock.calls.some(([type]) => type === 'visibilitychange')).toBe(true)
    expect(removeWin.mock.calls.some(([type]) => type === 'pagehide')).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect(value.record('poke', 'cat').ok).toBe(false)
    window.dispatchEvent(new Event('pagehide'))
    expect(storage.setItem).toHaveBeenCalledTimes(4)
  })

  it('sanitizes corrupt and unknown records, and never imports fake species or unknown entries', () => {
    const storage = memoryStorage()
    storage.setItem(bond.STORAGE_KEY, '{broken')
    expect(bond.readSnapshot(window, { storage }).codex).toEqual({})
    storage.setItem(bond.STORAGE_KEY, JSON.stringify({ v: 1, pets: { cat: { xp: -1 }, dragon: { xp: 30.9 } }, codex: {
      made_up: { n: 1, p: ['cat'] }, poke: { n: 3, p: ['crab', 'cat', 'cat', 'cowboy'] }, chroma_cat: { n: 1, p: ['whale', 'cat'] },
    } }))
    const saved = bond.readSnapshot(window, { storage })
    expect(saved.pets.cat.xp).toBe(0)
    expect(saved.pets.dragon.xp).toBe(30)
    expect(saved.codex).toEqual({ poke: { n: 3, p: ['clawd', 'cat'] }, chroma_cat: { n: 1, p: ['cat'] } })
  })
})
