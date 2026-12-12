// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { render, fireEvent, cleanup } from '@testing-library/react'
import { WallpaperController } from '../src/theme/client/runtime/wallpaper-controller.ts'
import { WallpaperService } from '../src/theme/host/wallpaper-service.ts'
import { normalizeWallpaperOptics, WALLPAPER_OPTICS_DEFAULTS } from '../src/theme/shared/wallpaper-optics.ts'
import { WallpaperOpticsControls } from '../src/theme/client/ui/WallpaperOpticsControls.tsx'
import { PRISM_LOCALE_CODES } from '../src/theme/shared/i18n.ts'
import { computeZonalSmokedGlassAlphas } from '../src/theme/client/runtime/wallpaper-upstream/optics-tokens.cjs'
import { buildFallbackDna } from '../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs'
import { OPTICAL_PRESETS } from '../src/theme/client/runtime/wallpaper-upstream/optics-color.cjs'
import { WALLPAPER_OPTICAL_PRESETS } from '../src/theme/shared/wallpaper-optical-presets.ts'

let controller: WallpaperController | undefined
const directories: string[] = []
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  document.body.innerHTML = '<main data-prism-conversation-surface><div data-conversation-content></div></main>'
})
afterEach(() => {
  controller?.destroy(); controller = undefined
  cleanup()
  document.documentElement.removeAttribute('data-ag-cs-theme')
  document.documentElement.removeAttribute('data-ag-cs-motion')
  document.documentElement.style.removeProperty('--prism-wallpaper-tint')
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('portable wallpaper optical adaptation', () => {
  it.each(['focus', 'balanced', 'airy'] as const)('keeps the original runtime %s preset tuple', preset => {
    const source = OPTICAL_PRESETS[preset]
    const native = WALLPAPER_OPTICAL_PRESETS[preset]
    expect(native).toEqual({ preset, opacity: source.exposure, blurPx: source.blurPx, dimOverlay: source.dimOverlay,
      zonalReadingMask: source.zonalReadingMask, zonalSidebarTrans: source.zonalSidebarTrans })
  })
  it('enables built-ins without a file, persists independent optical choices, and survives native service restart', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-optics-')); directories.push(directory)
    const configPath = path.join(directory, 'wallpaper.json')
    const service = new WallpaperService({ configPath })
    const saved = service.setConfig({ enabled: true, source: 'builtin', builtinId: 'liquid-mica', stage: 'island', directorMood: 'focus', adaptiveTint: false, brandResonance: true, mascotResonance: false, bottomAura: false, surfaceCohesion: 0.4 })
    expect(saved).toMatchObject({ ok: true, enabled: true, mediaPath: '', source: 'builtin', builtinId: 'liquid-mica', stage: 'island', directorMood: 'focus', adaptiveTint: false, brandResonance: true, mascotResonance: false, bottomAura: false, surfaceCohesion: 0.4 })
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(saved)
    expect(service.setConfig({ source: 'local' })).toMatchObject({ enabled: false })
    expect(service.setConfig({ vibe: 'ambient' })).toMatchObject({ vibe: 'ambient' })
    expect(new WallpaperService({ configPath }).getConfig()).toMatchObject({ vibe: 'ambient' })
    expect(service.setConfig({ vibe: 'unknown' })).toMatchObject({ vibe: 'ambient' })
  })

  it('retains local legacy state and normalizes aliases and malformed optical edits', () => {
    expect(normalizeWallpaperOptics({})).toEqual(WALLPAPER_OPTICS_DEFAULTS)
    expect(normalizeWallpaperOptics({ builtinId: 'obsidian-facets', source: 'builtin', surfaceCohesion: 500, filmGrain: false })).toMatchObject({ builtinId: 'obsidian-caustics', source: 'builtin', surfaceCohesion: 1, filmGrain: false })
    expect(normalizeWallpaperOptics({ source: 'https://invalid', stage: '__proto__', wcagLock: 'false', surfaceCohesion: NaN })).toEqual(WALLPAPER_OPTICS_DEFAULTS)
    expect(normalizeWallpaperOptics({ brandResonance: 'false' })).toEqual(WALLPAPER_OPTICS_DEFAULTS)
    expect(normalizeWallpaperOptics({ mascotResonance: false }).mascotResonance).toBe(false)
    expect(normalizeWallpaperOptics({ preset: 'focus' }).preset).toBe('focus')
    expect(normalizeWallpaperOptics({ zonalReadingMask: 2, zonalSidebarTrans: -1 })).toMatchObject({
      zonalReadingMask: 0.96, zonalSidebarTrans: 0.15,
    })
    expect(normalizeWallpaperOptics({ zonalReadingMask: '0.5', zonalSidebarTrans: NaN })).toMatchObject({
      zonalReadingMask: WALLPAPER_OPTICS_DEFAULTS.zonalReadingMask,
      zonalSidebarTrans: WALLPAPER_OPTICS_DEFAULTS.zonalSidebarTrans,
    })
  })

  it('owns brand aliases once, retains spectrum when brand is off and restores preexisting tint on release', () => {
    const html = document.documentElement
    html.style.setProperty('--prism-wallpaper-tint', '#123456', 'important')
    controller = new WallpaperController({ enabled: true, source: 'builtin', filmGrain: false })
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const brand = html.style.getPropertyValue('--ag-prism-wp-brand-hex')
    expect(brand).toMatch(/^#[0-9a-f]{6}$/i)
    expect(html.style.getPropertyValue('--prism-wallpaper-tint')).toBe(brand)
    expect(root.style.getPropertyValue('--prism-wp-accent')).toBe(brand)
    const spectrum = html.style.getPropertyValue('--ag-wp-prism-0')
    controller.configure({ brandResonance: false })
    expect(html.getAttribute('data-ag-wp-tint')).toBe('1')
    expect(html.style.getPropertyValue('--ag-wp-prism-0')).toBe(spectrum)
    expect(html.hasAttribute('data-ag-prism-wp-brand')).toBe(false)
    expect(html.style.getPropertyValue('--ag-prism-wp-brand-hex')).toBe('')
    expect(root.style.getPropertyValue('--prism-wp-accent')).toBe('')
    expect(html.style.getPropertyValue('--prism-wallpaper-tint')).toBe('#123456')
    expect(html.style.getPropertyPriority('--prism-wallpaper-tint')).toBe('important')
    controller.configure({ brandResonance: true })
    expect(html.style.getPropertyValue('--prism-wallpaper-tint')).toBe(brand)
    expect(document.querySelector('#ag-prism-wallpaper-root')).toBe(root)
    controller.destroy()
    expect(html.style.getPropertyValue('--prism-wallpaper-tint')).toBe('#123456')
    expect(html.style.getPropertyPriority('--prism-wallpaper-tint')).toBe('important')
    html.style.removeProperty('--prism-wallpaper-tint')
  })

  it('persists the upstream mascot rim attribute without claiming an unavailable rendering effect', () => {
    controller = new WallpaperController({ enabled: true, source: 'builtin', filmGrain: false })
    const html = document.documentElement
    expect(html.getAttribute('data-ag-prism-wp-rim')).toBe('1')
    controller.configure({ mascotResonance: false })
    expect(html.hasAttribute('data-ag-prism-wp-rim')).toBe(false)
    expect(html.getAttribute('data-ag-prism-wp-brand')).toBe('1')
    controller.configure({ mascotResonance: true })
    expect(html.getAttribute('data-ag-prism-wp-rim')).toBe('1')
  })

  it('renders built-ins without RPC, retains their canvas across optical edits, and tears down every owned layer', () => {
    const network = vi.spyOn(globalThis, 'fetch')
    const gradient = { addColorStop() {} }
    const context = new Proxy({}, { get: (_target, property) => String(property).startsWith('create') ? () => gradient : () => {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((kind => kind === '2d' ? context : null) as never)
    controller = new WallpaperController({ enabled: true, source: 'builtin', builtinId: 'daylight-blinds', filmGrain: false })
    const initialCanvas = document.querySelector('canvas[data-prism-wallpaper-builtin]')!
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    expect(initialCanvas).not.toBeNull()
    expect(initialCanvas.parentElement).toBe(root.querySelector(':scope > .ag-prism-wp-stage'))
    expect(initialCanvas.classList.contains('ag-prism-wp-media')).toBe(true)
    expect(root.parentElement?.hasAttribute('data-prism-conversation-surface')).toBe(true)
    expect(network).not.toHaveBeenCalled()
    controller.configure({ stage: 'island', directorMood: 'focus', adaptiveTint: false, bottomAura: false, opacity: 0.6, blurPx: 7 })
    expect(document.querySelector('canvas[data-prism-wallpaper-builtin]')).toBe(initialCanvas)
    expect(root.dataset.prismWallpaperStage).toBe('island')
    expect(root.querySelector('canvas')?.style.filter).toBe('blur(7px)')
    expect(root.querySelector('canvas')?.style.opacity).toBe('0.6')
    expect(root.querySelector('.ag-prism-wp-stage canvas.ag-prism-wp-media')).toBe(initialCanvas)
    const activeCanvas = root.querySelector('canvas[data-prism-wallpaper-builtin]')!
    controller.configure({})
    expect(root.querySelector('canvas[data-prism-wallpaper-builtin]')).toBe(activeCanvas)
    expect(document.documentElement.getAttribute('data-prism-wallpaper-bottom-aura')).toBe('false')
    expect(document.documentElement.style.getPropertyValue('--prism-wallpaper-tint')).toBe('')
    controller.destroy()
    expect(document.querySelector('#ag-prism-wallpaper-root')).toBeNull()
    expect(document.documentElement.hasAttribute('data-prism-wallpaper-bottom-aura')).toBe(false)
    expect(initialCanvas.width).toBe(0)
  })

  it('preserves original mood contrast calculations and changes the native mask when the theme changes', async () => {
    document.documentElement.setAttribute('data-ag-cs-theme', 'dark')
    controller = new WallpaperController({ enabled: true, source: 'builtin', filmGrain: false, directorMood: 'focus' })
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const original = root.style.getPropertyValue('--prism-wp-panel-rgb')
    const zones = computeZonalSmokedGlassAlphas(buildFallbackDna([91, 137, 214], false), 'focus', 0.42, false, true, 'smoked')
    expect(Number(root.style.getPropertyValue('--prism-wp-reading-alpha'))).toBe(zones.readingAlpha)
    document.documentElement.setAttribute('data-ag-cs-theme', 'light')
    controller.configure({ stage: 'aperture' })
    expect(root.style.getPropertyValue('--prism-wp-panel-rgb')).not.toBe(original)
    expect(root.querySelector('.ag-prism-wallpaper-reading-mask')?.getAttribute('style')).toContain('gradient')
    document.documentElement.setAttribute('data-ag-cs-motion', 'off')
    controller.configure({})
    expect(root.dataset.prismWallpaperMotion).toBe('static')
    expect(root.getAttribute('data-paused')).toBe('true')
    window.dispatchEvent(new Event('blur'))
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(root.getAttribute('data-paused')).toBe('true') // Motion-off stays paused; blur does not override it.
    document.documentElement.removeAttribute('data-ag-cs-motion')
    controller.configure({})
    expect(root.hasAttribute('data-paused')).toBe(false)
    document.documentElement.setAttribute('data-prism-motion-occluded','1')
    window.dispatchEvent(new Event('dsh:prism:motion-visibility'))
    expect(root.getAttribute('data-paused')).toBe('true')
    document.documentElement.removeAttribute('data-prism-motion-occluded')
  })

  it.each(PRISM_LOCALE_CODES)('exposes all usable choices with localized labels in %s', locale => {
    const onChange = vi.fn()
    const view = render(<WallpaperOpticsControls locale={locale} value={{ ...WALLPAPER_OPTICS_DEFAULTS, source: 'builtin' }} onChange={onChange} />)
    expect(view.container.querySelectorAll('select')).toHaveLength(5)
    expect(view.container.querySelectorAll('input[type="checkbox"]')).toHaveLength(9)
    const brand = view.container.querySelector<HTMLInputElement>('[data-prism-wallpaper-field="brandResonance"]')!
    expect(brand.labels?.[0].textContent?.trim()).toBeTruthy()
    expect(brand.checked).toBe(true)
    fireEvent.click(brand)
    expect(onChange).toHaveBeenLastCalledWith({ brandResonance: false })
    const pauseOnLight = view.container.querySelector<HTMLInputElement>('[data-prism-wallpaper-field="pauseOnLightTheme"]')!
    expect(pauseOnLight.labels?.[0].textContent?.trim()).toBeTruthy()
    expect(pauseOnLight.checked).toBe(false)
    fireEvent.click(pauseOnLight)
    expect(onChange).toHaveBeenLastCalledWith({ pauseOnLightTheme: true })
    const selector = view.container.querySelector('[data-prism-wallpaper-field="stage"]')!
    fireEvent.change(selector, { target: { value: 'aperture' } })
    expect(onChange).toHaveBeenLastCalledWith({ stage: 'aperture' })
    fireEvent.change(view.container.querySelector('[data-prism-wallpaper-field="vibe"]')!, { target: { value: 'static' } })
    expect(onChange).toHaveBeenLastCalledWith({ vibe: 'static' })
    expect([...view.container.querySelectorAll('option')].every(option => option.textContent && option.textContent !== 'undefined')).toBe(true)
  })

  it.each(PRISM_LOCALE_CODES)('exposes accessible runtime preset buttons in %s', locale => {
    const onApplyPreset = vi.fn()
    const view = render(<WallpaperOpticsControls locale={locale} value={{ ...WALLPAPER_OPTICS_DEFAULTS, source: 'builtin' }} onChange={vi.fn()} onApplyPreset={onApplyPreset} />)
    const group = view.getByRole('group')
    expect(group.getAttribute('aria-label')?.trim()).toBeTruthy()
    expect(group.querySelectorAll('button')).toHaveLength(3)
    const focus = view.container.querySelector<HTMLButtonElement>('[data-prism-wallpaper-optical-preset="focus"]')!
    expect(focus.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(focus)
    expect(onApplyPreset).toHaveBeenCalledWith('focus')
  })

  it('derives the active preset from actual saved optical values after manual adjustments', () => {
    const props = { locale: 'en' as const, value: { ...WALLPAPER_OPTICS_DEFAULTS, preset: 'airy' as const }, onChange: vi.fn(), onApplyPreset: vi.fn() }
    const view = render(<WallpaperOpticsControls {...props} visual={{ opacity: 0.62, blurPx: 0, dimOverlay: 0.26 }} />)
    expect(view.container.querySelector('[data-prism-wallpaper-optical-preset="airy"]')?.getAttribute('aria-pressed')).toBe('true')
    view.rerender(<WallpaperOpticsControls {...props} visual={{ opacity: 0.63, blurPx: 0, dimOverlay: 0.26 }} />)
    expect(view.container.querySelector('[data-prism-wallpaper-optical-preset][aria-pressed="true"]')).toBeNull()
  })

  it('pauses video for browser holes and theme capture, then resumes the same decoder and releases peek', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    controller = new WallpaperController({ enabled: true, mediaPath: '/loop.webm', mediaKind: 'video', pauseOnBlur: false })
    const root = document.querySelector<HTMLElement>('#ag-prism-wallpaper-root')!
    const video = root.querySelector('video')!
    expect(play).toHaveBeenCalled()
    await new Promise(resolve => setTimeout(resolve, 0)) // Settle the initial mocked play before exercising pause/resume.
    document.documentElement.setAttribute('data-ag-prism-wallpaper-hole', 'true')
    window.dispatchEvent(new Event('focus'))
    expect(pause).toHaveBeenCalled()
    expect(root.dataset.paused).toBe('true')
    play.mockClear()
    controller.configure({ stage: 'island' })
    expect(play).not.toHaveBeenCalled()
    document.documentElement.removeAttribute('data-ag-prism-wallpaper-hole')
    document.documentElement.setAttribute('data-prism-theme-transition', '')
    window.dispatchEvent(new Event('focus'))
    expect(play).not.toHaveBeenCalled()
    document.documentElement.removeAttribute('data-prism-theme-transition')
    window.dispatchEvent(new Event('focus'))
    expect(root.querySelector('video')).toBe(video)
    expect(play).toHaveBeenCalledOnce()
    window.dispatchEvent(new CustomEvent('dsh:prism:wallpaper-peek', { detail: true }))
    expect(document.documentElement.hasAttribute('data-prism-wallpaper-peek')).toBe(true)
    controller.destroy()
    expect(document.documentElement.hasAttribute('data-prism-wallpaper-peek')).toBe(false)
  })
})
