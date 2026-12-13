// @vitest-environment jsdom
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, waitFor } from '@testing-library/dom'
import { WallpaperHudController } from '../src/theme/client/runtime/wallpaper-hud.ts'
import { createWallpaperHud } from '../src/theme/client/runtime/wallpaper-upstream/wallpaper-hud.cjs'
import { createPrismSettingsMutationLane } from '../src/theme/client/runtime/settings-mutation-lane.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'

let directory: string
let hud: WallpaperHudController | undefined
let lane: ReturnType<typeof createPrismSettingsMutationLane>
let service: WallpaperService
let fail: 'before' | 'after' | undefined
let requests: Array<{ action: string; params?: Record<string, unknown> }>
const confirm = vi.fn(), preview = vi.fn()
const button = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid="prism-wp-hud-${id}"]`)!

beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-hud-'))
  service = new WallpaperService({ configPath: path.join(directory, 'wallpaper.json') })
  service.setConfig({ source: 'builtin', enabled: true })
  lane = createPrismSettingsMutationLane()
  fail = undefined; requests = []
  document.documentElement.setAttribute('data-ag-cs-lang', 'zh-CN')
  document.body.replaceChildren()
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const payload = JSON.parse(init.body)
    requests.push(payload)
    if (payload.action === 'set-config' && fail === 'before') { fail = undefined; throw new Error('Disconnected') }
    const result = await service.handleAction(payload.action, payload.params)
    if (payload.action === 'set-config' && fail === 'after') { fail = undefined; throw new Error('Lost receipt') }
    return new Response(JSON.stringify(result), { status: 200 })
  }))
  hud = new WallpaperHudController({ doc: document, win: window, lane, confirm, preview, errorText: () => '保存失败' })
})

afterEach(() => {
  hud?.destroy(); hud = undefined; lane.dispose()
  document.documentElement.removeAttribute('data-ag-cs-lang')
  vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks()
  fs.rmSync(directory, { recursive: true, force: true })
})

describe('original optical HUD with the native configuration bridge', () => {
  it('keeps a late reset receipt out of a reopened HUD and leaves a pre-existing sheet alone', async () => {
    const sheet = document.createElement('style')
    sheet.id = 'ag-prism-wp-hud-css'
    sheet.textContent = '/* already mounted */'
    document.head.appendChild(sheet)
    let finish!: (value: unknown) => void
    const receipt = new Promise(resolve => { finish = resolve })
    const setConfig = vi.fn(() => receipt)
    const surface = createWallpaperHud({ window, document, client: {
      getState: () => ({ enabled: true }), bridge: { isOnline: () => true, setConfig },
    } })
    try {
      surface.open()
      fireEvent.click(button('gene-reset'))
      expect(setConfig).toHaveBeenCalledOnce()
      surface.close()
      surface.open()
      finish({ ok: true, config: { enabled: true } })
      await receipt
      expect(button('toast').getAttribute('data-show')).toBe('0')
      surface.destroy()
      expect(sheet.isConnected).toBe(true)
      expect(sheet.textContent).toBe('/* already mounted */')
    } finally { surface.destroy(); sheet.remove() }
  })

  it('updates the toolbar, drawer and accessible choices in place without resetting the current artwork', async () => {
    service.setConfig({ stage: 'island', selectedSwatchIndex: 2 })
    document.documentElement.removeAttribute('data-ag-cs-lang')
    const previous = document.documentElement.lang
    try {
      document.documentElement.lang = 'de-DE'
      await hud!.open()
      const toolbar = button('power').closest('[role="toolbar"]')!
      const toggle = button('adv-toggle')
      const drawer = document.getElementById(toggle.getAttribute('aria-controls')!)!
      expect(toolbar.getAttribute('aria-label')).toBe('Optik-Leiste')
      expect(toggle.getAttribute('aria-expanded')).toBe('false')
      fireEvent.click(toggle)
      expect(toggle.getAttribute('aria-expanded')).toBe('true')
      expect(drawer.hidden).toBe(false)
      expect(document.activeElement).toBe(button('stage-island'))
      document.documentElement.lang = 'fr'
      await waitFor(() => expect(toolbar.getAttribute('aria-label')).toBe('Barre optique'))
      hud!.setLocale('zh-Hant')
      expect(toolbar.getAttribute('aria-label')).toBe('桌布光學欄')
      expect(drawer.getAttribute('aria-label')).toBe('暗房微控')
      expect(button('compare').textContent).toBe('原圖對照')
      expect(button('gene-swatch-2').getAttribute('aria-label')).toContain('原畫主色')
      expect(button('gene-swatch-2').getAttribute('aria-pressed')).toBe('true')
      expect(button('stage-island').getAttribute('aria-pressed')).toBe('true')
      expect(button('stage-melt').getAttribute('aria-pressed')).toBe('false')
      expect(document.activeElement).toBe(button('stage-island'))
      expect(requests.map(request => request.action)).toEqual(['get-config'])
    } finally { document.documentElement.lang = previous }
  })

  it('keeps native controls and unrelated pointers independent of both peek buttons', async () => {
    const events: boolean[] = []
    const listen = (ev: Event) => events.push((ev as CustomEvent).detail)
    window.addEventListener('dsh:prism:wallpaper-peek', listen)
    try {
      await hud!.open()
      fireEvent.pointerUp(window)
      fireEvent.pointerDown(button('peek'), { pointerId: 4, button: 0, isPrimary: true })
      fireEvent.pointerCancel(window, { pointerId: 9 })
      expect(events).toEqual([true])
      fireEvent.pointerUp(window, { pointerId: 4 })
      fireEvent.click(button('fold'))
      fireEvent.keyDown(button('pill-peek'), { code: 'Enter' })
      fireEvent.keyDown(button('pill-peek'), { code: 'Enter', repeat: true })
      fireEvent.pointerUp(window)
      expect(button('pill-peek').getAttribute('aria-pressed')).toBe('true')
      expect(events).toEqual([true, false, true])
      document.body.dataset.hasBrowserHole = 'true'
      await waitFor(() => expect(button('pill-peek').getAttribute('aria-pressed')).toBe('false'))
      delete document.body.dataset.hasBrowserHole
      fireEvent.click(button('expand'))
      fireEvent.click(button('close'))
      fireEvent.pointerUp(window)
      fireEvent.blur(window)
      expect(events).toEqual([true, false, true, false])
      expect(requests).toHaveLength(1)
    } finally {
      delete document.body.dataset.hasBrowserHole
      window.removeEventListener('dsh:prism:wallpaper-peek', listen)
    }
  })

  it('hands off to native wallpaper settings only when supplied and keeps the HUD usable after a rejected handoff', async () => {
    hud!.destroy()
    const openStudio = vi.fn(async () => {}).mockRejectedValueOnce(new Error('unavailable'))
    hud = new WallpaperHudController({ doc: document, win: window, lane, confirm, preview,
      locale: 'en', openStudio, errorText: () => 'Cannot open settings' })
    await hud.open()
    const studio = button('studio')
    expect(studio.getAttribute('aria-label')).toBe('Wallpaper settings')
    fireEvent.click(studio)
    await waitFor(() => expect(button('toast').textContent).toBe('Cannot open settings'))
    expect(studio.disabled).toBe(false)
    fireEvent.click(studio)
    await waitFor(() => expect(studio.isConnected).toBe(false))
    expect(openStudio).toHaveBeenCalledTimes(2)
    expect(requests).toHaveLength(1)
  })

  it('saves moods, stages, artwork swatches and independent brand resonance, and survives its own power switch', async () => {
    await hud!.open()
    expect(document.querySelector('[data-testid="prism-wallpaper-hud"]')).not.toBeNull()
    expect(button('mood-focus').textContent).toBe('专注')
    expect(button('power').querySelector('svg')).not.toBeNull()
    expect(document.getElementById('ag-prism-wp-hud-css')?.textContent).toContain('position:fixed')
    fireEvent.click(button('mood-focus'))
    fireEvent.click(button('adv-toggle'))
    fireEvent.click(button('stage-aperture'))
    fireEvent.click(button('gene-swatch-2'))
    fireEvent.click(button('brand-resonance'))
    await waitFor(() => expect(service.getConfig()).toMatchObject({ directorMood: 'focus', stage: 'aperture', selectedSwatchIndex: 2, brandResonance: false, adaptiveTint: true, blurPx: 0 }))
    expect(requests.filter(request => request.action === 'set-config').at(-1)?.params).not.toHaveProperty('adaptiveTint')
    expect(requests.filter(request => request.action === 'set-config')).toHaveLength(4)
    expect(document.querySelector('[data-testid="prism-wp-hud-depth-sandwich"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="prism-wp-hud-ambilight"]')).not.toBeNull()
    expect(document.querySelector('[data-testid="prism-wp-hud-studio"]')).toBeNull()
    fireEvent.click(button('power'))
    await waitFor(() => expect(service.getConfig().enabled).toBe(false))
    expect(button('power').isConnected).toBe(true)
    fireEvent.click(button('power'))
    await waitFor(() => expect(service.getConfig().enabled).toBe(true))
    expect(new WallpaperService({ configPath: service.configPath }).getConfig().selectedSwatchIndex).toBe(2)
    fireEvent.click(button('gene-reset'))
    await waitFor(() => expect(service.getConfig()).toMatchObject({ stage: 'melt', directorMood: 'auto', selectedSwatchIndex: 0 }))
    expect(service.getConfig().mediaRecipes).toEqual({})
  })

  it('retains the saved brand preference while adaptive tint is disabled and after a restart', async () => {
    service.setConfig({ adaptiveTint: false, brandResonance: true })
    await hud!.open()
    fireEvent.click(button('adv-toggle'))
    expect(button('brand-resonance').getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(button('brand-resonance'))
    await waitFor(() => expect(service.getConfig()).toMatchObject({ adaptiveTint: false, brandResonance: false }))
    expect(new WallpaperService({ configPath: service.configPath }).getConfig()).toMatchObject({ adaptiveTint: false, brandResonance: false })
    service.setConfig({ adaptiveTint: true })
    hud!.configure(service.getConfig())
    expect(button('brand-resonance').getAttribute('aria-pressed')).toBe('false')
  })

  it('applies the retained runtime preset tuple using one revision-aware native write', async () => {
    const before = requests.length
    const result = await hud!.applyPreset('focus')
    expect(result).toMatchObject({ ok: true })
    expect(service.getConfig()).toMatchObject({ preset: 'focus', opacity: 0.22, blurPx: 0, dimOverlay: 0.56 })
    expect(requests.slice(before).filter(request => request.action === 'set-config')).toHaveLength(1)
    expect((await hud!.applyPreset('unknown')).code).toBe('unknown-preset')
    expect(service.getConfig().preset).toBe('focus')
  })

  it('routes the original apply-preset command through native persistence and rejects unknown names', async () => {
    expect(await hud!.handleCommand({ command: 'apply-preset', preset: 'airy' })).toMatchObject({ ok: true })
    await waitFor(() => expect(service.getConfig()).toMatchObject({ preset: 'airy', opacity: 0.62, blurPx: 0, dimOverlay: 0.26 }))
    expect(await hud!.handleCommand({ command: 'apply-preset', preset: 'contrast' })).toMatchObject({ ok: false, code: 'unknown-preset' })
    expect(service.getConfig().preset).toBe('airy')
  })

  it('returns the failed native preset receipt and restores confirmed optics when persistence fails', async () => {
    const before = service.getConfig()
    fail = 'before'
    expect(await hud!.handleCommand({ command: 'apply-preset', preset: 'focus' })).toMatchObject({ ok: false, error: '保存失败' })
    expect(service.getConfig()).toEqual(before)
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ opacity: before.opacity, blurPx: before.blurPx, dimOverlay: before.dimOverlay }))
  })

  it('resets only the selected recipe and preserves the other artwork across source changes and restart', async () => {
    service.setConfig({ builtinId: 'daylight-blinds', stage: 'island', opacity: 0.77 })
    service.setConfig({ builtinId: 'liquid-mica', stage: 'aperture', opacity: 0.73, blurPx: 8 })
    const root = document.createElement('div')
    root.id = 'ag-prism-wallpaper-root'
    root.dataset.prismWallpaperCurator = JSON.stringify({ mediaKey: 'builtin:liquid-mica', recommendedExposure: 0.41 })
    document.body.append(root)
    await hud!.open()
    fireEvent.click(button('gene-reset'))
    await waitFor(() => expect(service.getConfig()).toMatchObject({ stage: 'melt', opacity: 0.41, blurPx: 0 }))
    expect(service.getConfig().mediaRecipes).not.toHaveProperty('builtin:liquid-mica')
    const reopened = new WallpaperService({ configPath: service.configPath })
    expect(reopened.setConfig({ builtinId: 'daylight-blinds' })).toMatchObject({ stage: 'island', opacity: 0.77 })
    expect(reopened.setConfig({ builtinId: 'liquid-mica' })).toMatchObject({ stage: 'melt', opacity: 0.36 })
    expect(reopened.getConfig().mediaRecipes).not.toHaveProperty('builtin:liquid-mica')
  })

  it('rejects a stale peer edit and restores the authoritative state with a visible error', async () => {
    await hud!.open()
    service.setConfig({ stage: 'island' })
    fireEvent.click(button('mood-focus'))
    await waitFor(() => expect(document.querySelector('[data-testid="prism-wp-hud-toast"]')?.textContent).toBe('保存失败'))
    expect(service.getConfig()).toMatchObject({ stage: 'island', directorMood: 'auto' })
    expect(button('mood-auto').getAttribute('aria-pressed')).toBe('true')
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ stage: 'island', directorMood: 'auto' }))
  })

  it('persists plaque edits without opening the toolbar and shares ambilight/plaque preferences with the visible HUD', async () => {
    await hud!.edit({ homePlaque: false, selectedSwatchIndex: 1 })
    expect(document.querySelector('[data-testid="prism-wallpaper-hud"]')).toBeNull()
    expect(service.getConfig()).toMatchObject({ homePlaque: false, selectedSwatchIndex: 1 })
    await hud!.open()
    fireEvent.click(button('adv-toggle'))
    expect(button('home-plaque').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button('home-plaque'))
    fireEvent.click(button('ambilight'))
    await waitFor(() => expect(service.getConfig()).toMatchObject({ homePlaque: true, ambilight: false }))
    expect(new WallpaperService({ configPath: service.configPath }).getConfig()).toMatchObject({ homePlaque: true, ambilight: false })
  })

  it('keeps a later HUD preview visible while an earlier save is delayed and sends only each edited field', async () => {
    await hud!.open()
    const fetchImpl = globalThis.fetch
    let release!: () => void
    const held = new Promise<void>(resolveHeld => { release = resolveHeld })
    let mutations = 0
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      const body = JSON.parse(init!.body as string)
      if (body.action === 'set-config' && ++mutations === 1) await held
      return fetchImpl(url, init)
    }))
    fireEvent.click(button('mood-focus'))
    fireEvent.click(button('adv-toggle'))
    fireEvent.click(button('stage-island'))
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ directorMood: 'focus', stage: 'island' }))
    release()
    await waitFor(() => expect(service.getConfig()).toMatchObject({ directorMood: 'focus', stage: 'island' }))
    const writes = requests.filter(request => request.action === 'set-config')
    expect(writes[0].params).toMatchObject({ directorMood: 'focus' })
    expect(writes[0].params).not.toHaveProperty('stage')
    expect(writes[1].params).toMatchObject({ stage: 'island', blurPx: 0 })
    expect(writes[1].params).not.toHaveProperty('directorMood')
  })

  it.each(['before', 'after'] as const)('reconciles a transport failure %s persistence without replaying the mutation', async timing => {
    await hud!.open(); fail = timing
    fireEvent.click(button('mood-immersive'))
    await waitFor(() => expect(requests.filter(request => request.action === 'get-config')).toHaveLength(2))
    await lane.run(() => {})
    expect(requests.filter(request => request.action === 'set-config')).toHaveLength(1)
    expect(service.getConfig().directorMood).toBe(timing === 'before' ? 'auto' : 'immersive')
    if (timing === 'before') expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ directorMood: 'auto' }))
    else expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ directorMood: 'immersive' }))
  })

  it('releases hold-to-peek on outside pointer release, blur, close and disposal', async () => {
    const peek = vi.fn()
    window.addEventListener('dsh:prism:wallpaper-peek', peek)
    await hud!.open()
    fireEvent.pointerDown(button('peek'), { button: 0 })
    expect(peek.mock.lastCall?.[0].detail).toBe(true)
    fireEvent.pointerUp(window)
    expect(peek.mock.lastCall?.[0].detail).toBe(false)
    fireEvent.keyDown(button('peek'), { code: 'Space' })
    expect(peek.mock.lastCall?.[0].detail).toBe(true)
    fireEvent.blur(window)
    expect(peek.mock.lastCall?.[0].detail).toBe(false)
    fireEvent.click(button('fold'))
    expect(document.querySelector('[data-testid="prism-wallpaper-hud"]')?.getAttribute('data-collapsed')).toBe('1')
    fireEvent.click(button('expand'))
    fireEvent.click(button('close'))
    expect(document.querySelector('[data-testid="prism-wallpaper-hud"]')).toBeNull()
    await hud!.open(); hud!.destroy()
    expect(document.getElementById('ag-prism-wp-hud-css')).toBeNull()
    expect((window as unknown as Record<string, unknown>).__agPrismWallpaperHudFactory).toBeUndefined()
    window.removeEventListener('dsh:prism:wallpaper-peek', peek)
  })
})
