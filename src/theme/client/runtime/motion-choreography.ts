/**
 * 4-Tier Motion Choreography & Host Animated Icon Injector (Features #21b-1 & #21b-2).
 * Governs `off`/`subtle`/`standard`/`ultra` tiers, `offscreen` IntersectionObserver
 * pausing, `hero -> active` liftoff shockwave, `caustic` diff & >=6s completion sweeps,
 * `fiber-camp` model switch border pulse, sent-message sheen, row stagger, and
 * DSH host animated SVG icon injection/restoration.
 * Modified 2026-12-12: native sidebar stable-column FLIP follow-up.
 * Sidebar motion behavior: Copyright (C) 2026 RMvdesi / Obsidian Prism, GPL-3.0-only.
 */

import type { PrismMotionLevel, PrismPerformanceMode } from '../../shared/schema.ts'
import { createAnimatedIconSvg, type AnimatedIconName } from './animated-icons.ts'
import { createPrismDomObserver, type PrismDomObservation, type PrismDomSubscribe, type PrismDomSubscription, type PrismObserveVisibility } from './dom-observation.ts'
import { isAssistantTranscriptChurn } from './mutation-scope.ts'
import { parseModelBrandAndTier, type ModelBrand } from './model-glyphs.ts'
import { isReducedMotion, observeReducedMotion } from './reduced-motion-guard.ts'
import { isPrismMotionSuspended, MOTION_OCCLUDED_ATTRIBUTE, MOTION_VISIBILITY_EVENT } from '../../shared/window-visibility.ts'
import upstreamStream from './upstream-stream-choreography.cjs'
import {
  bindMicroInteractions,
  spring,
  triggerIcon,
  stagger,
  glideIndicator,
  type MicroInteractionBinding,
} from './motion-engine.ts'

/** Minimum run duration in ms before triggering completion caustic sweep on composer card. */
export const CAUSTIC_RUN_MIN_MS = 6000

/** Configuration options for {@link MotionChoreographyController}. */
export interface MotionChoreographyConfig {
  readonly enabled: boolean
  readonly effectiveMotion: PrismMotionLevel
  readonly performanceMode: PrismPerformanceMode
  readonly composerRestyle: boolean
}

const HOST_ICON_RULES: ReadonlyArray<{
  readonly selector: string
  readonly icon: AnimatedIconName
  readonly size: number
  readonly excludeSelector?: string
}> = [
  { selector: '[data-composer-submit]:not([data-composer-stop])', icon: 'arrow-up-launch', size: 16 },
  { selector: '[data-sidebar-new-session]', icon: 'sparkles-pen', size: 15 },
  { selector: '[data-scroll-to-bottom]', icon: 'chevron-down', size: 16 },
  { selector: '[data-sidebar-toggle]', icon: 'panel-left', size: 15, excludeSelector: '[data-sidebar-new-session]' },
  { selector: '[data-sidebar-right-expand]', icon: 'panel-right', size: 15 },
  { selector: '[data-message-copy], [data-testid="copy-button"]', icon: 'copy-check', size: 14 },
  { selector: '[data-details-close], [data-testid="details-close"]', icon: 'x-close', size: 15 },
]

type HostIconRule = typeof HOST_ICON_RULES[number]

interface HostIconSnapshot {
  readonly key: string
  readonly parent: ParentNode | null
  readonly original: SVGElement | null
  readonly originalMarker: string | null
}

interface PendingHostIcon {
  readonly host: HTMLElement
  readonly rule: HostIconRule
  readonly original: SVGElement | null
  readonly snapshot: HostIconSnapshot
}

const HOST_ICON_BATCH_LIMIT = 20
const HOST_ICON_BATCH_SIZE = 16
const HOST_ICON_MAX_SCAN_ROOTS = 32
const HOST_ICON_CANDIDATE_SEL = HOST_ICON_RULES.map(rule => rule.selector).join(', ')
const HOST_ICON_EXCLUDED_SEL = [
  '[data-ag-prism-root]',
  '[data-model-selector-root]',
  '[data-testid="model-selector-trigger"]',
  '[data-testid="stop-button"]',
  '[data-testid="input-cancel-button"]',
  '[data-testid="sidebar-add-project-button"]',
  '.ag-cs-model-glyph',
  '.ag-cs-thinking-spark',
  '.ag-cs-home-panel',
  '.ag-prism-thought-overlay',
].join(', ')
const HOST_ICON_SUPPRESSED_SEL = '[hidden], [inert], [aria-hidden="true"]'
const HOST_ICON_RELEVANT_ATTRIBUTES = new Set([
  'data-composer-stop',
  'data-composer-submit',
  'data-sidebar-new-session',
  'data-sidebar-toggle',
  'data-sidebar-right-expand',
  'data-scroll-to-bottom',
  'data-message-copy',
  'data-details-close',
  'aria-label',
  'title',
  'role',
  'data-testid',
  'data-tooltip-id',
  'disabled',
  'aria-disabled',
  'hidden',
  'inert',
  'aria-hidden',
])
const HOST_ICON_ATTRIBUTE_FILTER = [
  'data-phase',
  'data-content-phase',
  'data-state',
  'data-user-message',
  'aria-selected',
  'data-sidebar-collapsed',
  ...HOST_ICON_RELEVANT_ATTRIBUTES,
]
const HOST_ICON_ROOT_ATTRIBUTE_FILTER = [
  'data-ag-cs-motion',
  'data-ag-cs-battery-saving',
  'data-ag-cs-ignore-rm',
  MOTION_OCCLUDED_ATTRIBUTE,
]

const OFFSCREEN_SEL = '.ag-cs-home-panel, [data-ag-cs-home-seat], .ag-cs-ripple-canvas, .ag-cs-conv-glow'
const CAUSTIC_HEADER_SEL = '.ag-cs-inline-diff-card, [data-diff-header], [data-testid="changed-files-card-header"]'
const STAGGER_ROW_SEL = '[role="option"], [role="menuitem"], .ag-cs-nav-outline-item'

interface UpstreamMotionSignals {
  homeBurst: (rect: DOMRect | null) => void
  homeReturn: () => void
  conversationEbb: (now: number) => void
  conversationStart: () => void
  notifyMascot: (event: string, payload?: Record<string, unknown>) => void
}

interface SidebarFlip {
  frame: HTMLElement
  center: HTMLElement
  conversation: HTMLElement
  session: string
  route: string
  targetCollapsed: boolean
  frameBox: DOMRect
  nodes: HTMLElement[]
  first: DOMRect[]
  last: number[]
  offsets: number[]
  animations: Animation[]
  started: number
  duration: number
  raf: number | null
  deadline: ReturnType<typeof setTimeout> | null
  releasePolicy?: () => void
}

// Same .22,1,.36,1 curve as pinned sidebar-motion.js; solve x before evaluating y.
function sidebarFlipEase(progress: number): number {
  if (progress <= 0 || progress >= 1) return Math.max(0, Math.min(1, progress))
  let low = 0, high = 1
  for (let i = 0; i < 16; i++) {
    const t = (low + high) / 2, inv = 1 - t
    const x = 3 * inv * inv * t * 0.22 + 3 * inv * t * t * 0.36 + t * t * t
    if (x < progress) low = t
    else high = t
  }
  return 1 - Math.pow(1 - (low + high) / 2, 3)
}

/** Controller orchestrating 4-tier motion choreography and DSH host animated icons. */
export class MotionChoreographyController {
  private config: MotionChoreographyConfig = {
    enabled: false,
    effectiveMotion: 'off',
    performanceMode: 'balanced',
    composerRestyle: true,
  }
  private attached = false
  private destroyed = false
  private domSubscription: PrismDomSubscription | null = null
  private passScheduled = false
  private passFrame: number | null = null
  private pendingPassRoots: Set<Element> | null = new Set()
  private readonly observedTargets = new Map<Element, () => void>()
  private seenHeaders = new WeakSet<Element>()
  private seenStaggerRows = new WeakSet<Element>()
  private seenUserMessages = new WeakSet<Element>()
  private transientTimers = new Set<ReturnType<typeof setTimeout>>()
  private microBinding: MicroInteractionBinding | null = null
  private hostIconStamps = new WeakMap<HTMLElement, HostIconSnapshot>()
  private pendingHostIconSnapshots = new WeakMap<HTMLElement, HostIconSnapshot>()
  private readonly deferredHostIcons = new Map<HTMLElement, PendingHostIcon>()
  private deferredHostIconsFrame: number | null = null
  private hostIconViewportKey = ''
  private hostIconMotionPaused = false
  private readonly hostIcons = new Map<HTMLElement, {
    name: AnimatedIconName
    icon: SVGSVGElement
    original: SVGElement | null
    originalMarker: string | null
  }>()
  private lastPhase: 'hero' | 'active' | '' = ''
  private lastHeroRect: DOMRect | null = null
  private wasRunning = false
  private runStartAt = 0
  private sendEffectUntil = 0
  private lastModelKey = ''
  private submitAnchor: HTMLButtonElement | null = null
  private upstream: ReturnType<typeof upstreamStream.createStreamChoreographyController> | null = null
  private firstSendPending = false
  private sidebarFlip: SidebarFlip | null = null
  private skippedSidebarFrame: HTMLElement | null = null

  private readonly cancelSidebarFlip = (): void => {
    const active = this.sidebarFlip
    if (active === null) return
    this.sidebarFlip = null
    if (active.raf !== null) this.doc?.defaultView?.cancelAnimationFrame(active.raf)
    if (active.deadline !== null) clearTimeout(active.deadline)
    active.releasePolicy?.()
    for (const animation of active.animations) {
      try { animation.cancel() } catch { /* A removed native node may already have retired its effect. */ }
    }
    this.doc?.defaultView?.removeEventListener('resize', this.cancelSidebarFlip)
    this.doc?.defaultView?.removeEventListener(MOTION_VISIBILITY_EVENT, this.onSidebarVisibility)
    for (const name of ['scroll', 'visibilitychange', 'beforeinput', 'input', 'compositionstart']) {
      this.doc?.removeEventListener(name, this.cancelSidebarFlip, true)
    }
  }

  private readonly onSidebarVisibility = (): void => {
    if (isPrismMotionSuspended(this.doc)) this.cancelSidebarFlip()
  }

  private readonly onInputKey = (ev: KeyboardEvent): void => {
    // Harness resolves shortcuts at window bubble. Keep the visual position
    // through command chords; actual edits/scrolls also retire via their own events.
    if (this.sidebarFlip && (ev.isComposing || !ev.ctrlKey && !ev.altKey && !ev.metaKey
      && (ev.key?.length === 1 || /^(?:Arrow\w+|PageUp|PageDown|Home|End|Enter|Tab|Backspace|Delete|Escape)$/.test(ev.key)))) {
      this.cancelSidebarFlip()
    }
    if (ev.key !== 'Enter' || ev.repeat || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing) return
    if (!(ev.target instanceof Element) || !ev.target.matches('textarea, [data-composer-input], [contenteditable="true"]') || ev.target.closest('[data-composer-card]') === null) return
    if (this.submitAnchor?.disabled === false) this.onComposerSubmitClick()
  }

  private readonly onPointerDown = (ev: PointerEvent): void => {
    if (!(ev.target instanceof Element) || ev.target.closest('[data-sidebar-toggle]') === null) this.cancelSidebarFlip()
    if (ev.button !== 0 || !(ev.target instanceof Element) || !this.isStdOrUltra()) return
    const row = ev.target.closest('[role="treeitem"][data-row-key^="session:"]')
    if (row !== null) this.upstream?.prepareConvPressDip(row)
  }

  private readonly onPointerUp = (): void => { this.upstream?.prepareConvPressDip(null) }

  private readonly onHostIconVisibility = (): void => {
    this.refreshHostIconPolicy()
  }

  private readonly onHostIconPolicy = (): void => {
    this.refreshHostIconPolicy()
  }

  private readonly onHostIconViewport = (): void => {
    if (this.destroyed) return
    this.hostIconViewportKey = this.readHostIconViewportKey()
    this.invalidateHostIconState()
  }

  private readonly onDocClick = (ev: Event): void => {
    this.onSidebarToggle(ev)
    /* v8 ignore next -- listener active only in standard/ultra */
    if (!this.isStdOrUltra() || ev instanceof MouseEvent && ev.button !== 0) return
    const target = ev.target
    if (!(target instanceof Element)) return
    const row = target.closest('[role="treeitem"][data-row-key^="session:"]')
    if (row !== null && !this.doc?.documentElement.hasAttribute('data-ag-prism-native')) this.upstream?.prepareConvSwitchExit(row)
    const hostBtn = target.closest<HTMLElement>('[data-ag-cs-icon-injected]')
    if (hostBtn === null) return
    const iconName = hostBtn.getAttribute('data-ag-cs-icon-injected')
    if (iconName === 'arrow-up-launch') {
      triggerIcon(hostBtn, 'launch', { motionTier: this.config.effectiveMotion })
    } else if (iconName === 'copy-check') {
      triggerIcon(hostBtn, 'check', { motionTier: this.config.effectiveMotion, revertAfterMs: 1600 })
    }
  }

  private readonly onModelState = (ev: Event): void => {
    if (!this.isUltra() || this.doc === undefined) return
    const detail = (ev as CustomEvent<{ current?: { provider?: string; model?: string } } | undefined>).detail
    const provider = detail?.current?.provider ?? ''
    const model = detail?.current?.model ?? ''
    const nextKey = `${provider}/${model}`.trim()
    if (nextKey === '' || nextKey === '/') return
    if (this.lastModelKey !== '' && this.lastModelKey !== nextKey) {
      const parsed = parseModelBrandAndTier(`${provider} ${model}`)
      this.triggerFiberCampPulse(parsed.brand)
    }
    this.lastModelKey = nextKey
  }

  private readonly onComposerSubmitClick = (): void => {
    if (!this.isStdOrUltra()) return
    if (this.submitAnchor?.disabled || this.submitAnchor?.hasAttribute('data-composer-stop')) return
    if (this.upstream !== null && this.submitAnchor !== null) {
      this.firstSendPending = this.doc?.querySelector('[data-phase="hero"]') !== null
      this.upstream.triggerHomeLiftoffRippleBurst()
      this.upstream.triggerSendLaunch(this.submitAnchor, this.submitAnchor)
      // Sending in an existing chat releases its navigation hold too. Only
      // the hero send owns the separate home liftoff / conversation ebb.
      this.signals?.conversationStart()
      return
    }
    this.sendEffectUntil = Date.now() + 1200
    this.applySendTransition()
  }

  /**
   * @param doc - Target Document instance.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next 3 -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly signals?: UpstreamMotionSignals,
    private observeVisibility?: PrismObserveVisibility,
    private readonly observation?: Pick<PrismDomObservation, 'isSkipped'>,
  ) {}

  /**
   * Update choreography configuration and sync micro-interactions, icons, and observers.
   * @param next - Updated choreography configuration.
   */
  configure(next: MotionChoreographyConfig): void {
    if (next.enabled !== this.config.enabled || next.effectiveMotion !== this.config.effectiveMotion) this.cancelSidebarFlip()
    this.config = next
    if (!next.enabled || next.effectiveMotion === 'off') {
      this.cancelScheduledPass()
      this.cancelDeferredHostIcons()
      this.releaseUpstream()
      this.microBinding?.unbind()
      this.microBinding = null
      this.restoreHostIcons()
      this.clearTransientEffects()
      this.releaseOffscreenObservers()
      if (!next.enabled) this.restoreSubmitAnchor()
      return
    }
    if (this.signals !== undefined && this.upstream === null) {
      this.upstream = upstreamStream.createStreamChoreographyController({
        observation: this.observation,
        motionEngine: { spring, stagger, glideIndicator },
        isDestroyed: () => this.destroyed,
        isMotionStandardOrUltra: () => this.isStdOrUltra(),
        isMotionUltra: () => this.isUltra(),
        isConvRunning: () => this.doc?.querySelector('[data-composer-stop]') != null,
        setAttrIfChanged: (el: Element, key: string, value: string) => {
          if (el.getAttribute(key) !== value) el.setAttribute(key, value)
        },
        runGuardedMut: (fn: () => void) =>{  fn() },
        rippleCtl: { triggerLiftoffBurst: this.signals.homeBurst, triggerTideSwell: this.signals.homeReturn },
        convAuraCtl: { triggerLiftoffEbb: this.signals.conversationEbb },
        notifyMascot: this.signals.notifyMascot,
        onComposerGeomChange: () => {
          if (!this.destroyed && this.config.enabled && this.config.effectiveMotion !== 'off') {
            this.doc?.defaultView?.dispatchEvent(new Event('ag-prism-composer-geom-dirty'))
          }
        },
      })
    }
    if (this.isStdOrUltra() && this.doc !== undefined) {
      this.microBinding?.unbind()
      this.microBinding = bindMicroInteractions(this.doc, { motionTier: next.effectiveMotion })
    } else {
      this.microBinding?.unbind()
      this.microBinding = null
      this.cancelDeferredHostIcons()
      this.restoreHostIcons()
    }
    this.syncPass()
  }

  /** Attach document observers, model listener, and IntersectionObserver. */
  attach(): void {
    /* v8 ignore next -- SSR or duplicate attach guard */
    if (this.destroyed || this.attached || this.doc === undefined) return
    this.attached = true
    this.doc.addEventListener('click', this.onDocClick, true)
    this.doc.addEventListener('dsh:prism:model-state', this.onModelState)
    this.doc.addEventListener('keydown', this.onInputKey, true)
    this.doc.addEventListener('pointerdown', this.onPointerDown, true)
    this.doc.addEventListener('pointerup', this.onPointerUp, true)
    this.doc.addEventListener('visibilitychange', this.onHostIconVisibility)
    const win = this.doc.defaultView
    win?.addEventListener(MOTION_VISIBILITY_EVENT, this.onHostIconVisibility)
    win?.addEventListener('resize', this.onHostIconViewport)
    win?.addEventListener('ag-prism-rm-change', this.onHostIconPolicy)
    this.hostIconViewportKey = this.readHostIconViewportKey()
    this.hostIconMotionPaused = this.isHostIconMotionPausedNow()

    /* v8 ignore next -- SSR guard */
    if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([
        { target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: HOST_ICON_ATTRIBUTE_FILTER,
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          subtree: false,
          attributeFilter: HOST_ICON_ROOT_ATTRIBUTE_FILTER,
        } },
      ], (mutations) => {
        // AppFrame owns the binding and the grid. Observe its discrete commit so
        // remapped shortcuts and native commands use the same visual motion.
        const commit = mutations.find(record => record.attributeName === 'data-sidebar-collapsed'
          && record.target instanceof HTMLElement && record.target.style.gridTemplateColumns)
        if (commit) this.onSidebarCommit(commit.target as HTMLElement)
        if (mutations.every((record) => {
          if (record.attributeName === 'data-sidebar-collapsed') return true
          if (this.mutationAffectsHostIcons(record)) return false
          if (isAssistantTranscriptChurn(record)) return true
          const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
          if (record.type === 'childList') {
            const host = target?.closest<HTMLElement>('[data-ag-cs-icon-injected]')
            if (host !== null && host !== undefined && this.hostIcons.has(host)) return false
            if ([...record.removedNodes].some(node => [...this.hostIcons.keys()].some(owned => node.contains(owned)))) return false
          }
          return target?.closest('[data-sidebar-root]') != null && record.attributeName !== 'aria-selected'
        })) return
        /* v8 ignore next -- detached/disabled guard */
        if (!this.destroyed && this.config.enabled && this.config.effectiveMotion !== 'off') {
          this.schedulePass(this.collectIncrementalRoots(mutations))
        }
      })
    }

    this.observeVisibility ??= createPrismDomObserver(this.doc).observeVisibility

    this.syncPass()
  }

  /**
   * Coalesce a burst of body mutations into one choreography pass on the next frame.
   *
   * The observer watches the whole body, so streaming output would otherwise run the
   * seven full-document queries in `syncPass` hundreds of times a second.
   */
  private schedulePass(roots?: readonly Element[] | null): void {
    if (this.destroyed) return
    if (roots === undefined || roots === null) {
      this.pendingPassRoots = null
    } else if (this.pendingPassRoots !== null) {
      for (const root of roots) this.pendingPassRoots.add(root)
      if (this.pendingPassRoots.size > HOST_ICON_MAX_SCAN_ROOTS) this.pendingPassRoots = null
    }
    if (this.passScheduled) return
    this.passScheduled = true
    const view = this.doc?.defaultView ?? null
    const run = (): void => {
      this.passScheduled = false
      this.passFrame = null
      const roots = this.pendingPassRoots
      this.pendingPassRoots = new Set()
      this.syncPass(roots === null ? null : this.normalizeHostIconRoots(roots))
    }
    /* v8 ignore next -- SSR guard */
    if (view !== null) this.passFrame = view.requestAnimationFrame(run)
    else run()
  }

  /** Run a synchronous choreography & host-icon pass. */
  syncPass(roots?: readonly Element[] | null): void {
    /* v8 ignore next -- SSR/disabled guard */
    if (this.destroyed || this.doc === undefined || !this.config.enabled || this.config.effectiveMotion === 'off') {
      return
    }
    this.syncComposerSubmitAnchor()
    this.syncOffscreenObservers()
    if (this.upstream !== null) {
      const inHome = this.doc.querySelector('[data-phase="hero"]') !== null
      const formalConv = this.doc.querySelector('[data-conversation-content][data-content-phase="active"]')
      this.upstream.syncHeroRouteChoreography({
        inHome,
        formalConv,
        allowLiftoff: this.firstSendPending,
        sidebarSnap: this.upstream.measureSidebarSelectionSnapshot(),
        checkCaustics: true,
      })
      if (!inHome && formalConv !== null) this.firstSendPending = false
    } else {
      this.syncPhaseLiftoff()
      this.syncCaustics()
      this.syncSentMessages()
    }
    if (this.isStdOrUltra()) {
      this.syncRowStagger()
      this.syncHostAnimatedIcons(roots)
    } else {
      this.cancelDeferredHostIcons()
      this.restoreHostIcons()
    }
  }

  /**
   * The shipped rc.5 shell names its primary composer button by accessible
   * label instead of exposing `data-composer-submit`. Preserve the native node
   * and stamp the marker contract so CSS, icon motion, and run-state detection
   * all observe the same control.
   */
  private syncComposerSubmitAnchor(): void {
    if (this.doc === undefined) return
    const card = this.doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card === null) return
    const buttons = [...card.querySelectorAll<HTMLButtonElement>('button')]
    const labeled = buttons.find((button) => {
      const label = (button.getAttribute('aria-label') ?? button.textContent)
        .trim()
        .replace(/\s+/gu, ' ')
      return /^(?:发送(?:消息)?|send(?: message)?|停止(?:生成|回复)?|stop(?: generating| response)?)$/iu.test(label)
    })
    const fallback = buttons.find((button) => {
      const className = typeof button.className === 'string' ? button.className : ''
      return /(?:^|\s)[\w-]*_primary(?:\s|$)/u.test(className)
    })
    const next = labeled ?? fallback
    if (next === undefined) return

    if (this.submitAnchor !== next) {
      this.restoreSubmitAnchor()
      this.submitAnchor = next
      next.setAttribute('data-ag-cs-own-submit', '1')
      next.setAttribute('data-composer-submit', '')
      next.addEventListener('click', this.onComposerSubmitClick, true)
    }

    const label = (next.getAttribute('aria-label') ?? '').trim()
    if (/^(?:停止(?:生成|回复)?|stop(?: generating| response)?)$/iu.test(label)) {
      // This marker is observed by this controller and the optical/session
      // adapters. Rewriting an unchanged value schedules the same pass again.
      if (!next.hasAttribute('data-composer-stop')) next.setAttribute('data-composer-stop', '')
      this.restoreHostIcon(next)
    } else {
      next.removeAttribute('data-composer-stop')
    }
  }

  /**
   * Trigger a `480ms` R2-compliant `[data-ag-cs-fiber-camp]` conic border pulse
   * on `[data-composer-card]` and spring `.ag-cs-model-glyph`.
   * @param brand - Classified model brand (`deepseek`, `gemini`, `antigravity`, `openai`, `zcode`).
   */
  triggerFiberCampPulse(brand: ModelBrand): void {
    /* v8 ignore next -- guard for inactive/SSR state */
    /* v8 ignore next -- SSR guard */
    if (!this.isUltra() || this.doc === undefined) return
    const card = this.doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card !== null) {
      card.setAttribute('data-ag-cs-fiber-camp', brand)
      this.scheduleTransient(() => {
        if (card.isConnected) card.removeAttribute('data-ag-cs-fiber-camp')
      }, 480)
    }
    const glyph = this.doc.querySelector<HTMLElement>('[data-model-selector-root] .ag-cs-model-glyph')
    if (glyph !== null) {
      spring(
        glyph,
        [
          { transform: 'scale(0.84) rotate(-8deg)' },
          { transform: 'scale(1.12) rotate(3deg)' },
          { transform: 'scale(1) rotate(0deg)' },
        ],
        { stiffness: 420, damping: 22, slot: 'fiber-focus', motionTier: this.config.effectiveMotion },
      )
    }
  }

  /** Disconnect all observers, restore host icons, and clear timers. */
  destroy(): void {
    this.cancelSidebarFlip()
    this.skippedSidebarFrame = null
    this.destroyed = true
    this.attached = false
    this.microBinding?.unbind()
    this.microBinding = null
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.cancelScheduledPass()
    this.cancelDeferredHostIcons()
    this.releaseOffscreenObservers()
    for (const timer of this.transientTimers) {
      clearTimeout(timer)
    }
    this.transientTimers.clear()
    this.doc?.removeEventListener('click', this.onDocClick, true)
    this.doc?.removeEventListener('dsh:prism:model-state', this.onModelState)
    this.doc?.removeEventListener('keydown', this.onInputKey, true)
    this.doc?.removeEventListener('pointerdown', this.onPointerDown, true)
    this.doc?.removeEventListener('pointerup', this.onPointerUp, true)
    this.doc?.removeEventListener('visibilitychange', this.onHostIconVisibility)
    const win = this.doc?.defaultView
    win?.removeEventListener(MOTION_VISIBILITY_EVENT, this.onHostIconVisibility)
    win?.removeEventListener('resize', this.onHostIconViewport)
    win?.removeEventListener('ag-prism-rm-change', this.onHostIconPolicy)
    this.releaseUpstream()
    this.restoreHostIcons()
    this.restoreSubmitAnchor()
    this.clearTransientEffects()
  }

  private isStdOrUltra(): boolean {
    return this.config.enabled
      && (this.config.effectiveMotion === 'standard' || this.config.effectiveMotion === 'ultra')
  }

  private sidebarMotionAllowed(): boolean {
    const doc = this.doc, win = doc?.defaultView
    return !this.destroyed && this.attached && this.config.enabled && this.config.effectiveMotion !== 'off'
      && doc !== undefined && win != null && !isPrismMotionSuspended(doc)
      && doc.documentElement.hasAttribute('data-ag-prism-native') && !isReducedMotion(doc, win)
  }

  /** Capture visual First before retiring our old effects; never intercept the native toggle. */
  private onSidebarToggle(event: Event): void {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-sidebar-toggle]') : null
    if (button === null) { this.cancelSidebarFlip(); return }
    this.skippedSidebarFrame = null
    if (event.defaultPrevented || button.disabled
      || event instanceof MouseEvent && (event.button !== 0 || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)) {
      // A modified click can still reach the native handler. Its synchronous
      // layout commit must not be mistaken for a separate keyboard command.
      const frame = button.closest<HTMLElement>('[data-rightbar-collapsed]')
      if (frame && this.sidebarMotionAllowed()) {
        this.skippedSidebarFrame = frame
        this.scheduleTransient(() => { if (this.skippedSidebarFrame === frame) this.skippedSidebarFrame = null }, 0)
      }
      this.cancelSidebarFlip(); return
    }
    this.captureSidebarFlip(button, event)
  }

  private onSidebarCommit(frame: HTMLElement): void {
    if (this.skippedSidebarFrame === frame) return
    if (!frame.hasAttribute('data-animating') || !frame.isConnected || !this.sidebarMotionAllowed()
      || !frame.querySelector(':scope > [data-rightbar-col]')) return
    const current = this.sidebarFlip
    if (current?.frame === frame && current.targetCollapsed === frame.hasAttribute('data-sidebar-collapsed')) return
    this.captureSidebarFlip(frame)
  }

  private captureSidebarFlip(source: HTMLElement, event?: Event): void {
    const doc = this.doc, win = doc?.defaultView
    if (!this.sidebarMotionAllowed() || doc === undefined || win == null) { this.cancelSidebarFlip(); return }
    try {
      const conversations = [...doc.querySelectorAll<HTMLElement>('[data-conversation-content][data-content-phase="active"]')]
      if (conversations.length !== 1) { this.cancelSidebarFlip(); return }
      const conversation = conversations[0]!
      let center = conversation
      while (center.parentElement && !center.parentElement.style.gridTemplateColumns) center = center.parentElement
      const frame = center.parentElement
      // AppFrame's direct rightbar column and numeric first track distinguish the native grid.
      if (frame == null || !frame.querySelector(':scope > [data-rightbar-col]') || !/^\d+(?:\.\d+)?px\s/.test(frame.style.gridTemplateColumns)
        || (event ? !frame.contains(source) : frame !== source) || frame.hasAttribute('data-sidebar-drawer') || frame.hasAttribute('data-dragging')
        || !frame.hasAttribute('data-rightbar-collapsed') || frame.hasAttribute('data-rightbar-fullscreen')
        || conversation.closest('[hidden], [inert], [data-global-panel="true"]')
        || conversation.querySelector('[data-conversation-composer-overlay], [data-width-handle][data-dragging]')) {
        this.cancelSidebarFlip(); return
      }
      const flows = [...conversation.querySelectorAll<HTMLElement>('[data-chat-flow]')]
        .filter(node => node.parentElement?.closest('[data-chat-flow]') == null)
      const cards = [...conversation.querySelectorAll<HTMLElement>('[data-composer-seat] [data-composer-card]')]
      if (flows.length !== 1 || cards.length !== 1 || !conversation.getAttribute('data-conversation-session')) {
        this.cancelSidebarFlip(); return
      }
      const nodes = [flows[0]!, cards[0]!]
      const previous = this.sidebarFlip
      const styles = nodes.map(node => win.getComputedStyle(node))
      if (nodes.some((node, i) => typeof node.animate !== 'function'
        || styles[i]!.transform && styles[i]!.transform !== 'none'
        || !previous?.nodes.includes(node) && styles[i]!.translate && !['none', '0px', '0px 0px'].includes(styles[i]!.translate)
        || node.getAnimations?.().some(animation => {
          if (previous?.animations.includes(animation)) return false
          // Toggling the sidebar blurs Lexical. Its native focus ring fades on
          // the same card, without changing the geometry or owning translate.
          const property = (animation as CSSTransition).transitionProperty
          return !/^(?:border-(?:top|right|bottom|left)-color|outline-color|box-shadow|background-color|color)$/.test(property)
        }))) {
        this.cancelSidebarFlip(); return
      }
      // All reads precede cancel/animate writes, including rapid reversal's current visual positions.
      const frameBox = frame.getBoundingClientRect()
      const first = nodes.map(node => node.getBoundingClientRect())
      this.cancelSidebarFlip()
      if (frameBox.width < 1024 || first.some(rect => !Number.isFinite(rect.left) || rect.width < 1 || rect.height < 1)) return
      const active: SidebarFlip = {
        frame, center, conversation, session: conversation.getAttribute('data-conversation-session')!, route: win.location.href,
        targetCollapsed: event ? !frame.hasAttribute('data-sidebar-collapsed') : frame.hasAttribute('data-sidebar-collapsed'), frameBox, nodes, first,
        last: [], offsets: [0, 0], animations: [], started: 0,
        duration: this.config.effectiveMotion === 'subtle' ? 180 : 260, raf: null, deadline: null,
      }
      this.sidebarFlip = active
      active.releasePolicy = observeReducedMotion(doc, win, () => {
        if (!this.sidebarMotionAllowed()) this.cancelSidebarFlip()
      })
      win.addEventListener('resize', this.cancelSidebarFlip)
      win.addEventListener(MOTION_VISIBILITY_EVENT, this.onSidebarVisibility)
      for (const name of ['scroll', 'visibilitychange', 'beforeinput', 'input', 'compositionstart']) {
        doc.addEventListener(name, this.cancelSidebarFlip, true)
      }
      active.deadline = setTimeout(this.cancelSidebarFlip, 650)
      if (!event) {
        // During a native grid transition, layout still exposes the start
        // position. A settled/instant grid yields zero displacement and exits.
        this.playSidebarFlip(active, previous ? undefined : first)
        return
      }
      const afterCommit = () => {
        if (this.sidebarFlip !== active) return
        if (event.defaultPrevented || !this.sidebarContextValid(active)) { this.cancelSidebarFlip(); return }
        this.playSidebarFlip(active)
      }
      // A trusted click can drain microtasks between document capture and
      // React's target handler. In that case read the committed grid at paint.
      void Promise.resolve().then(() => Promise.resolve()).then(() => {
        if (this.sidebarFlip !== active) return
        if (event.eventPhase !== Event.NONE) active.raf = win.requestAnimationFrame(afterCommit)
        else afterCommit()
      })
    } catch { this.cancelSidebarFlip() }
  }

  private sidebarContextValid(active: SidebarFlip): boolean {
    return this.sidebarMotionAllowed() && this.sidebarFlip === active && active.frame.isConnected
      && active.targetCollapsed === active.frame.hasAttribute('data-sidebar-collapsed')
      && active.center.parentElement === active.frame && active.frame.contains(active.conversation)
      && active.conversation.getAttribute('data-conversation-session') === active.session
      && active.conversation.getAttribute('data-content-phase') === 'active'
      && this.doc?.defaultView?.location.href === active.route
      && !active.frame.hasAttribute('data-dragging') && !active.frame.hasAttribute('data-sidebar-drawer')
      && active.frame.hasAttribute('data-rightbar-collapsed') && !active.frame.hasAttribute('data-rightbar-fullscreen')
      && !active.conversation.closest('[hidden], [inert], [data-global-panel="true"]')
      && !active.conversation.querySelector('[data-conversation-composer-overlay], [data-width-handle][data-dragging]')
      && active.nodes.every(node => node.isConnected && active.conversation.contains(node))
  }

  /** Project Last from the native target track; leave its easing, widths and ResizeObservers intact. */
  private playSidebarFlip(active: SidebarFlip, committedRects?: DOMRect[]): void {
    const win = this.doc!.defaultView!
    try {
      const rects = committedRects ?? active.nodes.map(node => node.getBoundingClientRect())
      const frame = active.frame.getBoundingClientRect(), center = active.center.getBoundingClientRect()
      const sidebar = Number.parseFloat(active.frame.style.gridTemplateColumns)
      const dx = (frame.left + sidebar - center.left) / 2
      if (!Number.isFinite(dx) || Math.abs(frame.width - active.frameBox.width) > 0.5
        || frame.width - sidebar < Math.max(...rects.map(rect => rect.width)) + 64
        || rects.some((rect, i) => Math.abs(rect.width - active.first[i]!.width) > 0.5)) {
        this.cancelSidebarFlip(); return
      }
      active.last = rects.map(rect => rect.left + dx)
      if (active.last.every((left, i) => Math.abs(left - active.first[i]!.left) <= 0.5)) { this.cancelSidebarFlip(); return }
      active.started = win.performance.now()
      for (const node of active.nodes) {
        // Paused owned effects provide per-element inverse translation; no inline native style is changed.
        const animation = node.animate([{ translate: '0px 0px' }, { translate: '0px 0px' }], { duration: 1, fill: 'both' })
        active.animations.push(animation)
        void animation.finished?.catch(() => {})
        animation.pause()
        animation.currentTime = 0
        if (typeof (animation.effect as KeyframeEffect | null)?.setKeyframes !== 'function') { this.cancelSidebarFlip(); return }
      }
      this.stepSidebarFlip(active, { rects, frame })
    } catch { this.cancelSidebarFlip() }
  }

  /** Batch native layout reads, then inverse writes. Cancel rather than freezing a changing width. */
  private stepSidebarFlip(active: SidebarFlip, measured?: { rects: DOMRect[]; frame: DOMRect }): void {
    if (this.sidebarFlip !== active) return
    active.raf = null
    if (!this.sidebarContextValid(active)) { this.cancelSidebarFlip(); return }
    try {
      const win = this.doc!.defaultView!
      const rects = measured?.rects ?? active.nodes.map(node => node.getBoundingClientRect())
      const frame = measured?.frame ?? active.frame.getBoundingClientRect()
      if (Math.abs(frame.width - active.frameBox.width) > 0.5 || Math.abs(frame.left - active.frameBox.left) > 0.5
        || rects.some((rect, i) => !Number.isFinite(rect.left) || Math.abs(rect.width - active.first[i]!.width) > 0.5)) {
        this.cancelSidebarFlip(); return
      }
      const progress = Math.min(1, (win.performance.now() - active.started) / active.duration)
      const eased = sidebarFlipEase(progress)
      const offsets = rects.map((rect, i) => {
        const naturalLeft = rect.left - active.offsets[i]!
        const visualLeft = active.first[i]!.left + (active.last[i]! - active.first[i]!.left) * eased
        return visualLeft - naturalLeft
      })
      if (progress === 1 && offsets.every(offset => Math.abs(offset) <= 0.5)) { this.cancelSidebarFlip(); return }
      for (let i = 0; i < active.animations.length; i++) {
        const translate = `${offsets[i]}px 0px`
        ;(active.animations[i]!.effect as KeyframeEffect).setKeyframes([{ translate }, { translate }])
      }
      active.offsets = offsets
      active.raf = win.requestAnimationFrame(() => { this.stepSidebarFlip(active) })
    } catch { this.cancelSidebarFlip() }
  }

  private releaseUpstream(): void {
    this.firstSendPending = false
    this.upstream?.suppressEntryMotion(0)
    this.upstream?.disconnectStreamObserver()
    this.upstream?.cancelDeferredHydration()
    this.upstream?.clearTransientTimers()
    this.upstream = null
    this.doc?.getElementById('ag-prism-overlay-portal')?.remove()
    for (const node of this.doc?.querySelectorAll('[data-ag-cs-conv-seat], [data-ag-cs-vp-wrap]') ?? []) {
      node.removeAttribute('data-ag-cs-conv-seat')
      node.removeAttribute('data-ag-cs-vp-wrap')
    }
  }

  private isUltra(): boolean {
    return this.config.enabled && this.config.effectiveMotion === 'ultra'
  }

  private scheduleTransient(fn: () => void, ms: number): void {
    const timer = setTimeout(() => {
      this.transientTimers.delete(timer)
      /* v8 ignore next -- timer cleared in destroy() */
      if (!this.destroyed) fn()
    }, ms)
    this.transientTimers.add(timer)
  }

  private syncOffscreenObservers(): void {
    /* v8 ignore next -- IO / SSR guard */
    if (!this.observeVisibility || this.doc === undefined) return
    const nodes = new Set(this.doc.querySelectorAll(OFFSCREEN_SEL))
    for (const [target, release] of this.observedTargets) {
      if (nodes.has(target)) continue
      release()
      target.removeAttribute('data-ag-offscreen')
      this.observedTargets.delete(target)
    }
    for (const node of nodes) {
      if (this.observedTargets.has(node)) continue
      this.observedTargets.set(node, this.observeVisibility(node, ({ visible }) => {
        if (visible) node.removeAttribute('data-ag-offscreen')
        else node.setAttribute('data-ag-offscreen', '1')
      }))
    }
  }

  private syncPhaseLiftoff(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    const heroEl = this.doc.querySelector<HTMLElement>('[data-phase="hero"]')
    const activeEl = this.doc.querySelector<HTMLElement>('[data-phase="active"]')
    const currentPhase: 'hero' | 'active' | '' = heroEl !== null ? 'hero' : activeEl !== null ? 'active' : ''

    if (currentPhase === 'hero') {
      const heroComposer = heroEl?.querySelector<HTMLElement>('[data-composer-card]')
        ?? this.doc.querySelector<HTMLElement>('[data-composer-card]')
      if (heroComposer !== null) {
        this.lastHeroRect = heroComposer.getBoundingClientRect()
      }
    }

    if (this.lastPhase === 'hero' && activeEl !== null && heroEl === null && this.isUltra()) {
      this.triggerLiftoff(activeEl)
    }
    this.lastPhase = currentPhase
  }

  private triggerLiftoff(activeContainer: HTMLElement): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    for (const old of this.doc.querySelectorAll('.ag-cs-liftoff-veil')) old.remove()

    const veil = this.doc.createElement('div')
    veil.className = 'ag-cs-liftoff-veil'
    veil.setAttribute('aria-hidden', 'true')
    veil.setAttribute('data-ag-owned', '1')
    const r = this.lastHeroRect
    if (r !== null && r.width > 0) {
      veil.style.setProperty('--ag-lift-x', `${Math.round(r.left + r.width / 2)}px`)
      veil.style.setProperty('--ag-lift-y', `${Math.round(r.top + r.height / 2)}px`)
    } else {
      veil.style.setProperty('--ag-lift-x', '50%')
      veil.style.setProperty('--ag-lift-y', '58%')
    }
    const ring = this.doc.createElement('div')
    ring.className = 'ag-cs-liftoff-ring'
    veil.appendChild(ring)
    this.doc.body.appendChild(veil)
    this.scheduleTransient(() => { veil.remove() }, 540)

    const card = activeContainer.querySelector<HTMLElement>('[data-composer-card]')
      ?? this.doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card !== null) {
      const nr = card.getBoundingClientRect()
      const rawDelta = r !== null && nr.height > 0 ? Math.round(r.top - nr.top) : -160
      const dy = Math.max(-420, Math.min(-24, rawDelta === 0 ? -140 : rawDelta))
      spring(
        card,
        [{ transform: `translateY(${dy}px) scale(0.985)` }, { transform: 'translateY(0) scale(1)' }],
        { durationMs: 480, stiffness: 310, damping: 28, slot: 'liftoff-dock', motionTier: this.config.effectiveMotion },
      )
    }

    const bubble = activeContainer.querySelector<HTMLElement>('[data-user-message]')
      ?? this.doc.querySelector<HTMLElement>('[data-user-message]')
    if (bubble !== null) {
      bubble.setAttribute('data-ag-cs-liftoff-bubble', '1')
      this.scheduleTransient(() => {
        if (bubble.isConnected) bubble.removeAttribute('data-ag-cs-liftoff-bubble')
      }, 500)
    }
  }

  private syncCaustics(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    for (const hdr of this.doc.querySelectorAll<HTMLElement>(CAUSTIC_HEADER_SEL)) {
      if (this.seenHeaders.has(hdr)) continue
      this.seenHeaders.add(hdr)
      if (this.isUltra()) {
        this.applyCaustic(hdr)
      }
    }

    const runningNow = Boolean(
      this.doc.querySelector('[data-state="running"], [data-composer-stop], [data-testid="stop-button"]'),
    )
    const now = Date.now()
    if (runningNow && !this.wasRunning) {
      this.wasRunning = true
      this.runStartAt = now
      this.sendEffectUntil = now + 1200
      this.applySendTransition()
    } else if (!runningNow && this.wasRunning) {
      this.wasRunning = false
      const elapsed = this.runStartAt > 0 ? now - this.runStartAt : 0
      this.runStartAt = 0
      if (elapsed >= CAUSTIC_RUN_MIN_MS && this.isUltra()) {
        const card = this.doc.querySelector<HTMLElement>('[data-composer-card]')
        if (card !== null) this.applyCaustic(card)
      }
    }
  }

  private applyCaustic(el: HTMLElement): void {
    el.setAttribute('data-ag-cs-caustic', '1')
    this.scheduleTransient(() => {
      if (el.isConnected) el.removeAttribute('data-ag-cs-caustic')
    }, 920)
  }

  private syncSentMessages(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    const now = Date.now()
    for (const message of this.doc.querySelectorAll<HTMLElement>('[data-user-message]')) {
      if (this.seenUserMessages.has(message)) continue
      this.seenUserMessages.add(message)
      if (now <= this.sendEffectUntil) this.applySendEffect(message)
    }
  }

  private applySendTransition(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    const card = this.doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card !== null) this.applySendEffect(card)
    const messages = this.doc.querySelectorAll<HTMLElement>('[data-user-message]')
    const message = messages[messages.length - 1]
    if (message !== undefined) {
      this.seenUserMessages.add(message)
      this.applySendEffect(message)
    }
  }

  private applySendEffect(el: HTMLElement): void {
    el.setAttribute('data-ag-cs-sent', '1')
    this.scheduleTransient(() => {
      if (el.isConnected) el.removeAttribute('data-ag-cs-sent')
    }, 820)
  }

  private syncRowStagger(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    const rows = this.doc.querySelectorAll<HTMLElement>(STAGGER_ROW_SEL)
    let idx = 0
    for (const row of rows) {
      if (this.seenStaggerRows.has(row)) continue
      this.seenStaggerRows.add(row)
      if (idx < 12) {
        row.style.setProperty('--ag-row-i', String(idx))
        row.setAttribute('data-ag-row-stagger', '1')
      }
      idx += 1
    }
  }

  private cancelScheduledPass(): void {
    if (this.passFrame !== null) {
      this.doc?.defaultView?.cancelAnimationFrame(this.passFrame)
      this.passFrame = null
    }
    this.passScheduled = false
    this.pendingPassRoots = new Set()
  }

  private cancelDeferredHostIcons(): void {
    if (this.deferredHostIconsFrame !== null) {
      this.doc?.defaultView?.cancelAnimationFrame(this.deferredHostIconsFrame)
      this.deferredHostIconsFrame = null
    }
    this.deferredHostIcons.clear()
    this.pendingHostIconSnapshots = new WeakMap()
  }

  private invalidateHostIconState(): void {
    this.hostIconStamps = new WeakMap()
  }

  private readHostIconViewportKey(): string {
    const win = this.doc?.defaultView
    if (win == null) return ''
    const width = Number.isFinite(win.innerWidth) ? win.innerWidth : 0
    const height = Number.isFinite(win.innerHeight) ? win.innerHeight : 0
    const dpr = Number.isFinite(win.devicePixelRatio) && win.devicePixelRatio > 0 ? win.devicePixelRatio : 1
    return `${width}x${height}@${dpr}`
  }

  private isHostIconMotionPausedNow(): boolean {
    const doc = this.doc
    if (doc === undefined) return false
    if (isPrismMotionSuspended(doc)) return true
    const win = doc.defaultView
    return win !== null && isReducedMotion(doc, win)
  }

  private refreshHostIconPolicy(): void {
    if (this.destroyed) return
    const paused = this.isHostIconMotionPausedNow()
    const wasPaused = this.hostIconMotionPaused
    this.hostIconMotionPaused = paused
    if (paused) {
      this.cancelDeferredHostIcons()
      this.restoreHostIcons()
      this.hostIconStamps = new WeakMap()
      return
    }
    if (wasPaused && this.attached && this.isStdOrUltra()) {
      this.invalidateHostIconState()
      this.schedulePass()
    }
  }

  private mutationAffectsHostIcons(record: MutationRecord): boolean {
    if (record.type === 'attributes') {
      return record.attributeName !== null && HOST_ICON_RELEVANT_ATTRIBUTES.has(record.attributeName)
    }
    const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
    if (target !== null) {
      if (target.closest(HOST_ICON_CANDIDATE_SEL) !== null || target.closest('[data-ag-cs-icon-injected]') !== null) return true
      for (const host of this.hostIcons.keys()) {
        if (host === target || host.contains(target)) return true
      }
    }
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (node.nodeType !== 1) continue
      const element = node as Element
      if (element.matches(HOST_ICON_CANDIDATE_SEL) || element.querySelector(HOST_ICON_CANDIDATE_SEL) !== null) return true
      for (const host of this.hostIcons.keys()) {
        if (element === host || element.contains(host)) return true
      }
    }
    return false
  }

  private hostIconMutationRoot(target: Element): Element {
    const candidate = target.closest<HTMLElement>(HOST_ICON_CANDIDATE_SEL)
    if (candidate !== null) return candidate
    for (const host of this.hostIcons.keys()) {
      if (host === target || host.contains(target)) return host
    }
    return target.closest<HTMLElement>('button, [role="button"], a[data-testid="new-conversation-button"]') ?? target
  }

  private collectIncrementalRoots(mutations: readonly MutationRecord[]): Element[] | null {
    const doc = this.doc
    const roots = new Set<Element>()
    for (const record of mutations) {
      if (record.target === doc || record.target === doc?.documentElement) return null
      const target = record.target.nodeType === 1 ? record.target as Element : record.target.parentElement
      if (target !== null) {
        roots.add(this.hostIconMutationRoot(target))
      } else {
        for (const node of [...record.addedNodes, ...record.removedNodes]) {
          if (node.nodeType !== 1 || !(node as Element).isConnected) continue
          roots.add(this.hostIconMutationRoot(node as Element))
        }
      }
      if (roots.size > HOST_ICON_MAX_SCAN_ROOTS) return null
    }
    return roots.size === 0 ? null : [...roots]
  }

  private normalizeHostIconRoots(roots: Iterable<Element>): Element[] | null {
    const kept: Element[] = []
    for (const root of roots) {
      if (!root.isConnected || root.nodeType !== 1) continue
      if (kept.some(parent => parent === root || parent.contains(root))) continue
      for (let index = kept.length - 1; index >= 0; index -= 1) {
        if (root.contains(kept[index]!)) kept.splice(index, 1)
      }
      kept.push(root)
      if (kept.length > HOST_ICON_MAX_SCAN_ROOTS) return null
    }
    return kept
  }

  private collectHostIconCandidates(scanRoots: readonly Element[] | null): Set<HTMLElement> {
    const candidates = new Set<HTMLElement>()
    if (this.doc === undefined) return candidates
    if (scanRoots === null) {
      for (const button of this.doc.querySelectorAll<HTMLElement>(HOST_ICON_CANDIDATE_SEL)) candidates.add(button)
      return candidates
    }
    for (const root of scanRoots) {
      if (root.matches(HOST_ICON_CANDIDATE_SEL)) candidates.add(root as HTMLElement)
      for (const button of root.querySelectorAll<HTMLElement>(HOST_ICON_CANDIDATE_SEL)) candidates.add(button)
    }
    return candidates
  }

  private isHostIconSuppressed(host: HTMLElement): boolean {
    if (!host.isConnected) return true
    if (host.hasAttribute('disabled') || host.getAttribute('aria-disabled') === 'true') return true
    if ('disabled' in host && (host as HTMLButtonElement).disabled === true) return true
    if (host.closest(HOST_ICON_SUPPRESSED_SEL) !== null) return true
    return host.closest('fieldset[disabled]') !== null
  }

  private resolveHostIconRule(host: HTMLElement): HostIconRule | null {
    if (this.isHostIconSuppressed(host)) return null
    if (host.closest(HOST_ICON_EXCLUDED_SEL) !== null) return null
    if (host.querySelector('.ag-spark-orbit-svg, .ag-cs-thinking-spark') !== null) return null
    for (const rule of HOST_ICON_RULES) {
      if (!host.matches(rule.selector)) continue
      if (rule.excludeSelector !== undefined && host.matches(rule.excludeSelector)) continue
      return rule
    }
    return null
  }

  private findHostOriginalSvg(host: HTMLElement): SVGElement | null {
    const originals = host.querySelectorAll<SVGElement>(
      'svg:not(.ag-anim-icon):not([data-ag-prism-whale-emblem]):not([data-ag-cs-injected-icon])',
    )
    for (const svg of originals) {
      if (svg.closest('[data-slot="sidebar.brand.mark"]') === null) return svg
    }
    return null
  }

  private createHostIconSnapshot(host: HTMLElement, rule: HostIconRule, original: SVGElement | null): HostIconSnapshot {
    const key = [
      rule.icon,
      host.getAttribute('data-testid') ?? '',
      host.getAttribute('aria-label') ?? '',
      host.getAttribute('title') ?? '',
      host.getAttribute('data-tooltip-id') ?? '',
      host.getAttribute('role') ?? '',
      host.hasAttribute('data-ag-cs-filter-btn') ? '1' : '0',
      host.hasAttribute('data-composer-stop') ? 'stop' : 'send',
      host.hasAttribute('data-composer-submit') ? 'submit' : '',
      original?.getAttribute('class') ?? '',
      original?.getAttribute('width') ?? '',
    ].join('|')
    return {
      key,
      parent: host.parentElement,
      original,
      originalMarker: original?.getAttribute('data-ag-cs-orig-svg') ?? null,
    }
  }

  private sameHostIconSnapshot(left: HostIconSnapshot, right: HostIconSnapshot): boolean {
    return left.key === right.key
      && left.parent === right.parent
      && left.original === right.original
      && left.originalMarker === right.originalMarker
  }

  private hostIconOwnershipHealthy(
    host: HTMLElement,
    owned: { name: AnimatedIconName; icon: SVGSVGElement; original: SVGElement | null; originalMarker: string | null },
    rule: HostIconRule,
    original: SVGElement | null,
    snapshot: HostIconSnapshot,
  ): boolean {
    if (owned.name !== rule.icon || owned.original !== original) return false
    if (!owned.icon.isConnected || !host.contains(owned.icon)) return false
    if (host.getAttribute('data-ag-cs-icon-injected') !== rule.icon) return false
    if (original !== null && original.getAttribute('data-ag-cs-orig-svg') !== '1') return false
    const stamp = this.hostIconStamps.get(host)
    return stamp !== undefined && this.sameHostIconSnapshot(stamp, snapshot)
  }

  private hasForeignHostIcon(host: HTMLElement): boolean {
    return host.hasAttribute('data-ag-cs-icon-injected')
      || host.querySelector('[data-ag-cs-injected-icon="1"]') !== null
      || host.querySelector('.ag-anim-icon') !== null
  }

  private discardPendingHostIcon(host: HTMLElement): void {
    this.pendingHostIconSnapshots.delete(host)
    this.deferredHostIcons.delete(host)
  }

  private applyHostIconItem(item: PendingHostIcon): void {
    const doc = this.doc
    if (doc === undefined || this.destroyed || !this.isStdOrUltra() || this.isHostIconMotionPausedNow()) return
    const { host, rule, snapshot } = item
    if (!host.isConnected) return
    const currentRule = this.resolveHostIconRule(host)
    if (currentRule === null || currentRule.icon !== rule.icon) return
    const currentOriginal = this.findHostOriginalSvg(host)
    const currentSnapshot = this.createHostIconSnapshot(host, currentRule, currentOriginal)
    if (!this.sameHostIconSnapshot(currentSnapshot, snapshot)) {
      if (this.isStdOrUltra()) this.schedulePass([host])
      return
    }
    const existing = this.hostIcons.get(host)
    if (existing !== undefined) {
      if (this.hostIconOwnershipHealthy(host, existing, currentRule, currentOriginal, currentSnapshot)) return
      this.restoreHostIcon(host)
    }
    if (this.hasForeignHostIcon(host)) return
    const iconSvg = createAnimatedIconSvg(doc, currentRule.icon, {
      size: currentRule.size,
      attrs: { 'data-ag-cs-injected-icon': '1' },
    })
    /* v8 ignore next -- createAnimatedIconSvg only returns null for unknown names */
    if (iconSvg === null) return
    const originalMarker = currentOriginal?.getAttribute('data-ag-cs-orig-svg') ?? null
    this.hostIcons.set(host, { name: currentRule.icon, icon: iconSvg, original: currentOriginal, originalMarker })
    currentOriginal?.setAttribute('data-ag-cs-orig-svg', '1')
    host.setAttribute('data-ag-cs-icon-injected', currentRule.icon)
    if (currentOriginal !== null && host.contains(currentOriginal) && currentOriginal.parentElement !== null) {
      currentOriginal.insertAdjacentElement('afterend', iconSvg)
    } else {
      host.prepend(iconSvg)
    }
    this.hostIconStamps.set(host, {
      ...currentSnapshot,
      original: currentOriginal,
      originalMarker: currentOriginal === null ? null : '1',
    })
    this.pendingHostIconSnapshots.delete(host)
    this.deferredHostIcons.delete(host)
  }

  private enqueueOrApplyHostIcons(items: readonly PendingHostIcon[]): void {
    if (items.length === 0) return
    const view = this.doc?.defaultView ?? null
    const canDefer = items.length > HOST_ICON_BATCH_LIMIT && view !== null && typeof view.requestAnimationFrame === 'function'
    if (!canDefer) {
      for (const item of items) {
        this.pendingHostIconSnapshots.delete(item.host)
        this.deferredHostIcons.delete(item.host)
        this.applyHostIconItem(item)
      }
      return
    }
    const immediateStart = items.length - HOST_ICON_BATCH_SIZE
    for (let index = immediateStart; index < items.length; index += 1) {
      const item = items[index]!
      this.pendingHostIconSnapshots.delete(item.host)
      this.deferredHostIcons.delete(item.host)
      this.applyHostIconItem(item)
    }
    for (let index = 0; index < immediateStart; index += 1) {
      const item = items[index]!
      this.pendingHostIconSnapshots.set(item.host, item.snapshot)
      this.deferredHostIcons.delete(item.host)
      this.deferredHostIcons.set(item.host, item)
    }
    this.scheduleDeferredHostIcons()
  }

  private scheduleDeferredHostIcons(): void {
    if (this.destroyed || this.deferredHostIconsFrame !== null || this.deferredHostIcons.size === 0) return
    const view = this.doc?.defaultView ?? null
    if (view === null || typeof view.requestAnimationFrame !== 'function') {
      this.flushDeferredHostIcons()
      return
    }
    this.deferredHostIconsFrame = view.requestAnimationFrame(() => { this.flushDeferredHostIcons() })
  }

  private flushDeferredHostIcons(): void {
    this.deferredHostIconsFrame = null
    if (this.destroyed || !this.isStdOrUltra() || this.isHostIconMotionPausedNow()) {
      this.cancelDeferredHostIcons()
      return
    }
    let budget = HOST_ICON_BATCH_SIZE
    while (budget > 0 && this.deferredHostIcons.size > 0) {
      budget -= 1
      const next = this.deferredHostIcons.entries().next()
      if (next.done) break
      const [host, item] = next.value
      this.deferredHostIcons.delete(host)
      if (this.pendingHostIconSnapshots.get(host) !== item.snapshot) continue
      this.pendingHostIconSnapshots.delete(host)
      this.applyHostIconItem(item)
    }
    if (this.deferredHostIcons.size > 0) this.scheduleDeferredHostIcons()
  }

  private syncHostAnimatedIcons(roots?: readonly Element[] | null): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    if (!this.isStdOrUltra()) {
      this.cancelDeferredHostIcons()
      this.restoreHostIcons()
      return
    }
    const viewportKey = this.readHostIconViewportKey()
    if (viewportKey !== this.hostIconViewportKey) {
      this.hostIconViewportKey = viewportKey
      this.invalidateHostIconState()
    }
    if (this.isHostIconMotionPausedNow()) {
      this.hostIconMotionPaused = true
      this.cancelDeferredHostIcons()
      this.restoreHostIcons()
      this.hostIconStamps = new WeakMap()
      return
    }
    this.hostIconMotionPaused = false

    let scanRoots = roots === undefined || roots === null ? null : this.normalizeHostIconRoots(roots)
    const submitAnchor = this.submitAnchor
    if (scanRoots !== null && submitAnchor !== null && submitAnchor.isConnected
      && !scanRoots.some(root => root === submitAnchor || root.contains(submitAnchor))) {
      scanRoots.push(submitAnchor)
      if (scanRoots.length > HOST_ICON_MAX_SCAN_ROOTS) scanRoots = null
    }

    const candidates = this.collectHostIconCandidates(scanRoots)
    const eligible = new Set<HTMLElement>()
    const pending: PendingHostIcon[] = []
    for (const button of candidates) {
      const rule = this.resolveHostIconRule(button)
      if (rule === null) {
        this.restoreHostIcon(button)
        continue
      }
      eligible.add(button)
      let original = this.findHostOriginalSvg(button)
      let snapshot = this.createHostIconSnapshot(button, rule, original)
      const owned = this.hostIcons.get(button)
      if (owned !== undefined && this.hostIconOwnershipHealthy(button, owned, rule, original, snapshot)) continue
      if (owned !== undefined) {
        this.restoreHostIcon(button)
        original = this.findHostOriginalSvg(button)
        snapshot = this.createHostIconSnapshot(button, rule, original)
      }
      if (this.hasForeignHostIcon(button)) {
        this.discardPendingHostIcon(button)
        continue
      }
      const queued = this.pendingHostIconSnapshots.get(button)
      if (queued !== undefined && this.deferredHostIcons.has(button)
        && this.sameHostIconSnapshot(queued, snapshot)) continue
      pending.push({ host: button, rule, original, snapshot })
    }

    for (const host of [...this.hostIcons.keys()]) {
      if (!host.isConnected) {
        this.restoreHostIcon(host)
        continue
      }
      if (scanRoots !== null && !scanRoots.some(root => root === host || root.contains(host))) continue
      if (!eligible.has(host)) this.restoreHostIcon(host)
    }
    for (const host of [...this.deferredHostIcons.keys()]) {
      if (host.isConnected && scanRoots !== null && !scanRoots.some(root => root === host || root.contains(host))) continue
      if (!host.isConnected || this.resolveHostIconRule(host) === null) this.discardPendingHostIcon(host)
    }
    this.enqueueOrApplyHostIcons(pending)
  }

  private restoreHostIcon(host: HTMLElement): void {
    this.hostIconStamps.delete(host)
    this.discardPendingHostIcon(host)
    const owned = this.hostIcons.get(host)
    if (owned === undefined) return
    this.hostIcons.delete(host)
    owned.icon.remove()
    if (owned.original?.getAttribute('data-ag-cs-orig-svg') === '1') {
      if (owned.originalMarker === null) owned.original.removeAttribute('data-ag-cs-orig-svg')
      else owned.original.setAttribute('data-ag-cs-orig-svg', owned.originalMarker)
    }
    if (host.getAttribute('data-ag-cs-icon-injected') === owned.name) host.removeAttribute('data-ag-cs-icon-injected')
  }

  private restoreHostIcons(): void {
    for (const host of this.hostIcons.keys()) this.restoreHostIcon(host)
  }

  private restoreSubmitAnchor(): void {
    const submit = this.submitAnchor
    if (submit === null) return
    submit.removeEventListener('click', this.onComposerSubmitClick, true)
    submit.removeAttribute('data-composer-submit')
    submit.removeAttribute('data-composer-stop')
    submit.removeAttribute('data-ag-cs-own-submit')
    this.submitAnchor = null
  }

  private clearTransientEffects(): void {
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    for (const v of this.doc.querySelectorAll('.ag-cs-liftoff-veil')) v.remove()
    for (const b of this.doc.querySelectorAll('[data-ag-cs-liftoff-bubble]')) b.removeAttribute('data-ag-cs-liftoff-bubble')
    for (const c of this.doc.querySelectorAll('[data-ag-cs-caustic]')) c.removeAttribute('data-ag-cs-caustic')
    for (const f of this.doc.querySelectorAll('[data-ag-cs-fiber-camp]')) f.removeAttribute('data-ag-cs-fiber-camp')
    for (const m of this.doc.querySelectorAll('[data-ag-cs-sent]')) m.removeAttribute('data-ag-cs-sent')
    for (const s of this.doc.querySelectorAll('[data-ag-row-stagger]')) s.removeAttribute('data-ag-row-stagger')
  }

  private releaseOffscreenObservers(): void {
    for (const [target, release] of this.observedTargets) {
      release()
      target.removeAttribute('data-ag-offscreen')
    }
    this.observedTargets.clear()
    // Reclaim any marker still connected from the previous choreography run.
    for (const target of this.doc?.querySelectorAll('[data-ag-offscreen]') ?? []) {
      target.removeAttribute('data-ag-offscreen')
    }
  }
}
