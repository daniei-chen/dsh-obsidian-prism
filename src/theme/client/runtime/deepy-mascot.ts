/** Prism settings and native session state for the pinned upstream pet stage. */

import type { ConversationSnapshot, ISessions, SessionFace, SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { encodePrismMascotRoster, parsePrismMascotRoster, type PrismHabitatMode, type PrismMascotMode, type PrismMotionLevel } from '../../shared/schema.ts'
import { mountDualMascotStage, type UpstreamDualMascotStage, type UpstreamMascotCamp } from './upstream-dual-mascot-rig.js'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription, type PrismObserveSize } from './dom-observation.ts'
import { isTranscriptBodyChurn } from './mutation-scope.ts'
import type { BondSnapshot } from './upstream-mascot-bond-core.cjs'
import { isOfficialSnowSeason } from './antigravity-seasonal.js'
import { isPrismMotionSuspended, MOTION_VISIBILITY_EVENT } from '../../shared/window-visibility.ts'
import createMascotHopTransition from './upstream-mascot-hop-transition.cjs'
import { parseModelBrandAndTier, type ModelTier } from './model-glyphs.ts'

const ROOF_OFFSET = '--ag-cs-mascot-roof-offset'
const CLEARANCE_ATTR = 'data-ag-cs-mascot-clearance'
const MODEL_ATTRS = ['data-model-id', 'data-provider-id', 'data-effort-id', 'title', 'aria-busy']
const ANCHOR_GRACE_MS = 1_000
const FOCUS_SYNC_DELAY_MS = 0
const OVERLAY_STYLE = ['position', 'left', 'right', 'top', 'bottom', 'width', 'height', 'box-sizing'] as const
const COMPOSER_CARD_SELECTOR = '[data-composer-card]'
const INACTIVE_COMPOSER_SELECTOR = '[hidden], [inert], [aria-hidden="true"], [data-sidebar-chat]'
const COMPOSER_SCOPE_SELECTOR = '[data-conversation-content], [data-tiling-pane], [data-side-panel-body], [data-side-panel-focus-scope="true"]'
const TYPE_TAIL_LENGTH = 4
const TYPE_COALESCE_MS = 60
const TYPE_MIN_TRAILING_MS = 16
const TYPE_PUNCTUATION = /[?!\uFF1F\uFF01]/

interface AnchorGeometry {
  card: HTMLElement
  cardRect: DOMRect
  stageRect: DOMRect
}

interface ComposerRoof {
  card: HTMLElement
  sessionId: string | undefined
  offset: number
}

interface ComposerModel {
  card: HTMLElement
  sessionId: string | undefined
  signature: string
  camp: UpstreamMascotCamp
  tier: ModelTier
  streamTier: 2 | 3
}

interface AcceptedComposerInput {
  inputType: string
  data: string
  tail: string
  selectionStart: number
  selectionEnd: number
  selectionNode: Node | null
  selectionOffset: number
}

interface TypingContext {
  card: HTMLElement
  sessionId: string | undefined
  route: string | undefined
}

interface FocusTarget {
  card: HTMLElement
  sessionId: string | undefined
  route: string | undefined
}

/** Composer artwork width in logical CSS pixels. */
export const DEEPY_CANVAS_W = 80
/** Composer artwork height in logical CSS pixels. */
export const DEEPY_CANVAS_H = 56
/** Stationary hold duration used by the upstream pet interaction. */
export const DEEPY_PET_HOLD_MS = 360
/** Inactivity duration before the upstream stage enters its resting state. */
export const DEEPY_DOZE_AFTER_MS = 45_000

/** Deepy behavioral pose identifier. */
export type DeepyPose =
  | 'stand'
  | 'squash'
  | 'loaf'
  | 'stretch'
  | 'flat'
  | 'turnL'
  | 'turnR'
  | 'leanL'
  | 'leanR'
  | 'peek'
  | 'happy'
  | 'pet'
  | 'whaleSpout'
  | 'streaming'
  | 'thinking'
  | 'error'
  | 'dangle'
  | 'sleep'

/** Configuration snapshot passed to {@link DeepyMascotController}. */
export interface DeepyMascotConfig {
  enabled: boolean
  mascot: PrismMascotMode
  habitat: PrismHabitatMode
  motionLevel: PrismMotionLevel
  osReducedMotion: boolean
  /** Reuse the existing native seasonalTouches setting and official date window. */
  seasonalTouches?: boolean
}

function nativeSignals(snapshot: ConversationSnapshot) {
  const lastBlock = snapshot.partial?.blocks.at(-1)
  return {
    running: snapshot.running,
    thinking: snapshot.running && (
      lastBlock?.kind === 'reasoning'
      || lastBlock?.kind === 'tool-call'
      || (snapshot.runningCalls.length > 0 && lastBlock?.kind !== 'text')
    ),
    waiting: snapshot.pending.length > 0,
    error: snapshot.promptError !== null || snapshot.openError !== null || snapshot.lastAgentError !== null,
  }
}

function upstreamMascotSpec(mode: PrismMascotMode): string | null {
  const roster = parsePrismMascotRoster(mode)
  const spec = roster === null ? 'off' : encodePrismMascotRoster(roster)
  return spec === 'off' ? null : spec
}

function deepyPoseForUpstream(pose: string): DeepyPose {
  switch (pose) {
    case 'whaleSpout': return 'whaleSpout'
    case 'pet': return 'pet'
    case 'sleep':
    case 'loaf': return 'sleep'
    case 'squash': return 'squash'
    case 'flat': return 'flat'
    case 'stretch': return 'stretch'
    case 'peek': return 'peek'
    case 'lean':
    case 'turnR': return 'leanR'
    case 'turnL': return 'turnL'
    case 'dangle': return 'dangle'
    case 'happy':
    case 'wow':
    case 'salute': return 'happy'
    case 'idle':
    case 'walk':
    default: return 'stand'
  }
}

/** Mounts the pinned upstream companions above the native composer card. */
export class DeepyMascotController {
  private config: DeepyMascotConfig = {
    enabled: true,
    mascot: 'whale',
    habitat: 'auto',
    motionLevel: 'ultra',
    osReducedMotion: false,
  }

  private stageEl: HTMLDivElement | null = null
  private mountedCard: HTMLElement | null = null
  private upstreamRig: UpstreamDualMascotStage | null = null
  private mountedHabitat: PrismHabitatMode | null = null
  private domSubscription: PrismDomSubscription | null = null
  private sessionUnsub: (() => void) | null = null
  private activeSession: SessionFace | undefined
  private activeSessionUnsub: (() => void) | null = null
  private attached = false
  private destroyed = false
  private sleeping = false
  private sessionRunning = false
  private sessionThinking = false
  private sessionError = false
  private sessionWaiting = false
  private menuWaiting = false
  private peekActive = false
  private renderedRigState = ''
  private readonly hop = createMascotHopTransition()
  private composerModel: ComposerModel | null = null
  private composerRoof: ComposerRoof | null = null
  private queueDock: HTMLElement | null = null
  private releaseQueueSize: (() => void) | undefined
  private approvalPanel: HTMLElement | null = null
  private winterCalendar: ReturnType<typeof setTimeout> | undefined
  private anchorGeometry: AnchorGeometry | null = null
  private anchorExpiry: ReturnType<typeof setTimeout> | undefined
  private overlayStyle: Array<{ name: string; value: string; priority: string }> | null = null
  private overlayExpiry: ReturnType<typeof setTimeout> | undefined
  private focusTarget: FocusTarget | null = null
  private stageSyncTimer: ReturnType<typeof setTimeout> | undefined
  private typingContext: TypingContext | null = null
  private typeTimer: ReturnType<typeof setTimeout> | undefined
  private pendingTypeTail = ''
  private typeEpoch = 0
  private lastTypeAt = -Infinity
  private composing = false
  private compositionTarget: HTMLElement | null = null
  private lastImeCommitData = ''
  private lastImeCommitSnapshot: string | null = null
  private lastAcceptedInput: AcceptedComposerInput | null = null

  private readonly checkOverlayLifetime = (): void => {
    clearTimeout(this.overlayExpiry)
    this.overlayExpiry = undefined
    if (!this.overlayStyle || !this.stageEl) return
    const stage = this.stageEl
    // A covered hop still owns its overlay. Let the phase timer commit the
    // anchor on resume, while keeping the orphan watchdog for removed cards.
    if (isPrismMotionSuspended(this.doc) && this.mountedCard?.isConnected) return
    this.overlayExpiry = setTimeout(() => {
      this.overlayExpiry = undefined
      if (this.destroyed || this.stageEl !== stage || !this.overlayStyle) return
      if (isPrismMotionSuspended(this.doc) && this.mountedCard?.isConnected) return
      this.cancelHop()
      if (!this.mountedCard?.isConnected) stage.remove()
      this.clearAnchorGeometry()
    }, ANCHOR_GRACE_MS)
  }

  private readonly onVisibilityOrAttr = (): void => {
    if (!this.destroyed) this.syncStageState()
  }

  private readonly onComposerPointerDown = (event: Event): void => {
    this.trackComposerFocus(event)
  }

  private readonly onComposerFocusIn = (event: Event): void => {
    this.trackComposerFocus(event)
  }

  private focusCards(): HTMLElement[] {
    if (this.doc === undefined) return []
    return [...this.doc.querySelectorAll<HTMLElement>(COMPOSER_CARD_SELECTOR)]
      .filter(card => !card.closest(INACTIVE_COMPOSER_SELECTOR))
  }

  private focusCardForTarget(target: Element): HTMLElement | null {
    const direct = target.closest<HTMLElement>(COMPOSER_CARD_SELECTOR)
    if (direct !== null) return direct
    const scope = target.closest<HTMLElement>(COMPOSER_SCOPE_SELECTOR)
    return scope?.querySelector<HTMLElement>(COMPOSER_CARD_SELECTOR) ?? null
  }

  /**
   * Apply the pinned beta.10 cross-pane decision before changing the native
   * composer anchor. Route/template replacement is coalesced into one task so
   * the eventual card, not a transient pointer target, owns the hop.
   */
  private trackComposerFocus(event: Event): void {
    const ElementCtor = this.doc?.defaultView?.Element
    const target = event.target
    if (this.destroyed || this.doc === undefined || !ElementCtor || !(target instanceof ElementCtor)
      || !this.config.enabled || this.upstreamRig === null || this.stageEl?.contains(target)) return
    const card = this.focusCardForTarget(target)
    if (card === null) return
    const cards = this.focusCards()
    if (!cards.includes(card) && card.isConnected) cards.push(card)
    const hop = this.hop as typeof this.hop & {
      shouldTransferMascotFocus?: (context: {
        target: Element
        targetCard: HTMLElement
        currentCard: HTMLElement | null
        cards: HTMLElement[]
        doc: Document
      }) => { allow?: boolean } | null | undefined
    }
    const decision = hop.shouldTransferMascotFocus?.({
      target, targetCard: card, currentCard: this.mountedCard, cards, doc: this.doc,
    })
    if (decision?.allow === false) {
      // This is the upstream "do not update actPane" branch. The current
      // anchor remains authoritative until a later accepted composer event.
      return
    }
    this.focusTarget = { card, sessionId: this.composerSessionId(card), route: this.getActiveSessionId?.() }
    this.scheduleStageSync()
  }

  private scheduleStageSync(): void {
    if (this.destroyed || this.stageSyncTimer !== undefined) return
    this.stageSyncTimer = setTimeout(() => {
      this.stageSyncTimer = undefined
      if (!this.destroyed) this.syncStageState()
    }, FOCUS_SYNC_DELAY_MS)
  }

  private readonly onGeometryChange = (): void => {
    if (this.destroyed) return
    // A cached viewport position must not survive scrolling or resizing while
    // its native editor is detached. Settle an in-flight overlay immediately.
    if (!this.anchorGeometry?.card.isConnected) this.clearAnchorGeometry()
    if (this.overlayStyle && !isPrismMotionSuspended(this.doc)) this.cancelHop()
    this.syncStageState()
  }

  private readonly onViewportScroll = (): void => {
    if (this.destroyed) return
    if (!this.anchorGeometry?.card.isConnected) this.clearAnchorGeometry()
    if (this.overlayStyle) {
      if (isPrismMotionSuspended(this.doc)) return
      this.cancelHop()
      this.syncStageState()
      return
    }
    this.captureAnchorGeometry()
  }

  private now(): number {
    const perf = this.doc?.defaultView?.performance ?? (typeof performance !== 'undefined' ? performance : undefined)
    return perf && typeof perf.now === 'function' ? perf.now() : Date.now()
  }

  private composerInputTarget(event: Event): HTMLElement | null {
    const ElementCtor = this.doc?.defaultView?.Element
    const target = event.target
    if (!ElementCtor || !(target instanceof ElementCtor) || this.mountedCard === null
      || this.sleeping || !this.config.enabled || this.upstreamRig === null
      || target.closest('[data-composer-card]') !== this.mountedCard
      || !target.matches('textarea, [data-composer-input][contenteditable="true"]')) return null
    return target as HTMLElement
  }

  private asTextarea(target: HTMLElement): HTMLTextAreaElement | null {
    const TextareaCtor = this.doc?.defaultView?.HTMLTextAreaElement
    return TextareaCtor && target instanceof TextareaCtor ? target as HTMLTextAreaElement : null
  }

  private draftSnapshot(target: HTMLElement): string {
    const textarea = this.asTextarea(target)
    return textarea ? textarea.value : target.textContent ?? ''
  }

  private readTextBefore(node: Node, offset: number, limit: number): string {
    if (node.nodeType === 3) {
      const text = node.nodeValue ?? ''
      return text.slice(Math.max(0, offset - limit), offset)
    }
    const parts: string[] = []
    let remaining = limit
    const append = (current: Node): void => {
      if (remaining <= 0) return
      if (current.nodeType === 3) {
        const text = current.nodeValue ?? ''
        if (text.length === 0) return
        const part = text.slice(-remaining)
        parts.unshift(part)
        remaining -= part.length
        return
      }
      for (let index = current.childNodes.length - 1; index >= 0 && remaining > 0; index--) {
        append(current.childNodes[index]!)
      }
    }
    const count = Math.min(offset, node.childNodes.length)
    for (let index = count - 1; index >= 0 && remaining > 0; index--) append(node.childNodes[index]!)
    return parts.join('').slice(-limit)
  }

  private readBeforeCaret(target: HTMLElement, limit = TYPE_TAIL_LENGTH): string | null {
    const textarea = this.asTextarea(target)
    if (textarea) {
      const value = textarea.value
      const end = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : value.length
      // Some synthetic DOM tests set value without moving the default caret.
      // A focused editor at offset 0 is a real caret position and must not
      // fall back to the end of the draft.
      if (end === 0 && value.length > 0 && this.doc?.activeElement !== textarea) return value.slice(-limit)
      return value.slice(Math.max(0, end - limit), end)
    }
    const selection = this.doc?.getSelection?.()
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    const node = range ? range.endContainer : selection?.focusNode
    const offset = range ? range.endOffset : selection?.focusOffset
    if (!node || (target !== node && !target.contains(node)) || typeof offset !== 'number' || !Number.isFinite(offset)) return null
    return this.readTextBefore(node, offset, limit)
  }

  private readDraftTail(target: HTMLElement, event?: Event): string {
    const data = event ? (event as InputEvent | CompositionEvent).data : undefined
    if (typeof data === 'string' && data.length > 0) return data.slice(-TYPE_TAIL_LENGTH)
    const textarea = this.asTextarea(target)
    if (textarea) {
      const value = textarea.value
      const end = Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : value.length
      return value.slice(Math.max(0, end - TYPE_TAIL_LENGTH), end)
    }
    const selection = this.doc?.getSelection?.()
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    const node = range ? range.endContainer : selection?.focusNode
    const offset = range ? range.endOffset : selection?.focusOffset
    if (node && (target === node || target.contains(node)) && typeof offset === 'number' && Number.isFinite(offset)) {
      return this.readTextBefore(node, offset, TYPE_TAIL_LENGTH)
    }
    // Keep the upstream bounded last-child fallback for editors without a DOM selection.
    let cursor: Node | null = target
    for (let depth = 0; cursor && depth < 8; depth++) {
      if (cursor.nodeType === 3) return (cursor.nodeValue ?? '').slice(-TYPE_TAIL_LENGTH)
      cursor = cursor.lastChild
    }
    return ''
  }

  private normalizeText(text: string): string {
    return text.replace(/\r\n?/g, '\n')
  }

  private captureAcceptedInput(target: HTMLElement, inputType: string, data: string, tail: string): AcceptedComposerInput {
    const textarea = this.asTextarea(target)
    if (textarea) {
      return {
        inputType, data, tail,
        selectionStart: Number.isFinite(textarea.selectionStart) ? textarea.selectionStart : -1,
        selectionEnd: Number.isFinite(textarea.selectionEnd) ? textarea.selectionEnd : -1,
        selectionNode: null,
        selectionOffset: -1,
      }
    }
    const selection = this.doc?.getSelection?.()
    return {
      inputType, data, tail,
      selectionStart: -1,
      selectionEnd: -1,
      selectionNode: selection?.focusNode ?? null,
      selectionOffset: selection?.focusOffset ?? -1,
    }
  }

  private sameAcceptedInput(left: AcceptedComposerInput, right: AcceptedComposerInput): boolean {
    return left.inputType === right.inputType
      && left.data === right.data
      && left.tail === right.tail
      && left.selectionStart === right.selectionStart
      && left.selectionEnd === right.selectionEnd
      && left.selectionNode === right.selectionNode
      && left.selectionOffset === right.selectionOffset
  }

  private isImeEchoInput(inputType: string, data: string): boolean {
    if (/^history/i.test(inputType)) return false
    if (inputType && !/^insert(?:Text|FromComposition|ReplacementText)?$/i.test(inputType)) return false
    if (data.length === 0) return true
    if (this.lastImeCommitData.length === 0) return false
    return data === this.lastImeCommitData
      || this.lastImeCommitData.endsWith(data)
      || data.endsWith(this.lastImeCommitData)
  }

  private clearPendingType(resetThrottle = false): void {
    this.typeEpoch++
    if (this.typeTimer !== undefined) {
      clearTimeout(this.typeTimer)
      this.typeTimer = undefined
    }
    this.pendingTypeTail = ''
    if (resetThrottle) this.lastTypeAt = -Infinity
  }

  private resetTypingBridge(): void {
    this.clearPendingType(true)
    this.composing = false
    this.compositionTarget = null
    this.lastImeCommitData = ''
    this.lastImeCommitSnapshot = null
    this.lastAcceptedInput = null
  }

  private canDeliverUserType(): boolean {
    return !this.destroyed && !this.sleeping && this.config.enabled
      && this.upstreamRig !== null && this.mountedCard !== null && this.mountedCard.isConnected !== false
  }

  private deliverUserType(tail: string): void {
    if (!tail || !this.canDeliverUserType()) return
    this.lastTypeAt = this.now()
    this.onUserType(tail)
  }

  private queueUserTypeTail(tail: string): void {
    const clean = tail.slice(-TYPE_TAIL_LENGTH)
    if (!clean) return
    const now = this.now()
    if (TYPE_PUNCTUATION.test(clean) || now - this.lastTypeAt >= TYPE_COALESCE_MS) {
      this.clearPendingType()
      this.deliverUserType(clean)
      return
    }
    this.pendingTypeTail = clean
    if (this.typeTimer !== undefined) return
    const delay = Math.max(TYPE_MIN_TRAILING_MS, TYPE_COALESCE_MS - (now - this.lastTypeAt))
    const epoch = this.typeEpoch
    const context = this.typingContext
    this.typeTimer = setTimeout(() => {
      this.typeTimer = undefined
      if (epoch !== this.typeEpoch || context !== this.typingContext) return
      const pending = this.pendingTypeTail
      this.pendingTypeTail = ''
      if (pending && this.canDeliverUserType()) this.deliverUserType(pending)
    }, delay)
  }

  private readonly onComposerCompositionStart = (event: Event): void => {
    const target = this.composerInputTarget(event)
    if (target === null) return
    this.composing = true
    this.compositionTarget = target
    this.lastImeCommitSnapshot = null
    this.lastImeCommitData = ''
  }

  private readonly onComposerCompositionEnd = (event: Event): void => {
    const target = this.composerInputTarget(event)
    if (target === null) return
    // Only the matching end of an open composition is current. Late or duplicated
    // compositionend events cannot overwrite a newer draft or trigger twice.
    if (!this.composing || this.compositionTarget !== target) return
    this.composing = false
    this.compositionTarget = null
    const data = typeof (event as CompositionEvent).data === 'string' ? (event as CompositionEvent).data : ''
    const snapshot = this.draftSnapshot(target)
    if (!this.eventDataMatchesCaret(target, data)) return
    this.lastImeCommitData = data
    this.lastImeCommitSnapshot = snapshot
    const tail = this.readDraftTail(target, event)
    this.lastAcceptedInput = this.captureAcceptedInput(target, 'compositionend', data, tail)
    if (tail) this.queueUserTypeTail(tail)
    else this.clearPendingType(true)
  }

  private eventDataMatchesCaret(target: HTMLElement, data: string): boolean {
    if (!data) return true
    const before = this.readBeforeCaret(target, Math.max(TYPE_TAIL_LENGTH, data.length))
    if (before === null) return true
    return this.normalizeText(before).endsWith(this.normalizeText(data))
  }

  private readonly onComposerInput = (event: Event): void => {
    const target = this.composerInputTarget(event)
    if (target === null) return
    const input = event as InputEvent
    const inputType = typeof input.inputType === 'string' ? input.inputType : ''
    // Composition updates, including browser-specific commit inputs before
    // compositionend, are delivered once by the matching compositionend.
    if (this.composing) return
    if (input.isComposing === true || inputType === 'insertCompositionText') return
    if (/^delete/i.test(inputType)) {
      this.clearPendingType(true)
      this.lastImeCommitSnapshot = null
      this.lastAcceptedInput = this.captureAcceptedInput(target, inputType, '', '')
      return
    }
    const data = typeof input.data === 'string' ? input.data : ''
    if (this.lastImeCommitSnapshot !== null) {
      const snapshot = this.draftSnapshot(target)
      if (snapshot === this.lastImeCommitSnapshot) {
        if (this.isImeEchoInput(inputType, data)) return
      } else {
        this.lastImeCommitSnapshot = null
      }
    }
    const tail = this.readDraftTail(target, input)
    const accepted = this.captureAcceptedInput(target, inputType, data, tail)
    if (!tail) {
      this.clearPendingType(true)
      this.lastAcceptedInput = accepted
      return
    }
    if (!this.eventDataMatchesCaret(target, data)) return
    if (this.lastAcceptedInput !== null && !/^history/i.test(inputType)
      && this.sameAcceptedInput(accepted, this.lastAcceptedInput)) return
    this.lastAcceptedInput = accepted
    this.queueUserTypeTail(tail)
  }

  private syncTypingContext(card: HTMLElement | null): void {
    if (card === null) {
      if (this.typingContext !== null) this.resetTypingBridge()
      this.typingContext = null
      return
    }
    const sessionId = this.composerSessionId(card)
    const route = this.getActiveSessionId?.()
    if (this.typingContext?.card === card && this.typingContext.sessionId === sessionId
      && this.typingContext.route === route) return
    this.resetTypingBridge()
    this.typingContext = { card, sessionId, route }
  }

  /**
   * @param doc - Target Document instance.
   * @param getSessions - Optional getter for DSH `ctx.sessions`.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   * @param getActiveSessionId - Native route selection when the host can keep two composers mounted.
   * @param observeSize - Shared observation of the native queue's actual layout.
   */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly getSessions?: () => ISessions | undefined,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly getActiveSessionId?: () => string | undefined,
    private readonly observeSize?: PrismObserveSize,
  ) {}

  /** Attach DOM observers and current-selection tracking once; bind the visible active SessionFace. */
  attach(): void {
    if (this.destroyed || this.doc === undefined || this.attached) return
    this.attached = true
    this.doc.addEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc.addEventListener('input', this.onComposerInput, true)
    this.doc.addEventListener('pointerdown', this.onComposerPointerDown, true)
    this.doc.addEventListener('focusin', this.onComposerFocusIn, true)
    this.doc.addEventListener('compositionstart', this.onComposerCompositionStart, true)
    this.doc.addEventListener('compositionend', this.onComposerCompositionEnd, true)
    this.doc.defaultView?.addEventListener('resize', this.onGeometryChange)
    this.doc.addEventListener('scroll', this.onViewportScroll, true)

    const sessions = this.getSessions?.()
    if (sessions !== undefined && typeof sessions.currentProvideInfo.subscribe === 'function') {
      this.sessionUnsub = sessions.currentProvideInfo.subscribe(() => {
        this.focusTarget = null
        this.syncStageState()
      })
    }

    if (this.observeDom !== undefined || typeof MutationObserver !== 'undefined') {
      const subscribe = this.observeDom ?? createPrismDomObserver(this.doc).subscribe
      this.domSubscription = subscribe([
        { target: this.doc.body, options: {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['data-composer-stop', 'data-state', 'aria-expanded', 'data-ag-cs-win-blur', 'data-phase', 'data-content-phase', 'data-conversation-session', 'hidden', 'aria-hidden', ...MODEL_ATTRS],
        } },
        { target: this.doc.documentElement, options: {
          attributes: true,
          attributeFilter: ['data-ag-cs-win-blur', 'data-ag-cs-motion', 'data-ag-cs-style'],
        } },
      ], (records) => {
        if (!this.destroyed && records.some(record => {
          if (record.attributeName && MODEL_ATTRS.includes(record.attributeName)) {
            return this.mountedCard?.contains(record.target) ?? false
          }
          return !isTranscriptBodyChurn(record)
        })) this.syncStageState()
      })
    }

    this.syncStageState()
  }

  /**
   * Update configuration from Prism settings and re-sync the stage.
   * @param next - Current Prism companion and motion settings.
   */
  configure(next: DeepyMascotConfig): void {
    this.config = next
    if (!next.seasonalTouches) {
      clearTimeout(this.winterCalendar)
      this.winterCalendar = undefined
    }
    this.syncStageState()
  }

  /**
   * Trigger the upstream whale's native poke reaction when the current roster contains it.
   * @param _kind - Compatibility reaction name retained for the public controller.
   * @param _durationMs - Compatibility duration retained for the public controller.
   */
  triggerReaction(_kind: 'whaleSpout' | 'pet' = 'whaleSpout', _durationMs = 1600): void {
    if (!this.destroyed && !this.sleeping && parsePrismMascotRoster(this.config.mascot)?.w) this.upstreamRig?.poke('whale')
  }

  /**
   * Read the native session pose or the current upstream pose for the selected whale.
   * @returns Current Deepy-compatible pose.
   */
  getPose(): DeepyPose {
    if (this.sessionError) return 'error'
    if (this.peekActive) return 'peek'
    if (this.sessionThinking) return 'thinking'
    if (this.sessionRunning) return 'streaming'
    const whale = this.upstreamRig?.getLayoutSnapshot().actors?.find(actor => actor.id === 'whale')
    return whale === undefined ? (this.sleeping ? 'sleep' : 'stand') : deepyPoseForUpstream(whale.pose)
  }

  /**
   * Read whether the mounted stage is parked while the page is hidden.
   * @returns `true` while the stage is parked.
   */
  isSleeping(): boolean {
    return this.sleeping
  }

  /** Synchronize the upstream stage with the active composer, session, and window state. */
  syncStageState(): void {
    if (this.destroyed || this.doc === undefined) return
    if (this.doc.hidden || !this.isMotionEnabled()) {
      this.cancelHop()
      this.clearAnchorGeometry()
    }
    const active = this.config.enabled && upstreamMascotSpec(this.config.mascot) !== null
    const route = this.getActiveSessionId?.()
    const cards = active ? [...this.doc.querySelectorAll<HTMLElement>('[data-composer-card]')]
      // The shipped sidebar chat is a subagent tab. beta.10 keeps those
      // composers outside the primary stage's focus transfer.
      .filter(card => !card.closest('[hidden], [aria-hidden="true"], [data-sidebar-chat]')) : []
    const focusedCard = this.focusTarget
      && this.focusTarget.card.isConnected
      && cards.includes(this.focusTarget.card)
      && (this.focusTarget.route === undefined || route === undefined || this.focusTarget.route === route)
      ? this.focusTarget.card : null
    if (this.focusTarget !== null && focusedCard === null) this.focusTarget = null
    const card = focusedCard ?? (route === undefined ? undefined : cards.find(candidate =>
      candidate.closest('[data-conversation-content]')?.getAttribute('data-conversation-session') === route)) ?? cards[0] ?? null

    if (!active) {
      this.syncTypingContext(null)
      this.unmountStage()
      return
    }
    // A session route can briefly have no editor. Keep the same rig (and its
    // towers, positions and interactions) parked until its new card mounts.
    if (card === null) {
      this.syncTypingContext(null)
      if (this.stageEl) this.hop.cancelForStage(this.stageEl)
      this.releaseHopOverlay()
      if (this.anchorGeometry && this.anchorExpiry === undefined) {
        this.anchorExpiry = setTimeout(() => this.clearAnchorGeometry(), ANCHOR_GRACE_MS)
      }
      this.releaseComposerRoof()
      this.stageEl?.remove()
      this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
      this.mountedCard = null
      this.composerModel = null
      this.releaseActiveSession()
      this.enterSleep()
      return
    }

    this.syncTypingContext(card)
    const stage = this.ensureMounted(card)
    this.syncActiveSession()
    this.readRuntimeSignals(card)
    const previousTier = this.composerModel?.tier
    const modelChanged = this.syncComposerModel(card)
    this.syncMascotRenderer()
    if (modelChanged && !this.shouldSleep()) {
      const tier = this.composerModel?.tier
      if ((tier === 'high' || tier === 'xhigh') && tier !== previousTier) this.notify('effort-tier', { tier })
      this.notify('model-shift')
    }
    if (stage.parentElement === card) this.syncComposerRoof(card, stage)

    if (this.peekActive) stage.setAttribute('data-ag-mascot-peek', '1')
    else stage.removeAttribute('data-ag-mascot-peek')

    if (this.shouldSleep()) this.enterSleep()
    else this.wakeUp()
    this.captureAnchorGeometry()
  }

  /** Tear down observers, session subscriptions, and the upstream animation rig. */
  destroy(): void {
    this.destroyed = true
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
    this.sessionUnsub?.()
    this.sessionUnsub = null
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityOrAttr)
    this.doc?.removeEventListener('input', this.onComposerInput, true)
    this.doc?.removeEventListener('pointerdown', this.onComposerPointerDown, true)
    this.doc?.removeEventListener('focusin', this.onComposerFocusIn, true)
    this.doc?.removeEventListener('compositionstart', this.onComposerCompositionStart, true)
    this.doc?.removeEventListener('compositionend', this.onComposerCompositionEnd, true)
    this.doc?.defaultView?.removeEventListener('resize', this.onGeometryChange)
    this.doc?.removeEventListener('scroll', this.onViewportScroll, true)
    this.unmountStage()
  }

  private isMotionEnabled(): boolean {
    return this.config.motionLevel !== 'off' && !this.config.osReducedMotion
  }

  private shouldSleep(): boolean {
    // An unfocused window can still be fully visible on another monitor.
    // Only real document invisibility may reclaim the companion canvases.
    return this.doc === undefined || this.doc.hidden
  }

  private ensureMounted(card: HTMLElement): HTMLDivElement {
    if (this.doc === undefined) return card as HTMLDivElement
    if (this.mountedCard === card && this.stageEl !== null && this.stageEl.isConnected) return this.stageEl

    this.syncTypingContext(card)
    this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
    this.mountedCard = card
    card.setAttribute('data-ag-cs-mascot-anchor', 'composer')
    this.doc.documentElement.setAttribute('data-ag-cs-has-mascot', '1')

    const stage = this.stageEl ?? this.doc.createElement('div')
    const fromAnchor = stage.parentElement
    if (this.stageEl === null) {
      stage.className = 'ag-cs-mascot-stage ag-cs-dual-stage'
      stage.setAttribute('data-mascot-stage', 'true')
    }
    this.stageEl = stage
    const cached = this.anchorGeometry
    const detached = !fromAnchor?.isConnected && cached && cached.card !== card
      && !this.shouldSleep() && this.isMotionEnabled() ? cached : null
    if (detached) this.mountHopOverlay(stage, detached.stageRect)
    const transition = (fromAnchor?.isConnected || detached) && (fromAnchor !== card || this.hop.getTransitionState().active) && !this.shouldSleep()
      ? this.hop.runMascotHopTransition({
        doc: this.doc, win: this.doc.defaultView, stageEl: stage, fromAnchor: fromAnchor ?? detached?.card, toAnchor: card,
        ...(this.overlayStyle && cached ? { fromRect: cached.cardRect } : {}),
        motionLevel: this.config.motionLevel, reducedMotion: !this.isMotionEnabled(),
        onCommitAnchor: () => {
          if (this.destroyed || this.mountedCard !== card || !card.isConnected) return false
          this.releaseHopOverlay()
          card.appendChild(stage)
          this.syncComposerRoof(card, stage)
          this.captureAnchorGeometry()
          return true
        },
        onComplete: () => this.captureAnchorGeometry(),
      }) : null
    if (!transition?.animated) {
      this.hop.cancelForStage(stage)
      this.releaseHopOverlay()
      card.appendChild(stage)
    }
    return stage
  }

  private cancelHop(): void {
    if (!this.stageEl) return
    this.hop.cancelForStage(this.stageEl)
    this.releaseHopOverlay()
    if (this.mountedCard?.isConnected && this.stageEl.parentElement !== this.mountedCard) this.mountedCard.appendChild(this.stageEl)
  }

  private captureAnchorGeometry(): void {
    const card = this.mountedCard, stage = this.stageEl
    if (!card?.isConnected || stage?.parentElement !== card || !stage.isConnected
      || this.hop.getTransitionState().active || this.shouldSleep() || !this.isMotionEnabled()) return
    const cardRect = card.getBoundingClientRect(), stageRect = stage.getBoundingClientRect()
    if (![cardRect, stageRect].every(rect => rect.width > 0 && rect.height > 0
      && [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite))) return
    clearTimeout(this.anchorExpiry)
    this.anchorExpiry = undefined
    this.anchorGeometry = { card, cardRect, stageRect }
  }

  private clearAnchorGeometry(): void {
    clearTimeout(this.anchorExpiry)
    this.anchorExpiry = undefined
    this.anchorGeometry = null
  }

  private mountHopOverlay(stage: HTMLElement, rect: DOMRect): void {
    if (this.overlayStyle || !this.doc?.body) return
    this.overlayStyle = OVERLAY_STYLE.map(name => ({ name, value: stage.style.getPropertyValue(name), priority: stage.style.getPropertyPriority(name) }))
    const values = ['fixed', `${rect.left}px`, 'auto', `${rect.top}px`, 'auto', `${rect.width}px`, `${rect.height}px`, 'border-box']
    OVERLAY_STYLE.forEach((name, index) => stage.style.setProperty(name, values[index]!))
    stage.setAttribute('data-prism-mascot-hop-overlay', '')
    this.doc.body.appendChild(stage)
    // The upstream state machine abandons a removed target without a completion
    // callback. Bound the native overlay even when no subsequent DOM sync runs.
    this.doc.defaultView?.addEventListener(MOTION_VISIBILITY_EVENT, this.checkOverlayLifetime)
    this.checkOverlayLifetime()
  }

  private releaseHopOverlay(): void {
    this.doc?.defaultView?.removeEventListener(MOTION_VISIBILITY_EVENT, this.checkOverlayLifetime)
    clearTimeout(this.overlayExpiry)
    this.overlayExpiry = undefined
    if (!this.overlayStyle) return
    for (const { name, value, priority } of this.overlayStyle) {
      if (value) this.stageEl?.style.setProperty(name, value, priority)
      else this.stageEl?.style.removeProperty(name)
    }
    this.stageEl?.removeAttribute('data-prism-mascot-hop-overlay')
    this.overlayStyle = null
  }

  private syncWinterCalendar(): void {
    if (!this.config.seasonalTouches) {
      clearTimeout(this.winterCalendar)
      this.winterCalendar = undefined
    } else if (this.winterCalendar === undefined) {
      const next = new Date(); next.setHours(24, 0, 0, 0)
      this.winterCalendar = setTimeout(() => {
        this.winterCalendar = undefined
        this.syncStageState()
      }, next.getTime() - Date.now() + 20)
    }
  }

  /**
   * Forward choreography activity to the mounted upstream actors.
   * @param event - Upstream activity name.
   * @param payload - Activity details.
   */
  notify(event: string, payload?: Record<string, unknown>): void {
    this.upstreamRig?.notify(event, payload)
  }

  /** Forward actual native editor input to the upstream punctuation interaction. */
  onUserType(text: string): void {
    if (!this.destroyed && !this.sleeping) this.upstreamRig?.onUserType(text)
  }

  /** Read the mounted actors' live Bond state without publishing a window API. */
  getBondState(): BondSnapshot | null {
    return this.upstreamRig?.getBondState() ?? null
  }

  /** Flush queued interaction deltas when the owner closes an external view. */
  flushBond(): boolean {
    return this.upstreamRig?.flushBond() ?? false
  }

  private syncMascotRenderer(): void {
    const stage = this.stageEl
    if (stage === null || this.doc === undefined) return
    const spec = upstreamMascotSpec(this.config.mascot)
    stage.setAttribute('data-ag-cs-mascot-species', this.config.mascot)
    if (this.upstreamRig === null && spec !== null) this.mountUpstreamRenderer(stage, spec)
    if (this.upstreamRig !== null) {
      if (this.mountedHabitat !== this.config.habitat) {
        this.upstreamRig.setHabitatPreview(this.config.habitat)
        this.mountedHabitat = this.config.habitat
      }
      const reducedMotion = !this.isMotionEnabled()
      const winter = this.config.seasonalTouches === true && isOfficialSnowSeason()
      const camp = this.composerModel?.camp ?? 'gemini'
      const streamTier = this.composerModel?.streamTier ?? 2
      this.syncWinterCalendar()
      const stateKey = JSON.stringify([spec, camp, streamTier, this.sessionRunning, this.sessionError, this.peekActive, reducedMotion, winter])
      if (stateKey !== this.renderedRigState) {
        this.upstreamRig.setState({
          ...(spec === null ? {} : { mascot: spec }),
          camp,
          streamTier,
          streaming: this.sessionRunning,
          hasError: this.sessionError,
          yieldMode: this.peekActive ? 'peek' : 'none',
          reducedMotion,
          winter,
        })
        this.renderedRigState = stateKey
        for (const canvas of stage.querySelectorAll('canvas')) {
          if (canvas.getAttribute('aria-hidden') !== 'true') canvas.setAttribute('aria-hidden', 'true')
        }
      }
    }
  }

  private mountUpstreamRenderer(stage: HTMLDivElement, spec: string): void {
    if (this.doc === undefined) return
    stage.setAttribute('data-prism-upstream-mascot', '')
    this.upstreamRig = mountDualMascotStage(stage, {
      mascot: spec,
      camp: this.composerModel?.camp,
      streamTier: this.composerModel?.streamTier,
      reducedMotion: !this.isMotionEnabled(),
      keyboardAccess: true,
      pauseOnBlur: false,
      hopApi: this.hop,
      winter: this.config.seasonalTouches === true && isOfficialSnowSeason(),
    })
    if (this.upstreamRig !== null) {
      this.upstreamRig.setHabitatPreview(this.config.habitat)
      this.mountedHabitat = this.config.habitat
    }
  }

  private destroyMascotRenderer(): void {
    this.upstreamRig?.destroy()
    this.upstreamRig = null
    this.renderedRigState = ''
    this.stageEl?.replaceChildren()
    this.mountedHabitat = null
  }

  private unmountStage(): void {
    clearTimeout(this.stageSyncTimer)
    this.stageSyncTimer = undefined
    this.focusTarget = null
    this.syncTypingContext(null)
    clearTimeout(this.winterCalendar)
    this.winterCalendar = undefined
    this.hop.dispose(this.doc)
    this.releaseHopOverlay()
    this.clearAnchorGeometry()
    this.releaseComposerRoof()
    this.releaseActiveSession()
    this.destroyMascotRenderer()
    this.stageEl?.remove()
    this.stageEl = null
    this.mountedCard?.removeAttribute('data-ag-cs-mascot-anchor')
    this.mountedCard = null
    this.composerModel = null
    this.sleeping = false
    this.doc?.documentElement.removeAttribute('data-ag-cs-has-mascot')
  }

  private releaseComposerRoof(): void {
    this.composerRoof = null
    this.stageEl?.style.removeProperty(ROOF_OFFSET)
    this.setQueueDock(null)
    this.setApprovalPanel(null)
  }

  private setQueueDock(dock: HTMLElement | null): void {
    if (dock === this.queueDock) return
    this.releaseQueueSize?.()
    this.queueDock?.removeAttribute(CLEARANCE_ATTR)
    this.queueDock = dock
    dock?.setAttribute(CLEARANCE_ATTR, '1')
    this.releaseQueueSize = dock ? this.observeSize?.(dock, this.onVisibilityOrAttr) : undefined
  }

  private setApprovalPanel(panel: HTMLElement | null): void {
    if (panel === this.approvalPanel) return
    this.approvalPanel?.removeAttribute(CLEARANCE_ATTR)
    this.approvalPanel = panel
    panel?.setAttribute(CLEARANCE_ATTR, '1')
  }

  private composerSessionId(card: HTMLElement): string | undefined {
    return card.closest('[data-conversation-content]')?.getAttribute('data-conversation-session') ?? this.getActiveSessionId?.()
  }

  // beta.10 model-glyph-crystal.js and ui-runtime.js map the committed model
  // to a working actor and the visible effort to the write animation cadence.
  private syncComposerModel(card: HTMLElement): boolean {
    const modelLabel = card.querySelector('button[aria-haspopup="menu"] [data-provider-id][data-model-id]')
    const button = modelLabel?.closest('button')
      ?? card.querySelector<HTMLButtonElement>('button[data-testid="model-selector-trigger"]')
    const model = modelLabel ?? button
    const sessionId = this.composerSessionId(card)
    const previous = this.composerModel
    const sameComposer = previous?.card === card && previous.sessionId === sessionId
    if (button?.getAttribute('aria-busy') === 'true' && sameComposer) return false
    const id = model?.getAttribute('data-model-id')
    if (!button || !id) {
      this.composerModel = null
      return false
    }
    const label = `${id} ${model?.textContent ?? ''}`.toLowerCase()
    const effort = button.getAttribute('data-effort-id') ?? button.title.split(' · ')[1] ?? ''
    const tier = parseModelBrandAndTier(`${label} (${effort})`, effort).tier
    let camp: UpstreamMascotCamp = 'gemini'
    if (/\b(claude|anthropic|sonnet|opus|haiku)\b/.test(label)) camp = 'claude'
    else if (/\bdeepseek\b|深度求索/.test(label)) camp = 'deepseek'
    else if (/\b(gpt|openai|o[134]|codex)\b/.test(label)) camp = 'gpt'
    const signature = JSON.stringify([model?.getAttribute('data-provider-id'), id, effort])
    this.composerModel = { card, sessionId, signature, camp, tier, streamTier: tier === 'high' || tier === 'xhigh' ? 3 : 2 }
    return sameComposer && signature !== previous.signature && !button.disabled && button.getAttribute('aria-disabled') !== 'true'
  }

  // beta.10 ui-runtime.js uses the queue's roof as a second anchor. The native
  // dock is a sibling slot of the editor, so move the stage's feet by the actual
  // gap between their tops while keeping the stage owned by the composer card.
  private syncComposerRoof(card: HTMLElement, stage: HTMLElement): void {
    const seat = card.closest('[data-composer-seat]')
    const dock = seat?.querySelector<HTMLElement>('[data-queue-dock]') ?? null
    const approval = seat?.querySelector<HTMLElement>('[data-approval-panel], [data-approval-key], [data-question-key], [data-plan-review-key]') ?? null
    this.setQueueDock(dock)
    this.setApprovalPanel(approval)

    const box = dock?.getBoundingClientRect()
    const offset = box && box.width > 0 && box.height > 0 && !dock?.closest('[hidden], [inert], [aria-hidden="true"]')
      ? Math.max(0, Math.round(card.getBoundingClientRect().top - box.top)) : 0
    const sessionId = this.composerSessionId(card)
    const previous = this.composerRoof
    if (previous?.card === card && previous.sessionId === sessionId && previous.offset === offset) return
    this.composerRoof = { card, sessionId, offset }
    if (offset > 0) stage.style.setProperty(ROOF_OFFSET, `${offset}px`)
    else stage.style.removeProperty(ROOF_OFFSET)

    const { phase } = this.hop.getTransitionState()
    const vertical = phase === 'hop-up' || phase === 'gravity-land'
    if (previous?.card !== card || previous.sessionId !== sessionId) {
      if (vertical) this.hop.cancelForStage(stage)
      return
    }
    if ((phase !== 'idle' && !vertical) || this.shouldSleep() || !this.isMotionEnabled()) return
    const delta = offset - previous.offset
    if (offset > 0 && previous.offset > 0 && Math.abs(delta) < 12) return

    this.hop.runVerticalRoofTransition({
      doc: this.doc, win: this.doc?.defaultView, stageEl: stage,
      direction: delta > 0 ? 'hop-up' : 'gravity-land',
      deltaPx: Math.abs(delta), motionLevel: this.config.motionLevel,
      onComplete: delta < 0 ? () => this.notify('roof-land', {}) : undefined,
    })
  }

  private syncActiveSession(): void {
    const sessions = this.getSessions?.()
    const sessionId = sessions?.currentProvideInfo.getSnapshot().sessionId as SessionId | undefined
    const scope = sessionId !== undefined ? sessions?.scope(sessionId) : undefined
    const next = scope !== undefined ? sessions?.sessionOf(scope) : undefined
    if (next === this.activeSession) return
    if (this.typingContext !== null) this.resetTypingBridge()
    this.releaseActiveSession()
    this.activeSession = next
    if (next !== undefined) {
      this.activeSessionUnsub = next.subscribe(() => {
        if (!this.destroyed && this.activeSession === next) this.syncSessionSignals()
      })
    }
  }

  /** Apply only meaningful session-state changes; streaming deltas must not rescan the DOM. */
  private syncSessionSignals(): void {
    const snapshot = this.activeSession?.getSnapshot()
    if (snapshot === undefined) return
    const signals = nativeSignals(snapshot)
    const renderChanged = this.sessionRunning !== signals.running
      || this.sessionError !== signals.error
      || this.sessionWaiting !== signals.waiting
    this.sessionRunning = signals.running
    this.sessionThinking = signals.thinking
    this.sessionError = signals.error
    this.sessionWaiting = signals.waiting
    const nextPeek = signals.waiting || this.menuWaiting
    const peekChanged = nextPeek !== this.peekActive
    this.peekActive = nextPeek
    if (peekChanged) {
      if (this.peekActive) this.stageEl?.setAttribute('data-ag-mascot-peek', '1')
      else this.stageEl?.removeAttribute('data-ag-mascot-peek')
    }
    if (renderChanged || peekChanged) this.syncMascotRenderer()
  }

  private releaseActiveSession(): void {
    this.activeSessionUnsub?.()
    this.activeSessionUnsub = null
    this.activeSession = undefined
  }

  private readRuntimeSignals(card: HTMLElement): void {
    if (this.doc === undefined) return
    const snapshot = this.activeSession?.getSnapshot()
    const triggerOpen = this.doc.querySelector('[data-trigger-menu]') !== null
    const signals = snapshot !== undefined
      ? nativeSignals(snapshot)
      : {
        running: this.doc.querySelector('[data-composer-submit][data-composer-stop]') !== null,
        thinking: this.doc.querySelector('[data-variant="think"][data-state="running"]') !== null,
        waiting: this.doc.querySelector('[role="menu"], [role="listbox"]:not([data-trigger-menu] *), [data-composer-seat] [data-approval-panel]') !== null,
        error: this.doc.querySelector('[data-state="error"]') !== null,
      }
    this.sessionRunning = signals.running
    this.sessionThinking = signals.thinking
    this.sessionError = signals.error
    this.sessionWaiting = signals.waiting
    this.menuWaiting = !triggerOpen && card.querySelector('[aria-expanded="true"]') !== null
    this.peekActive = this.sessionWaiting || this.menuWaiting
  }

  private enterSleep(): void {
    if (this.sleeping) return
    this.sleeping = true
    this.resetTypingBridge()
    this.upstreamRig?.park(true)
  }

  private wakeUp(): void {
    if (!this.sleeping) return
    this.sleeping = false
    this.upstreamRig?.park(false)
  }
}
