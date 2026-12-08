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
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true })
})

describe('portable wallpaper optical adaptation', () => {
  it('enables built-ins without a file, persists independent optical choices, and survives native service restart', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-optics-')); directories.push(directory)
    const configPath = path.join(directory, 'wallpaper.json')
    const service = new WallpaperService({ configPath })
    const saved = service.setConfig({ enabled: true, source: 'builtin', builtinId: 'liquid-mica', stage: 'island', directorMood: 'focus', adaptiveTint: false, bottomAura: false, surfaceCohesion: 0.4 })
    expect(saved).toMatchObject({ ok: true, enabled: true, mediaPath: '', source: 'builtin', builtinId: 'liquid-mica', stage: 'island', directorMood: 'focus', adaptiveTint: false, bottomAura: false, surfaceCohesion: 0.4 })
    expect(new WallpaperService({ configPath }).getConfig()).toEqual(saved)
    expect(service.setConfig({ source: 'local' })).toMatchObject({ enabled: false })
  })

  it('retains local legacy state and normalizes aliases and malformed optical edits', () => {
    expect(normalizeWallpaperOptics({})).toEqual(WALLPAPER_OPTICS_DEFAULTS)
    expect(normalizeWallpaperOptics({ builtinId: 'obsidian-facets', source: 'builtin', surfaceCohesion: 500, filmGrain: false })).toMatchObject({ builtinId: 'obsidian-caustics', source: 'builtin', surfaceCohesion: 1, filmGrain: false })
    expect(normalizeWallpaperOptics({ source: 'https://invalid', stage: '__proto__', wcagLock: 'false', surfaceCohesion: NaN })).toEqual(WALLPAPER_OPTICS_DEFAULTS)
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
    expect(root.parentElement?.hasAttribute('data-prism-conversation-surface')).toBe(true)
    expect(network).not.toHaveBeenCalled()
    controller.configure({ stage: 'island', directorMood: 'focus', adaptiveTint: false, bottomAura: false, opacity: 0.6, blurPx: 7 })
    expect(document.querySelector('canvas[data-prism-wallpaper-builtin]')).toBe(initialCanvas)
    expect(root.dataset.prismWallpaperStage).toBe('island')
    expect(root.querySelector('canvas')?.style.filter).toBe('blur(7px)')
    expect(root.querySelector('canvas')?.style.opacity).toBe('0.6')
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
    window.dispatchEvent(new Event('blur'))
    vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    expect(root.getAttribute('data-paused')).toBe('true')
  })

  it.each(PRISM_LOCALE_CODES)('exposes all usable choices with localized labels in %s', locale => {
    const onChange = vi.fn()
    const view = render(<WallpaperOpticsControls locale={locale} value={{ ...WALLPAPER_OPTICS_DEFAULTS, source: 'builtin' }} onChange={onChange} />)
    expect(view.container.querySelectorAll('select')).toHaveLength(4)
    expect(view.container.querySelectorAll('input[type="checkbox"]')).toHaveLength(4)
    const selector = view.container.querySelector('[data-prism-wallpaper-field="stage"]')!
    fireEvent.change(selector, { target: { value: 'aperture' } })
    expect(onChange).toHaveBeenLastCalledWith({ stage: 'aperture' })
    expect([...view.container.querySelectorAll('option')].every(option => option.textContent && option.textContent !== 'undefined')).toBe(true)
  })
})
