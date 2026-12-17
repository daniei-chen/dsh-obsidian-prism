// SPDX-License-Identifier: GPL-3.0-only
// Adapted from RMvdesi/obsidian-prism beta.10
// vendor/side-panel-vtabs/vtabs-collapsed-ux.js. Only the owned trigger and
// navigator participate; native pane, sash, terminal and browser state stays
// with Harness.

import {
  SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS,
  SIDE_PANEL_VTABS_HOVER_EXPAND_MS,
  SIDE_PANEL_VTABS_SEAM_MAX_GAP_PX,
  SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX,
} from './side-panel-vtabs-constants.ts'
import {
  isVtabsKeyboardFocusIntent,
  isVtabsKeyboardNavigationKey,
} from './side-panel-vtabs-focus.ts'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
type TimerHandle = ReturnType<typeof setTimeout> | number
type HoverMode = 'closed' | 'preview'

/** Accept a diagonal crossing of the facing edges, but never the whole header. */
export function inSidebarSeam(anchor: Box, panel: Box, x: number, y: number): boolean {
  if (anchor.right <= anchor.left || anchor.bottom <= anchor.top || panel.right <= panel.left || panel.bottom <= panel.top) return false
  const [upper, lower] = anchor.top < panel.top ? [anchor, panel] : [panel, anchor]
  return lower.top - upper.bottom <= SIDE_PANEL_VTABS_SEAM_MAX_GAP_PX && (x !== 0 || y !== 0)
    && x >= Math.min(anchor.left, panel.left) - SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX
    && x <= Math.max(anchor.right, panel.right) + SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX
    && y >= upper.bottom - SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX
    && y <= lower.top + SIDE_PANEL_VTABS_SEAM_TOLERANCE_PX
}

export interface SidePanelHoverOptions {
  readonly trigger: HTMLElement
  readonly panel: HTMLElement | null
  readonly mode: HoverMode
  readonly preview: () => void
  readonly close: () => void
}

function pointerType(event: Event): string {
  return 'pointerType' in event ? String((event as PointerEvent).pointerType) : 'mouse'
}

function pressed(event: Event): boolean {
  return 'buttons' in event && ((event as MouseEvent).buttons & 1) !== 0
}

export class SidePanelHoverSession {
  private readonly doc: Document
  private readonly win: Window | undefined
  private expandTimer: TimerHandle | undefined
  private collapseTimer: TimerHandle | undefined
  private triggerInside = false
  private panelInside = false
  private corridorHold = false
  private focusInside = false
  private dragHold = false
  private lastKeyDownAt = 0
  private lastPointerDownAt = 0
  private disposed = false

  constructor(private readonly options: SidePanelHoverOptions) {
    this.doc = options.trigger.ownerDocument
    this.win = this.doc.defaultView ?? undefined
  }

  attach(): this {
    const { trigger, panel } = this.options
    for (const element of panel && panel !== trigger ? [trigger, panel] : [trigger]) {
      element.addEventListener('pointerenter', this.enter)
      element.addEventListener('mouseenter', this.enter)
      element.addEventListener('pointerleave', this.leave)
      element.addEventListener('mouseleave', this.leave)
      element.addEventListener('pointerdown', this.pointerDown, true)
      element.addEventListener('focusin', this.focusIn)
      element.addEventListener('focusout', this.focusOut)
      element.addEventListener('dragstart', this.dragStart)
      element.addEventListener('dragend', this.dragEnd)
      element.addEventListener('drop', this.dragEnd)
    }
    this.doc.addEventListener('keydown', this.keyDown, true)
    this.win?.addEventListener('blur', this.abandon)
    this.doc.addEventListener('visibilitychange', this.abandon)
    return this
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.stopCorridor()
    this.cancelExpand()
    this.cancelCollapse()
    const { trigger, panel } = this.options
    for (const element of panel && panel !== trigger ? [trigger, panel] : [trigger]) {
      element.removeEventListener('pointerenter', this.enter)
      element.removeEventListener('mouseenter', this.enter)
      element.removeEventListener('pointerleave', this.leave)
      element.removeEventListener('mouseleave', this.leave)
      element.removeEventListener('pointerdown', this.pointerDown, true)
      element.removeEventListener('focusin', this.focusIn)
      element.removeEventListener('focusout', this.focusOut)
      element.removeEventListener('dragstart', this.dragStart)
      element.removeEventListener('dragend', this.dragEnd)
      element.removeEventListener('drop', this.dragEnd)
    }
    this.doc.removeEventListener('keydown', this.keyDown, true)
    this.win?.removeEventListener('blur', this.abandon)
    this.doc.removeEventListener('visibilitychange', this.abandon)
  }

  private readonly enter = (event: Event) => {
    if (pointerType(event) === 'touch' || pressed(event)) return
    if (this.isInside(event.target)) this.markInside(event.target, true)
    this.stopCorridor()
    this.cancelCollapse()
    this.scheduleExpand()
  }

  private readonly leave = (event: Event) => {
    if (pointerType(event) === 'touch') return
    const related = (event as MouseEvent).relatedTarget
    if (related instanceof Node && this.isInside(related)) {
      this.markInside(related, true)
      this.cancelCollapse()
      return
    }
    this.markInside(event.currentTarget, false)
    const pointer = event as MouseEvent
    const panel = this.options.panel
    if (panel && inSidebarSeam(
      this.options.trigger.getBoundingClientRect(),
      panel.getBoundingClientRect(),
      Number(pointer.clientX) || 0,
      Number(pointer.clientY) || 0,
    )) {
      this.corridorHold = true
      this.cancelCollapse()
      this.startCorridor()
      return
    }
    this.scheduleCollapse()
  }

  private readonly pointerDown = (event: Event) => {
    this.lastPointerDownAt = Date.now()
    this.cancelExpand()
    if (!this.isInside(event.target)) return
    this.scheduleCollapse()
  }

  private readonly keyDown = (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return
    if (isVtabsKeyboardNavigationKey(event.key)) this.lastKeyDownAt = Date.now()
  }

  private readonly focusIn = (event: FocusEvent) => {
    if (!this.isInside(event.target)) return
    this.focusInside = true
    this.cancelCollapse()
    if (this.options.mode === 'closed' && isVtabsKeyboardFocusIntent(event.target, {
      lastKeyDownAt: this.lastKeyDownAt,
      lastPointerDownAt: this.lastPointerDownAt,
    })) this.scheduleExpand()
  }

  private readonly focusOut = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Node && this.isInside(event.relatedTarget)) return
    this.focusInside = false
    this.scheduleCollapse()
  }

  private readonly dragStart = (event: Event) => {
    if (!this.isInside(event.target)) return
    this.dragHold = true
    this.cancelCollapse()
  }

  private readonly dragEnd = (event: Event) => {
    if (!this.isInside(event.target) && !this.dragHold) return
    this.dragHold = false
    this.scheduleCollapse()
  }

  private readonly crossing = (event: MouseEvent) => {
    if (!this.corridorHold || this.disposed) return
    if (this.isInside(event.target)) {
      this.markInside(event.target, true)
      this.stopCorridor()
      this.cancelCollapse()
      return
    }
    const panel = this.options.panel
    if (panel && inSidebarSeam(
      this.options.trigger.getBoundingClientRect(),
      panel.getBoundingClientRect(),
      Number(event.clientX) || 0,
      Number(event.clientY) || 0,
    )) return
    this.stopCorridor()
    this.scheduleCollapse()
  }

  private readonly abandon = () => {
    this.stopCorridor()
    this.cancelExpand()
    this.cancelCollapse()
    this.triggerInside = false
    this.panelInside = false
    this.focusInside = false
    this.dragHold = false
    if (this.options.mode === 'preview') this.options.close()
  }

  private isInside(target: EventTarget | null): boolean {
    return target instanceof Node && (this.options.trigger.contains(target) || this.options.panel?.contains(target) === true)
  }

  private markInside(target: EventTarget | null, inside: boolean): void {
    if (target instanceof Node && this.options.panel?.contains(target)) this.panelInside = inside
    else if (target instanceof Node && this.options.trigger.contains(target)) this.triggerInside = inside
  }

  private canHold(): boolean {
    return this.triggerInside || this.panelInside || this.corridorHold || this.focusInside || this.dragHold
  }

  private scheduleExpand(): void {
    if (this.options.mode !== 'closed' || this.expandTimer !== undefined || !this.canHold()) return
    this.expandTimer = this.win
      ? this.win.setTimeout(this.expand, SIDE_PANEL_VTABS_HOVER_EXPAND_MS)
      : setTimeout(this.expand, SIDE_PANEL_VTABS_HOVER_EXPAND_MS)
  }

  private readonly expand = () => {
    this.expandTimer = undefined
    if (!this.disposed && this.options.mode === 'closed' && this.canHold()) this.options.preview()
  }

  private scheduleCollapse(): void {
    if (this.options.mode !== 'preview' || this.collapseTimer !== undefined || this.canHold()) return
    this.collapseTimer = this.win
      ? this.win.setTimeout(this.collapse, SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS)
      : setTimeout(this.collapse, SIDE_PANEL_VTABS_HOVER_COLLAPSE_MS)
  }

  private readonly collapse = () => {
    this.collapseTimer = undefined
    if (!this.disposed && this.options.mode === 'preview' && !this.canHold()) this.options.close()
  }

  private cancelExpand(): void {
    if (this.expandTimer === undefined) return
    const timer = this.expandTimer
    this.expandTimer = undefined
    if (this.win) this.win.clearTimeout(timer as number)
    else clearTimeout(timer)
  }

  private cancelCollapse(): void {
    if (this.collapseTimer === undefined) return
    const timer = this.collapseTimer
    this.collapseTimer = undefined
    if (this.win) this.win.clearTimeout(timer as number)
    else clearTimeout(timer)
  }

  private startCorridor(): void {
    this.doc.addEventListener('pointermove', this.crossing, true)
  }

  private stopCorridor(): void {
    this.corridorHold = false
    this.doc.removeEventListener('pointermove', this.crossing, true)
  }
}
