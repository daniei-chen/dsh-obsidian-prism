// SPDX-License-Identifier: GPL-3.0-only
// Native Harness surface adapter for RMvdesi / Obsidian Prism beta.10.
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { resolveWallpaperSurfaceVisual, type WallpaperSurfaceEnvironment, type WallpaperSurfaceVisual, type WallpaperThemeProfile } from './wallpaper-upstream/optics-vars-applier.cjs'
import { DEFAULT_THEME_PROFILES } from './wallpaper-upstream/optics-color.cjs'
import { measureLayoutMetrics } from './wallpaper-upstream/optics-layout.cjs'
import type { ArtworkDna } from './wallpaper-upstream/optics-dna.cjs'

export type { WallpaperSurfaceVisual, WallpaperThemeProfile } from './wallpaper-upstream/optics-vars-applier.cjs'

export interface WallpaperSurfaceOptions {
  /** Stage/living owners supply pause, dock, motion and palette context here. */
  getVisualContext?: () => WallpaperSurfaceEnvironment
  /** Forward visual.stageVisual to the existing living.configure/bridge owner.
   * visual.micaVisual, visual.event and contrast diagnostics replace the upstream
   * syncMicaLoop/emitVars/curator side effects. This controller schedules none.
   */
  onVisualState?: (visual: WallpaperSurfaceVisual) => void
}

type Wanted = { vars: Record<string, string>; attrs: Record<string, string | null> }
type OwnedVar = { before: string; priority: string; applied: string; appliedPriority: string }
type OwnedAttr = { before: string | null; applied: string | null }
type Owned = { vars: Map<string, OwnedVar>; attrs: Map<string, OwnedAttr> }
const OFF_EVENT: WallpaperSurfaceVisual['event'] = {
  tint: '0', persona: null, overlayBg: '', overlayFg: '', sp0: '', glow0: '', spSig: '', glowSig: '',
}
const ZONES = [
  ['top', '[data-prism-compact-header]'],
  ['side', '[data-sidebar-root]'],
  ['read', '[data-conversation-content]'],
  ['input', '[data-composer-card]'],
  ['aux', '[data-prism-guide-surface], [data-prism-right-chrome]'],
] as const

/**
 * Independent, synchronous surface lifetime. The caller invokes configure after
 * curator sampling, native navigation/resize and theme changes, imports
 * wallpaper-surfaces.css through its CSS entry, and calls disable on wallpaper
 * disable/source release (destroy on final teardown). Existing stage/living,
 * session, model and permission owners keep their own nodes and scheduling.
 */
export class WallpaperSurfaceController {
  private readonly owned = new Map<HTMLElement, Owned>()
  private destroyed = false
  private current: WallpaperSurfaceVisual | undefined

  constructor(private readonly doc: Document, private readonly win: Window, private readonly options: WallpaperSurfaceOptions = {}) {}

  get visual(): WallpaperSurfaceVisual | undefined { return this.current }

  configure(root: HTMLElement, optics: WallpaperOptics, exposure: number, path: string, fit: string,
    blurPx: number, media?: HTMLImageElement | HTMLVideoElement, dna?: ArtworkDna, profile?: WallpaperThemeProfile,
    liveScene = false): WallpaperSurfaceVisual | undefined {
    if (this.destroyed) return
    const html = this.doc.documentElement
    const nativeTheme = html.getAttribute('data-ag-cs-theme')
    const light = nativeTheme === 'light' || nativeTheme !== 'dark' && (profile?.isLight ?? (
      html.getAttribute('data-theme') === 'light' || html.classList.contains('light') || html.classList.contains('theme-light')))
    const warm = html.getAttribute('data-ag-cs-palette') === 'warm'
      || light && html.getAttribute('data-ag-cs-light-preset') === 'alabaster' || profile?.isWarm === true
    const fallback = DEFAULT_THEME_PROFILES[light ? (warm ? 'alabaster-light' : 'crystal-light') : (warm ? 'warm-dark' : 'obsidian-dark')]
    // A late curator callback may still carry the previous theme's profile.
    const nativeProfile = profile?.isLight === light ? profile : fallback
    const context = this.options.getVisualContext?.() ?? {}
    const motion = html.getAttribute('data-ag-cs-motion') || html.getAttribute('data-ag-cs-motion-level') || 'standard'
    const eco = html.getAttribute('data-ag-cs-perf-mode') === 'performance'
    const reduced = motion === 'off' || motion === 'subtle' || (
      html.getAttribute('data-ag-cs-ignore-rm') !== '1' && this.win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true)
    const visual = resolveWallpaperSurfaceVisual({
      ...context, optics, exposure, fit, blurPx, dna, profile: nativeProfile,
      mediaTag: liveScene ? 'LIVE_SCENE' : media?.tagName === 'VIDEO' ? 'VIDEO' : media ? 'IMG' : 'CANVAS',
      mediaKey: liveScene ? '' : optics.source === 'builtin' ? `builtin:${optics.builtinId}` : path ? `path:${path.trim().toLowerCase()}` : '',
      layoutMetrics: measureLayoutMetrics(this.doc, this.win), viewportWidth: this.win.innerWidth,
      vibe: context.vibe ?? optics.vibe,
      motion: context.motion ?? motion, performanceEco: eco || context.performanceEco === true,
      reducedMotion: reduced || context.reducedMotion === true,
    })
    const live = !html.hasAttribute('data-ag-prism-wallpaper-hole')
      && !html.hasAttribute('data-prism-wallpaper-peek')
      ? light ? 'light' : 'dark'
      : null
    const wanted = new Map<HTMLElement, Wanted>()
    const want = (element: HTMLElement, vars: Record<string, string> = {}, attrs: Record<string, string | null> = {}) => {
      const entry = wanted.get(element) ?? { vars: {}, attrs: {} }
      Object.assign(entry.vars, vars); Object.assign(entry.attrs, attrs); wanted.set(element, entry)
    }
    // runtime-dom.js syncBrandPriorityVars projected onto native tokens. Keep
    // Harness's inline theme properties with their owner; the retained brand CSS
    // consumes these five variables while live. One reconciler owns both aliases.
    const bt = live ? visual.brandTokens : null
    const brand: Record<string, string> = bt ? {
      '--ag-prism-wp-brand-rgb': bt.rgb.join(','), '--ag-prism-wp-brand-hex': bt.hex,
      '--ag-prism-wp-brand-fg': bt.fg, '--ag-prism-wp-brand-soft': bt.soft,
      '--ag-prism-wp-brand-border': bt.border, '--prism-wallpaper-tint': bt.hex,
    } : {}
    want(html, { ...visual.themeVars, ...brand }, {
      ...visual.attributes,
      'data-ag-wp-live': live,
      'data-ag-prism-wp-brand': bt ? '1' : null,
      'data-prism-wallpaper-surfaces': 'on',
    })
    // Everything needed by native CSS is also on each bound node. This avoids
    // inheriting an unrelated pane's zonal alpha in nested native layouts.
    const shared = { ...visual.shellVars, ...visual.readingVars }
    want(root, { ...visual.rootVars, ...shared, ...(bt ? { '--prism-wp-accent': bt.hex } : {}) }, {
      'data-prism-wallpaper-surface-root': '', 'data-prism-wallpaper-surface-mode': visual.zonal.surfaceMode,
    })
    for (const [zone, selector] of ZONES) {
      for (const node of this.doc.querySelectorAll<HTMLElement>(selector)) {
        const alpha = zone === 'read' ? visual.zonal.readingAlpha : zone === 'side' ? visual.zonal.sidebarAlpha
          : zone === 'top' ? visual.zonal.topbarAlpha : zone === 'input' ? visual.zonal.inputAlpha : visual.zonal.auxAlpha
        want(node, { ...shared, '--prism-wp-surface-alpha': alpha.toFixed(3) }, { 'data-prism-wallpaper-zone': zone })
      }
    }
    // Custom properties only: renderer opacity/filter/objectPosition remain with
    // the existing wallpaper/stage owner; it receives those values in visual.
    if (media) want(media, visual.mediaVars)
    for (const dim of root.querySelectorAll<HTMLElement>('.ag-prism-wallpaper-scrim')) want(dim, visual.dimVars)
    this.reconcile(wanted)
    const previous = this.current?.event
    const previousSignature = previous ? this.eventSignature(previous) : ''
    this.current = visual
    // Deliberately publish after all variables have been reconciled. Layout and
    // video frame updates that retain the palette must not wake a settled glow.
    if (!previous || previousSignature !== this.eventSignature(visual.event)) {
      this.publishPalette(visual.event)
    }
    this.options.onVisualState?.(visual)
    return visual
  }

  private eventSignature(event: WallpaperSurfaceVisual['event']): string {
    return [event.tint, event.persona ?? '', event.overlayBg, event.overlayFg, event.sp0, event.glow0, event.spSig, event.glowSig].join('|')
  }

  private publishPalette(detail?: WallpaperSurfaceVisual['event']): void {
    const winEvents = this.win as Window & { CustomEvent?: typeof CustomEvent }
    const CustomEventCtor = this.doc.defaultView?.CustomEvent ?? winEvents.CustomEvent
    const EventCtor = this.doc.defaultView?.Event
    if (detail && typeof CustomEventCtor === 'function') {
      this.win.dispatchEvent(new CustomEventCtor('ag-prism-wp-vars-updated', { detail }))
    } else if (EventCtor) {
      this.win.dispatchEvent(new EventCtor('ag-prism-wp-vars-updated'))
    }
  }

  private reconcile(wanted: Map<HTMLElement, Wanted>): void {
    for (const [node, owned] of this.owned) {
      const next = wanted.get(node)
      for (const [key, saved] of owned.vars) if (!next || !(key in next.vars)) {
        this.restoreVar(node, key, saved); owned.vars.delete(key)
      }
      for (const [key, saved] of owned.attrs) if (!next || !(key in next.attrs)) {
        this.restoreAttr(node, key, saved); owned.attrs.delete(key)
      }
      if (!next) this.owned.delete(node)
    }
    for (const [node, next] of wanted) {
      const owned = this.owned.get(node) ?? { vars: new Map<string, OwnedVar>(), attrs: new Map<string, OwnedAttr>() }
      for (const [key, value] of Object.entries(next.vars)) {
        const before = node.style.getPropertyValue(key), priority = node.style.getPropertyPriority(key)
        if (before === value) continue
        let saved = owned.vars.get(key)
        if (!saved || before !== saved.applied || priority !== saved.appliedPriority) {
          saved = { before, priority, applied: value, appliedPriority: '' }
          owned.vars.set(key, saved)
        }
        node.style.setProperty(key, value)
        saved.applied = node.style.getPropertyValue(key)
        saved.appliedPriority = node.style.getPropertyPriority(key)
      }
      for (const [key, value] of Object.entries(next.attrs)) {
        const before = node.getAttribute(key)
        if (before === value) continue
        let saved = owned.attrs.get(key)
        if (!saved || before !== saved.applied) {
          saved = { before, applied: value }; owned.attrs.set(key, saved)
        }
        if (value === null) node.removeAttribute(key)
        else node.setAttribute(key, value)
        saved.applied = value
      }
      if (owned.vars.size || owned.attrs.size) this.owned.set(node, owned)
    }
  }

  private restoreVar(node: HTMLElement, key: string, saved: OwnedVar): void {
    if (node.style.getPropertyValue(key) !== saved.applied || node.style.getPropertyPriority(key) !== saved.appliedPriority) return
    if (saved.before) node.style.setProperty(key, saved.before, saved.priority)
    else node.style.removeProperty(key)
  }

  private restoreAttr(node: HTMLElement, key: string, saved: OwnedAttr): void {
    if (node.getAttribute(key) !== saved.applied) return
    if (saved.before === null) node.removeAttribute(key)
    else node.setAttribute(key, saved.before)
  }

  /** Can be configured again after disable; restore only values still owned. */
  disable(): void {
    this.reconcile(new Map())
    const changed = this.current !== undefined
    this.current = undefined
    if (changed) this.publishPalette(OFF_EVENT)
  }

  destroy(): void {
    this.disable()
    this.destroyed = true
  }
}
