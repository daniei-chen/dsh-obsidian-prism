// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isReducedMotion, observeReducedMotion } from '../src/theme/client/runtime/reduced-motion-guard.ts'
import { NativeThemeTransition, type NativeThemePreference } from '../src/theme/client/runtime/native-theme-transition.ts'

const releases: (() => void)[] = []
const policyAttributes = ['data-ag-cs-motion', 'data-ag-cs-battery-saving', 'data-ag-cs-ignore-rm']
async function flush() { for (let count = 0; count < 8; count++) await Promise.resolve() }

function media(matches = false) {
  const query = Object.assign(new EventTarget(), { matches, media: '(prefers-reduced-motion: reduce)' })
  const matchMedia = vi.fn(() => query as unknown as MediaQueryList)
  vi.stubGlobal('matchMedia', matchMedia)
  return { query, matchMedia, change(value: boolean) { query.matches = value; query.dispatchEvent(new Event('change')) } }
}

afterEach(() => {
  for (const release of releases.splice(0)) release()
  for (const attribute of [...policyAttributes, 'data-ag-cs-win-blur', 'data-prism-theme-transition']) {
    document.documentElement.removeAttribute(attribute)
  }
  document.documentElement.style.cssText = ''
  document.body.replaceChildren()
  delete (document as Partial<Document>).startViewTransition
  delete (document.documentElement as Partial<HTMLElement>).animate
  vi.restoreAllMocks(); vi.unstubAllGlobals()
})

describe('native reduced-motion policy adapter', () => {
  it.each([
    ['off', '0', '1', false, true],
    ['standard', '1', '1', false, true],
    ['standard', '0', '1', true, false],
    ['standard', '0', '0', true, true],
    ['standard', '0', '0', false, false],
    ['subtle', '0', '0', false, false],
    ['ultra', '0', '1', false, false],
  ] as const)('resolves motion=%s battery=%s ignore=%s OS=%s to reduced=%s', (motion, battery, ignore, os, reduced) => {
    media(os)
    for (const [index, value] of [motion, battery, ignore].entries()) document.documentElement.setAttribute(policyAttributes[index], value)
    expect(isReducedMotion(document, window)).toBe(reduced)
  })

  it('caches a media query per window and invalidates it when matchMedia changes', () => {
    const first = media(false)
    expect(isReducedMotion(document, window)).toBe(false)
    first.query.matches = true
    expect(isReducedMotion(document, window)).toBe(true)
    expect(first.matchMedia).toHaveBeenCalledExactlyOnceWith('(prefers-reduced-motion: reduce)')
    const second = media(false)
    expect(isReducedMotion(document, window)).toBe(false)
    expect(second.matchMedia).toHaveBeenCalledOnce()
  })

  it('handles an unavailable OS query without overriding explicit motion-off', () => {
    vi.stubGlobal('matchMedia', undefined)
    expect(isReducedMotion(document, window)).toBe(false)
    vi.stubGlobal('matchMedia', () => { throw new Error('unsupported media query') })
    expect(isReducedMotion(document, window)).toBe(false)
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    expect(isReducedMotion(document, window)).toBe(true)
  })

  it('observes only motion policy and releases modern media, DOM and retained notifications', async () => {
    const { query, change } = media()
    const add = vi.spyOn(query, 'addEventListener'), remove = vi.spyOn(query, 'removeEventListener')
    const changed = vi.fn()
    const release = observeReducedMotion(document, window, changed)
    releases.push(release)
    document.documentElement.setAttribute('data-ag-cs-theme', 'light')
    window.dispatchEvent(new Event('blur'))
    await flush()
    expect(changed).not.toHaveBeenCalled()
    document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
    await flush()
    change(true)
    window.dispatchEvent(new Event('ag-prism-rm-change'))
    expect(changed).toHaveBeenCalledTimes(3)
    release(); changed.mockClear()
    document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    change(false); window.dispatchEvent(new Event('ag-prism-rm-change'))
    await flush()
    expect(changed).not.toHaveBeenCalled()
    expect(add).toHaveBeenCalledExactlyOnceWith('change', changed)
    expect(remove).toHaveBeenCalledWith('change', changed)
    expect(document.documentElement.getAttribute('data-ag-cs-ignore-rm')).toBe('1')
  })

  it('supports legacy media listeners without installing globals or changing native attributes', () => {
    const query = { matches: false, addListener: vi.fn(), removeListener: vi.fn() }
    vi.stubGlobal('matchMedia', () => query)
    const changed = vi.fn()
    const release = observeReducedMotion(document, window, changed)
    releases.push(release)
    expect(query.addListener).toHaveBeenCalledExactlyOnceWith(changed)
    release()
    expect(query.removeListener).toHaveBeenCalledWith(changed)
    expect('__agPrismReducedMotionGuard' in window).toBe(false)
    expect(document.documentElement.hasAttribute('data-ag-cs-ignore-rm')).toBe(false)
  })
})

function transition() {
  const os = media()
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  let preference: NativeThemePreference = 'light'
  const write = vi.fn((next: NativeThemePreference) => { preference = next })
  const cancel = vi.fn(), animate = vi.fn(() => ({ cancel }) as unknown as Animation)
  Object.defineProperty(document.documentElement, 'animate', { configurable: true, value: animate })
  const effects: Array<{ finish: () => void; skip: ReturnType<typeof vi.fn> }> = []
  const start = vi.fn((update: () => void) => {
    let finish!: () => void
    const finished = new Promise<void>(resolve => { finish = resolve })
    const updateCallbackDone = Promise.resolve().then(update)
    const skip = vi.fn(() => finish())
    effects.push({ finish, skip })
    return { ready: updateCallbackDone, updateCallbackDone, finished, skipTransition: skip } as ViewTransition
  })
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
  const runtime = new NativeThemeTransition({ doc: document, win: window,
    read: () => ({ preference, active: { colorScheme: preference === 'dark' ? 'dark' : 'light' } }),
    write, animate: () => true })
  releases.push(() => runtime.dispose())
  return { runtime, os, start, write, animate, cancel, effects }
}

describe('theme reveal owns only its visual lifetime', () => {
  it.each(['motion', 'battery', 'os'] as const)('commits the native preference directly when %s blocks motion', async policy => {
    const state = transition()
    if (policy === 'motion') document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    if (policy === 'battery') document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    if (policy === 'os') state.os.query.matches = true
    await state.runtime.set('dark')
    expect(state.write).toHaveBeenCalledExactlyOnceWith('dark')
    expect(state.start).not.toHaveBeenCalled()
    expect(state.animate).not.toHaveBeenCalled()
  })

  it('checks motion again after asynchronous browser readiness without dropping the accepted preference', async () => {
    const state = transition()
    const done = state.runtime.set('dark')
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    await done
    expect(state.write).toHaveBeenCalledExactlyOnceWith('dark')
    expect(state.animate).not.toHaveBeenCalled()
    expect(state.effects[0].skip).toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it.each(['motion', 'battery', 'os', 'override-removed'] as const)('cancels a running reveal on %s change', async policy => {
    const state = transition()
    if (policy === 'override-removed') {
      state.os.query.matches = true
      document.documentElement.setAttribute('data-ag-cs-ignore-rm', '1')
    }
    const done = state.runtime.set('dark')
    await flush()
    expect(state.animate).toHaveBeenCalledOnce()
    if (policy === 'motion') document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    if (policy === 'battery') document.documentElement.setAttribute('data-ag-cs-battery-saving', '1')
    if (policy === 'os') state.os.change(true)
    if (policy === 'override-removed') document.documentElement.removeAttribute('data-ag-cs-ignore-rm')
    await done
    expect(state.cancel).toHaveBeenCalledOnce()
    expect(state.write).toHaveBeenCalledExactlyOnceWith('dark')
    expect(document.documentElement.hasAttribute('data-prism-theme-transition')).toBe(false)
  })

  it('continues unfocused and preserves white chat, light sidebar, caption and browser owners', async () => {
    const state = transition()
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const caption = vi.fn()
    vi.stubGlobal('electronNative', { setTitleBarOverlay: caption, customWindowControls: true })
    document.body.innerHTML = '<header data-windows-titlebar><button>Native caption</button></header><aside data-sidebar-root style="background-color: rgb(252,252,252)"></aside><main data-conversation-content style="background-color:white"><iframe title="Native browser"></iframe></main>'
    const nodes = [...document.body.querySelectorAll('*')]
    document.documentElement.style.setProperty('--dsw-specific-sidebar-fill', '#fff')
    const done = state.runtime.set('dark')
    await flush()
    window.dispatchEvent(new Event('blur'))
    document.documentElement.setAttribute('data-ag-cs-win-blur', '1')
    await flush()
    expect(state.cancel).not.toHaveBeenCalled()
    expect(state.effects[0].skip).not.toHaveBeenCalled()
    expect([...document.body.querySelectorAll('*')]).toEqual(nodes)
    expect(getComputedStyle(document.querySelector('main')!).backgroundColor).toBe('rgb(255, 255, 255)')
    expect(getComputedStyle(document.querySelector('aside')!).backgroundColor).toBe('rgb(252, 252, 252)')
    expect(document.documentElement.style.getPropertyValue('--dsw-specific-sidebar-fill')).toBe('#fff')
    expect(caption).not.toHaveBeenCalled()
    expect(document.documentElement.hasAttribute('data-ag-custom-win-controls')).toBe(false)
    state.effects[0].finish(); await done
  })

  it('disconnects the policy observer on disposal and restores a previous transition marker', async () => {
    const state = transition()
    document.documentElement.setAttribute('data-prism-theme-transition', 'host-marker')
    const done = state.runtime.set('dark')
    await flush()
    state.runtime.dispose(); await done
    state.os.change(true)
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    await flush()
    expect(state.cancel).toHaveBeenCalledOnce()
    expect(document.documentElement.getAttribute('data-prism-theme-transition')).toBe('host-marker')
    await state.runtime.set('light')
    expect(state.write).toHaveBeenCalledExactlyOnceWith('dark')
  })
})
