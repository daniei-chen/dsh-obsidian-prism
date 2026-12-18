// SPDX-License-Identifier: GPL-3.0-only
/**
 * Native adaptation of RMvdesi's Obsidian Prism beta.10 workbench behavior.
 * Code-fold ranges reviewed at 6a8919dd41ee5db907692d79cbf7094f18787456;
 * native code nodes, input and scrollports remain Harness-owned.
 * Workbench Enhancer for `@deepseek-ai/dsh-client-ui-prism`:
 * - Optional Studio placeholder with native composer sizing and responsive behavior
 * - Sidebar nav fold (`More (N)` / `Less`) & active session glide pill
 * - Sticky code headers + manual Fold/Expand button on blocks >= 48 lines (never auto-truncates)
 * - Right-rail conversation Outline popover + search + frame-batched Fold Steps + `Alt+ArrowUp/Down` + 720ms sonar
 * - Inertial smooth Scroll-to-Bottom with immediate wheel/pointer/touch/key interrupt
 * - Middle-button hold-drag / click-cruise within live native message scrollports
 * - 1200ms window-blur debounce (`data-ag-cs-win-blur="1"`)
 */

import { translatePrism, type PrismLocaleCode } from '../../shared/i18n.ts'
import type { PrismSettings } from '../../shared/schema.ts'
import { createAnimatedIconSvg } from './animated-icons.ts'
import { glideIndicator } from './motion-engine.ts'
import { createPrismDomObserver, type PrismDomInterest, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptTextChurn, isEditorTextChurn, mutationElement } from './mutation-scope.ts'
import { MiddleAutoscrollController } from './middle-autoscroll.ts'
import {
  countCodeLines as countCodeTextLines,
  countNativeCodeLines,
  isRichCodePre,
  resolveNativeCodeBlockParts,
} from './workbench-code-fold.ts'

/** Minimum number of lines in a code block before showing the manual Fold button. */
export const MIN_CODE_FOLD_LINES = 48
/** Debounce delay in ms after window blur before setting `data-ag-cs-win-blur="1"`. */
export const WIN_BLUR_DEBOUNCE_MS = 1200
/** Maximum number of visible sidebar workspace/session rows before folding under `sidebarNavFold`. */
export const SIDEBAR_FOLD_LIMIT = 8

const READING_NATIVE_TARGET = 'input,textarea,select,option,button,a[href],area[href],label,summary,dialog,'
  + '[role="dialog"],[role="alertdialog"],[role="menu"],[role="menubar"],[role="toolbar"],'
  + '[role="textbox"],[role="slider"],[role="spinbutton"],[role="combobox"],[role="listbox"],[role="tree"],'
  + '[role="button"],[role="link"],[role="tab"],[role="tablist"],[role="checkbox"],[role="radio"],[role="radiogroup"],'
  + '[role="switch"],[role="option"],[role="menuitem"],[role="menuitemcheckbox"],[role="menuitemradio"],'
  + '[contenteditable]:not([contenteditable="false"]),[data-composer-card],[data-composer-input],'
  + '.monaco-editor,.cm-editor,.ace_editor,.xterm,iframe,object,embed,audio,video'

/* v8 ignore next -- SSR default document guard */
const getDefaultDoc = (): Document | undefined => (typeof document === 'undefined' ? undefined : document)
/* v8 ignore next -- SSR default window guard */
const getDefaultWin = (): Window | undefined => (typeof window === 'undefined' ? undefined : window)

const HISTORICAL_STEP_SELECTOR = '[data-variant="think"] [data-disclosure-row], button[data-turn-process]'
const HISTORICAL_STEP_EXCLUSION = '[hidden],[inert],[aria-hidden="true"],'
  + '[data-turn-process-hidden="true"],[contenteditable]:not([contenteditable="false"]),[data-composer-card],'
  + '[data-content-phase]:not([data-content-phase="active"]),[data-phase]:not([data-phase="active"]),'
  + '.monaco-editor,.cm-editor,.ace_editor,.xterm'
const FOLD_BATCH_SIZE = 2
const FOLD_SYNC_LIMIT = 4
const SONAR_DURATION_MS = 720
const OUTLINE_ITEM_SELECTOR = 'button.ag-cs-nav-outline-item'
const WORKBENCH_OWNED_ATTRIBUTE = 'data-ag-prism-workbench-owned'
const WORKBENCH_OWNED_SELECTOR = `[${WORKBENCH_OWNED_ATTRIBUTE}]`

interface OutlineTarget {
  turn: HTMLElement
  index: number
  turnNumber: number
  key: string
  button: HTMLButtonElement
}

interface CodeEnhancement {
  pre: HTMLPreElement
  button: HTMLButtonElement
  actionHost: Element
  header: HTMLElement | null
}

interface ReadingOrigin {
  flow: HTMLElement
  content: Element | null
  port: HTMLElement | null
  sessionId: string | null
  href: string | undefined
}

interface FoldFrameHost {
  request: (callback: FrameRequestCallback) => number
  cancel: (id: number) => void
}

interface ActiveHistoricalFold {
  scope: Document | HTMLElement
  doc: Document
  boundaries: Array<{ element: HTMLElement; sessionId: string | null }>
  boundaryByTarget: Map<HTMLElement, HTMLElement | null>
  targets: HTMLElement[]
  cursor: number
  frames: FoldFrameHost
  token: number
}

interface NativeFoldState {
  originalHidden: boolean
  originalInert: boolean
  appliedHidden: boolean
  appliedInert: boolean
}

function historicalFoldFrameHost(win: Window | undefined): FoldFrameHost | null {
  const winRequest = win?.requestAnimationFrame
  const winCancel = win?.cancelAnimationFrame
  const request = typeof winRequest === 'function'
    ? (callback: FrameRequestCallback): number => winRequest.call(win, callback)
    : typeof requestAnimationFrame === 'function'
      ? (callback: FrameRequestCallback): number => requestAnimationFrame(callback)
      : null
  if (request === null) return null
  const cancel = typeof winCancel === 'function'
    ? (id: number): void => { winCancel.call(win, id) }
    : typeof cancelAnimationFrame === 'function'
      ? (id: number): void => { cancelAnimationFrame(id) }
      : (): void => {}
  return { request, cancel }
}

function isHistoricalFoldOpen(trigger: HTMLElement, row: HTMLElement): boolean {
  const triggerExpanded = trigger.getAttribute('aria-expanded')
  if (triggerExpanded !== null) return triggerExpanded === 'true'
  const rowExpanded = row === trigger ? null : row.getAttribute('aria-expanded')
  if (rowExpanded !== null) return rowExpanded === 'true'
  const ownOpen = trigger === row
    ? row.getAttribute('data-open')
    : trigger.getAttribute('data-open') ?? row.getAttribute('data-open')
  if (ownOpen !== null) return ownOpen === 'true'
  const openOwner = row.closest('[data-open="true"]')
  if (openOwner === null) return false
  const thinkRoot = row.closest('[data-variant="think"]')
  return thinkRoot === null || thinkRoot.contains(openOwner)
}

function historicalFoldClickable(row: HTMLElement): HTMLElement {
  if (row.matches('button') || row.getAttribute('data-expandable') === 'true'
    || row.getAttribute('role') === 'button') return row
  return row.querySelector<HTMLElement>('button') ?? row
}

function historicalStepBoundary(target: HTMLElement, scope: Document | HTMLElement): HTMLElement | null {
  return target.closest<HTMLElement>('[data-conversation-content]')
    ?? target.closest<HTMLElement>('[data-chat-flow]')
    ?? (scope.nodeType === 1 ? scope as HTMLElement : null)
}

function collectHistoricalStepTargets(scope: Document | HTMLElement): HTMLElement[] {
  const groups = new Map<HTMLElement | null, HTMLElement[]>()
  const seen = new Set<HTMLElement>()
  for (const row of scope.querySelectorAll<HTMLElement>(HISTORICAL_STEP_SELECTOR)) {
    if (row.closest(HISTORICAL_STEP_EXCLUSION) !== null) continue
    const clickable = historicalFoldClickable(row)
    if (clickable.closest(HISTORICAL_STEP_EXCLUSION) !== null) continue
    if (!isHistoricalFoldOpen(clickable, row) || seen.has(clickable)) continue
    seen.add(clickable)
    const boundary = historicalStepBoundary(clickable, scope)
    const group = groups.get(boundary)
    if (group === undefined) groups.set(boundary, [clickable])
    else group.push(clickable)
  }
  const targets: HTMLElement[] = []
  for (const [expectedBoundary, group] of groups) {
    const root = expectedBoundary ?? scope
    const latestUser = [...root.querySelectorAll<HTMLElement>('[data-user-message]')]
      .filter(user => historicalStepBoundary(user, scope) === expectedBoundary)
      .at(-1)
    // Keep every disclosure in the latest reply of this conversation, rather
    // than only its final trigger or a document-wide latest user turn.
    targets.push(...(latestUser
      ? group.filter(target => (latestUser.compareDocumentPosition(target) & 4) === 0)
      : group.slice(0, -1)))
  }
  return targets
}

function isHistoricalTargetFoldable(target: HTMLElement, scope: Document | HTMLElement): boolean {
  const doc = scope.nodeType === 9 ? scope as Document : scope.ownerDocument
  if (!target.isConnected || target.ownerDocument !== doc || target.closest(HISTORICAL_STEP_EXCLUSION) !== null) {
    return false
  }
  if (scope.nodeType === 1 && !(scope as HTMLElement).contains(target)) return false
  if (target.matches('button[data-turn-process]')) return isHistoricalFoldOpen(target, target)
  const row = target.matches('[data-disclosure-row]')
    ? target
    : target.closest<HTMLElement>('[data-disclosure-row]')
  return row !== null && row.closest('[data-variant="think"]') !== null && isHistoricalFoldOpen(target, row)
}

class HistoricalStepFolder {
  private rafId: number | null = null
  private active: ActiveHistoricalFold | null = null
  private disposed = false
  private generation = 0

  constructor(
    private readonly win?: Window,
    private readonly isActive: () => boolean = () => true,
  ) {}

  fold(scope: Document | HTMLElement): number {
    this.cancel()
    if (this.disposed || !this.isActive()) return 0
    const targets = collectHistoricalStepTargets(scope)
    const total = targets.length
    if (total === 0) return 0
    const doc = scope.nodeType === 9 ? scope as Document : scope.ownerDocument
    if (doc === null) return 0
    const boundaryByTarget = new Map<HTMLElement, HTMLElement | null>()
    for (const target of targets) boundaryByTarget.set(target, historicalStepBoundary(target, scope))
    const frames = historicalFoldFrameHost(this.win ?? doc.defaultView ?? getDefaultWin())
    if (total <= FOLD_SYNC_LIMIT || frames === null) {
      for (let start = 0; start < total; start += FOLD_BATCH_SIZE) {
        this.clickPair(targets, start, scope, boundaryByTarget)
      }
      return total
    }
    const boundaries = [...new Set(boundaryByTarget.values())]
      .filter((boundary): boundary is HTMLElement => boundary !== null)
      .map(element => ({
        element,
        sessionId: element.closest<HTMLElement>('[data-conversation-content]')
          ?.getAttribute('data-conversation-session') ?? null,
      }))
    const run: ActiveHistoricalFold = {
      scope,
      doc,
      boundaries,
      boundaryByTarget,
      targets,
      cursor: FOLD_BATCH_SIZE,
      frames,
      token: this.generation,
    }
    this.active = run
    this.clickPair(targets, 0, scope, boundaryByTarget)
    if (!this.isRunCurrent(run)) {
      this.cancel()
      return total
    }
    this.rafId = frames.request(() => this.step(run.token))
    return total
  }

  cancel(): void {
    this.generation += 1
    if (this.rafId !== null) {
      this.active?.frames.cancel(this.rafId)
      this.rafId = null
    }
    this.active = null
  }

  dispose(): void {
    this.disposed = true
    this.cancel()
  }

  private step(token: number): void {
    this.rafId = null
    const run = this.active
    if (run === null || run.token !== token) return
    if (this.disposed || !this.isActive() || !this.isRunCurrent(run)) {
      this.active = null
      return
    }
    this.clickPair(run.targets, run.cursor, run.scope, run.boundaryByTarget)
    run.cursor += FOLD_BATCH_SIZE
    if (!this.isRunCurrent(run)) {
      this.active = null
      return
    }
    if (run.cursor < run.targets.length) {
      this.rafId = run.frames.request(() => this.step(token))
    } else {
      this.active = null
    }
  }

  private clickPair(
    targets: HTMLElement[],
    start: number,
    scope: Document | HTMLElement,
    boundaryByTarget: Map<HTMLElement, HTMLElement | null>,
  ): void {
    const end = Math.min(targets.length, start + FOLD_BATCH_SIZE)
    for (let index = start; index < end; index += 1) {
      const target = targets[index]
      if (this.disposed || !this.isActive()) return
      if (target === undefined || !isHistoricalTargetFoldable(target, scope)
        || historicalStepBoundary(target, scope) !== boundaryByTarget.get(target)) continue
      try {
        target.click()
      } catch {
        // Native controls own activation; a failing row must not block later historical rows.
      }
    }
  }

  private isRunCurrent(run: ActiveHistoricalFold): boolean {
    if (this.disposed || !this.isActive() || this.active !== run || run.token !== this.generation) return false
    if (run.scope.nodeType === 1 && !(run.scope as HTMLElement).isConnected) return false
    for (const boundary of run.boundaries) {
      if (!boundary.element.isConnected) return false
      const content = boundary.element.matches('[data-conversation-content]')
        ? boundary.element
        : boundary.element.closest<HTMLElement>('[data-conversation-content]')
      if (content !== null
        && (content.getAttribute('data-conversation-session') ?? null) !== boundary.sessionId) return false
    }
    return true
  }
}

const standaloneHistoricalFolders = new WeakMap<Document, HistoricalStepFolder>()

/**
 * Count display lines in a `<pre>` code block element.
 * @param text - Code text content.
 * @returns Number of lines (>= 0).
 */
export function countCodeLines(text: string): number {
  return countCodeTextLines(text)
}

/**
 * Compute smooth scroll-to-bottom animation duration in milliseconds.
 * @param distancePx - Remaining scroll distance in pixels.
 * @returns Clamped duration in `[340, 540]` ms.
 */
export function computeScrollGlideDuration(distancePx: number): number {
  /* v8 ignore next -- defensive guard for non-finite inputs */
  const safeDist = Math.max(0, Number.isFinite(distancePx) ? distancePx : 0)
  return Math.max(340, Math.min(540, Math.round(250 + Math.sqrt(safeDist) * 6.5)))
}

/**
 * Collapse expanded historical Harness reasoning and turn-process disclosures except the latest turn.
 * More than four targets are clicked in pairs across animation frames, matching beta.10.
 * @param doc - Document instance.
 * @returns Number of disclosure rows collapsed.
 */
export function foldHistoricalSteps(scope: Document | HTMLElement): number {
  const doc = scope.nodeType === 9 ? scope as Document : scope.ownerDocument
  if (doc === null) return 0
  let folder = standaloneHistoricalFolders.get(doc)
  if (folder === undefined) {
    folder = new HistoricalStepFolder()
    standaloneHistoricalFolders.set(doc, folder)
  }
  return folder.fold(scope)
}

/** Controller managing Prism workbench DOM enhancements with clean teardown. */
export class WorkbenchEnhancer {
  private settings: PrismSettings
  private localeCode: PrismLocaleCode
  private domSubscription: PrismDomSubscription | null = null
  private localObservation: ReturnType<typeof createPrismDomObserver> | undefined
  private observedSidebarRoot: HTMLElement | null = null
  private originalPlaceholders = new WeakMap<HTMLTextAreaElement, string>()
  private stampedPlaceholders = new WeakMap<HTMLTextAreaElement, string>()
  private nativePlaceholders = new Map<HTMLElement, { original: string; stamped: string }>()
  private nativePlaceholderAttributes = new Map<HTMLElement, Map<string, { original: string | null; stamped: string }>>()
  private navExpanded = false
  private nativeFolded = new Map<HTMLElement, NativeFoldState>()
  private readonly sidebarFoldButtons = new Set<HTMLButtonElement>()
  private lastSelectedSessionKey = ''
  private lastSelectedSessionRect: DOMRect | null = null
  private readonly sidebarAnchors = new Map<'root' | 'workspaces', {
    element: HTMLElement
    attributes: Map<string, string | null>
  }>()
  private sidebarGlide: {
    element: HTMLElement
    animation: ReturnType<typeof glideIndicator>
    timer: ReturnType<typeof setTimeout>
  } | null = null
  private outlineOpen = false
  private outlineQuery = ''
  private outlineTrigger: HTMLButtonElement | null = null
  private outlinePopover: HTMLElement | null = null
  private readonly outlineTargets = new WeakMap<Element, OutlineTarget>()
  private blurTimer: ReturnType<typeof setTimeout> | null = null
  private scanTimer: ReturnType<typeof setTimeout> | null = null
  private fullScanPending = false
  private outlineDirty = false
  private readonly dirtyCode = new Set<HTMLElement>()
  private readonly codeEnhancements = new Map<HTMLElement, CodeEnhancement>()
  private readonly codeAttributes = new Map<Element, Map<string, { original: string | null; applied: string | null }>>()
  private lastOwnedFocus: HTMLElement | null = null
  private scrollRaf = 0
  private activeScrollCleanup: (() => void) | null = null
  private forwardingTailClick = false
  private sonarTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
  private middleAutoscroll: MiddleAutoscrollController | null = null
  private readonly historicalStepFolder: HistoricalStepFolder
  private readingOrigin: ReadingOrigin | null = null
  private attached = false
  private destroyed = false

  private readonly onWindowBlur = (): void => {
    this.readingOrigin = null
    /* v8 ignore next -- listener active only when doc is present and enabled */
    if (this.destroyed || this.doc === undefined || !this.settings.enabled) return
    if (this.blurTimer !== null) clearTimeout(this.blurTimer)
    this.blurTimer = setTimeout(() => {
      this.blurTimer = null
      /* v8 ignore next -- blurTimer cleared in destroy() and attach requires doc */
      if (this.destroyed || this.doc === undefined || !this.settings.enabled) return
      /* v8 ignore next -- browser always defines document.hasFocus */
      const hasFocus = typeof this.doc.hasFocus === 'function' ? this.doc.hasFocus() : false
      if (!hasFocus) {
        this.doc.documentElement.setAttribute('data-ag-cs-win-blur', '1')
      }
    }, WIN_BLUR_DEBOUNCE_MS)
  }

  private readonly onWindowFocus = (): void => {
    if (this.blurTimer !== null) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    this.doc?.documentElement.removeAttribute('data-ag-cs-win-blur')
  }

  private readonly onVisibilityChange = (): void => {
    if (this.doc !== undefined && !this.doc.hidden) {
      this.onWindowFocus()
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    /* v8 ignore next -- detached on destroy */
    if (this.destroyed || !this.settings.enabled || e.defaultPrevented || e.isComposing) return
    const target = this.readingEventElement(e.target)
    const active = this.doc?.activeElement ?? null
    if (e.key === 'Escape') {
      if (!this.outlineOpen || this.doc === undefined) return
      const outlineOwned = (element: Element | null): boolean =>
        element !== null && ((this.outlineTrigger?.contains(element) ?? false)
          || (this.outlinePopover?.contains(element) ?? false))
      if (!outlineOwned(target) && !outlineOwned(active)
        && (target?.closest(READING_NATIVE_TARGET) || active?.closest(READING_NATIVE_TARGET))) return
      e.preventDefault()
      this.closeOutline(this.doc)
      return
    }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
      || e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    // Native editors, resource panes and dialogs retain their own shortcuts.
    if (!target || target.closest(READING_NATIVE_TARGET) || active?.closest(READING_NATIVE_TARGET)) return
    let flow = target.closest<HTMLElement>('[data-chat-flow]')
    if (!flow) {
      const origin = this.readingOrigin
      if (!origin) return
      // A prose click normally leaves body focused; some browsers focus the native
      // scrollport instead. Never focus/stamp the plain flow or guess a global route.
      const bodyOrigin = (target === this.doc?.body || target === this.doc?.documentElement)
        && (active === this.doc?.body || active === this.doc?.documentElement)
      if (!bodyOrigin && !(target === origin.port && active === origin.port)) return
      if (origin.flow.closest('[data-conversation-content]') !== origin.content
        || origin.flow.closest('[data-conversation-scroll]') !== origin.port
        || (origin.content?.getAttribute('data-conversation-session') ?? null) !== origin.sessionId
        || this.win?.location.href !== origin.href || !this.isActiveReadingElement(origin.flow)) {
        this.readingOrigin = null
        return
      }
      flow = origin.flow
    }
    if (!this.isActiveReadingElement(flow) || !this.isReadingVisible(target)) return
    if (this.jumpUserTurn(e.key === 'ArrowUp' ? -1 : 1, flow)) e.preventDefault()
  }

  private readingEventElement(target: EventTarget | null): Element | null {
    const node = target as Node | null
    return node?.nodeType === 1 ? node as Element : node?.parentElement ?? null
  }

  private isReadingVisible(element: Element): boolean {
    if (!element.isConnected || element.ownerDocument !== this.doc
      || element.closest('[hidden],[inert],[aria-hidden="true"]')) return false
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const style = this.win?.getComputedStyle(ancestor)
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse'
        || style?.contentVisibility === 'hidden' || style?.opacity === '0') return false
    }
    // Offscreen turns and content-visibility:auto remain valid navigation targets.
    return true
  }

  private isActiveReadingElement(element: Element): boolean {
    if (!this.isReadingVisible(element)
      || element.closest('[data-conversation-content]:not([data-content-phase="active"]),[data-phase]:not([data-phase="active"])')) return false
    return !this.doc?.documentElement.hasAttribute('data-ag-prism-native')
      || element.closest('[data-conversation-content]') !== null
  }

  private readonly onOwnedFocusIn = (event: FocusEvent): void => {
    const target = event.target
    if (target instanceof Element) {
      this.lastOwnedFocus = target.closest<HTMLElement>(WORKBENCH_OWNED_SELECTOR)
    }
  }

  private readonly onOwnedPointerDown = (event: PointerEvent): void => {
    this.readingOrigin = null
    const target = event.target
    const next = target instanceof Element ? target.closest<HTMLElement>(WORKBENCH_OWNED_SELECTOR) : null
    if (next === null) this.lastOwnedFocus = null
  }

  private readonly onReadingFocusIn = (event: FocusEvent): void => {
    const target = this.readingEventElement(event.target)
    const origin = this.readingOrigin
    if (origin && (!target || target.closest(READING_NATIVE_TARGET)
      || !origin.flow.contains(target) && target !== origin.port)) this.readingOrigin = null
  }

  private readonly onReadingClick = (event: MouseEvent): void => {
    this.readingOrigin = null
    if (this.destroyed || !this.settings.enabled || event.defaultPrevented || event.button !== 0
      || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    const target = this.readingEventElement(event.target)
    if (!target || target.closest(READING_NATIVE_TARGET) || !this.isActiveReadingElement(target)) return
    const flow = target.closest<HTMLElement>('[data-chat-flow]')
    if (!flow) return
    const content = flow.closest('[data-conversation-content]')
    this.readingOrigin = { flow, content, port: flow.closest('[data-conversation-scroll]'),
      sessionId: content?.getAttribute('data-conversation-session') ?? null, href: this.win?.location.href }
  }

  private readonly onScrollToBottomClick = (e: MouseEvent): void => {
    if (e.button !== 0) return
    /* v8 ignore next -- detached on destroy; ignores non-button clicks */
    if (this.destroyed || !this.settings.enabled || this.forwardingTailClick || this.settings.scrollBottomMotion !== 'smooth') return
    const target = (e.target as Element | null)?.closest('[data-scroll-to-bottom]')
    /* v8 ignore next -- click outside button or missing scrollport */
    if (target == null || this.doc === undefined || this.resolveEffectiveMotion(this.doc) === 'off') return
    const scrollport = target.closest<HTMLElement>('[data-conversation-scroll]')
      ?? this.doc.querySelector<HTMLElement>('[data-conversation-scroll]')
    /* v8 ignore next -- missing scrollport */
    if (scrollport === null) return
    e.preventDefault()
    e.stopPropagation()
    this.smoothScrollToBottom(scrollport, () => {
      // Let Harness clear navigation and resume tail following after the glide.
      // Interrupted motion never commits that native return-to-tail action.
      if (!(target instanceof HTMLElement) || !target.isConnected || !target.hasAttribute('data-prism-scroll-native')) return
      this.forwardingTailClick = true
      try { target.click() } finally { this.forwardingTailClick = false }
    })
  }

  /**
   * @param initialSettings - Initial normalized Prism settings.
   * @param initialLocale - Initial resolved Prism locale code.
   * @param doc - Target Document instance.
   * @param win - Target Window instance.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  constructor(
    initialSettings: PrismSettings,
    initialLocale: PrismLocaleCode,
    private readonly doc: Document | undefined = getDefaultDoc(),
    private readonly win: Window | undefined = getDefaultWin(),
    private readonly observeDom?: PrismDomSubscribe,
  ) {
    this.settings = initialSettings
    this.localeCode = initialLocale
    this.historicalStepFolder = new HistoricalStepFolder(this.win, () => !this.destroyed && this.settings.enabled)
  }

  /**
   * Update active settings and locale, re-synchronizing all DOM enhancements.
   * @param settings - Updated Prism settings.
   * @param localeCode - Updated resolved locale code.
   */
  update(settings: PrismSettings, localeCode: PrismLocaleCode): void {
    if (this.destroyed) return
    this.cancelSmoothScroll()
    this.cancelHistoricalStepFold()
    this.middleAutoscroll?.stop()
    this.settings = settings
    this.localeCode = localeCode
    if (!settings.enabled) {
      this.stopDomObservation()
      this.clearWinBlur()
      this.cleanupInjectedUi()
      return
    }
    if (this.attached) this.startDomObservation()
    this.attachMiddleAutoscroll()
    this.syncAll()
  }

  /** Attach observers, global keyboard/focus listeners, and perform initial DOM pass. */
  attach(): void {
    /* v8 ignore next -- destroyed/SSR guard */
    if (this.destroyed || this.attached || this.doc === undefined) return
    this.attached = true
    this.win?.addEventListener('blur', this.onWindowBlur)
    this.win?.addEventListener('focus', this.onWindowFocus)
    this.doc.addEventListener('visibilitychange', this.onVisibilityChange)
    this.doc.addEventListener('keydown', this.onKeyDown)
    this.doc.addEventListener('pointerdown', this.onOwnedPointerDown, true)
    this.doc.addEventListener('focusin', this.onOwnedFocusIn, true)
    this.doc.addEventListener('focusin', this.onReadingFocusIn, true)
    this.doc.addEventListener('click', this.onReadingClick)
    this.doc.addEventListener('click', this.onScrollToBottomClick, true)

    if (this.settings.enabled) {
      this.startDomObservation()
      this.attachMiddleAutoscroll()
      this.syncAll()
    }
  }

  private markOwned<T extends Element>(element: T): T {
    element.setAttribute(WORKBENCH_OWNED_ATTRIBUTE, '')
    return element
  }

  private isOwnedWorkbenchMutation(record: MutationRecord): boolean {
    const target = mutationElement(record)
    if (target !== null && target.closest(WORKBENCH_OWNED_SELECTOR) !== null) return true
    if (record.type !== 'childList') return false
    const changed = [...record.addedNodes, ...record.removedNodes]
      .flatMap(node => {
        const current = node as Node | null
        if (current === null) return []
        if (current.nodeType === Node.ELEMENT_NODE) return [current as Element]
        return current.parentElement === null ? [] : [current.parentElement]
      })
    return changed.length > 0 && changed.every(element => element.closest(WORKBENCH_OWNED_SELECTOR) !== null)
  }

  private startDomObservation(): void {
    if (this.destroyed || this.doc === undefined || this.domSubscription !== null) return
    if (this.observeDom === undefined && typeof MutationObserver === 'undefined') return
    if (this.observeDom === undefined) this.localObservation ??= createPrismDomObserver(this.doc)
    const subscribe = this.observeDom ?? this.localObservation?.subscribe
    if (subscribe === undefined) return
    this.observedSidebarRoot = null
    this.domSubscription = subscribe(this.domInterests(this.doc, null), (records) => {
      if (this.destroyed || !this.settings.enabled) return
      for (const record of records) {
        if (isEditorTextChurn(record)) continue
        if (!isTranscriptTextChurn(record)) { this.fullScanPending = true; continue }
        const target = mutationElement(record)
        const block = target?.closest<HTMLElement>('.md-code-block')
        if (block) this.dirtyCode.add(block)
        const streaming = target?.closest<HTMLElement>('[data-streaming="true"]')
        const streamingTail = streaming?.querySelectorAll<HTMLElement>('.md-code-block')
        if (streamingTail && streamingTail.length > 0) this.dirtyCode.add(streamingTail[streamingTail.length - 1])
        if (target?.closest('[data-user-message], [data-user-bubble]')) this.outlineDirty = true
        for (const node of record.addedNodes) if (node.nodeType === 1) {
          const element = node as HTMLElement
          if (element.matches('.md-code-block')) this.dirtyCode.add(element)
          for (const added of element.querySelectorAll<HTMLElement>('.md-code-block')) this.dirtyCode.add(added)
        }
      }
      if (!this.fullScanPending && !this.outlineDirty && this.dirtyCode.size === 0) return
      if (this.scanTimer !== null) return
      this.scanTimer = setTimeout(() => {
        this.scanTimer = null
        if (!this.destroyed && this.settings.enabled) {
          if (this.fullScanPending) this.syncAll()
          else {
            this.syncCodeBlocks(this.doc!, [...this.dirtyCode].filter(block => block.isConnected))
            if (this.outlineDirty) this.syncOutlineTrigger(this.doc!)
          }
        }
        this.fullScanPending = this.outlineDirty = false
        this.dirtyCode.clear()
      }, 60)
    }, { filter: record => !this.isOwnedWorkbenchMutation(record) })
  }

  private stopDomObservation(): void {
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.localObservation?.dispose()
    this.localObservation = undefined
    this.observedSidebarRoot = null
    if (this.scanTimer !== null) {
      clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.fullScanPending = this.outlineDirty = false
    this.dirtyCode.clear()
  }

  private clearWinBlur(): void {
    if (this.blurTimer !== null) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    this.doc?.documentElement.removeAttribute('data-ag-cs-win-blur')
  }

  /** Run a synchronous enhancement pass across composer, sidebar, code blocks, and outline. */
  syncAll(): void {
    /* v8 ignore next -- destroyed/SSR/disabled guard */
    if (this.destroyed || this.doc === undefined || !this.settings.enabled) return
    this.middleAutoscroll?.refresh()
    this.syncHostAnchors(this.doc)
    this.syncComposer(this.doc)
    this.syncSidebarNavFold(this.doc)
    // The native 0.2 adapter uses the upstream route controller's glide.
    if (!this.doc.documentElement.hasAttribute('data-ag-prism-native')) this.syncSidebarGlidePill(this.doc)
    this.syncCodeBlocks(this.doc)
    this.syncOutlineTrigger(this.doc)
  }

  /**
   * Jump to the previous (`-1`) or next (`+1`) `[data-user-message]` turn,
   * scrolling it into view and applying a 720ms `[data-ag-cs-sonar="1"]` pulse.
   * @param direction - `-1` for previous turn, `1` for next turn.
   * @returns Whether a target turn was found and focused.
   */
  jumpUserTurn(direction: -1 | 1, scope?: HTMLElement): boolean {
    /* v8 ignore next -- SSR/destroyed/disabled guard */
    if (this.destroyed || !this.settings.enabled || this.doc === undefined) return false
    const root = scope ?? (this.doc.documentElement.hasAttribute('data-ag-prism-native')
      ? [...this.doc.querySelectorAll<HTMLElement>('[data-chat-flow]')].find(flow => this.isActiveReadingElement(flow))
      : this.doc)
    // Preserve source indices as fallback identities before filtering hidden turns.
    const turns = [...(root?.querySelectorAll<HTMLElement>('[data-user-message]') ?? [])]
      .map((turn, index) => ({ turn, key: turn.getAttribute('data-chat-anchor-key') ?? String(index) }))
      .filter(({ turn }) => this.isActiveReadingElement(turn))
    /* v8 ignore next -- empty turns check */
    if (turns.length === 0) return false

    const activeKey = this.doc.documentElement.getAttribute('data-ag-cs-active-turn')
    let idx = activeKey !== null
      ? turns.findIndex(({ key }) => key === activeKey)
      : (direction > 0 ? -1 : turns.length)
    /* v8 ignore next -- wraps upward from index -1 */
    if (idx === -1 && direction < 0) idx = turns.length
    const nextIdx = Math.max(0, Math.min(turns.length - 1, idx + direction))
    const target = turns[nextIdx]
    /* v8 ignore next -- nextIdx is clamped within [0, turns.length - 1] */
    if (target === undefined) return false

    this.doc.documentElement.setAttribute('data-ag-cs-active-turn', target.key)
    this.updateOutlineActive()
    this.focusTurnElement(target.turn)
    return true
  }

  /**
   * Smoothly scroll a scrollport to its bottom with immediate user-gesture cancellation.
   * @param scrollport - Scrollable conversation container.
   */
  smoothScrollToBottom(scrollport: HTMLElement, onComplete?: () => void): void {
    this.middleAutoscroll?.stop()
    this.cancelSmoothScroll()
    const startTop = scrollport.scrollTop
    const targetTop = Math.max(0, scrollport.scrollHeight - scrollport.clientHeight)
    const dist = Math.abs(targetTop - startTop)
    if (dist <= 1) {
      scrollport.scrollTop = targetTop
      onComplete?.()
      return
    }

    const duration = computeScrollGlideDuration(dist)
    /* v8 ignore next -- non-browser Date.now fallback */
    const startAt = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const abort = (): void => {
      this.cancelSmoothScroll()
    }
    const events = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const
    for (const ev of events) {
      scrollport.addEventListener(ev, abort, { passive: true, once: true })
    }
    this.activeScrollCleanup = () => {
      for (const ev of events) {
        scrollport.removeEventListener(ev, abort)
      }
    }

    const step = (now: number): void => {
      /* v8 ignore next 4 -- RAF cancelled synchronously in destroy() */
      if (this.destroyed) {
        this.cancelSmoothScroll()
        return
      }
      const elapsed = Math.max(0, now - startAt)
      const t = Math.min(1, elapsed / duration)
      const eased = 1 - Math.pow(1 - t, 3.6)
      scrollport.scrollTop = Math.round(startTop + (targetTop - startTop) * eased)
      if (t < 1 && typeof requestAnimationFrame === 'function') {
        this.scrollRaf = requestAnimationFrame(step)
      } else {
        scrollport.scrollTop = targetTop
        this.cancelSmoothScroll()
        onComplete?.()
      }
    }

    if (typeof requestAnimationFrame === 'function') {
      this.scrollRaf = requestAnimationFrame(step)
    } else {
      scrollport.scrollTop = targetTop
      this.cancelSmoothScroll()
      onComplete?.()
    }
  }

  /** Cancel any in-flight smooth scroll-to-bottom glide animation. */
  cancelSmoothScroll(): void {
    if (this.scrollRaf !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRaf)
    }
    this.scrollRaf = 0
    this.activeScrollCleanup?.()
    this.activeScrollCleanup = null
  }

  /**
   * Fold expanded historical Harness reasoning and turn-process disclosures except the latest turn.
   * @param scope - Optional conversation root; defaults to the active native chat flow.
   * @returns Number of disclosure targets selected for folding.
   */
  foldHistoricalSteps(scope?: HTMLElement): number {
    if (this.destroyed || !this.settings.enabled || this.doc === undefined) return 0
    const flows = [...this.doc.querySelectorAll<HTMLElement>('[data-chat-flow]')]
    const root = scope ?? flows.find(flow => this.isActiveReadingElement(flow)) ?? flows[0] ?? this.doc
    return this.historicalStepFolder.fold(root)
  }

  /** Cancel any frame-batched historical disclosure fold without disabling later manual runs. */
  cancelHistoricalStepFold(): void {
    this.historicalStepFolder.cancel()
  }

  /** Tear down all observers, listeners, timers, and injected DOM elements. */
  destroy(): void {
    this.destroyed = true
    this.historicalStepFolder.dispose()
    this.cancelSmoothScroll()
    this.stopDomObservation()
    this.clearWinBlur()
    this.clearSonar()
    this.win?.removeEventListener('blur', this.onWindowBlur)
    this.win?.removeEventListener('focus', this.onWindowFocus)
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.doc?.removeEventListener('keydown', this.onKeyDown)
    this.doc?.removeEventListener('pointerdown', this.onOwnedPointerDown, true)
    this.doc?.removeEventListener('focusin', this.onOwnedFocusIn, true)
    this.doc?.removeEventListener('focusin', this.onReadingFocusIn, true)
    this.doc?.removeEventListener('click', this.onReadingClick)
    this.doc?.removeEventListener('click', this.onScrollToBottomClick, true)
    this.cleanupInjectedUi()
  }

  private restoreStampedPlaceholder(ta: HTMLTextAreaElement): void {
    const orig = this.originalPlaceholders.get(ta)
    const stamped = this.stampedPlaceholders.get(ta)
    if (orig !== undefined && stamped !== undefined && ta.placeholder === stamped) {
      ta.placeholder = orig
    }
    this.stampedPlaceholders.delete(ta)
  }

  private attachMiddleAutoscroll(): void {
    if (!this.attached || this.destroyed || !this.settings.enabled || this.doc === undefined || this.win === undefined) return
    this.middleAutoscroll ??= new MiddleAutoscrollController({
      doc: this.doc, win: this.win, onStart: () => { this.cancelSmoothScroll() },
    })
  }

  private resolveEffectiveMotion(doc: Document): PrismSettings['motionLevel'] {
    const raw = doc.documentElement.getAttribute('data-ag-cs-motion')
    if (raw === 'off' || raw === 'subtle' || raw === 'standard' || raw === 'ultra') {
      return raw
    }
    return this.settings.motionLevel
  }

  private domInterests(doc: Document, sidebarRoot: HTMLElement | null): PrismDomInterest[] {
    const interests: PrismDomInterest[] = [{ target: doc.body, options: {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-session-selected', 'aria-selected', 'data-row-key', 'data-session-running', 'data-sidebar-scrollport', 'data-streaming', 'data-phase', 'readonly', 'disabled'],
    } }]
    // Only the shell root's own class/style carry sidebar width transitions.
    // Watching body styles would deliver every frame of canvas/pet/glyph motion.
    if (sidebarRoot !== null) interests.push({ target: sidebarRoot, options: {
      attributes: true, attributeFilter: ['class', 'style'],
    } })
    return interests
  }

  private observeSidebarRoot(doc: Document, root: HTMLElement | null): void {
    if (this.observedSidebarRoot === root) return
    this.observedSidebarRoot = root
    this.domSubscription?.update(this.domInterests(doc, root))
  }

  /**
   * Adapt the shipped rc.5 slot tree to the stable marker contract used by the
   * Prism styles and enhancements. Older Harness builds already expose these
   * markers; the newer shell renders the same regions through `data-slot`.
   */
  private syncHostAnchors(doc: Document): void {
    const rootSlot = doc.querySelector<HTMLElement>('[data-slot="sidebar"]')
    const visibleRoot = rootSlot?.firstElementChild instanceof HTMLElement
      ? rootSlot.firstElementChild
      : null
    this.replaceHostAnchor('root', visibleRoot, 'data-sidebar-root')
    if (visibleRoot !== null && this.sidebarAnchors.get('root')?.element === visibleRoot) {
      const width = visibleRoot.getBoundingClientRect().width
      // rc.5 publishes `wide` directly on its scrollport. Width can still be
      // interpolating when a collapse mutation is delivered.
      const collapsed = visibleRoot.querySelector('[data-sidebar-list-area]') !== null
        ? visibleRoot.querySelector('[data-sidebar-scrollport]') === null
        : width > 0 && width < 140
      if (collapsed) {
        visibleRoot.setAttribute('data-sidebar-collapsed', 'true')
      } else {
        visibleRoot.removeAttribute('data-sidebar-collapsed')
      }
    }

    const workspaceSlot = doc.querySelector<HTMLElement>('[data-slot="sidebar.workspaces"]')
    const visibleWorkspaces = workspaceSlot?.firstElementChild instanceof HTMLElement
      ? workspaceSlot.firstElementChild
      : null
    this.replaceHostAnchor('workspaces', visibleWorkspaces, 'data-sidebar-workspaces')
    this.observeSidebarRoot(doc, doc.querySelector<HTMLElement>('[data-sidebar-root]'))
  }

  private replaceHostAnchor(
    kind: 'root' | 'workspaces',
    next: HTMLElement | null,
    hostAttribute: string,
  ): void {
    const previous = this.sidebarAnchors.get(kind)
    if (previous?.element === next) return
    if (previous !== undefined) {
      this.restoreHostAnchor(previous)
      this.sidebarAnchors.delete(kind)
    }
    // Native markers belong to the host and must survive plugin disposal.
    if (next === null || next.hasAttribute(hostAttribute)) return
    const attributes = new Map<string, string | null>()
    for (const attribute of [hostAttribute, 'data-ag-prism-sidebar-anchor', ...(kind === 'root' ? ['data-sidebar-collapsed'] : [])]) {
      attributes.set(attribute, next.getAttribute(attribute))
    }
    this.sidebarAnchors.set(kind, { element: next, attributes })
    next.setAttribute('data-ag-prism-sidebar-anchor', kind)
    next.setAttribute(hostAttribute, '')
  }

  private restoreHostAnchor(anchor: { element: HTMLElement; attributes: Map<string, string | null> }): void {
    for (const [attribute, value] of anchor.attributes) {
      if (value === null) anchor.element.removeAttribute(attribute)
      else anchor.element.setAttribute(attribute, value)
    }
  }

  private syncComposer(doc: Document): void {
    this.restoreNativePlaceholders(false)
    const card = doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card === null) return

    const isLiveMainCard = card.closest('[data-testid="subagent-tab-conversation"], [data-testid="side-question-tab-conversation"]') === null
    if (this.settings.enabled && this.settings.composerRestyle && isLiveMainCard) {
      card.setAttribute('data-ag-cs-prism-box', '1')
    } else {
      card.removeAttribute('data-ag-cs-prism-box')
    }

    for (const previousFooter of card.querySelectorAll('[data-ag-cs-composer-footer]')) {
      previousFooter.removeAttribute('data-ag-cs-composer-footer')
    }
    if (this.settings.enabled && this.settings.composerRestyle && isLiveMainCard) {
      const submit = card.querySelector<HTMLElement>('[data-composer-submit]')
      let footer = submit?.parentElement ?? null
      while (footer !== null && footer.parentElement !== card) footer = footer.parentElement
      footer?.setAttribute('data-ag-cs-composer-footer', '1')
    }

    const textarea = card.querySelector<HTMLTextAreaElement>('textarea')
    /* Only touch the native placeholder surface and accessibility attributes, never Lexical draft nodes. */
    if (textarea === null) {
      const input = card.querySelector<HTMLElement>('[data-composer-input][contenteditable="true"]')
      const placeholder = card.querySelector<HTMLElement>('[data-composer-placeholder]')
      const studio = Boolean(input && this.settings.composerRestyle && this.settings.placeholderStyle === 'studio')
      if (!studio || !input) { this.restoreNativePlaceholders(true); card.removeAttribute('data-ag-cs-placeholder'); return }
      const text = translatePrism(this.localeCode, 'studioPlaceholder')
      if (placeholder) {
        const previous = this.nativePlaceholders.get(placeholder)
        const original = previous && placeholder.textContent === previous.stamped ? previous.original : placeholder.textContent
        if (placeholder.textContent !== text) placeholder.textContent = text
        this.nativePlaceholders.set(placeholder, { original, stamped: text })
      }
      let attributes = this.nativePlaceholderAttributes.get(input)
      if (!attributes) { attributes = new Map(); this.nativePlaceholderAttributes.set(input, attributes) }
      for (const key of ['data-placeholder', 'aria-label']) {
        const previous = attributes.get(key)
        const original = previous && input.getAttribute(key) === previous.stamped ? previous.original : input.getAttribute(key)
        attributes.set(key, { original, stamped: text })
        if (input.getAttribute(key) !== text) input.setAttribute(key, text)
      }
      card.setAttribute('data-ag-cs-placeholder', 'studio')
      return
    }
    if (textarea.disabled || textarea.readOnly) {
      this.restoreStampedPlaceholder(textarea)
      card.removeAttribute('data-ag-cs-placeholder')
      return
    }
    if (textarea.placeholder !== this.stampedPlaceholders.get(textarea)) {
      this.originalPlaceholders.set(textarea, textarea.placeholder)
    }
    if (this.settings.composerRestyle && this.settings.placeholderStyle === 'studio') {
      const studioText = translatePrism(this.localeCode, 'studioPlaceholder')
      if (textarea.placeholder !== studioText) {
        textarea.placeholder = studioText
      }
      this.stampedPlaceholders.set(textarea, studioText)
      card.setAttribute('data-ag-cs-placeholder', 'studio')
    } else {
      this.restoreStampedPlaceholder(textarea)
      card.removeAttribute('data-ag-cs-placeholder')
    }
  }

  private restoreNativePlaceholders(all: boolean): void {
    for (const [element, state] of this.nativePlaceholders) if (all || !element.isConnected) {
      if (element.textContent === state.stamped) element.textContent = state.original
      this.nativePlaceholders.delete(element)
    }
    for (const [element, attributes] of this.nativePlaceholderAttributes) if (all || !element.isConnected) {
      for (const [key, state] of attributes) if (element.getAttribute(key) === state.stamped) {
        if (state.original === null) element.removeAttribute(key)
        else element.setAttribute(key, state.original)
      }
      this.nativePlaceholderAttributes.delete(element)
    }
  }

  private syncSidebarNavFold(doc: Document): void {
    if (doc.documentElement.hasAttribute('data-ag-prism-native')) { this.syncNativeNavFold(doc); return }
    const host = doc.querySelector<HTMLElement>('[data-sidebar-workspaces]')
    if (host === null) return
    // The rc.5 native tree owns its visible rows, group overflow, and keyboard
    // traversal. Hiding individual treeitems would leave invisible focus targets.
    for (const row of host.querySelectorAll('[role="treeitem"][data-row-key][data-ag-sb-more-hidden]')) {
      row.removeAttribute('data-ag-sb-more-hidden')
    }
    const items = [...host.querySelectorAll<HTMLElement>(
      '[data-workspace-row], [data-session-row]',
    )]
    const existingBtn = [...host.querySelectorAll<HTMLButtonElement>('.ag-cs-sb-more-btn')]
      .find(button => this.sidebarFoldButtons.has(button)) ?? null

    if (this.settings.sidebarNavFold !== 'on' || items.length <= SIDEBAR_FOLD_LIMIT) {
      for (const item of items) {
        item.removeAttribute('data-ag-sb-more-hidden')
      }
      existingBtn?.remove()
      if (existingBtn !== null) this.sidebarFoldButtons.delete(existingBtn)
      return
    }

    let hiddenCount = 0
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i]
      /* v8 ignore next -- dense array loop */
      if (item === undefined) continue
      const selected = item.getAttribute('data-session-selected') === 'true'
        || item.getAttribute('aria-selected') === 'true'
      if (i >= SIDEBAR_FOLD_LIMIT && !this.navExpanded && !selected) {
        item.setAttribute('data-ag-sb-more-hidden', '1')
        hiddenCount += 1
      } else {
        item.removeAttribute('data-ag-sb-more-hidden')
      }
    }

    const btn = existingBtn ?? this.markOwned(doc.createElement('button'))
    this.sidebarFoldButtons.add(btn)
    btn.type = 'button'
    btn.className = 'ag-cs-sb-more-btn'
    btn.textContent = this.navExpanded
      ? translatePrism(this.localeCode, 'navLessBtn')
      : `${translatePrism(this.localeCode, 'navMoreBtn')} (${hiddenCount})`
    if (existingBtn === null) {
      btn.addEventListener('click', (e) => {
        if (e.button !== 0) return
        this.navExpanded = !this.navExpanded
        this.syncSidebarNavFold(doc)
      })
      host.appendChild(btn)
    }
  }

  private syncNativeNavFold(doc: Document): void {
    const navigation = doc.querySelector<HTMLElement>('[data-prism-nav-scrollport] nav')
    const entries = [...navigation?.children ?? []].filter((element): element is HTMLElement => element instanceof HTMLElement
      && !element.matches('.ag-cs-sb-more-btn') && element.querySelector('button:not([aria-haspopup])') !== null)
    const extra = entries.slice(2)
    const fold = this.settings.sidebarRestyle && this.settings.sidebarNavFold === 'on' && extra.length > 0
    for (const [element, previous] of this.nativeFolded) if (!fold || !extra.includes(element) || this.navExpanded) {
      if (element.hidden === previous.appliedHidden) element.hidden = previous.originalHidden
      if (element.inert === previous.appliedInert) element.inert = previous.originalInert
      this.nativeFolded.delete(element)
    }
    const existing = [...(navigation?.querySelectorAll<HTMLButtonElement>(':scope > .ag-cs-sb-more-btn') ?? [])]
      .find(button => this.sidebarFoldButtons.has(button)) ?? null
    if (!fold || !navigation) {
      existing?.remove()
      if (existing !== null) this.sidebarFoldButtons.delete(existing)
      return
    }
    if (!this.navExpanded) for (const element of extra) {
      let previous = this.nativeFolded.get(element)
      if (previous === undefined) {
        previous = {
          originalHidden: element.hidden,
          originalInert: element.inert,
          appliedHidden: true,
          appliedInert: true,
        }
        this.nativeFolded.set(element, previous)
      } else {
        if (element.hidden !== previous.appliedHidden) previous.originalHidden = element.hidden
        if (element.inert !== previous.appliedInert) previous.originalInert = element.inert
      }
      element.hidden = true
      element.inert = true
    }
    const toggle = existing ?? this.markOwned(doc.createElement('button'))
    this.sidebarFoldButtons.add(toggle)
    toggle.type = 'button'; toggle.className = 'ag-cs-sb-more-btn'
    toggle.setAttribute('aria-expanded', String(this.navExpanded))
    toggle.textContent = this.navExpanded ? translatePrism(this.localeCode, 'navLessBtn') : `${translatePrism(this.localeCode, 'navMoreBtn')} (${extra.length})`
    if (!existing) {
      toggle.addEventListener('click', (e) => {
        if (e.button !== 0) return
        this.navExpanded = !this.navExpanded
        this.syncNativeNavFold(doc)
      })
      navigation.insertBefore(toggle, navigation.lastElementChild)
    }
  }

  private syncSidebarGlidePill(doc: Document): void {
    const host = doc.querySelector<HTMLElement>('[data-sidebar-workspaces]')
    const selected = host?.querySelector<HTMLElement>(
      '[data-session-row][data-session-selected="true"], [data-row-key^="session:"][aria-selected="true"]',
    ) ?? null
    if (selected === null || !this.settings.sidebarRestyle) {
      this.cancelSidebarGlide()
      this.lastSelectedSessionKey = ''
      this.lastSelectedSessionRect = null
      return
    }
    const key = selected.getAttribute('data-session-id')
      ?? selected.getAttribute('data-row-key')
      ?? selected.textContent
    const nextRect = selected.getBoundingClientRect()
    const motionTier = this.resolveEffectiveMotion(doc)
    const motionOk = motionTier === 'standard' || motionTier === 'ultra'
    if (!motionOk) this.cancelSidebarGlide()

    if (
      motionOk
      && this.lastSelectedSessionKey !== ''
      && this.lastSelectedSessionKey !== key
      && this.lastSelectedSessionRect !== null
      && nextRect.height > 0
      && this.lastSelectedSessionRect.height > 0
    ) {
      this.cancelSidebarGlide()
      const pill = this.markOwned(doc.createElement('div'))
      pill.className = 'ag-cs-sidebar-glide-pill'
      pill.setAttribute('aria-hidden', 'true')
      if (selected.getAttribute('data-session-running') === 'true') {
        pill.setAttribute('data-ag-cs-glide-running', '1')
      }
      const prevBarRect = {
        left: this.lastSelectedSessionRect.left + 4,
        top: this.lastSelectedSessionRect.top + 6,
        width: 2.5,
        height: Math.max(0, this.lastSelectedSessionRect.height - 12),
      }
      const nextBarRect = {
        left: nextRect.left + 4,
        top: nextRect.top + 6,
        width: 2.5,
        height: Math.max(0, nextRect.height - 12),
      }
      selected.appendChild(pill)

      const animation = glideIndicator(pill, prevBarRect, nextBarRect, {
        durationMs: 240,
        stiffness: 390,
        damping: 32,
        mass: 0.9,
        motionTier,
      })
      const timer = setTimeout(() => { this.cancelSidebarGlide() }, 260)
      this.sidebarGlide = { element: pill, animation, timer }
    }

    this.lastSelectedSessionKey = key
    this.lastSelectedSessionRect = nextRect
  }

  private cancelSidebarGlide(): void {
    if (this.sidebarGlide === null) return
    clearTimeout(this.sidebarGlide.timer)
    this.sidebarGlide.animation.cancel()
    this.sidebarGlide.element.remove()
    this.sidebarGlide = null
  }

  private setCodeAttribute(element: Element, name: string, value: string | null): void {
    let attributes = this.codeAttributes.get(element)
    if (!attributes) { attributes = new Map(); this.codeAttributes.set(element, attributes) }
    const owned = attributes.get(name)
    if (!owned) attributes.set(name, { original: element.getAttribute(name), applied: value })
    else {
      if (element.getAttribute(name) !== owned.applied) owned.original = element.getAttribute(name)
      owned.applied = value
    }
    if (element.getAttribute(name) === value) return
    if (value === null) element.removeAttribute(name)
    else element.setAttribute(name, value)
  }

  private restoreCodeAttributes(block: HTMLElement): void {
    for (const [element, attributes] of this.codeAttributes) {
      if (element !== block && !block.contains(element)) continue
      for (const [name, { original, applied }] of attributes) {
        if (element.getAttribute(name) !== applied) continue
        if (original === null) element.removeAttribute(name)
        else element.setAttribute(name, original)
      }
      this.codeAttributes.delete(element)
    }
  }

  private retireCodeBlock(block: HTMLElement): void {
    this.codeEnhancements.get(block)?.button.remove()
    this.codeEnhancements.delete(block)
    this.restoreCodeAttributes(block)
  }

  private codeIsStreamingTail(block: HTMLElement): boolean {
    const response = block.closest('[data-streaming="true"]')
    if (!response) return false
    if ([...response.querySelectorAll('.md-code-block')].at(-1) !== block) return false
    // An already completed code fence followed by prose can be folded even while
    // the rest of the response streams. The trailing fence waits for completion.
    for (let current: Element | null = block; current && current !== response; current = current.parentElement) {
      if (current.nextElementSibling) return false
    }
    return true
  }

  private codeLineCount(pre: HTMLPreElement): number {
    return countNativeCodeLines(pre)
  }

  private syncCodeBlocks(doc: Document, blocks: Iterable<HTMLElement> = doc.querySelectorAll<HTMLElement>('.md-code-block')): void {
    for (const element of [...this.codeAttributes.keys()]) {
      if (!element.isConnected) this.restoreCodeAttributes(element as HTMLElement)
    }
    for (const block of this.codeEnhancements.keys()) {
      if (!block.isConnected || !this.isActiveReadingElement(block)) this.retireCodeBlock(block)
    }
    for (const block of blocks) {
      if (!this.isActiveReadingElement(block)
        || block.closest('[contenteditable="true"],[data-composer-card],.xterm')) {
        this.retireCodeBlock(block)
        continue
      }
      const parts = resolveNativeCodeBlockParts(block)
      /* v8 ignore next -- .md-code-block always wraps a <pre> */
      if (parts === null) { this.retireCodeBlock(block); continue }
      const { banner: bannerWrap, pre, actionHost } = parts
      if (this.codeIsStreamingTail(block)) {
        this.retireCodeBlock(block)
        this.setCodeAttribute(pre, 'data-ag-cs-rich-pre', isRichCodePre(pre) ? '1' : null)
        continue
      }
      this.setCodeAttribute(pre, 'data-ag-cs-rich-pre', isRichCodePre(pre) ? '1' : null)
      const previous = this.codeEnhancements.get(block)
      if (previous && previous.pre !== pre) this.retireCodeBlock(block)
      if (bannerWrap !== null && bannerWrap !== pre) this.setCodeAttribute(bannerWrap, 'data-ag-cs-code-sticky', '1')
      const lines = this.codeLineCount(pre)
      const existingBtn = this.codeEnhancements.get(block)?.button ?? null
      if (lines < MIN_CODE_FOLD_LINES) {
        if (existingBtn) {
          this.retireCodeBlock(block)
          if (bannerWrap !== null && bannerWrap !== pre) this.setCodeAttribute(bannerWrap, 'data-ag-cs-code-sticky', '1')
        }
        continue
      }

      if (actionHost === null) {
        if (existingBtn) {
          this.retireCodeBlock(block)
          if (bannerWrap !== null && bannerWrap !== pre) this.setCodeAttribute(bannerWrap, 'data-ag-cs-code-sticky', '1')
        }
        continue
      }
      if (previous && previous.actionHost !== actionHost) {
        // A native header rerender does not retire the user's fold on this code.
        this.restoreCodeAttributes(previous.actionHost as HTMLElement)
        if (previous.header !== null && previous.header !== bannerWrap) this.restoreCodeAttributes(previous.header)
      }
      if (bannerWrap !== null) this.setCodeAttribute(bannerWrap, 'data-ag-cs-code-sticky', '1')
      this.setCodeAttribute(actionHost, 'data-ag-cs-code-actions', '')

      const folded = block.getAttribute('data-ag-cs-code-folded') === '1'
      const labelPrefix = folded
        ? translatePrism(this.localeCode, 'expandCodeBtn')
        : translatePrism(this.localeCode, 'foldCodeBtn')
      const btnText = `${labelPrefix} (${lines} L)`

      if (existingBtn !== null) {
        const hadFocus = this.doc?.activeElement === existingBtn || this.lastOwnedFocus === existingBtn
        if (existingBtn.textContent !== btnText) existingBtn.textContent = btnText
        if (existingBtn.getAttribute('aria-expanded') !== String(!folded)) existingBtn.setAttribute('aria-expanded', String(!folded))
        if (existingBtn.getAttribute('data-lines') !== String(lines)) existingBtn.setAttribute('data-lines', String(lines))
        if (existingBtn.parentElement !== actionHost) actionHost.appendChild(existingBtn)
        if (hadFocus && this.doc?.activeElement !== existingBtn) {
          try { existingBtn.focus({ preventScroll: true }) } catch { existingBtn.focus() }
        }
        if (this.lastOwnedFocus === existingBtn) this.lastOwnedFocus = existingBtn
        this.codeEnhancements.get(block)!.actionHost = actionHost
        this.codeEnhancements.get(block)!.header = bannerWrap
        continue
      }

      const btn = this.markOwned(doc.createElement('button'))
      btn.type = 'button'
      btn.className = 'ag-cs-code-fold-btn'
      btn.setAttribute('translate', 'no')
      btn.setAttribute('data-ag-no-i18n', '')
      btn.textContent = btnText
      btn.setAttribute('aria-expanded', String(!folded))
      btn.setAttribute('data-lines', String(lines))
      btn.addEventListener('click', (e) => {
        if (e.button !== 0 || this.destroyed || !this.settings.enabled || !btn.isConnected
          || this.codeEnhancements.get(block)?.button !== btn || !block.contains(pre)
          || !this.isActiveReadingElement(block) || this.codeIsStreamingTail(block)) return
        e.preventDefault()
        e.stopPropagation()
        const isFolded = block.getAttribute('data-ag-cs-code-folded') === '1'
        const scrollport = block.closest<HTMLElement>('[data-conversation-scroll]')
        // Read geometry before changing the folded height, as in beta.10.
        const top = !isFolded && scrollport
          ? Math.round(block.getBoundingClientRect().top - scrollport.getBoundingClientRect().top - 12)
          : 0
        // Shrinking a long final card can clamp scrollTop during layout. Apply
        // the delta to the old position once and let the browser clamp the result.
        const target = scrollport && top < -12 ? Math.max(0, scrollport.scrollTop + top) : null
        if (isFolded) {
          this.setCodeAttribute(block, 'data-ag-cs-code-folded', null)
        } else {
          this.setCodeAttribute(block, 'data-ag-cs-code-folded', '1')
          if (scrollport && target !== null) scrollport.scrollTop = target
        }
        const currentLines = this.codeLineCount(pre)
        const nextPrefix = isFolded
          ? translatePrism(this.localeCode, 'foldCodeBtn')
          : translatePrism(this.localeCode, 'expandCodeBtn')
        btn.textContent = `${nextPrefix} (${currentLines} L)`
        btn.setAttribute('aria-expanded', String(isFolded))
      })

      actionHost.prepend(btn)
      this.codeEnhancements.set(block, { pre, button: btn, actionHost, header: bannerWrap })
    }
  }

  private syncOutlineTrigger(doc: Document): void {
    const chatFlow = doc.querySelector('[data-chat-flow]')
    let trigger = this.outlineTrigger?.isConnected === true ? this.outlineTrigger : null
    if (this.outlineTrigger !== null && trigger === null) this.outlineTrigger = null
    if (chatFlow === null || doc.documentElement.hasAttribute('data-ag-prism-native')) {
      const popover = this.outlinePopover?.isConnected === true ? this.outlinePopover : null
      if (trigger !== null || popover !== null) this.cancelHistoricalStepFold()
      trigger?.remove()
      popover?.remove()
      if (this.outlineTrigger === trigger) this.outlineTrigger = null
      if (this.outlinePopover === popover) this.outlinePopover = null
      this.outlineOpen = false
      return
    }

    const motionOff = this.resolveEffectiveMotion(doc) === 'off'
    if (trigger === null) {
      const button = doc.createElement('button')
      button.type = 'button'
      button.className = 'ag-cs-nav-outline-trigger'
      const iconSvg = createAnimatedIconSvg(doc, 'layers-stack', { size: 14 })
      /* v8 ignore else -- layers-stack is always valid */
      if (iconSvg !== null) {
        if (motionOff) iconSvg.removeAttribute('data-anim-icon')
        button.appendChild(iconSvg)
      }
      button.setAttribute('aria-label', translatePrism(this.localeCode, 'outlineTitle'))
      button.setAttribute('aria-expanded', String(this.outlineOpen))
      button.addEventListener('click', (e) => {
        if (e.button !== 0) return
        this.outlineOpen = !this.outlineOpen
        if (this.outlineOpen) {
          button.setAttribute('aria-expanded', 'true')
          this.renderOutlinePopover(doc)
        } else {
          this.closeOutline(doc)
        }
      })
      trigger = button
      this.outlineTrigger = this.markOwned(button)
      doc.body.appendChild(button)
    } else {
      const label = translatePrism(this.localeCode, 'outlineTitle')
      if (trigger.getAttribute('aria-label') !== label) trigger.setAttribute('aria-label', label)
      const iconSvg = trigger.querySelector<SVGSVGElement>('svg.ag-anim-icon')
      if (iconSvg !== null) {
        if (motionOff) iconSvg.removeAttribute('data-anim-icon')
        else iconSvg.setAttribute('data-anim-icon', 'layers-stack')
      }
    }
    const expanded = String(this.outlineOpen)
    if (trigger.getAttribute('aria-expanded') !== expanded) trigger.setAttribute('aria-expanded', expanded)

    if (this.outlineOpen) {
      this.renderOutlinePopover(doc)
    }
  }

  private renderOutlinePopover(doc: Document): void {
    const existing = this.outlinePopover?.isConnected === true ? this.outlinePopover : null
    if (this.outlinePopover !== null && existing === null) this.outlinePopover = null
    if (!this.outlineOpen) {
      existing?.remove()
      this.outlinePopover = null
      return
    }

    const titleText = translatePrism(this.localeCode, 'outlineTitle')
    const foldText = translatePrism(this.localeCode, 'outlineFoldSteps')
    const searchPlaceholder = translatePrism(this.localeCode, 'outlineSearchPlaceholder')

    if (existing !== null) {
      if (existing.getAttribute('role') !== 'region') existing.setAttribute('role', 'region')
      if (existing.getAttribute('aria-label') !== titleText) existing.setAttribute('aria-label', titleText)
      const titleEl = existing.querySelector<HTMLElement>('.ag-cs-nav-outline-head span')
      const foldBtn = existing.querySelector<HTMLButtonElement>('.ag-cs-nav-outline-fold')
      const searchEl = existing.querySelector<HTMLInputElement>('.ag-cs-nav-outline-search')
      const listEl = existing.querySelector<HTMLElement>('.ag-cs-nav-outline-list')
      /* v8 ignore else -- popover always contains its initial header, search, and list nodes */
      if (titleEl !== null && foldBtn !== null && searchEl !== null && listEl !== null) {
        if (titleEl.textContent !== titleText) titleEl.textContent = titleText
        if (foldBtn.textContent !== foldText) foldBtn.textContent = foldText
        if (searchEl.placeholder !== searchPlaceholder) searchEl.placeholder = searchPlaceholder
        if (searchEl.getAttribute('aria-label') !== searchPlaceholder) searchEl.setAttribute('aria-label', searchPlaceholder)
        if (searchEl.value !== this.outlineQuery) {
          const selectionStart = doc.activeElement === searchEl ? searchEl.selectionStart : null
          const selectionEnd = doc.activeElement === searchEl ? searchEl.selectionEnd : null
          const selectionDirection = doc.activeElement === searchEl ? searchEl.selectionDirection : null
          searchEl.value = this.outlineQuery
          if (selectionStart !== null && selectionEnd !== null) {
            const end = Math.min(this.outlineQuery.length, Math.max(selectionStart, selectionEnd))
            const start = Math.min(end, Math.min(selectionStart, selectionEnd))
            searchEl.setSelectionRange(start, end, selectionDirection ?? 'none')
          }
        }
        this.renderOutlineItems(listEl, doc)
        return
      }
    }

    const popover = existing ?? doc.createElement('div')
    this.outlinePopover = this.markOwned(popover)
    popover.className = 'ag-cs-nav-outline-popover'
    popover.setAttribute('role', 'region')
    popover.setAttribute('aria-label', titleText)
    popover.replaceChildren()

    const head = doc.createElement('div')
    head.className = 'ag-cs-nav-outline-head'
    const title = doc.createElement('span')
    title.textContent = titleText
    const foldBtn = doc.createElement('button')
    foldBtn.type = 'button'
    foldBtn.className = 'ag-cs-nav-outline-fold'
    foldBtn.textContent = foldText
    foldBtn.addEventListener('click', (e) => {
      if (e.button !== 0) return
      this.foldHistoricalSteps()
    })
    head.append(title, foldBtn)

    const list = doc.createElement('div')
    list.className = 'ag-cs-nav-outline-list'

    const search = doc.createElement('input')
    search.type = 'search'
    search.className = 'ag-cs-nav-outline-search'
    search.value = this.outlineQuery
    search.placeholder = searchPlaceholder
    search.setAttribute('aria-label', searchPlaceholder)
    search.addEventListener('input', () => {
      this.outlineQuery = search.value
      this.renderOutlineItems(list, doc)
    })
    search.addEventListener('keydown', (e) => {
      if (e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        this.closeOutline(doc)
        return
      }
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const first = list.querySelector<HTMLButtonElement>(OUTLINE_ITEM_SELECTOR)
      if (first === null) return
      e.preventDefault()
      first.click()
    })

    this.renderOutlineItems(list, doc)

    popover.append(head, search, list)
    /* v8 ignore else -- existing popover returns early above unless externally emptied */
    if (!popover.isConnected) {
      doc.body.appendChild(popover)
    }
  }

  private renderOutlineItems(list: HTMLElement, doc: Document): void {
    const previous = new Map<HTMLElement, OutlineTarget>()
    for (const element of list.children) {
      const target = this.outlineTargets.get(element)
      if (target) previous.set(target.turn, target)
    }
    const turns = [...doc.querySelectorAll<HTMLElement>('[data-user-message]')]
    const q = this.outlineQuery.trim().toLowerCase()
    const items: HTMLElement[] = []

    for (let i = 0; i < turns.length; i += 1) {
      const turn = turns[i]
      /* v8 ignore next -- dense array loop */
      if (turn === undefined || !this.isActiveReadingElement(turn)) continue
      const prompt = this.outlinePromptText(turn)
      const turnNumber = this.outlineTurnNumber(turn, i)
      const key = this.outlineTurnKey(turn, i)
      if (q.length > 0 && !prompt.full.toLowerCase().includes(q) && !`#${turnNumber}`.includes(q)) continue

      let target = previous.get(turn)
      if (target === undefined) {
        const item = doc.createElement('button')
        item.type = 'button'
        item.className = 'ag-cs-nav-outline-item'
        const created: OutlineTarget = { turn, index: i, turnNumber, key, button: item }
        target = created
        this.outlineTargets.set(item, created)
        item.addEventListener('click', (e) => {
          if (e.button !== 0) return
          if (this.destroyed || !this.settings.enabled || !turn.isConnected
            || !this.isActiveReadingElement(turn)) return
          const current = this.outlineTargets.get(item)
          const currentKey = current?.key ?? this.outlineTurnKey(turn, current?.index ?? i)
          doc.documentElement.setAttribute('data-ag-cs-active-turn', currentKey)
          this.updateOutlineActive(list)
          this.focusTurnElement(turn)
        })
      } else {
        target.index = i
        target.turnNumber = turnNumber
        target.key = key
      }
      const item = target.button
      if (item.getAttribute('data-turn-num') !== String(turnNumber)) {
        item.setAttribute('data-turn-num', String(turnNumber))
      }
      const text = `${turnNumber}. ${prompt.snippet}`
      if (item.textContent !== text) item.textContent = text
      items.push(item)
    }

    if (items.length === 0) {
      const empty = list.querySelector<HTMLDivElement>('div.ag-cs-nav-outline-item') ?? doc.createElement('div')
      empty.className = 'ag-cs-nav-outline-item'
      const text = translatePrism(this.localeCode, 'outlineEmpty')
      if (empty.textContent !== text) empty.textContent = text
      items.push(empty)
    }
    if (list.childNodes.length !== items.length || items.some((item, index) => list.childNodes[index] !== item)) {
      list.replaceChildren(...items)
    }
    this.updateOutlineActive(list)
  }

  private outlinePromptText(turn: HTMLElement): { full: string; snippet: string } {
    const bubble = turn.querySelector<HTMLElement>(
      '[data-user-bubble], [data-message-bubble], [data-testid="user-message-content"], [data-testid="user-message-bubble"]',
    )
    const raw = ((bubble?.textContent?.trim() ? bubble.textContent : turn.textContent) ?? '')
      .replace(/\s+/g, ' ').trim()
    if (raw.length === 0) return { full: 'Turn', snippet: 'Turn' }
    return { full: raw, snippet: raw.length > 68 ? `${raw.slice(0, 66)}…` : raw }
  }

  private outlineTurnNumber(turn: HTMLElement, index: number): number {
    const raw = turn.getAttribute('data-chat-turn')
    const parsed = raw === null ? Number.NaN : Number.parseInt(raw, 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : index + 1
  }

  private outlineTurnKey(turn: HTMLElement, index: number): string {
    return turn.getAttribute('data-chat-anchor-key') ?? String(index)
  }

  private findOutlineScrollport(target: HTMLElement): HTMLElement | null {
    return target.closest<HTMLElement>('[data-conversation-scroll]')
      ?? target.closest('[data-conversation-content]')?.querySelector<HTMLElement>('[data-conversation-scroll]')
      ?? null
  }

  private setBooleanMarker(element: Element, name: string, on: boolean, value: string): void {
    if (on) {
      if (element.getAttribute(name) !== value) element.setAttribute(name, value)
    } else if (element.hasAttribute(name)) {
      element.removeAttribute(name)
    }
  }

  private updateOutlineActive(list?: HTMLElement): void {
    if (this.doc === undefined) return
    const rootList = list ?? this.doc.querySelector<HTMLElement>('.ag-cs-nav-outline-list')
    if (rootList === null) return
    const buttons = [...rootList.querySelectorAll<HTMLButtonElement>(OUTLINE_ITEM_SELECTOR)]
    if (buttons.length === 0) return
    const activeKey = this.resolveActiveOutlineKey(buttons)
    for (const button of buttons) {
      const target = this.outlineTargets.get(button)
      const active = target !== undefined && activeKey !== null && target.key === activeKey
      this.setBooleanMarker(button, 'data-active', active, '1')
      this.setBooleanMarker(button, 'aria-current', active, 'true')
    }
  }

  private resolveActiveOutlineKey(buttons: HTMLButtonElement[]): string | null {
    const explicit = this.doc?.documentElement.getAttribute('data-ag-cs-active-turn') ?? null
    if (explicit !== null) return explicit
    const targets = buttons
      .map(button => this.outlineTargets.get(button))
      .filter((target): target is OutlineTarget => target !== undefined)
    const last = targets.at(-1)
    if (last === undefined) return null
    const scrollport = this.findOutlineScrollport(last.turn)
    const viewportRect = scrollport?.getBoundingClientRect()
    if (scrollport !== null && viewportRect !== undefined
      && Number.isFinite(viewportRect.top) && Number.isFinite(viewportRect.height) && viewportRect.height > 0) {
      const threshold = viewportRect.top + viewportRect.height * 0.35
      let active = last
      for (const target of targets) {
        const rect = target.turn.getBoundingClientRect()
        if (!Number.isFinite(rect.top)) break
        if (rect.top <= threshold) active = target
        else break
      }
      return active.key
    }
    return last.key
  }

  private closeOutline(doc: Document): void {
    this.outlineOpen = false
    const popover = this.outlinePopover?.isConnected === true ? this.outlinePopover : null
    const active = doc.activeElement
    const restoreFocus = popover !== null && active instanceof HTMLElement && popover.contains(active)
    popover?.remove()
    if (this.outlinePopover === popover) this.outlinePopover = null
    const trigger = this.outlineTrigger?.isConnected === true ? this.outlineTrigger : null
    if (this.outlineTrigger !== null && trigger === null) this.outlineTrigger = null
    if (trigger !== null && trigger.getAttribute('aria-expanded') !== 'false') {
      trigger.setAttribute('aria-expanded', 'false')
    }
    if (restoreFocus && trigger !== null) {
      try { trigger.focus({ preventScroll: true }) } catch { trigger.focus() }
    }
  }

  private clearSonar(): void {
    for (const [target, timer] of this.sonarTimers) {
      clearTimeout(timer)
      target.removeAttribute('data-ag-cs-sonar')
    }
    this.sonarTimers.clear()
  }

  private scrollTurnToTopInViewport(target: HTMLElement): void {
    const scrollport = this.findOutlineScrollport(target)
    const behavior: ScrollBehavior = this.doc !== undefined && this.resolveEffectiveMotion(this.doc) === 'off'
      ? 'auto'
      : 'smooth'
    if (scrollport !== null && typeof target.getBoundingClientRect === 'function'
      && typeof scrollport.getBoundingClientRect === 'function') {
      const targetRect = target.getBoundingClientRect()
      const viewportRect = scrollport.getBoundingClientRect()
      if (Number.isFinite(targetRect.top) && Number.isFinite(viewportRect.top)
        && Number.isFinite(viewportRect.height) && viewportRect.height > 0) {
        const top = Math.max(0, Math.round((scrollport.scrollTop || 0) + (targetRect.top - viewportRect.top) - 16))
        if (typeof scrollport.scrollTo === 'function') {
          scrollport.scrollTo({ top, behavior })
        } else {
          scrollport.scrollTop = top
        }
        return
      }
    }
    /* v8 ignore next -- jsdom mock may omit scrollIntoView */
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior, block: 'start' })
    }
  }

  private focusTurnElement(target: HTMLElement): void {
    this.middleAutoscroll?.stop()
    this.cancelSmoothScroll()
    this.scrollTurnToTopInViewport(target)
    this.clearSonar()
    target.setAttribute('data-ag-cs-sonar', '1')
    const timer = setTimeout(() => {
      if (this.sonarTimers.get(target) !== timer) return
      this.sonarTimers.delete(target)
      target.removeAttribute('data-ag-cs-sonar')
    }, SONAR_DURATION_MS)
    this.sonarTimers.set(target, timer)
  }

  private cleanupInjectedUi(): void {
    this.historicalStepFolder.cancel()
    this.readingOrigin = null
    this.middleAutoscroll?.destroy()
    this.middleAutoscroll = null
    this.clearSonar()
    this.fullScanPending = this.outlineDirty = false
    this.dirtyCode.clear()
    this.restoreNativePlaceholders(true)
    for (const [element, previous] of this.nativeFolded) {
      if (element.hidden === previous.appliedHidden) element.hidden = previous.originalHidden
      if (element.inert === previous.appliedInert) element.inert = previous.originalInert
    }
    this.nativeFolded.clear()
    /* v8 ignore next -- SSR guard */
    if (this.doc === undefined) return
    this.observeSidebarRoot(this.doc, null)
    this.doc.documentElement.removeAttribute('data-ag-cs-win-blur')
    this.doc.documentElement.removeAttribute('data-ag-cs-active-turn')
    this.cancelSidebarGlide()
    this.lastSelectedSessionKey = ''
    this.lastSelectedSessionRect = null
    for (const anchor of this.sidebarAnchors.values()) this.restoreHostAnchor(anchor)
    this.sidebarAnchors.clear()
    for (const block of this.codeEnhancements.keys()) this.retireCodeBlock(block)
    // Short code cards have only a sticky marker and no enhancement record.
    for (const element of [...this.codeAttributes.keys()]) this.restoreCodeAttributes(element as HTMLElement)
    for (const btn of this.sidebarFoldButtons) btn.remove()
    this.sidebarFoldButtons.clear()
    for (const hidden of this.doc.querySelectorAll('[data-ag-sb-more-hidden]')) {
      hidden.removeAttribute('data-ag-sb-more-hidden')
    }
    this.outlineTrigger?.remove()
    this.outlinePopover?.remove()
    this.outlineTrigger = null
    this.outlinePopover = null
    this.outlineOpen = false

    const card = this.doc.querySelector<HTMLElement>('[data-composer-card]')
    if (card !== null) {
      card.removeAttribute('data-ag-cs-placeholder')
      for (const footer of card.querySelectorAll('[data-ag-cs-composer-footer]')) {
        footer.removeAttribute('data-ag-cs-composer-footer')
      }
      const ta = card.querySelector<HTMLTextAreaElement>('textarea')
      /* v8 ignore next -- ta present when composer card has textarea */
      if (ta !== null) {
        this.restoreStampedPlaceholder(ta)
      }
    }
  }
}
