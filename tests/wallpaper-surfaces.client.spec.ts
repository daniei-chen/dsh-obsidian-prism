// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { WallpaperSurfaceController } from '../src/theme/client/runtime/wallpaper-surfaces.ts'
import { WALLPAPER_OPTICS_DEFAULTS, type WallpaperOptics } from '../src/theme/shared/wallpaper-optics.ts'
import { buildFallbackDna, type ArtworkDna } from '../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs'
import { DEFAULT_THEME_PROFILES } from '../src/theme/client/runtime/wallpaper-upstream/optics-color.cjs'
import { measureLayoutMetrics } from '../src/theme/client/runtime/wallpaper-upstream/optics-layout.cjs'
import { createCssVarsApplier, resolveWallpaperSurfaceVisual, type WallpaperSurfaceInput } from '../src/theme/client/runtime/wallpaper-upstream/optics-vars-applier.cjs'

const require = createRequire(import.meta.url)
const upstreamPath = resolve('.artifacts/upstream-prism-audit/vendor/wallpaper/optics-vars-applier.js')
const profiles = DEFAULT_THEME_PROFILES
let controller: WallpaperSurfaceController
let root: HTMLElement
const onVisualState = vi.fn()
const opt = (patch: Partial<WallpaperOptics> = {}): WallpaperOptics => ({ ...WALLPAPER_OPTICS_DEFAULTS, filmGrain: false, ...patch })
const dnaFor = (luma = 0.82, patch: ArtworkDna = {}): ArtworkDna => ({
  ...buildFallbackDna([63, 130, 218], false), pixelCount: 2304, isFallbackDna: false,
  meanLuma: luma, p85Luma: Math.min(1, luma + 0.12), p15Luma: Math.max(0, luma - 0.14), topRowGlare: luma,
  gridLuma: [[luma, luma, luma, luma], [luma, luma, luma, luma], [luma, luma, luma, luma]],
  topRightRgb: [219, 228, 246], ...patch,
})
const inputFor = (patch: Partial<WallpaperSurfaceInput> = {}): WallpaperSurfaceInput => ({
  optics: opt(), exposure: 0.42, blurPx: 3, fit: 'cover', mediaTag: 'IMG', dna: dnaFor(),
  profile: profiles['obsidian-dark'], layoutMetrics: measureLayoutMetrics(document, window), viewportWidth: window.innerWidth,
  customized: true, motion: 'standard', ...patch,
})
const configure = (patch: Partial<WallpaperOptics> = {}, dna = dnaFor(), media?: HTMLImageElement | HTMLVideoElement) =>
  controller.configure(root, opt(patch), 0.42, 'D:/art/Native light.png', 'cover', 3, media, dna)!

beforeEach(() => {
  document.documentElement.setAttribute('data-ag-prism-native', '')
  document.documentElement.setAttribute('data-ag-cs-theme', 'dark')
  document.documentElement.setAttribute('data-ag-cs-motion', 'standard')
  document.body.innerHTML = `<header data-prism-compact-header><button id="native-model">Native model</button></header>
    <aside data-sidebar-root><button data-row-key="session:a">Native chat</button></aside>
    <main data-prism-conversation-surface><div id="wp"><div class="ag-prism-wallpaper-scrim"></div></div>
      <div data-conversation-content><pre>native code</pre></div><div data-composer-card><textarea>native draft</textarea></div></main>
    <aside data-prism-guide-surface></aside><aside data-prism-right-chrome><button id="native-permission">Native permission</button></aside>`
  root = document.getElementById('wp')!
  onVisualState.mockClear()
  controller = new WallpaperSurfaceController(document, window, { onVisualState })
})
afterEach(() => {
  controller.destroy()
  document.body.replaceChildren()
  for (const attr of [...document.documentElement.attributes]) document.documentElement.removeAttribute(attr.name)
  vi.restoreAllMocks()
})

/** Execute the pinned, unedited upstream applier as the wiring oracle. The four
 * retained math modules are real, and upstream DOM/stage callbacks are captured.
 * This optional fixture check supplements the unconditional native regressions.
 */
function upstreamVisual(input: WallpaperSurfaceInput) {
  const cssNames: Record<string, string> = {
    WALLPAPER_STAGE_ATTR: 'data-ag-prism-wp-stage', WALLPAPER_SCENE_ATTR: 'data-ag-prism-wp-scene',
    WALLPAPER_NARROW_ATTR: 'data-ag-prism-wp-narrow', WALLPAPER_CURATED_ATTR: 'data-ag-prism-wp-curated',
    WALLPAPER_PAPER_VEIL_ATTR: 'data-ag-prism-wp-paper-veil', WALLPAPER_AP_RIGHT_ATTR: 'data-ag-prism-wp-ap-right',
    WALLPAPER_AP_SIDE_ATTR: 'data-ag-prism-wp-ap-side', WALLPAPER_GRAIN_ATTR: 'data-ag-prism-wp-grain',
    WALLPAPER_RIM_ATTR: 'data-ag-prism-wp-rim', THEATER_MOOD_ATTR: 'data-ag-wp-mood',
  }
  const modules: Record<string, unknown> = {
    './optics-color.js': require('../src/theme/client/runtime/wallpaper-upstream/optics-color.cjs'),
    './optics-vision.js': require('../src/theme/client/runtime/wallpaper-upstream/optics-vision.cjs'),
    './optics-dna.js': require('../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs'),
    './optics-tokens.js': require('../src/theme/client/runtime/wallpaper-upstream/optics-tokens.cjs'),
    './optics-css.js': cssNames,
    './living-stage.js': { isReducedMotionActive: () => false, isPerformanceEcoMode: () => false },
  }
  const exports = { exports: {} as { createCssVarsApplier: (context: Record<string, unknown>) => () => void } }
  runInNewContext(readFileSync(upstreamPath, 'utf8'), { module: exports, require: (key: string) => modules[key] })
  const h = { style: { setProperty() {} } }, seat = {}, shell = {}, wp = {}, media = {}
  const writes = new Map<unknown, Record<string, string>>()
  const setSD = (node: unknown, pairs: Array<[string, unknown]>, prefix = '') => {
    if (!node) return
    const values = writes.get(node) ?? {}
    for (const [key, value] of pairs) values[key.startsWith('--') ? key : prefix + key] = String(value)
    writes.set(node, values)
  }
  const event = vi.fn(), stage = vi.fn(), mica = vi.fn(), brand = vi.fn()
  const rt = {
    state: { enabled: true, _hasV2: true, adaptiveTint: input.optics.adaptiveTint },
    curator: { getThemeProfile: () => input.profile, getActiveSlot: () => ({ ...input.optics,
      exposure: input.exposure, blurPx: input.blurPx, fit: input.fit, vibe: 'reactive', advanced: input.optics }),
    getCurrentMediaKey: () => '', isMediaCustomized: () => true, detectHostThemeMeta: () => ({ motion: 'standard' }) },
    dnaData: input.dna, paletteData: input.paletteData, mediaTag: input.mediaTag, layoutMetrics: input.layoutMetrics,
    focalPoint: input.focalPoint ?? input.dna?.focal, rootEl: wp, mediaEl: media, splitPct: 50,
    homePlaque: { sync() {} }, livingStage: { syncTheaterAct() {}, syncMicaLoop: mica }, stageBridge: { syncVisualState: stage },
    currentContrast: 0, currentApcaLc: 0, lowContrastWarning: false,
  }
  exports.exports.createCssVarsApplier({
    doc: { documentElement: h, querySelector: () => seat, querySelectorAll: () => [shell] }, win: { innerWidth: input.viewportWidth }, rt,
    isPaused: () => false, sCacheRef: () => new Map(), setSD, setAD() {}, clearHProps() {},
    syncVarsTag: (pairs: Array<[string, unknown]>) => setSD(h, pairs, '--ag-wp-'),
    syncDockOpenAttr: () => input.dockOpen ?? false, syncWpLiveAttr() {}, syncBrandPriorityVars: brand,
    resetStageTransform() {}, emitVars: event, ensureStyleTag() {},
  })()
  return { theme: writes.get(h), reading: writes.get(seat), shell: writes.get(shell), root: writes.get(wp), media: writes.get(media),
    stage: stage.mock.calls[0][0], mica: mica.mock.calls[0][0], event: event.mock.calls[0][0], brand: brand.mock.calls[0], rt }
}

describe('retained beta.10 optics-vars-applier', () => {
  it.skipIf(!existsSync(upstreamPath)).each([[true, true, true], [true, false, true], [false, true, false], [false, false, false]])(
    'matches upstream independent tint %s, brand %s and mascot rim %s', (adaptiveTint, brandResonance, mascotResonance) => {
      const input = inputFor({ optics: opt({ adaptiveTint, brandResonance, mascotResonance }) })
      const visual = resolveWallpaperSurfaceVisual(input), original = upstreamVisual(input)
      expect(visual.brandTokens).toEqual(original.brand[1])
      expect(Boolean(visual.brandTokens)).toBe(original.brand[0])
      expect(Boolean(visual.spectrum)).toBe(adaptiveTint)
      expect(visual.attributes['data-ag-prism-wp-rim']).toBe(mascotResonance ? '1' : null)
      expect(visual.themeVars).toEqual(original.theme)
    },
  )
  it.skipIf(!existsSync(upstreamPath)).each(
    (['auto', 'editorial', 'focus', 'immersive'] as const).flatMap((mood, i) =>
      (['melt', 'island', 'aperture'] as const).map((stage, j) => ({ mood, stage, exposure: [0.05, 0.42, 0.95][j], mediaTag: (i % 2 ? 'VIDEO' : 'IMG') as 'VIDEO' | 'IMG' }))),
  )('matches the unedited upstream variable and visual pipeline for $mood/$stage/$mediaTag at $exposure', ({ mood, stage, exposure, mediaTag }) => {
    const dna = dnaFor(0.86, { smartComposition: {
      focalX: 0.73, focalY: 0.36, objectPositionX: 68, objectPositionY: 39, confidence: 0.72,
      rawZones: { top: { luma: 0.95, clutter: 0.7 }, left: { luma: 0.78, clutter: 0.3 },
        center: { luma: 0.92, clutter: 0.8 }, bottom: { luma: 0.68, clutter: 0.2 } },
      dualPaletteRaw: { vibrantSeed: [225, 65, 130], mutedSeed: [60, 120, 175], meanChroma: 0.12, p95Chroma: 0.2 },
    } })
    const input = inputFor({ optics: opt({ directorMood: mood, stage }), exposure, mediaTag, dna, dockOpen: true })
    const original = upstreamVisual(input), visual = resolveWallpaperSurfaceVisual(input)
    expect(visual.themeVars).toEqual(original.theme)
    expect(visual.readingVars).toEqual(original.reading)
    expect(visual.shellVars).toEqual(original.shell)
    expect(visual.rootVars).toEqual(original.root)
    expect(visual.mediaVars).toEqual(original.media)
    expect(visual.stageVisual).toEqual(original.stage)
    const { layoutChanged, ...mica } = original.mica
    expect(layoutChanged).toBe(false)
    expect(visual.micaVisual).toEqual(mica)
    expect(visual.event).toEqual(original.event)
    expect(visual.currentContrast).toBe(original.rt.currentContrast)
    expect(visual.currentApcaLc).toBe(original.rt.currentApcaLc)
  })

  it('keeps cross-polarity protection, local glare, subject yield, dual palette and distinct spectrum outputs', () => {
    const dark = resolveWallpaperSurfaceVisual(inputFor({ dockOpen: true }))
    expect(dark.highlightRolloff).toBeGreaterThan(0)
    expect(dark.filter).toContain('brightness(')
    expect(dark.readingVars['--ag-prism-wp-local-cloud']).toContain('radial-gradient(')
    expect(parseFloat(dark.rootVars['--ag-wp-yield-shift-x'])).toBeLessThan(0)
    expect(dark.dualPalette.vibrantRgb).not.toEqual(dark.dualPalette.mutedRgb)
    expect(new Set([dark.spectrum!.sp0.hex, dark.spectrum!.sp1.hex, dark.spectrum!.sp2.hex, dark.spectrum!.sp3.hex]).size).toBe(4)
    expect(dark.currentApcaLc).toBeLessThan(0)
    expect(Number.isFinite(dark.currentContrast)).toBe(true)
    const video = resolveWallpaperSurfaceVisual(inputFor({ mediaTag: 'VIDEO' }))
    expect(video.filter).toBe('blur(3px)')
    expect(video.attributes['data-ag-wp-video-blur']).toBe('1')
    expect(resolveWallpaperSurfaceVisual(inputFor({ mediaTag: 'VIDEO', blurPx: 0 })).filter).toBe('none')
    const light = resolveWallpaperSurfaceVisual(inputFor({ dna: dnaFor(0.04), profile: profiles['crystal-light'] }))
    expect(light.highlightRolloff).toBe(0)
    expect(light.stageVisual.prof.isLight).toBe(true)
    expect(light.tokens.glassRgb.every(channel => channel > 200)).toBe(true)
    expect(light.currentApcaLc).toBeGreaterThan(0)
    expect(light.rootVars['--ag-prism-wp-light-veil-alpha']).toBe(String(light.zonal.lightVeilAlpha.toFixed(3)))
    expect(light.dualPalette.mutedRgb).not.toEqual(dark.dualPalette.mutedRgb)
  })

  it('uses a neutral cold external fallback and recovers only DNA cached for the native polarity', () => {
    const dnaModule = require('../src/theme/client/runtime/wallpaper-upstream/optics-dna.cjs')
    dnaModule.clearDnaCache()
    const cold = resolveWallpaperSurfaceVisual(inputFor({ dna: undefined }))
    expect(cold.coldExternalWait).toBe(true)
    expect(cold.brandTokens).toBeNull()
    expect(cold.zonal.sidebarAlpha).toBeGreaterThan(0.5)
    const cached = dnaFor(0.15)
    dnaModule.setCachedDna('path:surface-test', 'dark', cached)
    const dark = resolveWallpaperSurfaceVisual(inputFor({ dna: undefined, mediaKey: 'path:surface-test' }))
    expect(dark.dna).toBe(cached)
    const light = resolveWallpaperSurfaceVisual(inputFor({ dna: undefined, mediaKey: 'path:surface-test', profile: profiles['crystal-light'] }))
    expect(light.coldExternalWait).toBe(true)
    expect(light.dna).not.toBe(cached)
    dnaModule.clearDnaCache()
  })

  it('preserves original WCAG warning and monotonic zonal protection when lock is disabled', () => {
    const locked = resolveWallpaperSurfaceVisual(inputFor({ optics: opt({ stage: 'island' }), exposure: 0.95, blurPx: 0 }))
    const unlocked = resolveWallpaperSurfaceVisual(inputFor({ optics: opt({ wcagLock: false }), exposure: 0.95, blurPx: 0 }))
    expect(locked.zonal.readingAlpha).toBeGreaterThan(unlocked.zonal.readingAlpha)
    expect(locked.lowContrastWarning).toBe(false)
    expect(unlocked.currentContrast).toBeLessThan(4.5)
    expect(unlocked.lowContrastWarning).toBe(true)
  })

  it('exposes the factory callback without allocating living/stage scheduling', () => {
    const receive = vi.fn()
    let input: WallpaperSurfaceInput | undefined = inputFor({ performanceEco: true, customized: false })
    const apply = createCssVarsApplier({ getInput: () => input, onVisualState: receive })
    expect(apply()).toMatchObject({ parallaxActive: false, grainEnabled: false, stageVisual: { blurPx: 0 } })
    expect(receive).toHaveBeenCalledOnce()
    input = undefined
    expect(apply()).toBeUndefined()
    expect(receive).toHaveBeenCalledOnce()
  })
})

describe('native WallpaperSurfaceController lifetime', () => {
  it('keeps static optics out of dynamic surface parallax and passes the selected activity to the stage', () => {
    const visual = configure({ vibe: 'static' })
    expect(visual).toMatchObject({ parallaxActive: false, parallaxScale: 1, stageVisual: { vibe: 'static' } })
    expect(root.style.getPropertyValue('--ag-prism-wp-scale')).toBe('1')
    expect(configure({ vibe: 'reactive' })).toMatchObject({ parallaxActive: true, stageVisual: { vibe: 'reactive' } })
  })
  it('binds all five Harness zones without replacing native nodes, drafts or event handlers', () => {
    const nodes = [...document.querySelectorAll('button, textarea')]
    const click = vi.fn(); nodes[0].addEventListener('click', click)
    const visual = configure()
    expect([...document.querySelectorAll('[data-prism-wallpaper-zone]')].map(node => node.getAttribute('data-prism-wallpaper-zone'))).toEqual(['top', 'side', 'read', 'input', 'aux', 'aux'])
    for (const [zone, alpha] of [['top', visual.zonal.topbarAlpha], ['side', visual.zonal.sidebarAlpha], ['read', visual.zonal.readingAlpha], ['input', visual.zonal.inputAlpha], ['aux', visual.zonal.auxAlpha]] as const) {
      expect(document.querySelector<HTMLElement>(`[data-prism-wallpaper-zone="${zone}"]`)!.style.getPropertyValue('--prism-wp-surface-alpha')).toBe(alpha.toFixed(3))
    }
    expect([...document.querySelectorAll('button, textarea')]).toEqual(nodes)
    expect(document.querySelector('textarea')!.value).toBe('native draft')
    nodes[0].dispatchEvent(new MouseEvent('click'))
    expect(click).toHaveBeenCalledOnce()
    expect(onVisualState).toHaveBeenLastCalledWith(visual)
    expect(root.style.getPropertyValue('--ag-wp-zone-center-a')).toBe(String(visual.spatialZones.center.alpha))
    expect(document.documentElement.hasAttribute('data-ag-prism-wallpaper')).toBe(false)
  })

  it('does not mutate DOM or allocate observers, event loops, canvases or media on unchanged configure', () => {
    const dna = dnaFor(); configure({}, dna)
    const mutations: MutationRecord[] = []
    const observer = new MutationObserver(records => mutations.push(...records))
    observer.observe(document.documentElement, { attributes: true, childList: true, subtree: true })
    const timers = vi.spyOn(window, 'setTimeout'), frames = vi.spyOn(window, 'requestAnimationFrame'), events = vi.spyOn(window, 'addEventListener')
    configure({}, dna)
    expect(observer.takeRecords()).toEqual([])
    expect(mutations).toEqual([])
    expect(timers).not.toHaveBeenCalled(); expect(frames).not.toHaveBeenCalled(); expect(events).not.toHaveBeenCalled()
    expect(root.querySelector('canvas, video, img')).toBeNull()
    observer.disconnect()
  })

  it('respects native theme switches and ignores a stale dark curator profile in a light host', () => {
    const theme = document.documentElement
    const dark = configure()
    expect(theme.getAttribute('data-ag-wp-live')).toBe('dark')
    theme.setAttribute('data-ag-cs-theme', 'light')
    const light = controller.configure(root, opt(), 0.42, '', 'cover', 3, undefined, dnaFor(0.03), profiles['obsidian-dark'])!
    expect(theme.getAttribute('data-ag-cs-theme')).toBe('light')
    expect(theme.getAttribute('data-ag-wp-live')).toBe('light')
    expect(light.stageVisual.prof.isLight).toBe(true)
    expect(light.tokens.glassRgb).not.toEqual(dark.tokens.glassRgb)
    expect(theme.getAttribute('data-ag-prism-wp-paper-veil')).toBe('1')
    theme.setAttribute('data-ag-cs-theme', 'dark')
    configure()
    expect(root.style.getPropertyValue('--ag-prism-wp-light-veil-alpha')).toBe('')
    expect(theme.hasAttribute('data-ag-prism-wp-paper-veil')).toBe(false)
  })

  it('gates the generated upstream shell selectors during a native browser hole and peek', () => {
    const html = document.documentElement
    configure()
    expect(html.getAttribute('data-ag-wp-live')).toBe('dark')
    html.setAttribute('data-ag-prism-wallpaper-hole', 'true')
    configure()
    expect(html.hasAttribute('data-ag-wp-live')).toBe(false)
    html.removeAttribute('data-ag-prism-wallpaper-hole')
    html.setAttribute('data-prism-wallpaper-peek', '')
    configure()
    expect(html.hasAttribute('data-ag-wp-live')).toBe(false)
    html.removeAttribute('data-prism-wallpaper-peek')
    configure()
    expect(html.getAttribute('data-ag-wp-live')).toBe('dark')
  })

  it('restores preexisting variables, important priorities and attributes on disable and can reenable', () => {
    const html = document.documentElement, input = document.querySelector<HTMLElement>('[data-composer-card]')!
    html.style.setProperty('--ag-wp-prism-0', '#123456', 'important')
    html.style.setProperty('--prism-wallpaper-tint', '#abc')
    html.setAttribute('data-ag-wp-persona', 'native-persona')
    input.setAttribute('data-prism-wallpaper-zone', 'native-input')
    root.style.setProperty('--ag-prism-wp-filter', 'native-filter')
    configure(); controller.disable()
    expect(html.style.getPropertyValue('--ag-wp-prism-0')).toBe('#123456')
    expect(html.style.getPropertyPriority('--ag-wp-prism-0')).toBe('important')
    expect(html.style.getPropertyValue('--prism-wallpaper-tint')).toBe('#abc')
    expect(html.getAttribute('data-ag-wp-persona')).toBe('native-persona')
    expect(input.getAttribute('data-prism-wallpaper-zone')).toBe('native-input')
    expect(root.style.getPropertyValue('--ag-prism-wp-filter')).toBe('native-filter')
    expect(html.hasAttribute('data-prism-wallpaper-surfaces')).toBe(false)
    configure(); expect(html.getAttribute('data-prism-wallpaper-surfaces')).toBe('on')
  })

  it('clears owned spectral and dual-palette state when tint turns off and preserves newer external writes', () => {
    configure()
    const html = document.documentElement
    expect(html.style.getPropertyValue('--ag-wp-prism-0')).not.toBe('')
    configure({ adaptiveTint: false })
    for (const name of ['--ag-wp-prism-0', '--ag-wp-glow-3-rgb', '--ag-wp-vibrant-hex', '--prism-wallpaper-tint']) expect(html.style.getPropertyValue(name)).toBe('')
    expect(html.getAttribute('data-ag-wp-tint')).toBe('0')
    configure()
    html.style.setProperty('--ag-wp-glass-read-a', '0.123', 'important')
    html.setAttribute('data-ag-wp-persona', 'external-owner')
    controller.disable()
    expect(html.style.getPropertyValue('--ag-wp-glass-read-a')).toBe('0.123')
    expect(html.style.getPropertyPriority('--ag-wp-glass-read-a')).toBe('important')
    expect(html.getAttribute('data-ag-wp-persona')).toBe('external-owner')
  })

  it('publishes all five original brand tokens, suspends them for holes/peek and restores newer native owners', () => {
    const html = document.documentElement
    html.style.setProperty('--ag-cs-accent', '#112233', 'important')
    const visual = configure(), bt = visual.brandTokens!
    expect(html.getAttribute('data-ag-prism-wp-brand')).toBe('1')
    for (const [name, value] of Object.entries({ rgb: bt.rgb.join(','), hex: bt.hex, fg: bt.fg, soft: bt.soft, border: bt.border })) {
      expect(html.style.getPropertyValue(`--ag-prism-wp-brand-${name}`)).toBe(value)
    }
    expect(html.style.getPropertyValue('--ag-cs-accent')).toBe('#112233')
    for (const attr of ['data-ag-prism-wallpaper-hole', 'data-prism-wallpaper-peek']) {
      html.setAttribute(attr, 'true'); configure()
      expect(html.hasAttribute('data-ag-prism-wp-brand')).toBe(false)
      expect(html.style.getPropertyValue('--ag-prism-wp-brand-hex')).toBe('')
      html.removeAttribute(attr); configure()
      expect(html.getAttribute('data-ag-prism-wp-brand')).toBe('1')
    }
    html.style.setProperty('--ag-prism-wp-brand-hex', '#abcdef', 'important')
    configure({ brandResonance: false })
    expect(html.style.getPropertyValue('--ag-prism-wp-brand-hex')).toBe('#abcdef')
    expect(html.style.getPropertyPriority('--ag-prism-wp-brand-hex')).toBe('important')
    expect(html.style.getPropertyValue('--ag-wp-prism-0')).not.toBe('')
    controller.disable()
    expect(html.style.getPropertyValue('--ag-prism-wp-brand-hex')).toBe('#abcdef')
    expect(html.style.getPropertyValue('--ag-cs-accent')).toBe('#112233')
    html.style.removeProperty('--ag-prism-wp-brand-hex'); html.style.removeProperty('--ag-cs-accent')
  })

  it('rebinds native navigation and source replacement, restores detached nodes and makes destroy terminal', () => {
    const oldInput = document.querySelector<HTMLElement>('[data-composer-card]')!
    const oldMedia = document.createElement('img'); oldMedia.style.opacity = '0'; root.append(oldMedia)
    configure({}, dnaFor(), oldMedia)
    expect(oldMedia.style.opacity).toBe('0')
    oldInput.remove()
    const input = document.createElement('div'); input.setAttribute('data-composer-card', '')
    document.querySelector('main')!.append(input)
    const oldRoot = root; root = document.createElement('div'); oldRoot.replaceWith(root)
    configure()
    expect(input.getAttribute('data-prism-wallpaper-zone')).toBe('input')
    expect(oldInput.getAttribute('data-prism-wallpaper-zone')).toBeNull()
    expect(oldInput.style.length).toBe(0)
    expect(oldMedia.style.getPropertyValue('--ag-prism-wp-filter')).toBe('')
    expect(oldRoot.style.length).toBe(0)
    controller.destroy()
    expect(controller.visual).toBeUndefined()
    expect(configure()).toBeUndefined()
    expect(document.querySelector('[data-prism-wallpaper-zone]')).toBeNull()
  })
})

it('bundles static CJS dependencies for a browser without runtime require or leaked upstream globals', () => {
  // esbuild must run in Node's realm; jsdom has a different Uint8Array identity.
  const result = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { build } from 'esbuild';
    import { transform } from 'lightningcss';
    import { readFileSync } from 'node:fs';
    const result = await build({ entryPoints: ['src/theme/client/runtime/wallpaper-surfaces.ts'],
      bundle: true, write: false, platform: 'browser', format: 'cjs', metafile: true });
    const css = transform({ filename: 'wallpaper-surfaces.css',
      code: readFileSync('src/theme/client/styles/wallpaper-surfaces.css'), minify: true });
    process.stdout.write(JSON.stringify({ code: result.outputFiles[0].text, inputs: Object.keys(result.metafile.inputs), cssBytes: css.code.length }));
  `], { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }))
  const module = { exports: {} as { WallpaperSurfaceController: typeof WallpaperSurfaceController } }
  const requested: string[] = []
  const sandboxWindow = {}, sandbox = { module, exports: module.exports, window: sandboxWindow,
    // The native chunk factory provides require; any real request for a source
    // sibling would fail in Harness. Exercise lazy math dependencies as well.
    require: (id: string) => { requested.push(id); throw new Error(`Unbundled native dependency: ${id}`) },
  }
  runInNewContext(result.code, sandbox)
  expect(typeof module.exports.WallpaperSurfaceController).toBe('function')
  const bundled = new module.exports.WallpaperSurfaceController(document, window)
  const visual = bundled.configure(root, opt(), 0.42, '', 'cover', 0, undefined, dnaFor())!
  expect(visual.spectrum!.sp0.hex).toMatch(/^#[0-9a-f]{6}$/i)
  bundled.destroy()
  expect(requested).toEqual([])
  expect(Object.keys(sandbox).some(key => key.startsWith('__ag'))).toBe(false)
  expect(Object.keys(sandboxWindow)).toEqual([])
  expect(result.inputs.some((file: string) => file.endsWith('optics-vision.cjs'))).toBe(true)
  expect(result.cssBytes).toBeGreaterThan(0)
})
